"use strict";

var assert = require("assert");
var fs = require("fs");
var path = require("path");
var vm = require("vm");

var existing = {};
var fileContents = {};
var calls = { encode: null, encodeResult: "ame-job-123", launch: 0, save: 0 };

function MockFolder(folderPath) {
    this.fsName = String(folderPath);
    this.exists = true;
    this.parent = null;
}
MockFolder.desktop = { fsName: "/Desktop" };
MockFolder.myDocuments = { fsName: "/Documents" };
MockFolder.prototype.create = function () { this.exists = true; return true; };

function MockFile(filePath) {
    this.fsName = String(filePath);
    this.exists = !!existing[this.fsName] || /Draft-Export\.epr$/.test(this.fsName) ||
        /\.prproj$/.test(this.fsName);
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

var prepared = JSON.parse(context.up_prepareFirstDraftExport());
assert.strictEqual(prepared.ok, true, prepared.message + "\n" + prepared.log);
assert.strictEqual(calls.save, 1, "project should be saved before export");
assert.strictEqual(calls.encode, null, "MP4 must wait until native OMF verification");
assert.strictEqual(prepared.omfTitle, "351 LowRes_v1");
assert.strictEqual(prepared.omfFolder, "/Episode/02_Exports/Podcast351_Audio");
assert.strictEqual(prepared.omfFileName, "351 LowRes_v1 audio.omf");
assert.strictEqual(prepared.omfPath,
    "/Episode/02_Exports/Podcast351_Audio/351 LowRes_v1 audio.omf");

existing[prepared.omfPath] = true;
existing["/Episode/02_Exports/Podcast351_Audio/351 LowRes_v1 audioLog.txt"] = true;
fileContents["/Episode/02_Exports/Podcast351_Audio/351 LowRes_v1 audioLog.txt"] =
    "OMF Export Log\nErrors: None\n";
var finalized = JSON.parse(context.up_finalizeFirstDraftExport());
assert.strictEqual(finalized.ok, true, finalized.message + "\n" + finalized.log);
assert.strictEqual(calls.launch, 1, "AME launch should be requested after OMF verification");
assert.strictEqual(calls.encode, null, "queue must wait for AME initialization");
var queued = JSON.parse(context.up_queueFirstDraftMP4());
assert.strictEqual(queued.ok, true, queued.message + "\n" + queued.log);
assert(calls.encode, "MP4 should queue after native OMF verification");
assert.strictEqual(calls.encode[0], sequence);
assert.strictEqual(calls.encode[1], "/Desktop/Podcast Exports/351 LowRes_v1.mp4");
assert.strictEqual(calls.encode[2], "/Documents/Adobe/Adobe Media Encoder/26.0/Presets/Draft-Export.epr");

calls.encode = null;
prepared = JSON.parse(context.up_prepareFirstDraftExport());
existing[prepared.omfPath] = true;
var rejectedLogPath = prepared.omfPath.replace(/\.omf$/, "Log.txt");
existing[rejectedLogPath] = true;
fileContents[rejectedLogPath] =
    "Error: Insufficient Source Media\nSample Index 10 exceeds 9\n";
var rejected = JSON.parse(context.up_finalizeFirstDraftExport());
assert.strictEqual(rejected.ok, false);
assert.strictEqual(calls.encode, null, "bad OMF must not queue the MP4");

prepared = JSON.parse(context.up_prepareFirstDraftExport());
existing[prepared.omfPath] = true;
calls.encode = null;
calls.encodeResult = 0;
finalized = JSON.parse(context.up_finalizeFirstDraftExport());
assert.strictEqual(finalized.ok, true);
var notReady = JSON.parse(context.up_queueFirstDraftMP4());
assert.strictEqual(notReady.ok, false);
assert(/not ready/.test(notReady.message));
calls.encodeResult = "ame-job-after-retry";
queued = JSON.parse(context.up_queueFirstDraftMP4());
assert.strictEqual(queued.ok, true, "prepared state should survive a failed queue attempt");

context.app.project.save = function () { calls.save++; return 1; };
prepared = JSON.parse(context.up_prepareFirstDraftExport());
assert.strictEqual(prepared.ok, true);
assert(/WARNING: Premiere returned project save status 1/.test(prepared.log));

console.log("First draft native OMF + MP4 queue tests passed.");
