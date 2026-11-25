/**
 * Unscripted-Podcast — Auto Cut.
 *
 * Camera switching for the finished TALK layout. The panel drives three
 * stages:
 *
 *   1. up_autoCutInspect()      Identify the mics and shots in the active
 *                               sequence and write a job file for the Node
 *                               analyzer.
 *   2. (panel runs scripts/autocut/analyze.js, which writes a plan file.)
 *   3. up_autoCutBegin() plus repeated up_autoCutApplyChunk() calls build the
 *      cut on a dedicated assembly track.
 *
 * Nothing below the assembly track is modified, so the original stacked
 * layout stays intact and the whole cut can be thrown away with
 * up_autoCutClear().
 */

var UP_AUTOCUT = {
    ticksPerSecond: 254016000000,
    assemblyTrackLabel: "AUTOCUT",
    jobFileName: "up-autocut-job.json",
    planFileName: "up-autocut-plan.json",
    // Source channels the Unscripted-WAV3 preset exposes, in A1/A2/A3 order.
    wavHostChannels: [5, 6, 7],
    // Which camera belongs to which recorder channel: host 1 is on CAM2, and
    // so on. Override in config/autocut.json if an episode is wired
    // differently.
    hostCameraOrder: [2, 3, 4],
    // Tolerance when deciding whether a shot covers a segment.
    edgeToleranceSeconds: 0.5
};

var UP_AUTOCUT_STATE = null;

// ---------------------------------------------------------------------------
// Stage 1 — inspect
// ---------------------------------------------------------------------------

function up_autoCutInspect() {
    var __log = [];

    var sequence = null;
    try { sequence = app.project.activeSequence; } catch (e) {}
    if (!sequence) {
        return up_result(false, "Open the TALK timeline before running Auto Cut.", __log);
    }

    var frameRate = up_ac_frameRate(sequence);
    var sequenceEnd = up_ac_sequenceEndSeconds(sequence);
    if (!(sequenceEnd > 0)) {
        return up_result(false, "The active sequence appears to be empty.", __log);
    }
    __log.push("Sequence: " + sequence.name + " (" + frameRate.toFixed(3) + " fps, " +
        up_ac_formatDuration(sequenceEnd) + ").");

    var overrides = up_ac_readConfig();
    var hostChannels = overrides.wavHostChannels || UP_AUTOCUT.wavHostChannels;
    var cameraOrder = overrides.hostCameraOrder || UP_AUTOCUT.hostCameraOrder;

    var speakers = up_ac_findSpeakers(sequence, hostChannels, __log);
    if (!speakers.length) {
        return up_result(false,
            "No recorder or Zencastr audio was found. Run Finish TALK Layout first.",
            __log);
    }

    var shots = up_ac_findShots(sequence, cameraOrder, __log);
    if (!shots.length) {
        return up_result(false,
            "No cameras were found on the video tracks of " + sequence.name + ".",
            __log);
    }

    var jobPath = up_ac_tempPath(UP_AUTOCUT.jobFileName);
    var planPath = up_ac_tempPath(UP_AUTOCUT.planFileName);
    var jobJSON = up_ac_buildJobJSON(sequence, frameRate, sequenceEnd, speakers, shots);
    if (!up_ac_writeTextFile(jobPath, jobJSON)) {
        return up_result(false, "Could not write the Auto Cut job file to " + jobPath,
            __log);
    }

    UP_AUTOCUT_STATE = {
        sequenceID: sequence.sequenceID,
        shots: shots,
        planPath: planPath,
        assemblyTrackIndex: -1,
        segments: null
    };

    return '{"ok":true' +
        ',"message":"' + up_escapeJSON("Auto Cut found " + speakers.length +
            " microphone(s) and " + shots.length + " shot(s).") + '"' +
        ',"jobPath":"' + up_escapeJSON(jobPath) + '"' +
        ',"planPath":"' + up_escapeJSON(planPath) + '"' +
        ',"sequenceName":"' + up_escapeJSON(sequence.name) + '"' +
        ',"log":"' + up_escapeJSON(__log.join("\n")) + '"}';
}

/**
 * A1-A3 carry the recorder's host channels and A4 carries the Zencastr guest.
 * Each role can be split across recorder parts, so every clip is reported
 * with its own timeline placement and source offset.
 */
function up_ac_findSpeakers(sequence, hostChannels, log) {
    var speakers = [];

    for (var h = 0; h < hostChannels.length; h++) {
        if (h >= sequence.audioTracks.numTracks) { break; }
        var track = sequence.audioTracks[h];
        var clips = up_ac_describeAudioClips(track, hostChannels[h], ["wav"]);
        if (!clips.length) {
            log.push("A" + (h + 1) + ": no recorder audio; host " + (h + 1) +
                " will be ignored.");
            continue;
        }
        speakers.push({
            role: "host" + (h + 1),
            label: "Host " + (h + 1) + " (A" + (h + 1) + ", source ch " +
                hostChannels[h] + ")",
            clips: clips
        });
        log.push("A" + (h + 1) + ": host " + (h + 1) + " \u2014 " + clips.length +
            " clip(s), source channel " + hostChannels[h] + ".");
    }

    var guestTrackIndex = up_ac_findGuestAudioTrack(sequence);
    if (guestTrackIndex >= 0) {
        var guestClips = up_ac_describeAudioClips(
            sequence.audioTracks[guestTrackIndex], 1, null);
        if (guestClips.length) {
            speakers.push({ role: "guest", label: "Guest (A" + (guestTrackIndex + 1) + ")",
                clips: guestClips });
            log.push("A" + (guestTrackIndex + 1) + ": guest \u2014 " +
                guestClips.length + " clip(s).");
        }
    } else {
        log.push("No Zencastr guest audio was found; the guest shot will not be used.");
    }

    return speakers;
}

function up_ac_describeAudioClips(track, channel, allowedExtensions) {
    var clips = [];
    for (var c = 0; c < track.clips.numItems; c++) {
        var clip = track.clips[c];
        var mediaPath = up_mc_trackItemMediaPath(clip);
        if (!mediaPath) { continue; }
        if (allowedExtensions) {
            var extension = up_fileExtension(mediaPath);
            var allowed = false;
            for (var e = 0; e < allowedExtensions.length; e++) {
                if (extension === allowedExtensions[e]) { allowed = true; break; }
            }
            if (!allowed) { continue; }
        }
        var start = Number(clip.start.seconds);
        var end = Number(clip.end.seconds);
        var sourceIn = up_mc_trackItemSourceSeconds(clip, "inPoint");
        if (isNaN(start) || isNaN(end) || end <= start) { continue; }
        clips.push({
            mediaPath: mediaPath,
            channel: channel,
            timelineStart: start,
            sourceIn: isNaN(sourceIn) ? 0 : sourceIn,
            duration: end - start
        });
    }
    return clips;
}

function up_ac_findGuestAudioTrack(sequence) {
    for (var t = 0; t < sequence.audioTracks.numTracks; t++) {
        var track = sequence.audioTracks[t];
        for (var c = 0; c < track.clips.numItems; c++) {
            var item = track.clips[c].projectItem;
            var normalized = up_mc_normalizedBase(item ? item.name : "");
            if (normalized.indexOf("ZENCASTR") !== -1) { return t; }
        }
    }
    return -1;
}

/**
 * Classify the video tracks of the finished TALK layout:
 *   wide      CAM1, everyone in frame
 *   guest     the Zencastr feed on its own
 *   combo     the nested hosts-and-guest sequence
 *   hostNCam  the individual host cameras
 */
function up_ac_findShots(sequence, cameraOrder, log) {
    var shots = [];
    var claimed = {};

    for (var t = 0; t < sequence.videoTracks.numTracks; t++) {
        var clip = up_ac_firstClip(sequence.videoTracks[t]);
        if (!clip) { continue; }
        var item = clip.projectItem;
        if (!item) { continue; }

        var normalized = up_mc_normalizedBase(item.name);
        var id = null;

        if (up_ac_isSequenceItem(item)) {
            id = "combo";
        } else if (normalized.indexOf("ZENCASTR") !== -1) {
            id = "guest";
        } else {
            var cameraNumber = up_mc_cameraNumber(normalized);
            if (cameraNumber === 1) {
                id = "wide";
            } else if (cameraNumber !== null) {
                for (var h = 0; h < cameraOrder.length; h++) {
                    if (cameraOrder[h] === cameraNumber) {
                        id = "host" + (h + 1) + "Cam";
                        break;
                    }
                }
            }
        }

        if (!id || claimed[id]) { continue; }
        claimed[id] = true;

        shots.push({
            id: id,
            name: item.name,
            trackIndex: t,
            timelineStart: Number(clip.start.seconds),
            sourceIn: up_ac_safeNumber(up_mc_trackItemSourceSeconds(clip, "inPoint"), 0),
            duration: Number(clip.end.seconds) - Number(clip.start.seconds)
        });
        log.push("V" + (t + 1) + ": " + id + " \u2014 " + item.name + ".");
    }

    return shots;
}

function up_ac_firstClip(track) {
    for (var c = 0; c < track.clips.numItems; c++) {
        if (track.clips[c]) { return track.clips[c]; }
    }
    return null;
}

function up_ac_isSequenceItem(item) {
    try {
        if (typeof item.isSequence === "function") { return item.isSequence(); }
    } catch (e) {}
    return false;
}

// ---------------------------------------------------------------------------
// Stage 3 — apply
// ---------------------------------------------------------------------------

function up_autoCutBegin() {
    var __log = [];

    var sequence = null;
    try { sequence = app.project.activeSequence; } catch (e) {}
    if (!sequence) {
        return up_result(false, "Open the TALK timeline before applying Auto Cut.", __log);
    }

    var planPath = UP_AUTOCUT_STATE && UP_AUTOCUT_STATE.planPath ?
        UP_AUTOCUT_STATE.planPath : up_ac_tempPath(UP_AUTOCUT.planFileName);
    var planText = up_ac_readTextFile(planPath);
    if (!planText) {
        return up_result(false, "No cut plan was found. Run the analysis first.", __log);
    }

    var plan = null;
    try {
        plan = eval("(" + planText + ")");
    } catch (parseError) {
        return up_result(false, "The cut plan could not be read: " + parseError.toString(),
            __log);
    }
    if (!plan || !plan.segments || !plan.segments.length) {
        return up_result(false, "The cut plan contains no segments.", __log);
    }

    // Re-resolve the shots against the live timeline so the plan still applies
    // if tracks were touched between analysis and apply.
    var overrides = up_ac_readConfig();
    var cameraOrder = overrides.hostCameraOrder || UP_AUTOCUT.hostCameraOrder;
    var shots = up_ac_findShots(sequence, cameraOrder, []);
    var shotsById = {};
    for (var s = 0; s < shots.length; s++) { shotsById[shots[s].id] = shots[s]; }

    var missing = [];
    for (var p = 0; p < plan.segments.length; p++) {
        var id = plan.segments[p].shot;
        if (!shotsById[id] && missing.join(",").indexOf(id) === -1) { missing.push(id); }
    }
    if (missing.length) {
        return up_result(false,
            "These shots are no longer on the timeline: " + missing.join(", ") +
                ". Re-run the analysis.",
            __log);
    }

    var assemblyTrackIndex = up_ac_prepareAssemblyTrack(sequence, shots, __log);
    if (assemblyTrackIndex < 0) {
        return up_result(false, "Could not prepare an assembly video track.", __log);
    }

    UP_AUTOCUT_STATE = {
        sequenceID: sequence.sequenceID,
        shots: shotsById,
        planPath: planPath,
        assemblyTrackIndex: assemblyTrackIndex,
        segments: plan.segments
    };

    __log.push("Building " + plan.segments.length + " shot(s) on V" +
        (assemblyTrackIndex + 1) + ".");

    return '{"ok":true' +
        ',"message":"' + up_escapeJSON("Ready to build " + plan.segments.length +
            " shot(s).") + '"' +
        ',"count":' + plan.segments.length +
        ',"trackIndex":' + assemblyTrackIndex +
        ',"log":"' + up_escapeJSON(__log.join("\n")) + '"}';
}

/**
 * The assembly track sits above every shot track. An existing empty top track
 * is reused so repeated runs do not pile up tracks.
 */
function up_ac_prepareAssemblyTrack(sequence, shots, log) {
    var highestShotTrack = -1;
    for (var s = 0; s < shots.length; s++) {
        if (shots[s].trackIndex > highestShotTrack) { highestShotTrack = shots[s].trackIndex; }
    }

    var topIndex = sequence.videoTracks.numTracks - 1;
    if (topIndex > highestShotTrack) {
        up_ac_clearTrack(sequence.videoTracks[topIndex]);
        log.push("Reusing V" + (topIndex + 1) + " as the Auto Cut track.");
        return topIndex;
    }

    try {
        sequence.videoTracks.addTrack();
    } catch (addError) {
        log.push("Premiere refused to add a video track: " + addError.toString());
        return -1;
    }
    var created = sequence.videoTracks.numTracks - 1;
    if (created <= highestShotTrack) { return -1; }
    log.push("Added V" + (created + 1) + " as the Auto Cut track.");
    return created;
}

function up_autoCutApplyChunk(fromIndex, count) {
    var __log = [];

    if (!UP_AUTOCUT_STATE || !UP_AUTOCUT_STATE.segments) {
        return up_result(false, "Auto Cut has no plan loaded. Run the analysis first.",
            __log);
    }

    var sequence = null;
    try { sequence = app.project.activeSequence; } catch (e) {}
    if (!sequence || sequence.sequenceID !== UP_AUTOCUT_STATE.sequenceID) {
        return up_result(false,
            "The active sequence changed. Re-run Auto Cut on the TALK timeline.", __log);
    }

    var track = sequence.videoTracks[UP_AUTOCUT_STATE.assemblyTrackIndex];
    if (!track) {
        return up_result(false, "The Auto Cut track is missing.", __log);
    }

    var segments = UP_AUTOCUT_STATE.segments;
    var start = Math.max(0, parseInt(fromIndex, 10) || 0);
    var limit = Math.min(segments.length, start + (parseInt(count, 10) || 25));
    var placed = 0;
    var skipped = 0;

    for (var i = start; i < limit; i++) {
        if (up_ac_placeSegment(sequence, track, UP_AUTOCUT_STATE.shots[segments[i].shot],
                segments[i], __log)) {
            placed++;
        } else {
            skipped++;
        }
    }

    var done = limit >= segments.length;
    return '{"ok":true' +
        ',"message":"' + up_escapeJSON("Placed " + limit + " of " + segments.length +
            " shot(s).") + '"' +
        ',"nextIndex":' + limit +
        ',"placed":' + placed +
        ',"skipped":' + skipped +
        ',"done":' + (done ? "true" : "false") +
        ',"log":"' + up_escapeJSON(__log.join("\n")) + '"}';
}

/**
 * Map a timeline range back onto the shot's source media and overwrite that
 * span onto the assembly track.
 */
function up_ac_placeSegment(sequence, track, shot, segment, log) {
    if (!shot) { return false; }

    var item = up_ac_shotProjectItem(sequence, shot);
    if (!item) {
        log.push("Skipped " + segment.shot + " at " +
            up_ac_formatDuration(segment.start) + ": the source clip is gone.");
        return false;
    }

    var offset = segment.start - shot.timelineStart;
    var sourceIn = shot.sourceIn + offset;
    var length = segment.end - segment.start;
    if (sourceIn < 0) {
        length += sourceIn;
        sourceIn = 0;
    }
    if (length <= 0) { return false; }

    try {
        item.setInPoint(sourceIn, 4);
        item.setOutPoint(sourceIn + length, 4);
    } catch (pointError) {
        log.push("Skipped " + segment.shot + " at " +
            up_ac_formatDuration(segment.start) + ": " + pointError.toString());
        return false;
    }

    try {
        track.overwriteClip(item, up_mc_secondsToTicks(segment.start));
    } catch (placeError) {
        log.push("Skipped " + segment.shot + " at " +
            up_ac_formatDuration(segment.start) + ": " + placeError.toString());
        return false;
    }
    return true;
}

/** Cached on the shot: every segment of a shot reuses one project item. */
function up_ac_shotProjectItem(sequence, shot) {
    if (shot.projectItem) { return shot.projectItem; }
    var track = sequence ? sequence.videoTracks[shot.trackIndex] : null;
    if (!track) { return null; }
    var clip = up_ac_firstClip(track);
    shot.projectItem = clip ? clip.projectItem : null;
    return shot.projectItem;
}

function up_autoCutClear() {
    var __log = [];

    var sequence = null;
    try { sequence = app.project.activeSequence; } catch (e) {}
    if (!sequence) {
        return up_result(false, "Open the TALK timeline first.", __log);
    }

    var index = UP_AUTOCUT_STATE && UP_AUTOCUT_STATE.assemblyTrackIndex >= 0 ?
        UP_AUTOCUT_STATE.assemblyTrackIndex : sequence.videoTracks.numTracks - 1;
    var track = sequence.videoTracks[index];
    if (!track) {
        return up_result(false, "The Auto Cut track is missing.", __log);
    }

    var removed = up_ac_clearTrack(track);
    __log.push("Removed " + removed + " clip(s) from V" + (index + 1) + ".");
    return up_result(true, "Cleared the Auto Cut track.", __log);
}

function up_ac_clearTrack(track) {
    var removed = 0;
    for (var c = track.clips.numItems - 1; c >= 0; c--) {
        try {
            track.clips[c].remove(0, 0);
            removed++;
        } catch (removeError) {}
    }
    return removed;
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function up_ac_frameRate(sequence) {
    try {
        var timebase = Number(sequence.timebase);
        if (timebase > 0) { return UP_AUTOCUT.ticksPerSecond / timebase; }
    } catch (e) {}
    return 23.976;
}

function up_ac_sequenceEndSeconds(sequence) {
    try {
        var ticks = Number(sequence.end);
        if (ticks > 0) { return ticks / UP_AUTOCUT.ticksPerSecond; }
    } catch (e) {}

    var longest = 0;
    for (var t = 0; t < sequence.videoTracks.numTracks; t++) {
        var track = sequence.videoTracks[t];
        for (var c = 0; c < track.clips.numItems; c++) {
            var end = Number(track.clips[c].end.seconds);
            if (end > longest) { longest = end; }
        }
    }
    return longest;
}

function up_ac_safeNumber(value, fallback) {
    var number = Number(value);
    return isNaN(number) ? fallback : number;
}

function up_ac_formatDuration(seconds) {
    var total = Math.max(0, Math.round(Number(seconds) || 0));
    var minutes = Math.floor(total / 60);
    var remainder = total % 60;
    return minutes + "m" + (remainder < 10 ? "0" : "") + remainder + "s";
}

function up_ac_tempPath(fileName) {
    return Folder.temp.fsName.replace(/\\/g, "/") + "/" + fileName;
}

function up_ac_extensionRoot() {
    // host/autoCut.jsx -> the extension root is two levels up.
    var here = new File($.fileName);
    return here.parent.parent.fsName.replace(/\\/g, "/");
}

function up_ac_readConfig() {
    var text = up_ac_readTextFile(up_ac_extensionRoot() + "/config/autocut.json");
    if (!text) { return {}; }
    try {
        var parsed = eval("(" + text + ")");
        return parsed && typeof parsed === "object" ? parsed : {};
    } catch (e) {
        return {};
    }
}

function up_ac_readTextFile(filePath) {
    var file = new File(filePath);
    if (!file.exists) { return ""; }
    var text = "";
    try {
        file.encoding = "UTF-8";
        file.open("r");
        text = file.read();
    } catch (e) {
        text = "";
    }
    try { file.close(); } catch (e) {}
    return text;
}

function up_ac_writeTextFile(filePath, contents) {
    var file = new File(filePath);
    try {
        file.encoding = "UTF-8";
        if (!file.open("w")) { return false; }
        file.write(contents);
        file.close();
        return true;
    } catch (e) {
        try { file.close(); } catch (closeError) {}
        return false;
    }
}

function up_ac_buildJobJSON(sequence, frameRate, sequenceEnd, speakers, shots) {
    var parts = [];
    parts.push('{"sequenceName":"' + up_escapeJSON(sequence.name) + '"');
    parts.push(',"frameRate":' + frameRate);
    parts.push(',"sequenceEndSeconds":' + sequenceEnd);

    parts.push(',"speakers":[');
    for (var s = 0; s < speakers.length; s++) {
        if (s > 0) { parts.push(","); }
        parts.push('{"role":"' + up_escapeJSON(speakers[s].role) + '"');
        parts.push(',"label":"' + up_escapeJSON(speakers[s].label) + '"');
        parts.push(',"clips":[');
        for (var c = 0; c < speakers[s].clips.length; c++) {
            var clip = speakers[s].clips[c];
            if (c > 0) { parts.push(","); }
            parts.push('{"mediaPath":"' + up_escapeJSON(clip.mediaPath) + '"');
            parts.push(',"channel":' + clip.channel);
            parts.push(',"timelineStart":' + clip.timelineStart);
            parts.push(',"sourceIn":' + clip.sourceIn);
            parts.push(',"duration":' + clip.duration + "}");
        }
        parts.push("]}");
    }
    parts.push("]");

    parts.push(',"shots":[');
    for (var h = 0; h < shots.length; h++) {
        if (h > 0) { parts.push(","); }
        parts.push('{"id":"' + up_escapeJSON(shots[h].id) + '"');
        parts.push(',"name":"' + up_escapeJSON(shots[h].name) + '"');
        parts.push(',"trackIndex":' + shots[h].trackIndex);
        parts.push(',"timelineStart":' + shots[h].timelineStart);
        parts.push(',"sourceIn":' + shots[h].sourceIn);
        parts.push(',"duration":' + shots[h].duration + "}");
    }
    parts.push("]}");

    return parts.join("");
}
