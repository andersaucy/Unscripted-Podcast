/**
 * Turns per-microphone loudness envelopes into a camera-switching plan.
 *
 * The editorial rules live in `defaultRules` below and are overridable from
 * config/autocut.json, so the cutting style can be retuned without touching
 * the detection code.
 */

"use strict";

var SILENCE_DB = -120;

var defaultRules = {
    // --- detection -------------------------------------------------------
    windowSeconds: 0.05,
    // A mic opens this far above its own noise floor, and must also land
    // within this far below its own speaking level.
    openOverFloorDb: 12,
    openUnderPeakDb: 20,
    hysteresisDb: 5,
    minSpeechSeconds: 0.25,
    mergeGapSeconds: 0.35,
    // Host mics in one room bleed into each other. The loudest mic only wins
    // the window if it beats the runner-up by this margin once both are
    // normalised against their own speaking level.
    bleedMarginDb: 6,

    // --- turns -----------------------------------------------------------
    minTurnSeconds: 1.2,

    // --- shot selection --------------------------------------------------
    minShotSeconds: 2.5,
    // How long one shot is held before rotating while the same person keeps
    // talking, and how far either side of that the hold is allowed to drift
    // so a long stretch does not fall into an audible rhythm.
    rotateSeconds: 12,
    rotateVarianceSeconds: 4,
    preRollSeconds: 0.15,
    // Order shots are rotated through while one person keeps talking. The
    // first entry is what a turn opens on.
    hostRotation: ["combo", "wide", "hostCam"],
    guestRotation: ["guest", "combo"],
    crosstalkRotation: ["wide", "combo"],
    // Held through silence rather than cutting to it.
    silenceBehaviour: "hold"
};

function mergeRules(overrides) {
    var rules = {};
    var key;
    for (key in defaultRules) {
        if (Object.prototype.hasOwnProperty.call(defaultRules, key)) {
            rules[key] = defaultRules[key];
        }
    }
    if (overrides) {
        for (key in overrides) {
            if (Object.prototype.hasOwnProperty.call(overrides, key) &&
                    overrides[key] !== null && overrides[key] !== undefined) {
                rules[key] = overrides[key];
            }
        }
    }
    return rules;
}

function percentile(sorted, fraction) {
    if (!sorted.length) { return SILENCE_DB; }
    var index = Math.min(sorted.length - 1,
        Math.max(0, Math.round(fraction * (sorted.length - 1))));
    return sorted[index];
}

/**
 * Resample each speaker's media-time envelope onto the sequence timeline.
 * A speaker can be split across several clips (recorder part 1 / part 2), so
 * each clip contributes its own slice of the timeline.
 */
function alignToTimeline(speakers, envelopes, windowSeconds, sequenceEndSeconds) {
    var windowCount = Math.ceil(sequenceEndSeconds / windowSeconds);
    var aligned = [];

    for (var s = 0; s < speakers.length; s++) {
        var speaker = speakers[s];
        var values = new Array(windowCount);
        var covered = new Array(windowCount);
        for (var i = 0; i < windowCount; i++) {
            values[i] = SILENCE_DB;
            covered[i] = false;
        }

        for (var c = 0; c < speaker.clips.length; c++) {
            var clip = speaker.clips[c];
            var envelope = envelopes[clip.envelopeIndex];
            if (!envelope) { continue; }
            var firstWindow = Math.max(0, Math.floor(clip.timelineStart / windowSeconds));
            var lastWindow = Math.min(windowCount,
                Math.ceil((clip.timelineStart + clip.duration) / windowSeconds));
            for (var w = firstWindow; w < lastWindow; w++) {
                var mediaSeconds = clip.sourceIn + (w * windowSeconds - clip.timelineStart);
                var sourceWindow = Math.round(mediaSeconds / windowSeconds);
                if (sourceWindow < 0 || sourceWindow >= envelope.values.length) { continue; }
                values[w] = envelope.values[sourceWindow];
                covered[w] = true;
            }
        }

        aligned.push({ role: speaker.role, label: speaker.label || speaker.role,
            values: values, covered: covered });
    }

    return aligned;
}

/** Per-microphone thresholds derived from that microphone's own statistics. */
function measureSpeaker(series, rules) {
    var spoken = [];
    for (var i = 0; i < series.values.length; i++) {
        if (series.covered[i] && series.values[i] > SILENCE_DB) {
            spoken.push(series.values[i]);
        }
    }
    spoken.sort(function (a, b) { return a - b; });

    var floorDb = percentile(spoken, 0.10);
    var peakDb = percentile(spoken, 0.95);
    var openDb = Math.max(floorDb + rules.openOverFloorDb, peakDb - rules.openUnderPeakDb);
    if (openDb >= peakDb) { openDb = peakDb - 3; }

    return {
        floorDb: floorDb,
        peakDb: peakDb,
        openDb: openDb,
        closeDb: openDb - rules.hysteresisDb,
        sampleCount: spoken.length
    };
}

/** Schmitt-trigger voice activity, then de-fragmented by duration rules. */
function detectActivity(series, thresholds, rules) {
    var windowSeconds = rules.windowSeconds;
    var active = new Array(series.values.length);
    var open = false;
    for (var i = 0; i < series.values.length; i++) {
        var db = series.covered[i] ? series.values[i] : SILENCE_DB;
        if (open) {
            if (db < thresholds.closeDb) { open = false; }
        } else if (db >= thresholds.openDb) {
            open = true;
        }
        active[i] = open;
    }

    var mergeWindows = Math.round(rules.mergeGapSeconds / windowSeconds);
    var minWindows = Math.round(rules.minSpeechSeconds / windowSeconds);

    var runStart = -1;
    var gapStart = -1;
    for (var j = 0; j <= active.length; j++) {
        var isActive = j < active.length && active[j];
        if (isActive) {
            if (gapStart >= 0 && runStart >= 0 && j - gapStart <= mergeWindows) {
                for (var g = gapStart; g < j; g++) { active[g] = true; }
            }
            if (runStart < 0 || gapStart >= 0) {
                if (gapStart >= 0 && j - gapStart > mergeWindows) { runStart = j; }
                else if (runStart < 0) { runStart = j; }
            }
            gapStart = -1;
        } else if (gapStart < 0) {
            gapStart = j;
        }
    }

    var start = -1;
    for (var k = 0; k <= active.length; k++) {
        if (k < active.length && active[k]) {
            if (start < 0) { start = k; }
        } else if (start >= 0) {
            if (k - start < minWindows) {
                for (var m = start; m < k; m++) { active[m] = false; }
            }
            start = -1;
        }
    }

    return active;
}

/**
 * Label every window with whoever owns it. Levels are compared relative to
 * each mic's own speaking level so unequal gain staging does not decide the
 * edit.
 */
function labelWindows(alignedSeries, measurements, activity, rules) {
    var windowCount = alignedSeries.length ? alignedSeries[0].values.length : 0;
    var labels = new Array(windowCount);

    for (var i = 0; i < windowCount; i++) {
        var bestRole = null;
        var bestLevel = -Infinity;
        var runnerUp = -Infinity;
        var activeCount = 0;

        for (var s = 0; s < alignedSeries.length; s++) {
            if (!activity[s][i]) { continue; }
            activeCount++;
            var relative = alignedSeries[s].values[i] - measurements[s].peakDb;
            if (relative > bestLevel) {
                runnerUp = bestLevel;
                bestLevel = relative;
                bestRole = alignedSeries[s].role;
            } else if (relative > runnerUp) {
                runnerUp = relative;
            }
        }

        if (activeCount === 0) {
            labels[i] = "silence";
        } else if (activeCount === 1) {
            labels[i] = bestRole;
        } else if (bestLevel - runnerUp >= rules.bleedMarginDb) {
            labels[i] = bestRole;
        } else {
            labels[i] = "crosstalk";
        }
    }

    return labels;
}

/** Collapse per-window labels into speaking turns of meaningful length. */
function buildTurns(labels, rules) {
    var windowSeconds = rules.windowSeconds;
    var runs = [];
    var start = 0;
    for (var i = 1; i <= labels.length; i++) {
        if (i === labels.length || labels[i] !== labels[start]) {
            runs.push({ label: labels[start], startWindow: start, endWindow: i });
            start = i;
        }
    }

    var minWindows = Math.round(rules.minTurnSeconds / windowSeconds);
    var changed = true;
    while (changed && runs.length > 1) {
        changed = false;
        for (var r = 0; r < runs.length; r++) {
            var length = runs[r].endWindow - runs[r].startWindow;
            if (length >= minWindows) { continue; }
            var previous = r > 0 ? runs[r - 1] : null;
            var next = r + 1 < runs.length ? runs[r + 1] : null;
            var absorbInto;
            if (previous && next) {
                var previousLength = previous.endWindow - previous.startWindow;
                var nextLength = next.endWindow - next.startWindow;
                absorbInto = previousLength >= nextLength ? previous : next;
            } else {
                absorbInto = previous || next;
            }
            if (!absorbInto) { continue; }
            absorbInto.startWindow = Math.min(absorbInto.startWindow, runs[r].startWindow);
            absorbInto.endWindow = Math.max(absorbInto.endWindow, runs[r].endWindow);
            runs.splice(r, 1);
            changed = true;
            break;
        }
    }

    // Absorbing neighbours can leave two same-label runs touching.
    var merged = [];
    for (var m = 0; m < runs.length; m++) {
        var last = merged[merged.length - 1];
        if (last && last.label === runs[m].label) {
            last.endWindow = runs[m].endWindow;
        } else {
            merged.push(runs[m]);
        }
    }

    for (var t = 0; t < merged.length; t++) {
        merged[t].start = merged[t].startWindow * windowSeconds;
        merged[t].end = merged[t].endWindow * windowSeconds;
    }
    return merged;
}

/**
 * Deterministic 0..1 noise. Varying the hold length keeps long stretches from
 * cutting on an audible beat, but it has to be repeatable: re-running after a
 * rule change should only show differences caused by that change.
 */
function jitter(seed) {
    var x = Math.sin(seed * 12.9898) * 43758.5453;
    return x - Math.floor(x);
}

/** How long to hold the current shot before rotating to the next one. */
function holdSeconds(rules, cursor) {
    var variance = Number(rules.rotateVarianceSeconds) || 0;
    var hold = Number(rules.rotateSeconds);
    if (variance > 0) {
        hold += (jitter(Math.round(cursor * 100)) * 2 - 1) * variance;
    }
    return Math.max(rules.minShotSeconds, hold);
}

/** Which shots may represent a given speaking turn, best choice first. */
function candidatesForTurn(label, availableShots, rules) {
    var rotation;
    if (label === "guest") {
        rotation = rules.guestRotation;
    } else if (label === "crosstalk" || label === "silence") {
        rotation = rules.crosstalkRotation;
    } else {
        rotation = rules.hostRotation;
    }

    var candidates = [];
    for (var i = 0; i < rotation.length; i++) {
        var slot = rotation[i];
        var shotId = slot === "hostCam" ? (label + "Cam") : slot;
        if (availableShots[shotId] && candidates.indexOf(shotId) === -1) {
            candidates.push(shotId);
        }
    }
    // Always leave something placeable rather than dropping the segment.
    if (!candidates.length) {
        if (availableShots.wide) { candidates.push("wide"); }
        else if (availableShots.combo) { candidates.push("combo"); }
    }
    return candidates;
}

function selectShots(turns, availableShots, rules, sequenceEndSeconds) {
    var segments = [];
    var currentShot = null;

    for (var t = 0; t < turns.length; t++) {
        var turn = turns[t];
        if (turn.label === "silence" && rules.silenceBehaviour === "hold" && segments.length) {
            // Extend whatever is on screen through the pause.
            segments[segments.length - 1].end = turn.end;
            continue;
        }

        var candidates = candidatesForTurn(turn.label, availableShots, rules);
        if (!candidates.length) { continue; }

        var turnStart = Math.max(0, turn.start - rules.preRollSeconds);
        if (segments.length && turnStart <= segments[segments.length - 1].start) {
            turnStart = segments[segments.length - 1].start;
        }
        var turnEnd = turn.end;
        var cursor = turnStart;
        var rotationIndex = 0;

        while (cursor < turnEnd - 1e-6) {
            var shot = candidates[rotationIndex % candidates.length];
            if (shot === currentShot && candidates.length > 1) {
                rotationIndex++;
                shot = candidates[rotationIndex % candidates.length];
            }
            var end = Math.min(turnEnd, cursor + holdSeconds(rules, cursor));
            // A turn that only just exceeds one hold would otherwise leave a
            // sliver behind. Split what is left in half instead, so the shot
            // still rotates rather than sitting still for the whole turn.
            if (turnEnd - end < rules.minShotSeconds && end < turnEnd) {
                var half = cursor + (turnEnd - cursor) / 2;
                end = (turnEnd - half >= rules.minShotSeconds) ? half : turnEnd;
            }

            if (end - cursor < rules.minShotSeconds && segments.length) {
                segments[segments.length - 1].end = end;
            } else if (shot === currentShot && segments.length) {
                segments[segments.length - 1].end = end;
            } else {
                segments.push({ start: cursor, end: end, shot: shot, reason: turn.label });
                currentShot = shot;
            }
            cursor = end;
            rotationIndex++;
        }
    }

    if (segments.length) {
        segments[0].start = 0;
        segments[segments.length - 1].end = sequenceEndSeconds;
    }
    return segments;
}

function snapToFrames(segments, frameRate, sequenceEndSeconds) {
    if (!frameRate || !isFinite(frameRate) || frameRate <= 0) { return segments; }
    var snapped = [];
    for (var i = 0; i < segments.length; i++) {
        var segment = segments[i];
        var start = Math.round(segment.start * frameRate) / frameRate;
        var end = Math.round(segment.end * frameRate) / frameRate;
        if (snapped.length) { start = snapped[snapped.length - 1].end; }
        if (end - start < 1 / frameRate) { continue; }
        snapped.push({ start: start, end: end, shot: segment.shot, reason: segment.reason });
    }
    if (snapped.length && sequenceEndSeconds > 0) {
        // Rounding the last cut down would leave the timeline a frame short.
        snapped[snapped.length - 1].end =
            Math.ceil(sequenceEndSeconds * frameRate) / frameRate;
    }
    return snapped;
}

function buildPlan(job, envelopes, overrides) {
    var rules = mergeRules(overrides);
    var aligned = alignToTimeline(job.speakers, envelopes, rules.windowSeconds,
        job.sequenceEndSeconds);

    var measurements = [];
    var activity = [];
    for (var s = 0; s < aligned.length; s++) {
        var thresholds = measureSpeaker(aligned[s], rules);
        measurements.push(thresholds);
        activity.push(detectActivity(aligned[s], thresholds, rules));
    }

    var labels = labelWindows(aligned, measurements, activity, rules);
    var turns = buildTurns(labels, rules);

    var availableShots = {};
    for (var i = 0; i < job.shots.length; i++) {
        availableShots[job.shots[i].id] = job.shots[i];
    }

    var segments = snapToFrames(
        selectShots(turns, availableShots, rules, job.sequenceEndSeconds),
        job.frameRate,
        job.sequenceEndSeconds
    );

    return {
        rules: rules,
        measurements: measurements,
        speakers: aligned.map(function (series, index) {
            var spoken = 0;
            for (var w = 0; w < activity[index].length; w++) {
                if (activity[index][w]) { spoken++; }
            }
            return {
                role: series.role,
                label: series.label,
                speakingSeconds: spoken * rules.windowSeconds,
                floorDb: measurements[index].floorDb,
                peakDb: measurements[index].peakDb,
                openDb: measurements[index].openDb
            };
        }),
        turnCount: turns.length,
        segments: segments
    };
}

module.exports = {
    SILENCE_DB: SILENCE_DB,
    defaultRules: defaultRules,
    mergeRules: mergeRules,
    alignToTimeline: alignToTimeline,
    measureSpeaker: measureSpeaker,
    detectActivity: detectActivity,
    labelWindows: labelWindows,
    buildTurns: buildTurns,
    holdSeconds: holdSeconds,
    candidatesForTurn: candidatesForTurn,
    selectShots: selectShots,
    snapToFrames: snapToFrames,
    buildPlan: buildPlan
};
