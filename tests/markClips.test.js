"use strict";

var assert = require("assert");
var fs = require("fs");
var path = require("path");
var vm = require("vm");

var timestampText = [
    "TITLE= Full Podcast 355",
    "TITLE= Clip One #1",
    "FROM= 0:10",
    "TO= 0:20",
    "TITLE= Clip Two #2",
    "FROM= 0:30",
    "TO= 0:40",
    "TITLE= Clip Three #3",
    "FROM= 0:50",
    "TO= 1:00",
    "TITLE= Clip Four #4",
    "FROM= 1:10",
    "TO= 1:20"
].join("\n");
var nodeCounter = 1;

function childrenCollection() {
    var list = [];
    Object.defineProperty(list, "numItems", { get: function () { return list.length; } });
    return list;
}

function projectItem(name) {
    return {
        name: name,
        nodeId: "node-" + nodeCounter++,
        moveBin: function (bin) { bin.children.push(this); },
        setInPoint: function () {},
        setOutPoint: function () {}
    };
}

function audioTrack() {
    return { muted: 0, setMute: function (value) { this.muted = value; } };
}

function videoTrack() {
    return {
        clips: { numItems: 0 },
        insertClip: function () {}
    };
}

var project;
var app;

function makeSequence(name) {
    var item = projectItem(name);
    var markerList = [];
    var sequence = {
        name: name,
        sequenceID: "sequence-" + nodeCounter++,
        projectItem: item,
        end: 120,
        audioTracks: [audioTrack(), audioTrack()],
        videoTracks: [videoTrack(), videoTrack(), videoTrack(), videoTrack()],
        markers: {
            createMarker: function (time, title) {
                var marker = {
                    time: time,
                    title: title,
                    setTypeAsSegmentation: function () {},
                    setColorByIndex: function () {}
                };
                markerList.push(marker);
                return marker;
            }
        },
        markerList: markerList,
        setInPoint: function () {},
        setOutPoint: function () {},
        clone: function () {
            var clone = makeSequence(this.name);
            project.sequences.push(clone);
            app.project.activeSequence = clone;
            return true;
        }
    };
    Object.defineProperty(sequence.audioTracks, "numTracks", {
        get: function () { return sequence.audioTracks.length; }
    });
    return sequence;
}

var rootItem = {
    name: "Root",
    children: childrenCollection(),
    createBin: function (name) {
        var bin = { name: name, children: childrenCollection() };
        this.children.push(bin);
        return bin;
    }
};

project = {
    name: "20261005-PODCAST355-GUEST_.prproj",
    path: "/Episode/00_Projects/20261005-PODCAST355-GUEST_.prproj",
    rootItem: rootItem,
    sequences: []
};
Object.defineProperty(project.sequences, "numSequences", {
    get: function () { return project.sequences.length; }
});

var full = makeSequence("355 LowRes_v1");
var template = makeSequence("CLIP");
project.sequences.push(full, template);

app = {
    project: project,
    enableQE: function () {}
};

function MockFile(filePath) {
    this.fsName = String(filePath);
    this.parent = { fsName: "/Episode/00_Projects" };
}
MockFile.prototype.open = function () { return true; };
MockFile.prototype.read = function () { return timestampText; };
MockFile.prototype.close = function () {};
MockFile.openDialog = function () { return null; };

function Time() { this.seconds = 0; }

var transitionItem = { addTransition: function () {} };
var qeTrack = {
    numItems: 1,
    getItemAt: function () { return transitionItem; }
};

var context = {
    app: app,
    File: MockFile,
    Time: Time,
    qe: {
        project: {
            getActiveSequence: function () {
                return {
                    getVideoTrackAt: function () { return qeTrack; },
                    getAudioTrackAt: function () { return qeTrack; }
                };
            },
            getVideoTransitionByName: function () { return {}; },
            getAudioTransitionByName: function () { return {}; }
        }
    },
    up_currentEpisodeNumber: function () { return "355"; },
    up_episodeLowResName: function () { return "355 LowRes_v1"; },
    up_findEpisodeLowResSequence: function () { return full; },
    up_result: function (ok, message, log) {
        return JSON.stringify({ ok: ok, message: message, log: (log || []).join("\n") });
    },
    up_countResult: function (ok, count, message, log) {
        return JSON.stringify({
            ok: ok,
            count: count,
            message: message,
            log: (log || []).join("\n")
        });
    }
};

vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../host/markClips.jsx"), "utf8"), context);

var first = JSON.parse(context.up_markClips());
assert.strictEqual(first.ok, true, first.message + "\n" + first.log);
assert.strictEqual(rootItem.children.length, 1, "one ExportBin should be created");
assert.strictEqual(rootItem.children[0].name, "ExportBin");
assert.strictEqual(rootItem.children[0].children.length, 5,
    "one full sequence and four clip sequences should be created");
assert.strictEqual(full.name, "355 LowRes_v1", "full source name must be preserved");
assert.strictEqual(template.name, "CLIP", "CLIP template name must be preserved");
assert.strictEqual(project.sequences.length, 7);

var sequenceCountAfterFirstRun = project.sequences.length;
var markerCountAfterFirstRun = full.markerList.length;
var second = JSON.parse(context.up_markClips());
assert.strictEqual(second.ok, false, "rerun should stop before duplicating outputs");
assert(/already created output sequence/.test(second.message));
assert.strictEqual(project.sequences.length, sequenceCountAfterFirstRun,
    "rerun must not clone another full or clip sequence");
assert.strictEqual(rootItem.children.length, 1, "rerun must reuse the one ExportBin");
assert.strictEqual(full.markerList.length, markerCountAfterFirstRun,
    "rerun must not add duplicate markers");

console.log("Mark Clips rerun-safety tests passed.");
