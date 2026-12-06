/**
 * iMake Premiere Bridge — CEP panel speaking the Marker Bridge file protocol.
 *
 *   ~/.prbridge/cmd.json   {"id": N, "op": "...", "args": {...}}   written by the client
 *   ~/.prbridge/resp.json  {"id": N, "ok": true|false, ...}        written here
 *   ~/.prbridge/log.txt    ISO timestamp, two spaces, RUN/DONE line
 *
 * Same contract as the UXP Marker Bridge panel on the other Mac, so the one
 * pr.py works against either. Snippets here are ExtendScript, not UXP
 * premierepro — see the README note in the report.
 */
(function () {
    "use strict";

    var cs = new CSInterface();
    var fs = require("fs");
    var path = require("path");
    var os = require("os");

    var DIR = path.join(os.homedir(), ".prbridge");
    var CMD = path.join(DIR, "cmd.json");
    var RESP = path.join(DIR, "resp.json");
    var LOG = path.join(DIR, "log.txt");

    // Call and result files live outside ~/.prbridge so the bridge's own
    // plumbing never gets mistaken for Anderson's scripts.
    var WORK = path.join(os.tmpdir(), "com.imake.prbridge");
    var CALL = path.join(WORK, "call.json");
    var RESULT = path.join(WORK, "result.json");

    var state = { lastId: 0, busy: false, running: true, started: false, lines: [] };

    try { fs.mkdirSync(WORK, { recursive: true }); } catch (e) {}

    function el(id) { return document.getElementById(id); }

    function note(text) {
        state.lines.push(new Date().toLocaleTimeString() + "  " + text);
        state.lines = state.lines.slice(-40);
        var log = el("log");
        if (log) { log.textContent = state.lines.join("\n"); }
    }

    function appendLog(text) {
        try {
            fs.appendFileSync(LOG, new Date().toISOString() + "  " + text + "\n");
        } catch (e) {}
    }

    function readJson(filePath) {
        return JSON.parse(fs.readFileSync(filePath, "utf8"));
    }

    // ExtendScript's parser is happier with plain ASCII source.
    function literal(text) {
        return JSON.stringify(String(text)).replace(/[\u007f-\uffff]/g, function (ch) {
            return "\\u" + ("0000" + ch.charCodeAt(0).toString(16)).slice(-4);
        });
    }

    function hostCall(payload, done) {
        try {
            fs.writeFileSync(CALL, JSON.stringify(payload));
        } catch (e) {
            done({ ok: false, error: "cannot stage the call: " + (e.message || e) });
            return;
        }
        try { fs.unlinkSync(RESULT); } catch (e) {}

        cs.evalScript("__prbridge_call(" + literal(CALL) + ", " + literal(RESULT) + ")", function (raw) {
            if (String(raw).indexOf("EvalScript error") === 0) {
                done({ ok: false, error: "ExtendScript refused the call: " + raw });
                return;
            }
            var out;
            try {
                out = readJson(RESULT);
            } catch (e) {
                done({ ok: false, error: "no result came back from Premiere (evalScript said \"" + raw + "\")" });
                return;
            }
            done(out);
        });
    }

    // ------------------------------------------------------------ snippets

    var SEQUENCES = [
        "var project = app.project;",
        "if (!project) { throw new Error('No Premiere project is open.'); }",
        "var out = [];",
        "for (var i = 0; i < project.sequences.numSequences; i++) {",
        "    var sequence = project.sequences[i];",
        "    var end = null;",
        "    try { end = Number(sequence.end) / 254016000000; } catch (e) {}",
        "    out.push({ name: sequence.name, endSeconds: end });",
        "}",
        "return { projectPath: project.path, projectName: project.name, sequences: out };"
    ].join("\n");

    var MARKERS = [
        "var project = app.project;",
        "if (!project) { throw new Error('No Premiere project is open.'); }",
        "var found = null, names = [];",
        "for (var i = 0; i < project.sequences.numSequences; i++) {",
        "    names.push(project.sequences[i].name);",
        "    if (project.sequences[i].name === args.sequence) { found = project.sequences[i]; }",
        "}",
        "if (!found) { throw new Error('Sequence \"' + args.sequence + '\" not found. Available: ' + names.join(' | ')); }",
        "var out = [], marker = found.markers.numMarkers ? found.markers.getFirstMarker() : null;",
        "while (marker) {",
        "    out.push({ name: marker.name, seconds: marker.start.seconds,",
        "               duration: marker.end.seconds - marker.start.seconds,",
        "               comments: marker.comments, type: marker.type });",
        "    marker = found.markers.getNextMarker(marker);",
        "}",
        "return { markers: out };"
    ].join("\n");

    var SAVE = [
        "var project = app.project;",
        "if (!project) { throw new Error('No Premiere project is open.'); }",
        "project.save();",
        "return { saved: true, path: project.path };"
    ].join("\n");

    var OPS = {
        ping: function (args, done) {
            done({ ok: true, result: { pong: true } });
        },
        run: function (args, done) {
            hostCall({ file: args.file || null, code: args.code || null, args: args.args || {} }, done);
        },
        sequences: function (args, done) {
            hostCall({ code: SEQUENCES, args: {} }, done);
        },
        markers: function (args, done) {
            hostCall({ code: MARKERS, args: args }, done);
        },
        save: function (args, done) {
            hostCall({ code: SAVE, args: {} }, done);
        }
    };

    // ---------------------------------------------------------------- loop

    function finish(id, out) {
        var response = out.ok
            ? { id: id, ok: true, result: (out.result === undefined ? null : out.result) }
            : { id: id, ok: false, error: out.error || "unknown error", stack: out.stack || null };

        try {
            var tmp = RESP + ".tmp";
            fs.writeFileSync(tmp, JSON.stringify(response, null, 2));
            fs.renameSync(tmp, RESP);
        } catch (e) {
            appendLog("WRITE FAILED: " + (e.message || e));
        }

        appendLog("DONE #" + id + " ok=" + response.ok + " " + (response.error || ""));
        note("#" + id + " " + (response.ok ? "ok" : "ERROR " + response.error));
        if (el("state")) { el("state").textContent = response.ok ? "idle" : "idle (last errored)"; }
        state.busy = false;
    }

    function tick() {
        if (state.busy || !state.running) { return; }

        var command;
        try { command = readJson(CMD); } catch (e) { return; }
        if (!command || typeof command.id !== "number" || command.id <= state.lastId) { return; }

        state.busy = true;
        state.lastId = command.id;
        var args = command.args || {};
        note("#" + command.id + " " + command.op);
        appendLog("RUN #" + command.id + " " + command.op + " " + JSON.stringify(args).slice(0, 400));

        var handler = OPS[command.op];
        if (!handler) {
            finish(command.id, { ok: false, error: "Unknown op \"" + command.op + "\"" });
            return;
        }
        try {
            handler(args, function (out) { finish(command.id, out); });
        } catch (e) {
            finish(command.id, { ok: false, error: (e && e.message) ? e.message : String(e) });
        }
    }

    function initialize() {
        if (state.started) { return; }
        state.started = true;

        // Start from the last answered id so a command already dealt with
        // before a Premiere restart is not run a second time.
        try {
            var previous = readJson(RESP);
            if (typeof previous.id === "number") { state.lastId = previous.id; }
        } catch (e) {}

        note("watching " + CMD);
        appendLog("bridge started");
        setInterval(tick, 1000);
    }

    function bindPanel() {
        if (state.bound || !el("toggle")) { return; }
        state.bound = true;
        el("toggle").addEventListener("click", function () {
            state.running = !state.running;
            el("toggle").textContent = state.running ? "Pause" : "Resume";
            el("state").textContent = state.running ? "idle" : "paused";
        });
        el("state").textContent = state.running ? "idle" : "paused";
        el("log").textContent = state.lines.join("\n");
    }

    initialize();
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", bindPanel);
    } else {
        bindPanel();
    }
})();
