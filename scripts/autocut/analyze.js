#!/usr/bin/env node
/**
 * Auto Cut analyzer.
 *
 * Usage: node analyze.js JOB_JSON_PATH PLAN_JSON_PATH [CONFIG_JSON_PATH]
 *
 * The job file is written by host/autoCut.jsx and describes the sequence, the
 * microphone clips to listen to, and the shots available to cut between. The
 * plan file is read back by host/autoCut.jsx to build the edit.
 *
 * Progress and the final result are emitted on stdout as newline-delimited
 * JSON so the CEP panel can stream them.
 */

"use strict";

var fs = require("fs");
var os = require("os");
var path = require("path");

var envelope = require("./envelope");
var rules = require("./rules");

function emit(event) {
    process.stdout.write(JSON.stringify(event) + "\n");
}

function fail(message) {
    emit({ event: "result", ok: false, message: message });
    process.exit(1);
}

function readJSON(filePath) {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

/**
 * Every (file, channel) pair is decoded once even when several speaker clips
 * reference it, which matters for a poly-WAV holding all three hosts.
 */
function collectEnvelopeRequests(job) {
    var requests = [];
    var seen = {};
    for (var s = 0; s < job.speakers.length; s++) {
        var speaker = job.speakers[s];
        for (var c = 0; c < speaker.clips.length; c++) {
            var clip = speaker.clips[c];
            var key = clip.mediaPath + "|" + clip.channel;
            if (seen[key] === undefined) {
                seen[key] = requests.length;
                requests.push({ mediaPath: clip.mediaPath, channel: clip.channel });
            }
            clip.envelopeIndex = seen[key];
        }
    }
    return requests;
}

function validate(job) {
    if (!job || !job.speakers || !job.speakers.length) {
        return "The job file lists no microphones to analyze.";
    }
    if (!job.shots || !job.shots.length) {
        return "The job file lists no shots to cut between.";
    }
    if (!(job.sequenceEndSeconds > 0)) {
        return "The job file has no sequence duration.";
    }
    for (var s = 0; s < job.speakers.length; s++) {
        var clips = job.speakers[s].clips || [];
        for (var c = 0; c < clips.length; c++) {
            if (!fs.existsSync(clips[c].mediaPath)) {
                return "Missing media for " + job.speakers[s].role + ": " +
                    clips[c].mediaPath;
            }
        }
    }
    return null;
}

function summarise(plan) {
    var byShot = {};
    var total = 0;
    for (var i = 0; i < plan.segments.length; i++) {
        var segment = plan.segments[i];
        var length = segment.end - segment.start;
        byShot[segment.shot] = (byShot[segment.shot] || 0) + length;
        total += length;
    }
    var shots = [];
    for (var shot in byShot) {
        if (Object.prototype.hasOwnProperty.call(byShot, shot)) {
            shots.push({
                shot: shot,
                seconds: byShot[shot],
                share: total > 0 ? byShot[shot] / total : 0
            });
        }
    }
    shots.sort(function (a, b) { return b.seconds - a.seconds; });

    var averageShot = plan.segments.length ? total / plan.segments.length : 0;
    return { cutCount: plan.segments.length, averageShotSeconds: averageShot, shots: shots };
}

function main() {
    var jobPath = process.argv[2];
    var planPath = process.argv[3];
    var configPath = process.argv[4];

    if (!jobPath || !planPath) {
        fail("Usage: analyze.js JOB_JSON_PATH PLAN_JSON_PATH [CONFIG_JSON_PATH]");
        return;
    }

    var job;
    try {
        job = readJSON(jobPath);
    } catch (e) {
        fail("Could not read the Auto Cut job file: " + e.message);
        return;
    }

    var problem = validate(job);
    if (problem) { fail(problem); return; }

    var overrides = null;
    if (configPath && fs.existsSync(configPath)) {
        try {
            overrides = readJSON(configPath);
        } catch (e) {
            fail("config/autocut.json is not valid JSON: " + e.message);
            return;
        }
    }

    var merged = rules.mergeRules(overrides);
    var ffmpeg = envelope.resolveFfmpeg(merged.ffmpegPath);
    if (!ffmpeg) {
        fail("ffmpeg was not found. Install it (brew install ffmpeg) or set " +
            "\"ffmpegPath\" in config/autocut.json.");
        return;
    }

    var requests = collectEnvelopeRequests(job);
    var cacheDir = path.join(os.homedir(), "Library", "Caches",
        "com.unscripted.podcast", "autocut-envelopes");

    emit({ event: "progress", stage: "analyze", done: 0, total: requests.length,
        message: "Measuring " + requests.length + " microphone channel(s)." });

    envelope.extractAll(requests, {
        windowSeconds: merged.windowSeconds,
        sampleRate: merged.sampleRate || 8000,
        concurrency: merged.concurrency || 4,
        ffmpeg: ffmpeg,
        cacheDir: cacheDir
    }, function (done, total, request, fromCache) {
        emit({
            event: "progress", stage: "analyze", done: done, total: total,
            message: path.basename(request.mediaPath) + " channel " + request.channel +
                (fromCache ? " (cached)" : "")
        });
    }, function (error, envelopes) {
        if (error) { fail(error.message); return; }

        var plan;
        try {
            plan = rules.buildPlan(job, envelopes, overrides);
        } catch (e) {
            fail("Could not build the cut plan: " + e.message);
            return;
        }

        var output = {
            sequenceName: job.sequenceName,
            frameRate: job.frameRate,
            sequenceEndSeconds: job.sequenceEndSeconds,
            shots: job.shots,
            speakers: plan.speakers,
            turnCount: plan.turnCount,
            segments: plan.segments
        };

        try {
            fs.writeFileSync(planPath, JSON.stringify(output));
        } catch (e) {
            fail("Could not write the cut plan: " + e.message);
            return;
        }

        emit({
            event: "result", ok: true, planPath: planPath,
            summary: summarise(plan),
            speakers: plan.speakers,
            turnCount: plan.turnCount
        });
    });
}

main();
