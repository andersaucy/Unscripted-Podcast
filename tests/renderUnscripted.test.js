"use strict";

var assert = require("assert");
var fs = require("fs");
var path = require("path");
var vm = require("vm");

var SOURCE = fs.readFileSync(path.join(__dirname, "../host/renderUnscripted.jsx"), "utf8");

// A saved project sits at <episode>/00_Projects/<name>.prproj, so the episode's
// 02_Exports is two levels up from the file. The mock models that chain.
function MockFile(filePath) {
    this.fsName = String(filePath === undefined ? "" : filePath);
    this.exists = true;
    var cut = this.fsName.lastIndexOf("/");
    this.parent = cut > 0 ? new MockFolder(this.fsName.slice(0, cut)) : null;
}

function MockFolder(folderPath) {
    this.fsName = String(folderPath);
    this.exists = true;
    var cut = this.fsName.lastIndexOf("/");
    this.parent = cut > 0 ? new MockFolder(this.fsName.slice(0, cut)) : null;
}
MockFolder.desktop = { fsName: "/Desktop" };
MockFolder.myDocuments = { fsName: "/Documents" };
MockFolder.prototype.create = function () { return true; };

function run(options) {
    options = options || {};
    var events = [];
    var queued = [];

    var sequenceItem = { type: 2, name: "FULL", nodeId: "sequence-item" };
    var exportBin = { type: 1, name: "ExportBin", children: { 0: sequenceItem, numItems: 1 } };
    var root = { type: 1, name: "Root", children: { 0: exportBin, numItems: 1 } };
    var sequence = { name: "FULL", projectItem: sequenceItem };

    var context = {
        Folder: MockFolder,
        File: MockFile,
        ProjectItemType: { BIN: 1 },
        app: {
            project: {
                rootItem: root,
                sequences: { 0: sequence, numSequences: 1 },
                path: options.projectPath || undefined
            },
            encoder: {
                ENCODE_ENTIRE: 0,
                launchEncoder: function () { events.push("launch"); },
                encodeSequence: function (seq, outPath) {
                    events.push("encode");
                    queued.push(outPath);
                },
                startBatch: function () {}
            }
        },
        up_collectAndSaveEpisodeData: function () {
            events.push("collect");
            return { ok: true, message: "Collected.", log: ["Saved."] };
        },
        up_result: function (ok, message, log) {
            return JSON.stringify({ ok: ok, message: message, log: (log || []).join("\n") });
        }
    };
    if (options.override) {
        context.up_firstDraftDestinationOverride = function () { return options.override; };
    }

    vm.createContext(context);
    vm.runInContext(SOURCE, context);
    return { result: JSON.parse(context.up_renderUnscripted()), events: events, queued: queued };
}

// Unchanged behaviour: queue the bin, never run Collect & Save first.
var plain = run({});
assert.strictEqual(plain.result.ok, true, plain.result.message + "\n" + plain.result.log);
assert.strictEqual(plain.events.indexOf("collect"), -1,
    "final queue must not run Collect & Save");
assert.strictEqual(plain.events[0], "launch");
assert(plain.events.indexOf("encode") > plain.events.indexOf("launch"));

// With no project path there is no episode to find, so the Desktop remains the
// last resort rather than an error.
assert(plain.queued[0].indexOf("/Desktop/Podcast Exports/") === 0,
    "without a project path the fallback should still be the Desktop, got " + plain.queued[0]);

// The real case: finals belong beside the draft and the OMF, where
// podcast-deliver looks for them.
var episode = run({ projectPath: "/Dropbox/Podcast-Edit/Podcast 362/00_Projects/PODCAST362.prproj" });
assert.strictEqual(episode.result.ok, true, episode.result.message + "\n" + episode.result.log);
assert(episode.queued.length > 0, "expected at least one queued export");
episode.queued.forEach(function (outPath) {
    assert(outPath.indexOf("/Dropbox/Podcast-Edit/Podcast 362/02_Exports/") === 0,
        "expected the episode's 02_Exports, got " + outPath);
});

// A machine-local destination wins over the episode folder, matching the draft.
var overridden = run({
    projectPath: "/Dropbox/Podcast-Edit/Podcast 362/00_Projects/PODCAST362.prproj",
    override: "/Volumes/Finals"
});
assert.strictEqual(overridden.result.ok, true, overridden.result.message);
overridden.queued.forEach(function (outPath) {
    assert(outPath.indexOf("/Volumes/Finals/") === 0,
        "expected the machine-local override, got " + outPath);
});

console.log("Final export queues without Collect & Save, into the episode's 02_Exports.");
