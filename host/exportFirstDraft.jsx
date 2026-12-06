/**
 * Unscripted-Podcast — independent draft MP4 and native OMF exports.
 *
 * OMF stays on Premiere's native File > Export > OMF path because it
 * preserves the timeline's mono/stereo channelization. Draft MP4 uses AME.
 * The jobs have separate state so either can run without the other.
 */

var UP_FIRST_DRAFT_OMF_EXPORT = null;
var UP_FIRST_DRAFT_MP4_EXPORT = null;

function up_firstDraftResult(ok, message, logArr, details) {
    var logStr = logArr && logArr.length ? logArr.join("\n") : "";
    var json = '{"ok":' + (ok ? "true" : "false") +
        ',"message":"' + up_escapeJSON(message) + '"' +
        ',"log":"' + up_escapeJSON(logStr) + '"';
    if (details) {
        json += ',"omfTitle":"' + up_escapeJSON(details.omfTitle || "") + '"' +
            ',"omfFolder":"' + up_escapeJSON(details.omfFolder || "") + '"' +
            ',"omfFileName":"' + up_escapeJSON(details.omfFileName || "") + '"' +
            ',"omfPath":"' + up_escapeJSON(details.omfPath || "") + '"' +
            ',"mp4Path":"' + up_escapeJSON(details.mp4Path || "") + '"';
    }
    return json + "}";
}

function up_firstDraftEnsureFolder(pathStr) {
    var folder = new Folder(pathStr);
    return folder.exists ? folder : (folder.create() ? folder : null);
}

function up_firstDraftSanitizeName(name) {
    return String(name || "").replace(/[\/\\:\*\?"<>\|]/g, "_");
}

function up_firstDraftEpisodeNumber() {
    var number = "";
    if (typeof up_currentEpisodeNumber === "function") {
        number = up_currentEpisodeNumber() || "";
    }
    if (!number) {
        var match = String(app.project.path || "").match(/PODCAST(\d{3})/i);
        number = match ? match[1] : "";
    }
    return number;
}

function up_firstDraftActiveSequence(logArr, actionLabel) {
    if (!app.project || !app.project.activeSequence || !app.project.path) {
        return null;
    }
    var sequence = app.project.activeSequence;
    logArr.push("Active timeline: " + sequence.name);
    try {
        var saveResult = app.project.save();
        if (saveResult === 0 || saveResult === "0" || saveResult === true ||
                saveResult === undefined || saveResult === null) {
            logArr.push("Saved active project before " + actionLabel + ".");
        } else {
            logArr.push("WARNING: Premiere returned project save status " +
                String(saveResult) + "; continuing with the active timeline.");
        }
    } catch (saveError) {
        logArr.push("WARNING: Project save raised " + saveError.toString() +
            "; continuing with the active timeline.");
    }
    return sequence;
}

function up_prepareFirstDraftOMFExport() {
    var __log = [];
    try {
        UP_FIRST_DRAFT_OMF_EXPORT = null;
        if (!app.project) {
            return up_firstDraftResult(false, "No open Premiere project.", __log);
        }
        if (!app.project.activeSequence) {
            return up_firstDraftResult(false,
                "No active sequence. Open a timeline before exporting.", __log);
        }
        if (!app.project.path) {
            return up_firstDraftResult(false,
                "Save the Premiere project before exporting.", __log);
        }

        var sequence = up_firstDraftActiveSequence(__log, "OMF export");
        var projectFile = new File(app.project.path);
        if (!projectFile.parent || !projectFile.parent.parent) {
            return up_firstDraftResult(false,
                "Could not determine the episode root above 00_Projects.", __log);
        }
        var episodeNumber = up_firstDraftEpisodeNumber();
        if (!episodeNumber) {
            return up_firstDraftResult(false,
                "Could not find PODCAST followed by a three-digit episode number " +
                    "in the project filename.", __log);
        }

        var exportsFolder = up_firstDraftEnsureFolder(
            projectFile.parent.parent.fsName + "/02_Exports");
        var omfFolder = exportsFolder ? up_firstDraftEnsureFolder(
            exportsFolder.fsName + "/Podcast" + episodeNumber + "_Audio") : null;
        if (!omfFolder) {
            return up_firstDraftResult(false,
                "Could not create Podcast" + episodeNumber + "_Audio.", __log);
        }

        var safeName = up_firstDraftSanitizeName(sequence.name);
        var omfBaseName = safeName + " audio";
        var omfFileName = omfBaseName + ".omf";
        var copyNumber = 2;
        while (new File(omfFolder.fsName + "/" + omfFileName).exists) {
            omfFileName = omfBaseName + " " + copyNumber + ".omf";
            copyNumber++;
        }
        omfBaseName = omfFileName.replace(/\.omf$/i, "");
        UP_FIRST_DRAFT_OMF_EXPORT = {
            sequenceName: sequence.name,
            omfTitle: sequence.name,
            omfFolder: omfFolder.fsName,
            omfFileName: omfFileName,
            omfPath: omfFolder.fsName + "/" + omfFileName,
            omfLogPath: omfFolder.fsName + "/" + omfBaseName + "Log.txt"
        };

        __log.push("Native OMF: " + UP_FIRST_DRAFT_OMF_EXPORT.omfPath);
        __log.push("OMF settings: 48 kHz, 16-bit, Separate Audio, AIFF, " +
            "Copy Complete Audio Files, Include Pan.");
        return up_firstDraftResult(true,
            "Ready for Premiere's native OMF export.", __log,
            UP_FIRST_DRAFT_OMF_EXPORT);
    } catch (e) {
        var where = e.line ? (" (line " + e.line + ")") : "";
        return up_firstDraftResult(false,
            "OMF preparation error: " + e.toString() + where, __log);
    }
}

function up_finalizeFirstDraftOMFExport() {
    var __log = [];
    try {
        var state = UP_FIRST_DRAFT_OMF_EXPORT;
        if (!state) {
            return up_result(false,
                "OMF export state expired. Run Export OMF Audio again.", __log);
        }
        if (!new File(state.omfPath).exists) {
            return up_result(false,
                "Premiere closed the OMF dialog, but no OMF appeared at " +
                    state.omfPath + ".", __log);
        }

        // Premiere finishes the OMF container a moment before it flushes its
        // export log, so checking once here used to skip the source-media
        // check on every successful export.
        var omfLog = new File(state.omfLogPath);
        for (var waited = 0; !omfLog.exists && waited < 15000; waited += 500) {
            $.sleep(500);
            omfLog = new File(state.omfLogPath);
        }
        if (omfLog.exists && omfLog.open("r")) {
            var logText = omfLog.read();
            omfLog.close();
            if (/Insufficient Source Media/i.test(logText) ||
                    /Sample Index .* exceeds/i.test(logText)) {
                return up_result(false,
                    "Premiere's OMF log reports incomplete source media. Review " +
                        state.omfLogPath + ".", __log);
            }
            __log.push("Verified Premiere OMF log: no source-media errors.");
        } else {
            __log.push("WARNING: Premiere did not create a readable OMF log; " +
                "the OMF file itself was verified.");
        }

        __log.push("OMF export complete: " + state.omfPath);
        UP_FIRST_DRAFT_OMF_EXPORT = null;
        return up_result(true, "OMF audio export complete.", __log);
    } catch (e) {
        var where = e.line ? (" (line " + e.line + ")") : "";
        return up_result(false,
            "OMF finalization error: " + e.toString() + where, __log);
    }
}

// AME keeps presets under a per-version folder. Pinning that to one version
// means the export dies with "preset not found" on any machine running a
// different Premiere — which is the normal case for the second edit machine.
// Take the highest version that actually holds the preset.
function up_firstDraftFindPreset(fileName) {
    var base = Folder.myDocuments.fsName + "/Adobe/Adobe Media Encoder";
    var best = null, bestVer = -1;
    try {
        var root = new Folder(base);
        var dirs = root.exists && root.getFiles ? root.getFiles() : [];
        for (var i = 0; i < dirs.length; i++) {
            var ver = parseFloat(decodeURI(dirs[i].name));
            if (isNaN(ver)) { continue; }
            var candidate = new File(dirs[i].fsName + "/Presets/" + fileName);
            if (candidate.exists && ver > bestVer) { bestVer = ver; best = candidate.fsName; }
        }
    } catch (e) { best = null; }
    return best || (base + "/26.0/Presets/" + fileName);
}

// Somewhere other than the default to put the draft, named by the machine
// rather than by the project. The file holding it stays out of Dropbox on
// purpose: it points at a local drive, and the other machine has no such
// drive, so syncing it would send that machine's export somewhere that does
// not exist.
function up_firstDraftDestinationOverride() {
    var home = null;
    try { home = $.getenv("HOME"); } catch (e) { home = null; }
    if (!home) { return null; }
    var marker = new File(home + "/.unscripted-export-destination");
    if (!marker.exists) { return null; }
    var raw = "";
    try {
        marker.open("r");
        raw = marker.read();
        marker.close();
    } catch (e) { return null; }
    var wanted = String(raw).split(/[\r\n]/)[0];
    return wanted.replace(/^\s+|\s+$/g, "") || null;
}

function up_prepareFirstDraftMP4Export() {
    var __log = [];
    var MP4_PRESET = up_firstDraftFindPreset("Draft-Export.epr");

    try {
        UP_FIRST_DRAFT_MP4_EXPORT = null;
        if (!app.project) {
            return up_firstDraftResult(false, "No open Premiere project.", __log);
        }
        if (!app.project.activeSequence) {
            return up_firstDraftResult(false,
                "No active sequence. Open a timeline before exporting.", __log);
        }
        if (!app.project.path) {
            return up_firstDraftResult(false,
                "Save the Premiere project before exporting.", __log);
        }

        var sequence = up_firstDraftActiveSequence(__log, "draft MP4 export");

        // This used to be ~/Desktop/Podcast Exports, the one place certain to
        // sit on the boot volume. When that volume is nearly full Media
        // Encoder does not report running out of room: it stops writing and
        // idles, which reads as a slow export rather than a dead one. The
        // episode's own 02_Exports is the better default anyway — it puts the
        // draft beside the OMF, so it travels and is archived with the
        // episode instead of accumulating on a desktop.
        var mp4Folder = null;
        var chosen = up_firstDraftDestinationOverride();
        if (chosen) {
            mp4Folder = up_firstDraftEnsureFolder(chosen);
            if (!mp4Folder) {
                return up_firstDraftResult(false,
                    "The export destination set for this machine could not be " +
                        "used: " + chosen + "\nIs the drive connected?", __log);
            }
            __log.push("Export destination for this machine: " + chosen);
        } else {
            var projectFile = new File(app.project.path);
            if (projectFile.parent && projectFile.parent.parent) {
                mp4Folder = up_firstDraftEnsureFolder(
                    projectFile.parent.parent.fsName + "/02_Exports");
            }
            if (!mp4Folder) {
                mp4Folder = up_firstDraftEnsureFolder(
                    Folder.desktop.fsName + "/Podcast Exports");
            }
        }
        if (!mp4Folder) {
            return up_firstDraftResult(false,
                "Could not create a folder to export the MP4 into.", __log);
        }
        if (!new File(MP4_PRESET).exists) {
            return up_firstDraftResult(false,
                "MP4 preset not found: " + MP4_PRESET, __log);
        }

        UP_FIRST_DRAFT_MP4_EXPORT = {
            sequence: sequence,
            sequenceName: sequence.name,
            mp4Path: mp4Folder.fsName + "/" +
                up_firstDraftSanitizeName(sequence.name) + ".mp4",
            mp4Preset: MP4_PRESET
        };

        var launchResult = app.encoder.launchEncoder();
        if (launchResult === 0 || launchResult === "0" ||
                launchResult === undefined || launchResult === null) {
            __log.push("Requested Adobe Media Encoder launch.");
        } else {
            __log.push("WARNING: Premiere returned AME launch status " +
                String(launchResult) + "; using the native launch fallback.");
        }
        __log.push("Draft MP4: " + UP_FIRST_DRAFT_MP4_EXPORT.mp4Path);
        return up_firstDraftResult(true,
            "Draft MP4 prepared; waiting for Adobe Media Encoder.", __log,
            UP_FIRST_DRAFT_MP4_EXPORT);
    } catch (e) {
        var where = e.line ? (" (line " + e.line + ")") : "";
        return up_firstDraftResult(false,
            "Draft MP4 preparation error: " + e.toString() + where, __log);
    }
}

function up_queueFirstDraftMP4() {
    var __log = [];
    try {
        var state = UP_FIRST_DRAFT_MP4_EXPORT;
        if (!state) {
            return up_result(false,
                "Draft MP4 state expired. Run Export Draft MP4 again.", __log);
        }

        var jobId = app.encoder.encodeSequence(
            state.sequence,
            state.mp4Path,
            state.mp4Preset,
            app.encoder.ENCODE_ENTIRE,
            0
        );
        if (!jobId || jobId === 0 || jobId === "0") {
            return up_result(false,
                "Adobe Media Encoder is not ready to accept the MP4 job yet.", __log);
        }

        __log.push("AME job accepted (" + String(jobId) + "): " + state.mp4Path);
        UP_FIRST_DRAFT_MP4_EXPORT = null;
        return up_result(true, "Draft MP4 queued to AME.", __log);
    } catch (e) {
        var where = e.line ? (" (line " + e.line + ")") : "";
        return up_result(false,
            "AME queue attempt failed: " + e.toString() + where, __log);
    }
}

// Compatibility aliases for a cached panel from the former combined flow.
function up_prepareFirstDraftExport() {
    return up_prepareFirstDraftOMFExport();
}

function up_finalizeFirstDraftExport() {
    return up_finalizeFirstDraftOMFExport();
}

function up_exportFirstDraft() {
    return up_prepareFirstDraftOMFExport();
}
