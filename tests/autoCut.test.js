"use strict";

var assert = require("assert");
var fs = require("fs");
var path = require("path");
var vm = require("vm");

var rules = require("../scripts/autocut/rules.js");
var envelope = require("../scripts/autocut/envelope.js");

// ---------------------------------------------------------------------------
// Loudness parsing
// ---------------------------------------------------------------------------

var parsed = envelope.parseAstats([
    "frame:0    pts:0       pts_time:0",
    "lavfi.astats.Overall.RMS_level=-20.5",
    "frame:1    pts:400     pts_time:0.05",
    "lavfi.astats.Overall.RMS_level=-inf",
    "frame:2    pts:800     pts_time:0.1",
    "lavfi.astats.Overall.RMS_level=-31.25"
].join("\n"), 0.05);

assert.deepStrictEqual(parsed.values, [-20.5, rules.SILENCE_DB, -31.25]);
assert.strictEqual(parsed.windowSeconds, 0.05);

// ---------------------------------------------------------------------------
// Rule engine — a scripted conversation with host mic bleed
// ---------------------------------------------------------------------------

var WINDOW = 0.05;
var DURATION = 120;
var WINDOWS = DURATION / WINDOW;

// role -> the timeline ranges where that person is actually talking
var script = {
    host1: [[0, 20], [95, 120]],
    host2: [[35, 50]],
    host3: [[80, 95]],
    guest: [[20, 35], [50, 80]]
};

function speaking(role, seconds) {
    var ranges = script[role];
    for (var i = 0; i < ranges.length; i++) {
        if (seconds >= ranges[i][0] && seconds < ranges[i][1]) { return true; }
    }
    return false;
}

function syntheticEnvelope(role) {
    var values = [];
    for (var w = 0; w < WINDOWS; w++) {
        var seconds = w * WINDOW;
        if (speaking(role, seconds)) {
            values.push(-18);
        } else if (role !== "guest" && (speaking("host1", seconds) ||
                speaking("host2", seconds) || speaking("host3", seconds))) {
            values.push(-36); // another host bleeding into this mic
        } else {
            values.push(-70); // room tone
        }
    }
    return { windowSeconds: WINDOW, values: values };
}

var roles = ["host1", "host2", "host3", "guest"];
var envelopes = roles.map(syntheticEnvelope);

var job = {
    sequenceName: "TALK-351",
    frameRate: 24,
    sequenceEndSeconds: DURATION,
    speakers: roles.map(function (role, index) {
        return {
            role: role,
            label: role,
            clips: [{ mediaPath: "/fake", channel: index + 1, timelineStart: 0,
                sourceIn: 0, duration: DURATION, envelopeIndex: index }]
        };
    }),
    shots: [
        { id: "wide", trackIndex: 0 },
        { id: "guest", trackIndex: 1 },
        { id: "combo", trackIndex: 2 },
        { id: "host1Cam", trackIndex: 3 },
        { id: "host2Cam", trackIndex: 4 },
        { id: "host3Cam", trackIndex: 5 }
    ]
};

var plan = rules.buildPlan(job, envelopes, null);

assert(plan.segments.length >= 6, "a six-turn conversation should produce at least six shots");
assert.strictEqual(plan.segments[0].start, 0, "the cut must start at the top of the timeline");
assert.strictEqual(
    plan.segments[plan.segments.length - 1].end,
    Math.ceil(DURATION * job.frameRate) / job.frameRate,
    "the cut must cover the whole timeline"
);

for (var i = 1; i < plan.segments.length; i++) {
    assert.strictEqual(plan.segments[i].start, plan.segments[i - 1].end,
        "shots must be contiguous with no gaps");
    assert.notStrictEqual(plan.segments[i].shot, plan.segments[i - 1].shot,
        "the same shot must never be cut back to back");
    assert(plan.segments[i].end - plan.segments[i].start >= 1 / job.frameRate,
        "no sub-frame shots");
}

// Bleed must not steal a turn: whoever is scripted to talk owns the shot.
function shotAt(seconds) {
    for (var s = 0; s < plan.segments.length; s++) {
        if (seconds >= plan.segments[s].start && seconds < plan.segments[s].end) {
            return plan.segments[s].shot;
        }
    }
    return null;
}

// A host turn opens on the combo shot and works outwards from there.
assert.strictEqual(plan.segments[0].shot, "combo",
    "a host turn should open on the hosts-and-guest shot");
assert.strictEqual(shotAt(27), "guest", "the guest should be on camera mid-turn");

function shotsDuring(from, to) {
    return plan.segments.filter(function (segment) {
        return segment.start >= from - 1 && segment.end <= to + 1;
    }).map(function (segment) { return segment.shot; });
}

// Each host's own camera has to appear somewhere in their long turns.
assert(shotsDuring(0, 20).indexOf("host1Cam") !== -1,
    "host 1's camera should come up during their 20s turn");
assert(shotsDuring(35, 50).indexOf("host2Cam") !== -1,
    "host 2's camera should come up during their 15s turn");

// A turn longer than one hold has to rotate rather than sit still.
var guestRun = shotsDuring(50, 80);
assert(guestRun.length >= 2, "a 30s guest turn must rotate to a second shot");

// Holds vary around rotateSeconds instead of landing on a fixed beat.
var holds = [];
for (var h = 0; h < 40; h++) {
    holds.push(rules.holdSeconds(rules.defaultRules, h * 7.3));
}
var shortest = Math.min.apply(Math, holds);
var longest = Math.max.apply(Math, holds);
assert(shortest >= rules.defaultRules.rotateSeconds - rules.defaultRules.rotateVarianceSeconds,
    "holds must stay inside the configured variance");
assert(longest <= rules.defaultRules.rotateSeconds + rules.defaultRules.rotateVarianceSeconds,
    "holds must stay inside the configured variance");
assert(longest - shortest > 2, "holds should actually vary, not sit on one value");
assert.strictEqual(
    rules.holdSeconds(rules.defaultRules, 123.45),
    rules.holdSeconds(rules.defaultRules, 123.45),
    "the same position must always produce the same hold"
);
assert.strictEqual(
    rules.holdSeconds(rules.mergeRules({ rotateVarianceSeconds: 0 }), 123.45),
    rules.defaultRules.rotateSeconds,
    "zero variance should give a metronomic hold"
);

// The same inputs must always produce the same cut, so that re-running after
// a rule change only shows differences caused by that change.
assert.deepStrictEqual(rules.buildPlan(job, envelopes, null).segments, plan.segments,
    "planning is deterministic");

// Missing shots must degrade instead of throwing: a two-host episode with no
// nested combo shot still has to produce a usable cut.
var reduced = JSON.parse(JSON.stringify(job));
reduced.shots = reduced.shots.filter(function (shot) {
    return shot.id !== "combo" && shot.id !== "host3Cam";
});
var reducedPlan = rules.buildPlan(reduced, envelopes, null);
assert(reducedPlan.segments.length > 0, "a reduced shot list must still cut");
reducedPlan.segments.forEach(function (segment) {
    assert(["wide", "guest", "host1Cam", "host2Cam"].indexOf(segment.shot) !== -1,
        "the plan must only reference shots that exist");
});

// Overrides from config/autocut.json have to reach the engine.
var slow = rules.buildPlan(job, envelopes,
    { rotateSeconds: 60, rotateVarianceSeconds: 0 });
assert(slow.segments.length < plan.segments.length,
    "a longer hold should cut less often");

// ---------------------------------------------------------------------------
// host/autoCut.jsx — timeline inspection and source-time mapping
// ---------------------------------------------------------------------------

var writtenFiles = {};

function MockFile(filePath) {
    this.fsName = String(filePath);
    this.exists = Object.prototype.hasOwnProperty.call(writtenFiles, this.fsName);
    this.parent = { parent: { fsName: "/Extension" } };
}
MockFile.prototype.open = function () { return true; };
MockFile.prototype.write = function (text) { writtenFiles[this.fsName] = text; };
MockFile.prototype.read = function () { return writtenFiles[this.fsName] || ""; };
MockFile.prototype.close = function () {};

function clip(options) {
    var record = {
        start: { seconds: options.start },
        end: { seconds: options.start + options.duration },
        inPoint: { seconds: options.sourceIn || 0 },
        mediaPath: options.mediaPath || "",
        lastIn: undefined,
        lastOut: undefined
    };
    record.projectItem = {
        name: options.name,
        isSequence: function () { return !!options.nested; },
        setInPoint: function (seconds) { record.lastIn = seconds; },
        setOutPoint: function (seconds) { record.lastOut = seconds; }
    };
    return record;
}

function track(clips) {
    var list = { numItems: clips.length };
    clips.forEach(function (item, index) { list[index] = item; });
    return { clips: list, overwriteClip: function () {} };
}

function trackGroup(tracks) {
    var group = { numTracks: tracks.length, addTrack: function () {} };
    tracks.forEach(function (item, index) { group[index] = item; });
    return group;
}

var WAV = "/Episode/01_Assets/Footage/PODCAST351_P1.wav";
var ZENCASTR = "/Episode/01_Assets/Footage/PODCAST351_Zencastr.mov";

var cam1 = clip({ name: "A001_CAM1.mxf", start: 0, duration: 3600, sourceIn: 12 });
var zen = clip({ name: "PODCAST351 Zencastr.mov", start: 30, duration: 3500 });
var combo = clip({ name: "TALK-351 Nested", start: 0, duration: 3600, nested: true });
var cam2 = clip({ name: "B001_CAM2.mxf", start: 0, duration: 3600, sourceIn: 5 });
var cam3 = clip({ name: "C001_CAM3.mxf", start: 0, duration: 3600 });
var cam4 = clip({ name: "D001_CAM4.mxf", start: 0, duration: 3600 });

var wav1 = clip({ name: "PODCAST351_P1.wav", start: 0, duration: 1800, sourceIn: 3,
    mediaPath: WAV });
var wav2 = clip({ name: "PODCAST351_P1.wav", start: 1800, duration: 1700, sourceIn: 0,
    mediaPath: WAV });
var zenAudio = clip({ name: "PODCAST351 Zencastr.mov", start: 30, duration: 3500,
    mediaPath: ZENCASTR });

var mediaPaths = new Map([
    [cam1.projectItem, "/Episode/01_Assets/Footage/A001_CAM1.mxf"],
    [zen.projectItem, ZENCASTR],
    [combo.projectItem, ""],
    [cam2.projectItem, "/Episode/01_Assets/Footage/B001_CAM2.mxf"],
    [cam3.projectItem, "/Episode/01_Assets/Footage/C001_CAM3.mxf"],
    [cam4.projectItem, "/Episode/01_Assets/Footage/D001_CAM4.mxf"],
    [wav1.projectItem, WAV],
    [wav2.projectItem, WAV],
    [zenAudio.projectItem, ZENCASTR]
]);

var sequence = {
    name: "TALK-351",
    sequenceID: "seq-1",
    timebase: String(254016000000 / 24),
    end: String(3600 * 254016000000),
    videoTracks: trackGroup([
        track([cam1]), track([zen]), track([combo]),
        track([cam2]), track([cam3]), track([cam4])
    ]),
    audioTracks: trackGroup([
        track([wav1, wav2]), track([wav1]), track([wav1]), track([zenAudio])
    ])
};

var context = {
    File: MockFile,
    Folder: { temp: { fsName: "/tmp" } },
    Number: Number,
    String: String,
    Math: Math,
    isNaN: isNaN,
    parseInt: parseInt,
    eval: eval,
    $: { fileName: "/Extension/host/autoCut.jsx" },
    app: { project: { activeSequence: sequence } },
    up_escapeJSON: function (value) {
        return String(value === undefined || value === null ? "" : value)
            .replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
    },
    up_result: function (ok, message, log) {
        return JSON.stringify({ ok: ok, message: message, log: (log || []).join("\n") });
    },
    up_fileExtension: function (filePath) {
        var name = String(filePath).replace(/^.*[\/\\]/, "");
        var dot = name.lastIndexOf(".");
        return dot === -1 ? "" : name.substring(dot + 1).toLowerCase();
    },
    up_mc_trackItemMediaPath: function (item) {
        return (item && mediaPaths.get(item.projectItem)) || "";
    },
    up_mc_trackItemSourceSeconds: function (item) {
        return item && item.inPoint ? item.inPoint.seconds : 0;
    },
    up_mc_normalizedBase: function (name) { return String(name).toUpperCase(); },
    up_mc_cameraNumber: function (normalized) {
        var match = /CAM(\d+)/.exec(normalized);
        return match ? parseInt(match[1], 10) : null;
    },
    up_mc_secondsToTicks: function (seconds) {
        return String(Math.round(Number(seconds) * 254016000000));
    }
};

vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../host/autoCut.jsx"), "utf8"),
    context);

var inspected = JSON.parse(context.up_autoCutInspect());
assert.strictEqual(inspected.ok, true, inspected.message + "\n" + inspected.log);

var jobFile = JSON.parse(writtenFiles[inspected.jobPath]);
assert.strictEqual(jobFile.sequenceName, "TALK-351");
assert.strictEqual(Math.round(jobFile.frameRate), 24);
assert.strictEqual(jobFile.sequenceEndSeconds, 3600);

assert.deepStrictEqual(
    jobFile.shots.map(function (shot) { return shot.id; }),
    ["wide", "guest", "combo", "host1Cam", "host2Cam", "host3Cam"],
    "the finished TALK layout should map onto the four shot kinds"
);
assert.strictEqual(jobFile.shots[0].sourceIn, 12, "CAM1's source offset must survive");

assert.deepStrictEqual(
    jobFile.speakers.map(function (speaker) { return speaker.role; }),
    ["host1", "host2", "host3", "guest"]
);
assert.deepStrictEqual(
    jobFile.speakers.map(function (speaker) { return speaker.clips[0].channel; }),
    [5, 6, 7, 1],
    "hosts come off recorder channels 5/6/7 and the guest off channel 1"
);
assert.strictEqual(jobFile.speakers[0].clips.length, 2,
    "a recorder split across two parts must report both clips");
assert.strictEqual(jobFile.speakers[3].clips[0].timelineStart, 30,
    "the guest clip keeps its sync offset");

// Timeline time has to map back onto the right frame of the source media.
var placed = [];
var assembly = {
    clips: { numItems: 0 },
    overwriteClip: function (item, ticks) {
        placed.push({ item: item, seconds: Number(ticks) / 254016000000 });
    }
};
var wideShot = { id: "wide", trackIndex: 0, timelineStart: 0, sourceIn: 12,
    duration: 3600 };

context.up_ac_placeSegment(sequence, assembly, wideShot,
    { start: 100, end: 105, shot: "wide" }, []);
assert.strictEqual(placed.length, 1);
assert.strictEqual(placed[0].seconds, 100, "the shot lands at its timeline position");
assert.strictEqual(cam1.lastIn, 112, "source in = clip offset + distance into the shot");
assert.strictEqual(cam1.lastOut, 117, "source out follows the segment length");

// A shot that starts late on the timeline must not read before its own media.
var lateShot = { id: "guest", trackIndex: 1, timelineStart: 30, sourceIn: 0,
    duration: 3500 };
context.up_ac_placeSegment(sequence, assembly, lateShot,
    { start: 40, end: 50, shot: "guest" }, []);
assert.strictEqual(zen.lastIn, 10, "the guest feed is read 10s in, not 40s in");

console.log("Auto Cut rule engine and timeline mapping tests passed.");
