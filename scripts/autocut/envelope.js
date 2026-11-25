/**
 * Loudness envelope extraction.
 *
 * One ffmpeg pass per (file, channel) produces an RMS value every
 * `windowSeconds`. Envelopes are cached on disk because a feature-length
 * recording takes tens of seconds to decode and the rule engine is tuned by
 * re-running the analysis many times over the same media.
 */

"use strict";

var fs = require("fs");
var os = require("os");
var path = require("path");
var crypto = require("crypto");
var spawn = require("child_process").spawn;

var FFMPEG_CANDIDATES = [
    "/opt/homebrew/bin/ffmpeg",
    "/usr/local/bin/ffmpeg",
    "/opt/local/bin/ffmpeg",
    "/usr/bin/ffmpeg"
];

var SILENCE_DB = -120;

function resolveFfmpeg(configured) {
    var candidates = configured ? [configured].concat(FFMPEG_CANDIDATES) : FFMPEG_CANDIDATES;
    for (var i = 0; i < candidates.length; i++) {
        try {
            fs.accessSync(candidates[i], fs.constants.X_OK);
            return candidates[i];
        } catch (e) { /* try the next location */ }
    }
    return null;
}

function cacheKey(mediaPath, channel, windowSeconds, sampleRate) {
    var stat = fs.statSync(mediaPath);
    var hash = crypto.createHash("sha1");
    hash.update([mediaPath, stat.size, stat.mtimeMs, channel, windowSeconds, sampleRate].join("|"));
    return hash.digest("hex");
}

function parseAstats(text, windowSeconds) {
    var lines = text.split("\n");
    var values = [];
    var pending = -1;
    for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        var frame = /^frame:(\d+)\s/.exec(line);
        if (frame) {
            pending = parseInt(frame[1], 10);
            continue;
        }
        var rms = /^lavfi\.astats\.Overall\.RMS_level=(.+)$/.exec(line);
        if (rms && pending >= 0) {
            var db = parseFloat(rms[1]);
            if (!isFinite(db)) { db = SILENCE_DB; }
            // astats emits frames in order, but a dropped frame would shift
            // every later sample, so index by the reported frame number.
            values[pending] = db;
            pending = -1;
        }
    }
    for (var j = 0; j < values.length; j++) {
        if (values[j] === undefined) { values[j] = SILENCE_DB; }
    }
    return { windowSeconds: windowSeconds, values: values };
}

/**
 * `channel` is 1-based as the user counts source channels in Premiere's
 * Audio Channels dialog; ffmpeg's pan filter is 0-based.
 */
function extractEnvelope(options, done) {
    var mediaPath = options.mediaPath;
    var channel = options.channel;
    var windowSeconds = options.windowSeconds;
    var sampleRate = options.sampleRate;
    var ffmpeg = options.ffmpeg;
    var cacheDir = options.cacheDir;

    var key;
    try {
        key = cacheKey(mediaPath, channel, windowSeconds, sampleRate);
    } catch (e) {
        done(new Error("Cannot read media file: " + mediaPath));
        return;
    }

    var cacheFile = path.join(cacheDir, key + ".json");
    if (fs.existsSync(cacheFile)) {
        try {
            var cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
            done(null, cached, true);
            return;
        } catch (e) { /* fall through and re-extract */ }
    }

    var metadataFile = path.join(os.tmpdir(), "up-autocut-" + key + ".txt");
    var windowSamples = Math.round(windowSeconds * sampleRate);
    var filter = "[0:a]pan=mono|c0=c" + (channel - 1) +
        ",aresample=" + sampleRate +
        ",asetnsamples=n=" + windowSamples + ":p=0" +
        ",astats=metadata=1:reset=1" +
        ",ametadata=mode=print:key=lavfi.astats.Overall.RMS_level:file=" +
        metadataFile.replace(/\\/g, "/").replace(/:/g, "\\:") + "[o]";

    var args = ["-v", "error", "-nostdin", "-i", mediaPath,
        "-filter_complex", filter, "-map", "[o]", "-f", "null", "-"];

    var child = spawn(ffmpeg, args);
    var stderr = "";
    child.stderr.on("data", function (chunk) { stderr += chunk.toString(); });
    child.on("error", function (err) { done(err); });
    child.on("close", function (code) {
        if (code !== 0) {
            done(new Error("ffmpeg failed on " + path.basename(mediaPath) +
                " channel " + channel + ": " + stderr.trim().split("\n").pop()));
            return;
        }
        var envelope;
        try {
            envelope = parseAstats(fs.readFileSync(metadataFile, "utf8"), windowSeconds);
        } catch (e) {
            done(new Error("Could not read loudness data for " +
                path.basename(mediaPath) + " channel " + channel));
            return;
        }
        try { fs.unlinkSync(metadataFile); } catch (e) { /* best effort */ }
        try {
            fs.mkdirSync(cacheDir, { recursive: true });
            fs.writeFileSync(cacheFile, JSON.stringify(envelope));
        } catch (e) { /* caching is optional */ }
        done(null, envelope, false);
    });
}

/** Run `extractEnvelope` over every request with bounded concurrency. */
function extractAll(requests, options, onProgress, done) {
    var results = new Array(requests.length);
    var next = 0;
    var active = 0;
    var finished = 0;
    var failed = null;
    var limit = Math.max(1, Math.min(options.concurrency || 4, requests.length));

    function start(index) {
        var request = requests[index];
        active++;
        extractEnvelope({
            mediaPath: request.mediaPath,
            channel: request.channel,
            windowSeconds: options.windowSeconds,
            sampleRate: options.sampleRate,
            ffmpeg: options.ffmpeg,
            cacheDir: options.cacheDir
        }, function (err, envelope, fromCache) {
            active--;
            if (err) {
                if (!failed) { failed = err; done(failed); }
                return;
            }
            results[index] = envelope;
            finished++;
            if (onProgress) { onProgress(finished, requests.length, request, fromCache); }
            if (finished === requests.length) { done(null, results); return; }
            pump();
        });
    }

    function pump() {
        while (!failed && active < limit && next < requests.length) {
            start(next++);
        }
    }

    pump();
}

module.exports = {
    SILENCE_DB: SILENCE_DB,
    resolveFfmpeg: resolveFfmpeg,
    parseAstats: parseAstats,
    extractEnvelope: extractEnvelope,
    extractAll: extractAll
};
