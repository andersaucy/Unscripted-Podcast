/**
 * Unscripted-Podcast — "Mark Clips" task.
 *
 * Refactor of the original markClips.jsx into a callable function that
 * returns a JSON status string instead of using alert(). The editing logic
 * is preserved from the original script.
 *
 * Reads PodcastClips.txt (next to the .prproj), marks the episode LowRes sequence,
 * clones the full episode + "CLIP" template sequences into "ExportBin", and
 * inserts each clip with cross-dissolve / constant-power transitions.
 */

function up_markSequenceCount(sequences) {
    if (!sequences) { return 0; }
    if (typeof sequences.numSequences === "number") { return sequences.numSequences; }
    if (typeof sequences.numItems === "number") { return sequences.numItems; }
    if (typeof sequences.length === "number") { return sequences.length; }
    return 0;
}

function up_markCollectBinsByName(item, targetName, found) {
    if (!item) { return; }
    if (item.name === targetName && item.children) { found.push(item); }
    if (!item.children) { return; }
    for (var i = 0; i < item.children.numItems; i++) {
        up_markCollectBinsByName(item.children[i], targetName, found);
    }
}

function up_markSequenceForProjectItem(project, projectItem) {
    if (!projectItem || !project || !project.sequences) { return null; }
    var count = up_markSequenceCount(project.sequences);
    for (var i = 0; i < count; i++) {
        var sequence = project.sequences[i];
        if (sequence && sequence.projectItem &&
                sequence.projectItem.nodeId === projectItem.nodeId) {
            return sequence;
        }
    }
    return null;
}

function up_markCollectSequencesInBin(project, binItem, found) {
    if (!binItem || !binItem.children) { return; }
    for (var i = 0; i < binItem.children.numItems; i++) {
        var child = binItem.children[i];
        if (child && child.children) {
            up_markCollectSequencesInBin(project, child, found);
        } else {
            var sequence = up_markSequenceForProjectItem(project, child);
            if (sequence) { found.push(sequence); }
        }
    }
}

function up_markOutputCollisions(project, exportBin, outputNames) {
    var existing = [];
    up_markCollectSequencesInBin(project, exportBin, existing);
    var collisions = [];
    for (var i = 0; i < existing.length; i++) {
        for (var n = 0; n < outputNames.length; n++) {
            if (existing[i].name === outputNames[n]) {
                collisions.push(existing[i].name);
                break;
            }
        }
    }
    return collisions;
}

function up_markUniqueNames(names) {
    var seen = {};
    for (var i = 0; i < names.length; i++) {
        var name = String(names[i] || "").replace(/^\s+|\s+$/g, "");
        if (!name || seen[name]) { return false; }
        seen[name] = true;
    }
    return true;
}

function up_markClips(overrideCount) {
    var __log = [];
    try {
        if (!app.project) {
            return up_result(false, "No open Premiere project.", __log);
        }

        var project = app.project;
        app.enableQE();

        // --- Locate the episode-aware LowRes source sequence ---
        var episodeNumber = up_currentEpisodeNumber();
        if (!episodeNumber) {
            return up_result(false,
                "Could not find PODCAST followed by a three-digit episode number in the project filename.",
                __log);
        }
        var lowResName = up_episodeLowResName(episodeNumber);
        var fullEpisodeSeq = up_findEpisodeLowResSequence(episodeNumber);
        if (!fullEpisodeSeq) {
            return up_result(false,
                'No sequence named "' + lowResName + '" or legacy "LowRes" found in this project.',
                __log);
        }
        __log.push('Using full-episode sequence: "' + fullEpisodeSeq.name + '".');

        // --- Read the PodcastClips.txt timestamp file ---
        var _prompt = "Select podcast clips timestamp file";
        var projectPath = app.project.path;
        var parentPath = "";
        var filePath = "";
        var content = null;

        if (!projectPath) {
            return up_result(false, "Project has not been saved yet — cannot locate PodcastClips.txt.", __log);
        }

        var projectFile = new File(projectPath);
        parentPath = projectFile.parent.fsName;
        filePath = parentPath + "/PodcastClips.txt";
        __log.push("Looking for timestamp file: " + filePath);

        var timestampFile = new File(filePath);
        if (!timestampFile.open("r")) {
            __log.push("PodcastClips.txt not found next to project — prompting for a file.");
            timestampFile = File.openDialog(_prompt, "*.txt", false);
            if (!timestampFile || !timestampFile.open("r")) {
                return up_result(false, "No timestamp file selected.", __log);
            }
        }
        content = timestampFile.read();
        timestampFile.close();

        if (!content) {
            return up_result(false, "Timestamp file was empty.", __log);
        }

        // --- Parse titles + FROM/TO times, drop markers on the episode LowRes sequence ---
        var clipTitles = [];
        var clipList = [];
        var startTime = null;
        var clipTitle = null;

        var idx = 1;
        var lines = content.split("\n");
        for (var p = 0; p < lines.length; p++) {
            var line = lines[p];

            if (line.indexOf("TITLE= ") !== -1) {
                clipTitle = line.split("TITLE= ")[1];
                clipTitles.push(clipTitle);
            } else if (line.indexOf("FROM=") !== -1) {
                var fromTime = up_extractTime(line, "FROM");
                if (fromTime) {
                    startTime = up_convertToAETime(fromTime);
                }
            } else if (line.indexOf("TO=") !== -1) {
                var toTime = up_extractTime(line, "TO");
                if (toTime && startTime !== null) {
                    var endTime = up_convertToAETime(toTime);

                    // Validate the range before building anything from it.
                    var rangeLabel = (clipTitle ? clipTitle : "CLIP " + idx);
                    if (endTime <= startTime) {
                        var kind = (endTime === startTime) ? "zero-length" : "inverted";
                        __log.push("WARNING: skipping " + kind + " range for \"" + rangeLabel +
                            "\" (FROM " + up_secondsToTimecode(startTime) +
                            " \u2192 TO " + up_secondsToTimecode(endTime) + ").");
                        startTime = null;
                        continue;
                    }

                    clipList.push(new UpClip(idx, clipTitle, startTime, endTime));
                    idx++;
                    startTime = null;
                }
            }
        }

        if (clipTitles.length === 0) {
            return up_result(false, "No TITLE= entries found in the timestamp file.", __log);
        }
        __log.push("Parsed " + clipTitles.length + " title(s), " + clipList.length + " clip range(s).");

        // --- Preserve the established optional Clip Count override ---
        var clipCount = clipList.length;
        if (overrideCount !== undefined && overrideCount !== null &&
                overrideCount !== "") {
            var parsedCount = parseInt(overrideCount, 10);
            if (!isNaN(parsedCount) && parsedCount > 0) {
                clipCount = parsedCount;
                __log.push("Clip count override from panel: " + clipCount);
            }
        }
        __log.push("Building " + clipCount + " CLIP sequence(s).");

        if (clipCount < 3 || clipCount > 6) {
            return up_result(false,
                "Mark Clips requires 3–6 valid clip ranges; found " + clipCount + ".",
                __log);
        }
        if (clipTitles.length < clipCount + 1) {
            return up_result(false,
                "Each clip range needs its own TITLE entry, plus one full-episode TITLE.",
                __log);
        }

        if (!clipTitles[0]) {
            return up_result(false,
                "The timestamp file needs a full-episode TITLE before its clip ranges.", __log);
        }

        var outputNames = [clipTitles[0]];
        for (var outputIndex = 1; outputIndex <= clipCount; outputIndex++) {
            outputNames.push(clipTitles[outputIndex] || "CLIP " + outputIndex);
        }
        if (!up_markUniqueNames(outputNames)) {
            return up_result(false,
                "Output titles must be non-empty and unique. Fix duplicate TITLE entries " +
                    "in PodcastClips.txt before running Mark Clips.", __log);
        }

        var initialSequenceCount = up_markSequenceCount(project.sequences);
        var clipTemplates = [];
        for (var templateIndex = 0; templateIndex < initialSequenceCount; templateIndex++) {
            if (project.sequences[templateIndex] &&
                    project.sequences[templateIndex].name === "CLIP") {
                clipTemplates.push(project.sequences[templateIndex]);
            }
        }
        if (clipTemplates.length !== 1) {
            return up_result(false,
                "Expected exactly one sequence named CLIP; found " +
                    clipTemplates.length + ".", __log);
        }
        var clipTemplate = clipTemplates[0];

        // Reuse one canonical ExportBin. Multiple same-name bins make final
        // export selection ambiguous, so stop before creating any new output.
        var exportBins = [];
        up_markCollectBinsByName(project.rootItem, "ExportBin", exportBins);
        if (exportBins.length > 1) {
            return up_result(false,
                "Found " + exportBins.length + " ExportBin bins from earlier runs. " +
                    "Consolidate or rename the extras, then run Mark Clips again.", __log);
        }
        var expBin = exportBins.length === 1 ? exportBins[0] : null;
        if (expBin) {
            var collisions = up_markOutputCollisions(project, expBin, outputNames);
            if (collisions.length > 0) {
                return up_result(false,
                    "Mark Clips already created output sequence(s) in ExportBin: " +
                        collisions.join(", ") + ". Rename or remove that prior output " +
                        "set before rebuilding it.", __log);
            }
            __log.push("Reusing existing ExportBin.");
        } else {
            expBin = project.rootItem.createBin("ExportBin");
            if (!expBin) {
                return up_result(false, "Could not create ExportBin.", __log);
            }
            __log.push("Created ExportBin.");
        }

        // --- Clone the full episode + CLIP template sequences into ExportBin ---
        var clonedFullSequence = null;
        var clonedClipSequences = [];
        if (fullEpisodeSeq.clone()) {
            clonedFullSequence = app.project.activeSequence;
            clonedFullSequence.name = clipTitles[0];
            clonedFullSequence.projectItem.moveBin(expBin);
            for (var a = 0; a < clonedFullSequence.audioTracks.numTracks; a++) {
                clonedFullSequence.audioTracks[a].setMute(1);
            }
        }

        // Duplicate the one verified CLIP template once per parsed range.
        for (var c = 1; c <= clipCount; c++) {
            if (clipTemplate.clone()) {
                var clonedClipSequence = app.project.activeSequence;
                var cloneName = clipTitles[c];
                if (cloneName === undefined || cloneName === null) {
                    cloneName = "CLIP " + c;
                }
                clonedClipSequence.name = cloneName;
                clonedClipSequence.projectItem.moveBin(expBin);
                clonedClipSequences.push(clonedClipSequence);
            }
        }

        if (!clonedFullSequence) {
            return up_result(false,
                'Could not clone the "' + fullEpisodeSeq.name + '" full episode sequence.',
                __log);
        }
        if (clonedClipSequences.length !== clipCount) {
            return up_result(false,
                "Expected " + clipCount + " CLIP template clone(s), but Premiere created " +
                    clonedClipSequences.length + ".", __log);
        }

        // Marker creation happens only after output preflight succeeds, so a
        // rerun that detects existing outputs does not add duplicate markers.
        for (var markerIndex = 0; markerIndex < clipList.length; markerIndex++) {
            var markerClip = clipList[markerIndex];
            fullEpisodeSeq.setInPoint(markerClip.startTime);
            var rangeMarker = fullEpisodeSeq.markers.createMarker(
                markerClip.startTime,
                markerClip.title
            );
            rangeMarker.setTypeAsSegmentation();
            rangeMarker.end = markerClip.endTime;
            fullEpisodeSeq.setOutPoint(markerClip.endTime);
            var endMarker = fullEpisodeSeq.markers.createMarker(
                markerClip.endTime,
                markerClip.title
            );
            endMarker.setColorByIndex(1);
        }

        // --- Insert each clip into its own sequence + add transitions ---
        var dur = "00;00;00;06"; // transition duration
        var trackIndexes = [2, 3]; // V3, V4

        for (var clip = 0; clip < clipList.length; clip++) {
            var currClip = clipList[clip];
            var targetSeqName = currClip.title;
            var inPoint = currClip.startTime;
            var endPoint = currClip.endTime;

            var target = null;
            for (var q = 0; q < clonedClipSequences.length; q++) {
                if (clonedClipSequences[q].name === targetSeqName) {
                    target = clonedClipSequences[q];
                    break;
                }
            }
            var source = clonedFullSequence;
            if (!target) {
                __log.push("WARNING: no prepared CLIP sequence for " + targetSeqName + ".");
                continue;
            }

            project.activeSequence = target;
            var active = project.activeSequence;
            var track = active.videoTracks[0];

            // Push the closing card back by the source clip's length.
            var pushBy = (endPoint - inPoint);
            var shift = new Time();
            shift.seconds = pushBy;
            for (var t = 0; t < trackIndexes.length; t++) {
                var tr = project.activeSequence.videoTracks[trackIndexes[t]];
                for (var m = tr.clips.numItems - 1; m >= 0; m--) {
                    tr.clips[m].move(shift);
                }
            }
            source.projectItem.setInPoint(inPoint, 4);
            source.projectItem.setOutPoint(endPoint, 4);
            track.insertClip(source.projectItem, 6.25625);

            // Transitions via the QE DOM.
            var qeSeq = qe.project.getActiveSequence();
            var qeVTrack = qeSeq.getVideoTrackAt(0);
            var qeVClip = qeVTrack.getItemAt(0);
            var qeATrack = qeSeq.getAudioTrackAt(0);
            var qeAClip = qeATrack.getItemAt(0);

            var videoTrans = qe.project.getVideoTransitionByName("Cross Dissolve");
            var audioTrans = qe.project.getAudioTransitionByName("Constant Power");

            qeVClip.addTransition(videoTrans, true, dur, "0", 0.5);
            qeVClip.addTransition(videoTrans, false, dur, "0", 0.5);
            qeAClip.addTransition(audioTrans, true, dur, "0", 0.5);
            qeAClip.addTransition(audioTrans, false, dur, "0", 0.5);

            var lastClip = qeATrack.getItemAt(qeATrack.numItems - 1);
            lastClip.addTransition(audioTrans, false, dur, "0", 0.5);

            __log.push("Built clip sequence: " + targetSeqName);
        }

        // --- Finalize the full podcast sequence for export ---
        app.project.activeSequence = clonedFullSequence;
        clonedFullSequence.setInPoint(0, 4);
        clonedFullSequence.setOutPoint(clonedFullSequence.end, 4);
        var numAudioTracks = clonedFullSequence.audioTracks.numTracks;
        if (numAudioTracks > 0) {
            clonedFullSequence.audioTracks[numAudioTracks - 1].setMute(0);
        }
        __log.push(clonedFullSequence.name + " is ready for export.");

        return up_result(true,
            "Marked clips and built " + clipList.length + " clip sequence(s) in ExportBin.",
            __log);

    } catch (e) {
        var where = e.line ? (" (line " + e.line + ")") : "";
        return up_result(false, "Mark Clips error: " + e.toString() + where, __log);
    }
}

function up_detectClipCount() {
    var __log = [];
    try {
        if (!app.project) {
            return up_countResult(false, 0, "No open Premiere project.", __log);
        }
        var projectPath = app.project.path;
        if (!projectPath) {
            return up_countResult(false, 0,
                "Project not saved yet — cannot locate PodcastClips.txt.", __log);
        }
        var projectFile = new File(projectPath);
        var filePath = projectFile.parent.fsName + "/PodcastClips.txt";
        __log.push("Looking for timestamp file: " + filePath);
        var timestampFile = new File(filePath);
        if (!timestampFile.exists || !timestampFile.open("r")) {
            return up_countResult(false, 0,
                "PodcastClips.txt not found next to project.", __log);
        }
        var content = timestampFile.read();
        timestampFile.close();
        if (!content) {
            return up_countResult(false, 0, "PodcastClips.txt is empty.", __log);
        }
        var count = up_countClipRanges(content);
        __log.push("Detected " + count + " clip(s) in PodcastClips.txt.");
        return up_countResult(true, count, "Detected " + count + " clip(s).", __log);
    } catch (e) {
        var where = e.line ? (" (line " + e.line + ")") : "";
        return up_countResult(false, 0, "Detect error: " + e.toString() + where, __log);
    }
}

function up_countClipRanges(content) {
    var lines = content.split("\n");
    var count = 0;
    var fromSeconds = null;
    for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        var fromTime = line.indexOf("FROM=") !== -1 ?
            up_extractTime(line, "FROM") : null;
        var toTime = line.indexOf("TO=") !== -1 ?
            up_extractTime(line, "TO") : null;
        if (fromTime) {
            fromSeconds = up_convertToAETime(fromTime);
        } else if (toTime && fromSeconds !== null) {
            var toSeconds = up_convertToAETime(toTime);
            if (toSeconds > fromSeconds) { count++; }
            fromSeconds = null;
        }
    }
    return count;
}

// ---- Supporting types / helpers (unchanged logic) -------------------------

function UpClip(number, title, startTime, endTime) {
    this.number = number;
    this.title = title;
    this.startTime = startTime;
    this.endTime = endTime;
}

/**
 * Pull a timecode from a "LABEL= <time>" line (LABEL is "FROM" or "TO").
 *
 * Accepts MM:SS or HH:MM:SS where each part may be single- OR double-digit
 * (e.g. 8:29, 08:29, 0:42, 1:01:47) and tolerates any spacing around the "="
 * (FROM=8:29, FROM= 8:29, FROM = 8:29). Returns the matched time string, or
 * null if the line has no valid timecode.
 */
function up_extractTime(line, label) {
    var re = new RegExp(label + "\\s*=\\s*(\\d{1,3}(?::\\d{1,2}){1,2})");
    var m = line.match(re);
    return m ? m[1] : null;
}

/**
 * Convert a MM:SS or HH:MM:SS string to seconds. Each component is parsed with
 * an explicit radix so leading zeros (e.g. "08") are never treated as octal.
 */
function up_convertToAETime(timeString) {
    if (!timeString) { return 0; }

    var parts = ("" + timeString).replace(/^\s+|\s+$/g, "").split(":");
    for (var i = 0; i < parts.length; i++) {
        var n = parseInt(parts[i], 10);
        parts[i] = isNaN(n) ? 0 : n;
    }

    var hours = 0, minutes = 0, seconds = 0;
    if (parts.length >= 3) {
        hours = parts[0]; minutes = parts[1]; seconds = parts[2];
    } else if (parts.length === 2) {
        minutes = parts[0]; seconds = parts[1];
    } else if (parts.length === 1) {
        seconds = parts[0];
    }

    return hours * 3600 + minutes * 60 + seconds;
}

/**
 * Format a seconds value back into H:MM:SS (or M:SS) for readable log warnings.
 */
function up_secondsToTimecode(totalSeconds) {
    var s = Math.floor(totalSeconds % 60);
    var m = Math.floor((totalSeconds / 60) % 60);
    var h = Math.floor(totalSeconds / 3600);
    var pad = function (n) { return (n < 10 ? "0" + n : "" + n); };
    if (h > 0) {
        return h + ":" + pad(m) + ":" + pad(s);
    }
    return m + ":" + pad(s);
}
