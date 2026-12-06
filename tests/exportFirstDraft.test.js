"use strict";

var assert = require("assert");
var fs = require("fs");
var path = require("path");
var vm = require("vm");

var existing = {};
var fileContents = {};
var calls = { encode: null, encodeResult: "ame-job-123", launch: 0, save: 0,
    slept: 0, onSleep: null };

// Three AME versions are installed and the draft preset sits in two of them,
// neither of which is the 26.0 folder the export used to be pinned to.
var AME_ROOT = "/Documents/Adobe/Adobe Media Encoder";
var AME_VERSIONS = ["25.0", "26.0", "27.0"];
var DRAFT_PRESET = AME_ROOT + "/27.0/Presets/Draft-Export.epr";
existing[AME_ROOT + "/25.0/Presets/Draft-Export.epr"] = true;
existing[DRAFT_PRESET] = true;

function MockFolder(folderPath) {
    this.fsName = String(folderPath);
    this.exists = true;
    this.parent = null;
}
MockFolder.desktop = { fsName: "/Desktop" };
MockFolder.myDocuments = { fsName: "/Documents" };
MockFolder.prototype.create = function () { this.exists = true; return true; };
MockFolder.prototype.getFiles = function () {
    if (this.fsName !== AME_ROOT) { return []; }
    var versions = [];
    for (var i = 0; i < AME_VERSIONS.length; i++) {
        versions.push({
            name: AME_VERSIONS[i],
            fsName: AME_ROOT + "/" + AME_VERSIONS[i]
        });
    }
    return versions;
};

function MockFile(filePath) {
    this.fsName = String(filePath);
    this.exists = !!existing[this.fsName] || /\.prproj$/.test(this.fsName);
    this.parent = /\.prproj$/.test(this.fsName) ?
        { fsName: "/Episode/00_Projects", parent: { fsName: "/Episode" } } : null;
}
MockFile.prototype.open = function () { return true; };
MockFile.prototype.read = function () { return fileContents[this.fsName] || ""; };
MockFile.prototype.close = function () {};

function escapeJSON(value) {
    return String(value === undefined || value === null ? "" : value)
        .replace(/\\/g, "\\\\").replace(/"/g, '\\"')
        .replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t");
}

var sequence = { name: "351 LowRes_v1" };
var context = {
    Folder: MockFolder,
    File: MockFile,
    Number: Number,
    String: String,
    $: {
        getenv: function (name) { return name === "HOME" ? "/Home" : null; },
        sleep: function (ms) { calls.slept += ms; if (calls.onSleep) { calls.onSleep(); } }
    },
    up_escapeJSON: escapeJSON,
    app: {
        project: {
            path: "/Episode/00_Projects/20260101-PODCAST351-GUEST_.prproj",
            activeSequence: sequence,
            save: function () { calls.save++; return 0; }
        },
        encoder: {
            ENCODE_ENTIRE: 0,
            launchEncoder: function () { calls.launch++; return 0; },
            encodeSequence: function () {
                calls.encode = Array.prototype.slice.call(arguments);
                return calls.encodeResult;
            }
        }
    },
    up_result: function (ok, message, log) {
        return JSON.stringify({ ok: ok, message: message, log: (log || []).join("\n") });
    }
};

vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../host/exportFirstDraft.jsx"), "utf8"), context);

// OMF stays on Premiere's native exporter and never touches AME.
var prepared = JSON.parse(context.up_prepareFirstDraftOMFExport());
assert.strictEqual(prepared.ok, true, prepared.message + "\n" + prepared.log);
assert.strictEqual(calls.save, 1, "project should be saved before export");
assert.strictEqual(calls.launch, 0, "the OMF job must not start AME");
assert.strictEqual(prepared.omfTitle, "351 LowRes_v1");
assert.strictEqual(prepared.omfFolder, "/Episode/02_Exports/Podcast351_Audio");
assert.strictEqual(prepared.omfFileName, "351 LowRes_v1 audio.omf");
assert.strictEqual(prepared.omfPath,
    "/Episode/02_Exports/Podcast351_Audio/351 LowRes_v1 audio.omf");

existing[prepared.omfPath] = true;
existing["/Episode/02_Exports/Podcast351_Audio/351 LowRes_v1 audioLog.txt"] = true;
fileContents["/Episode/02_Exports/Podcast351_Audio/351 LowRes_v1 audioLog.txt"] =
    "OMF Export Log\nErrors: None\n";
var finalized = JSON.parse(context.up_finalizeFirstDraftOMFExport());
assert.strictEqual(finalized.ok, true, finalized.message + "\n" + finalized.log);
assert.strictEqual(calls.encode, null, "the OMF job must not queue an MP4");

// Premiere flushes its export log a moment after it finishes writing the OMF
// container. Checking once meant the source-media check was skipped on every
// successful export, so the finalize step waits for the log to appear.
prepared = JSON.parse(context.up_prepareFirstDraftOMFExport());
existing[prepared.omfPath] = true;
var lateLogPath = prepared.omfPath.replace(/\.omf$/, "Log.txt");
fileContents[lateLogPath] = "OMF Export Log\nErrors: None\n";
calls.slept = 0;
var remaining = 3;
calls.onSleep = function () {
    remaining -= 1;
    if (remaining <= 0) { existing[lateLogPath] = true; }
};
var waitedForLog = JSON.parse(context.up_finalizeFirstDraftOMFExport());
calls.onSleep = null;
assert.strictEqual(waitedForLog.ok, true, waitedForLog.message + "\n" + waitedForLog.log);
assert(calls.slept > 0, "finalize should wait for a log that is not there yet");

// A log that never appears must not hang the panel forever.
prepared = JSON.parse(context.up_prepareFirstDraftOMFExport());
existing[prepared.omfPath] = true;
calls.slept = 0;
var neverLogged = JSON.parse(context.up_finalizeFirstDraftOMFExport());
assert.strictEqual(neverLogged.ok, true,
    "a missing log is not itself a failure: " + neverLogged.message);
assert(calls.slept <= 15000, "the wait for the log has to be bounded");
assert(calls.slept >= 15000, "the wait should actually run out before giving up");

// An OMF whose log reports truncated source media is rejected.
prepared = JSON.parse(context.up_prepareFirstDraftOMFExport());
existing[prepared.omfPath] = true;
var rejectedLogPath = prepared.omfPath.replace(/\.omf$/, "Log.txt");
existing[rejectedLogPath] = true;
fileContents[rejectedLogPath] =
    "Error: Insufficient Source Media\nSample Index 10 exceeds 9\n";
var rejected = JSON.parse(context.up_finalizeFirstDraftOMFExport());
assert.strictEqual(rejected.ok, false);
assert.strictEqual(calls.encode, null, "bad OMF must not queue the MP4");

// The draft MP4 is a separate job: prepare launches AME, queue hands off.
// It lands in the episode's own 02_Exports, beside the OMF, rather than on
// the desktop: the draft is part of the episode and has to travel with it.
var mp4Prepared = JSON.parse(context.up_prepareFirstDraftMP4Export());
assert.strictEqual(mp4Prepared.ok, true, mp4Prepared.message + "\n" + mp4Prepared.log);
assert.strictEqual(calls.launch, 1, "preparing the MP4 should request an AME launch");
assert.strictEqual(calls.encode, null, "queue must wait for AME initialization");
assert.strictEqual(mp4Prepared.mp4Path, "/Episode/02_Exports/351 LowRes_v1.mp4");

var queued = JSON.parse(context.up_queueFirstDraftMP4());
assert.strictEqual(queued.ok, true, queued.message + "\n" + queued.log);
assert(calls.encode, "MP4 should queue once AME is running");
assert.strictEqual(calls.encode[0], sequence);
assert.strictEqual(calls.encode[1], "/Episode/02_Exports/351 LowRes_v1.mp4");
assert.strictEqual(calls.encode[2], DRAFT_PRESET);

// A machine whose boot volume is too full for the draft names somewhere else.
// Media Encoder does not fail when it runs out of room — it stops writing and
// idles — so the escape hatch matters more than the error message would.
var OVERRIDE = "/Home/.unscripted-export-destination";
existing[OVERRIDE] = true;
fileContents[OVERRIDE] = "/Volumes/Drive/02_Exports\n";
calls.encode = null;
var redirected = JSON.parse(context.up_prepareFirstDraftMP4Export());
assert.strictEqual(redirected.ok, true, redirected.message + "\n" + redirected.log);
assert.strictEqual(redirected.mp4Path, "/Volumes/Drive/02_Exports/351 LowRes_v1.mp4");

// Trailing whitespace and a second line are tolerated; a blank file is not an
// instruction to export nowhere, it just means no override.
fileContents[OVERRIDE] = "   \n";
var blankOverride = JSON.parse(context.up_prepareFirstDraftMP4Export());
assert.strictEqual(blankOverride.mp4Path, "/Episode/02_Exports/351 LowRes_v1.mp4");
delete existing[OVERRIDE];
calls.encode = null;

// AME can refuse the job while it is still starting up; the prepared state
// has to survive so the panel can retry instead of re-exporting.
calls.encode = null;
calls.encodeResult = 0;
JSON.parse(context.up_prepareFirstDraftMP4Export());
var notReady = JSON.parse(context.up_queueFirstDraftMP4());
assert.strictEqual(notReady.ok, false);
assert(/not ready/.test(notReady.message));
calls.encodeResult = "ame-job-after-retry";
queued = JSON.parse(context.up_queueFirstDraftMP4());
assert.strictEqual(queued.ok, true, "prepared state should survive a failed queue attempt");

// A machine with no draft preset in any AME version fails before queueing.
delete existing[AME_ROOT + "/25.0/Presets/Draft-Export.epr"];
delete existing[DRAFT_PRESET];
var noPreset = JSON.parse(context.up_prepareFirstDraftMP4Export());
assert.strictEqual(noPreset.ok, false);
assert(/preset not found/i.test(noPreset.message), noPreset.message);
existing[DRAFT_PRESET] = true;

context.app.project.save = function () { calls.save++; return 1; };
prepared = JSON.parse(context.up_prepareFirstDraftOMFExport());
assert.strictEqual(prepared.ok, true);
assert(/WARNING: Premiere returned project save status 1/.test(prepared.log));

// A cached panel build still calls the former combined entry points.
assert.strictEqual(
    JSON.parse(context.up_prepareFirstDraftExport()).omfFolder,
    "/Episode/02_Exports/Podcast351_Audio"
);
assert.strictEqual(JSON.parse(context.up_exportFirstDraft()).ok, true);

console.log("First draft native OMF + MP4 queue tests passed.");
