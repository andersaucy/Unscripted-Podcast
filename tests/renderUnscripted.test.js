"use strict";

var assert = require("assert");
var fs = require("fs");
var path = require("path");
var vm = require("vm");

var events = [];
function MockFolder(folderPath) { this.fsName = String(folderPath); this.exists = true; }
MockFolder.desktop = { fsName: "/Desktop" };
MockFolder.myDocuments = { fsName: "/Documents" };
MockFolder.prototype.create = function () { return true; };
function MockFile() { this.exists = true; }

var sequenceItem = { type: 2, name: "FULL", nodeId: "sequence-item" };
var exportBin = {
    type: 1,
    name: "ExportBin",
    children: { 0: sequenceItem, numItems: 1 }
};
var root = { type: 1, name: "Root", children: { 0: exportBin, numItems: 1 } };
var sequence = { name: "FULL", projectItem: sequenceItem };
var sequences = { 0: sequence, numSequences: 1 };

var context = {
    Folder: MockFolder,
    File: MockFile,
    ProjectItemType: { BIN: 1 },
    app: {
        project: { rootItem: root, sequences: sequences },
        encoder: {
            ENCODE_ENTIRE: 0,
            launchEncoder: function () { events.push("launch"); },
            encodeSequence: function () { events.push("encode"); },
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

vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../host/renderUnscripted.jsx"), "utf8"), context);
var result = JSON.parse(context.up_renderUnscripted());

assert.strictEqual(result.ok, true, result.message + "\n" + result.log);
assert.strictEqual(events.indexOf("collect"), -1,
    "final queue must not run Collect & Save");
assert.strictEqual(events[0], "launch");
assert(events.indexOf("encode") > events.indexOf("launch"));

console.log("Final export queues without Collect & Save.");
