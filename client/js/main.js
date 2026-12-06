(function () {
    "use strict";

    var cs = new CSInterface();

    var els = {
        app: document.getElementById("app"),
        markClips: document.getElementById("btnMarkClips"),
        importFootage: document.getElementById("btnImportFootage"),
        importFootageState: document.getElementById("importFootageState"),
        configureAudioState: document.getElementById("configureAudioState"),
        episodeIdentityState: document.getElementById("episodeIdentityState"),
        createMulticams: document.getElementById("btnCreateMulticams"),
        multicamState: document.getElementById("multicamState"),
        lumetriState: document.getElementById("lumetriState"),
        cameraColorState: document.getElementById("cameraColorState"),
        analyzeCameraGroups: document.getElementById("btnAnalyzeCameraGroups"),
        analyzeCameraGroupsLabel: document.getElementById("analyzeCameraGroupsLabel"),
        analyzeCameraGroupsDesc: document.getElementById("analyzeCameraGroupsDesc"),
        finishTalk: document.getElementById("btnFinishTalk"),
        autoCut: document.getElementById("btnAutoCut"),
        exportDraftMP4: document.getElementById("btnExportDraftMP4"),
        exportOMF: document.getElementById("btnExportOMF"),
        render: document.getElementById("btnRender"),
        clearLog: document.getElementById("btnClearLog"),
        toggleLog: document.getElementById("btnToggleLog"),
        statusText: document.getElementById("statusText"),
        log: document.getElementById("log")
    };

    function timestamp() {
        var d = new Date();
        function pad(n) { return (n < 10 ? "0" : "") + n; }
        return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
    }

    function appendLog(line) {
        els.log.textContent += "[" + timestamp() + "] " + line + "\n";
        els.log.scrollTop = els.log.scrollHeight;
    }

    // Append a multi-line log string (as returned by the host) indented under
    // the current action.
    function appendLogMulti(logStr) {
        if (!logStr) { return; }
        var lines = String(logStr).split("\n");
        for (var i = 0; i < lines.length; i++) {
            if (lines[i] !== "") { appendLog("   " + lines[i]); }
        }
    }

    function setStatus(text, state) {
        els.statusText.textContent = text;
        els.statusText.className = "status__text" + (state ? " is-" + state : "");
    }

    function setBusy(isBusy) {
        els.importFootage.disabled = isBusy;
        els.createMulticams.disabled = isBusy;
        els.analyzeCameraGroups.disabled = isBusy;
        els.finishTalk.disabled = isBusy;
        els.autoCut.disabled = isBusy;
        els.exportDraftMP4.disabled = isBusy;
        els.exportOMF.disabled = isBusy;
        els.markClips.disabled = isBusy;
        els.render.disabled = isBusy;
    }

    // Parse whatever evalScript hands back. The host functions return a JSON
    // string, but a hard ExtendScript crash can return "EvalScript error." etc.
    function parseResult(raw) {
        if (raw === undefined || raw === null || raw === "" || raw === "undefined") {
            return { ok: false, message: "No response from Premiere (script did not return).", log: "" };
        }
        try {
            return JSON.parse(raw);
        } catch (e) {
            return { ok: false, message: "Host error: " + raw, log: "" };
        }
    }

    function runTask(label, hostCall, onComplete) {
        setBusy(true);
        setStatus(label + "\u2026", "busy");
        appendLog("\u25B6 " + label);

        cs.evalScript(hostCall, function (raw) {
            var res = parseResult(raw);

            appendLogMulti(res.log);

            if (res.ok) {
                setStatus(res.message || (label + " complete."), "ok");
                appendLog("\u2714 " + (res.message || "Done."));
            } else {
                setStatus(res.message || (label + " failed."), "err");
                appendLog("\u2716 " + (res.message || "Failed."));
            }
            setBusy(false);
            if (typeof onComplete === "function") { onComplete(res); }
        });
    }

    function isMacOS() {
        return /Mac/i.test(navigator.platform || navigator.userAgent || "");
    }

    function evalHost(hostCall, callback) {
        cs.evalScript(hostCall, function (raw) {
            callback(parseResult(raw));
        });
    }

    function setSetupIndicator(element, text, state, title) {
        element.textContent = text;
        element.className = element.className.replace(/\s+is-(?:complete|pending)/g, "") +
            (state ? " is-" + state : "");
        element.title = title || text;
    }

    function setCameraColorAction(isCurrent) {
        if (!els.analyzeCameraGroupsLabel || !els.analyzeCameraGroupsDesc) { return; }
        if (isCurrent) {
            els.analyzeCameraGroupsLabel.textContent = "Reanalyze Camera Color (Optional)";
            els.analyzeCameraGroupsDesc.textContent =
                "Already applied. Rerun only for changed or selected footage.";
        } else {
            els.analyzeCameraGroupsLabel.textContent = "Camera Match Selected Clips (Optional)";
            els.analyzeCameraGroupsDesc.textContent =
                "Optional: recolor selected clips or another sequence.";
        }
    }

    function refreshEpisodeSetupStatus() {
        evalHost("up_getEpisodeSetupStatus()", function (status) {
            if (!status.ok) {
                els.analyzeCameraGroups.classList.remove("is-complete");
                setCameraColorAction(false);
                setSetupIndicator(
                    els.importFootageState,
                    "Not ready",
                    "pending",
                    status.message
                );
                setSetupIndicator(
                    els.configureAudioState,
                    "Not ready",
                    "pending",
                    status.message
                );
                setSetupIndicator(
                    els.episodeIdentityState,
                    "Episode pending",
                    "pending",
                    status.message
                );
                setSetupIndicator(
                    els.multicamState,
                    "Multicams pending",
                    "pending",
                    status.message
                );
                setSetupIndicator(
                    els.cameraColorState,
                    "Color pending",
                    "pending",
                    status.message
                );
                return;
            }

            if (status.imported) {
                setSetupIndicator(
                    els.importFootageState,
                    "Import \u2713 " + status.importedCount,
                    "complete",
                    status.videoCount + " video and " + status.audioCount +
                        " audio file(s) imported from 01_Assets/Footage."
                );
            } else {
                setSetupIndicator(
                    els.importFootageState,
                    "Import pending",
                    "pending",
                    status.message
                );
            }

            if (status.audioConfigured) {
                setSetupIndicator(
                    els.configureAudioState,
                    "Audio \u2713 " + status.audioConfiguredCount,
                    "complete",
                    "All MXF/WAV items have the expected mono format and clip count."
                );
            } else if (status.audioTargetCount > 0) {
                setSetupIndicator(
                    els.configureAudioState,
                    "Audio " + status.audioConfiguredCount + "/" +
                        status.audioTargetCount,
                    "pending",
                    "MXF/WAV items matching the expected mono format and clip count."
                );
            } else {
                setSetupIndicator(
                    els.configureAudioState,
                    "Audio pending",
                    "pending",
                    "No configurable MXF or WAV footage is present."
                );
            }

            if (status.identityConfigured) {
                setSetupIndicator(
                    els.episodeIdentityState,
                    "Episode \u2713 " + status.identityEpisodeNumber,
                    "complete",
                    "_CLIP INTRO Episode Number MOGRT and " +
                        status.identityEpisodeNumber + " LowRes_v1 are configured."
                );
            } else {
                var identityParts = [];
                if (!status.identityGraphicConfigured) {
                    identityParts.push("Episode Number MOGRT");
                }
                if (!status.identityLowResConfigured) { identityParts.push("LowRes name"); }
                setSetupIndicator(
                    els.episodeIdentityState,
                    "Episode pending",
                    "pending",
                    identityParts.length ?
                        "Still needed: " + identityParts.join(" and ") + "." :
                        "Episode number was not found in the project filename."
                );
            }

            if (status.multicamsCreated) {
                setSetupIndicator(
                    els.multicamState,
                    "Multicams \u2713 2/2",
                    "complete",
                    "INTRO-" + status.identityEpisodeNumber + " and TALK-" +
                        status.identityEpisodeNumber + " exist in this project."
                );
            } else {
                var missingMulticams = [];
                if (!status.introMulticamCreated) { missingMulticams.push("INTRO"); }
                if (!status.talkMulticamCreated) { missingMulticams.push("TALK"); }
                setSetupIndicator(
                    els.multicamState,
                    "Multicams " + Number(status.multicamCount || 0) + "/2",
                    "pending",
                    missingMulticams.length ?
                        "Still needed: " + missingMulticams.join(" and ") + "." :
                        "Episode number was not found in the project filename."
                );
            }

            if (status.lumetriConfigured) {
                setSetupIndicator(
                    els.lumetriState,
                    "Lumetri \u2713 " + status.lumetriConfiguredCount + "/" +
                        status.lumetriTargetCount,
                    "complete",
                    "Lumetri Color is present on every INTRO/TALK video clip."
                );
            } else {
                setSetupIndicator(
                    els.lumetriState,
                    "Lumetri " + Number(status.lumetriConfiguredCount || 0) + "/" +
                        Number(status.lumetriTargetCount || 0),
                    "pending",
                    status.multicamsCreated ?
                        "Create Episode Multicams will apply missing Lumetri effects." :
                        "Lumetri coverage is checked after both multicams exist."
                );
            }

            if (status.colorAnalysisConfigured) {
                els.analyzeCameraGroups.classList.add("is-complete");
                setCameraColorAction(true);
                setSetupIndicator(
                    els.cameraColorState,
                    "Color \u2713 " + status.colorAnalyzedClipCount + "/" +
                        status.colorAnalysisTargetClipCount,
                    "complete",
                    "Smart Camera Color analysis is current for both multicams."
                );
            } else {
                els.analyzeCameraGroups.classList.remove("is-complete");
                setCameraColorAction(false);
                setSetupIndicator(
                    els.cameraColorState,
                    "Color " + Number(status.colorAnalyzedSequenceCount || 0) + "/2",
                    "pending",
                    "Create Episode Multicams applies camera matching automatically."
                );
            }
        });
    }

    function refreshSetupStatusSoon() {
        window.setTimeout(refreshEpisodeSetupStatus, 500);
    }

    function terminateProcess(pid) {
        try {
            if (window.cep && window.cep.process && pid) {
                window.cep.process.terminate(pid);
            }
        } catch (e) {}
    }

    function launchAudioPresetHelper(presetName) {
        if (!window.cep || !window.cep.process ||
                typeof window.cep.process.createProcess !== "function") {
            return { ok: false, message: "CEP process automation is unavailable." };
        }

        var extensionPath = cs.getSystemPath(SystemPath.EXTENSION);
        var scriptPath = extensionPath + "/client/scripts/applyAudioChannelPreset.applescript";
        var launched = window.cep.process.createProcess(
            "/usr/bin/osascript",
            scriptPath,
            presetName
        );
        if (!launched || launched.err !== 0 || !launched.data) {
            return {
                ok: false,
                message: "Could not start the macOS Audio Channels preset helper."
            };
        }
        var helper = { ok: true, pid: launched.data, stderr: "" };
        try {
            window.cep.process.stderr(helper.pid, function (chunk) {
                if (typeof chunk === "string") {
                    helper.stderr += chunk;
                } else if (chunk && chunk.data) {
                    helper.stderr += chunk.data;
                }
            });
        } catch (e) {}
        return helper;
    }

    function launchMulticamHelper(sequenceName) {
        if (!window.cep || !window.cep.process ||
                typeof window.cep.process.createProcess !== "function") {
            return { ok: false, message: "CEP process automation is unavailable." };
        }

        var extensionPath = cs.getSystemPath(SystemPath.EXTENSION);
        var scriptPath = extensionPath + "/client/scripts/createEpisodeMulticam.applescript";
        var launched = window.cep.process.createProcess(
            "/usr/bin/osascript",
            scriptPath,
            sequenceName
        );
        if (!launched || launched.err !== 0 || !launched.data) {
            return { ok: false, message: "Could not start the macOS multicam helper." };
        }
        var helper = { ok: true, pid: launched.data, stderr: "" };
        try {
            window.cep.process.stderr(helper.pid, function (chunk) {
                if (typeof chunk === "string") {
                    helper.stderr += chunk;
                } else if (chunk && chunk.data) {
                    helper.stderr += chunk.data;
                }
            });
        } catch (e) {}
        return helper;
    }

    var OMF_HELPER_ERROR_FILE = "/tmp/unscripted-omf-error.txt";

    // CEP drops every osascript stderr chunk after the first, which is only
    // the "script:offset:offset:" prefix, so the helper also writes its
    // failure reason here.
    function readOMFHelperErrorFile() {
        try {
            var read = window.cep.fs.readFile(OMF_HELPER_ERROR_FILE);
            if (read && read.err === 0 && read.data) {
                return String(read.data).replace(/\s+/g, " ").trim();
            }
        } catch (e) {}
        return "";
    }

    function launchFirstDraftOMFHelper(prepared) {
        if (!window.cep || !window.cep.process ||
                typeof window.cep.process.createProcess !== "function") {
            return { ok: false, message: "CEP process automation is unavailable." };
        }
        var extensionPath = cs.getSystemPath(SystemPath.EXTENSION);
        var scriptPath = extensionPath + "/client/scripts/exportFirstDraftOMF.applescript";
        try {
            window.cep.fs.deleteFile(OMF_HELPER_ERROR_FILE);
        } catch (e) {}
        var launched = window.cep.process.createProcess(
            "/usr/bin/osascript",
            scriptPath,
            prepared.omfTitle,
            prepared.omfFolder,
            prepared.omfFileName,
            prepared.omfPath,
            OMF_HELPER_ERROR_FILE
        );
        if (!launched || launched.err !== 0 || !launched.data) {
            return { ok: false, message: "Could not start Premiere's native OMF export." };
        }
        var helper = { ok: true, pid: launched.data, stderr: "" };
        try {
            window.cep.process.stderr(helper.pid, function (chunk) {
                if (typeof chunk === "string") {
                    helper.stderr += chunk;
                } else if (chunk && chunk.data) {
                    helper.stderr += chunk.data;
                }
            });
        } catch (e) {}
        return helper;
    }

    function launchAMEApplication() {
        if (!window.cep || !window.cep.process ||
                typeof window.cep.process.createProcess !== "function") {
            return { ok: false, message: "CEP process automation is unavailable." };
        }
        var launched = window.cep.process.createProcess(
            "/usr/bin/open",
            "-b",
            "com.adobe.ame.application.26"
        );
        if (!launched || launched.err !== 0) {
            return {
                ok: false,
                message: "macOS could not launch Adobe Media Encoder."
            };
        }
        return { ok: true };
    }

    function launchTalkTrackHelper(layout) {
        if (!window.cep || !window.cep.process ||
                typeof window.cep.process.createProcess !== "function") {
            return { ok: false, message: "CEP process automation is unavailable." };
        }
        var extensionPath = cs.getSystemPath(SystemPath.EXTENSION);
        var scriptPath = extensionPath + "/client/scripts/prepareTalkTracks.applescript";
        var launched = window.cep.process.createProcess(
            "/usr/bin/osascript",
            scriptPath,
            String(layout.videoTracksToAdd),
            String(layout.audioTracksToAdd),
            String(layout.audioAfterTrack)
        );
        if (!launched || launched.err !== 0 || !launched.data) {
            return { ok: false, message: "Could not start the TALK track helper." };
        }
        var helper = { ok: true, pid: launched.data, stderr: "" };
        try {
            window.cep.process.stderr(helper.pid, function (chunk) {
                if (typeof chunk === "string") {
                    helper.stderr += chunk;
                } else if (chunk && chunk.data) {
                    helper.stderr += chunk.data;
                }
            });
        } catch (e) {}
        return helper;
    }

    function helperIsRunning(pid) {
        try {
            var status = window.cep.process.isRunning(pid);
            return !!(status && status.err === 0 && status.data);
        } catch (e) {
            return false;
        }
    }

    function helperErrorDetail(stderr, fallback) {
        var detail = String(stderr || "").replace(/\s+/g, " ").trim();
        // osascript prefixes its message with the script path and the character
        // range of the failing statement. On its own that prefix tells the
        // editor nothing, so drop it and keep only the message.
        detail = detail.replace(/^\S*\.applescript:(\d+:\d+:)?\s*/, "").trim();
        if (!detail) {
            return fallback;
        }
        return detail;
    }

    function waitForFirstDraftOMFHelper(helper, callback, attempt) {
        var currentAttempt = attempt || 0;
        if (!helperIsRunning(helper.pid)) {
            window.setTimeout(function () {
                var reportedError = readOMFHelperErrorFile();
                if (reportedError) {
                    callback({
                        ok: false,
                        message: "Native OMF export failed: " + reportedError,
                        log: ""
                    });
                } else if (helper.stderr) {
                    callback({
                        ok: false,
                        message: "Native OMF export failed: " +
                            helperErrorDetail(helper.stderr,
                                "Premiere did not complete the native OMF export."),
                        log: ""
                    });
                } else {
                    callback({ ok: true, message: "Native OMF export complete.", log: "" });
                }
            // CEP occasionally delivers osascript's final stderr chunk after
            // the process has already disappeared. Give it a full second so
            // native-dialog failures retain their actionable AppleScript text.
            }, 1000);
            return;
        }
        // Copy Complete Audio Files can take substantially longer for long,
        // 16-channel poly-WAV sources. The AppleScript helper verifies both
        // the finished OMF and Premiere's progress window before it exits.
        if (currentAttempt === 3000 || currentAttempt === 6000 ||
                currentAttempt === 12000 || currentAttempt === 18000 ||
                currentAttempt === 24000) {
            appendLog("   Premiere is still exporting the native OMF…");
        }
        if (currentAttempt >= 27000) {
            terminateProcess(helper.pid);
            callback({
                ok: false,
                message: "Timed out after 45 minutes while Premiere exported " +
                    "the native OMF.",
                log: ""
            });
            return;
        }
        window.setTimeout(function () {
            waitForFirstDraftOMFHelper(helper, callback, currentAttempt + 1);
        }, 100);
    }

    function runFirstDraftOMFWorkflow() {
        setBusy(true);
        setStatus("Preparing OMF audio export…", "busy");
        appendLog("▶ Exporting OMF audio");
        evalHost("up_prepareFirstDraftOMFExport()", function (prepared) {
            appendLogMulti(prepared.log);
            if (!prepared.ok) {
                setStatus(prepared.message, "err");
                appendLog("✖ " + prepared.message);
                setBusy(false);
                return;
            }
            if (!isMacOS()) {
                var unsupported = "Native OMF automation currently requires macOS.";
                setStatus(unsupported, "err");
                appendLog("✖ " + unsupported);
                setBusy(false);
                return;
            }

            setStatus("Exporting native OMF…", "busy");
            var helper = launchFirstDraftOMFHelper(prepared);
            if (!helper.ok) {
                setStatus(helper.message, "err");
                appendLog("✖ " + helper.message);
                setBusy(false);
                return;
            }
            waitForFirstDraftOMFHelper(helper, function (omfResult) {
                if (!omfResult.ok) {
                    setStatus(omfResult.message, "err");
                    appendLog("✖ " + omfResult.message);
                    setBusy(false);
                    return;
                }
                appendLog("✔ " + omfResult.message);
                setStatus("Verifying OMF audio…", "busy");
                evalHost("up_finalizeFirstDraftOMFExport()", function (finalized) {
                    appendLogMulti(finalized.log);
                    if (!finalized.ok) {
                        setStatus(finalized.message, "err");
                        appendLog("✖ " + finalized.message);
                        setBusy(false);
                        return;
                    }
                    setStatus(finalized.message, "ok");
                    appendLog("✔ " + finalized.message);
                    setBusy(false);
                });
            });
        });
    }

    function runFirstDraftMP4Workflow() {
        setBusy(true);
        setStatus("Preparing draft MP4…", "busy");
        appendLog("▶ Queueing draft MP4");
        evalHost("up_prepareFirstDraftMP4Export()", function (prepared) {
            appendLogMulti(prepared.log);
            if (!prepared.ok) {
                setStatus(prepared.message, "err");
                appendLog("✖ " + prepared.message);
                setBusy(false);
                return;
            }

            var nativeLaunch = launchAMEApplication();
            if (!nativeLaunch.ok) {
                appendLog("WARNING: " + nativeLaunch.message);
            } else {
                appendLog("Requested native Adobe Media Encoder launch.");
            }
            setStatus("Launching Adobe Media Encoder…", "busy");
            window.setTimeout(function () {
                queueFirstDraftMP4(0);
            }, 3000);
        });
    }

    function queueFirstDraftMP4(attempt) {
        var currentAttempt = attempt || 0;
        evalHost("up_queueFirstDraftMP4()", function (queued) {
            if (queued.ok) {
                appendLogMulti(queued.log);
                setStatus(queued.message, "ok");
                appendLog("✔ " + queued.message);
                setBusy(false);
                return;
            }

            if (currentAttempt < 60 &&
                    /not ready to accept/i.test(String(queued.message || ""))) {
                if (currentAttempt > 0 && currentAttempt % 10 === 0) {
                    appendLog("   Waiting for Adobe Media Encoder…");
                }
                window.setTimeout(function () {
                    queueFirstDraftMP4(currentAttempt + 1);
                }, 1000);
                return;
            }

            appendLogMulti(queued.log);
            var message = currentAttempt >= 60 ?
                "Adobe Media Encoder did not become ready within 60 seconds. " +
                    "The draft MP4 was not queued." :
                queued.message;
            setStatus(message, "err");
            appendLog("✖ " + message);
            setBusy(false);
        });
    }

    function waitForAudioPresetHelper(helper, presetName, callback, attempt) {
        var currentAttempt = attempt || 0;
        if (!helperIsRunning(helper.pid)) {
            // CEP can deliver stderr in multiple chunks just after process
            // exit. Allow the final chunk to arrive before reporting status.
            window.setTimeout(function () {
                if (helper.stderr) {
                    callback({
                        ok: false,
                        message: "Audio preset helper failed: " + helper.stderr,
                        log: ""
                    });
                } else {
                    callback({
                        ok: true,
                        message: "Applied " + presetName + ".",
                        log: ""
                    });
                }
            }, 300);
            return;
        }
        // Applying an Audio Channels preset is synchronous inside Premiere.
        // A batch of long MXF clips can keep the AppleScript process blocked
        // well beyond the old 25-second limit even though Premiere is still
        // working normally. Allow up to two minutes before treating it as a
        // genuine stall; the helper exits immediately when Premiere finishes.
        if (currentAttempt === 300 || currentAttempt === 600 ||
                currentAttempt === 900) {
            appendLog("   Premiere is still applying " + presetName + "…");
        }
        if (currentAttempt >= 1200) {
            terminateProcess(helper.pid);
            callback({
                ok: false,
                message: "Timed out after two minutes while applying " +
                    presetName + ".",
                log: ""
            });
            return;
        }
        window.setTimeout(function () {
            waitForAudioPresetHelper(helper, presetName, callback, currentAttempt + 1);
        }, 100);
    }

    function runMacAudioPresetStep(mediaType, presetName, callback) {
        evalHost("up_prepareFootageAudioPreset('" + mediaType + "')", function (res) {
            if (!res.ok) {
                callback(res);
                return;
            }
            if (res.message && res.message.indexOf("No " + mediaType.toUpperCase() +
                    " files found") === 0) {
                callback(res);
                return;
            }

            var helper = launchAudioPresetHelper(presetName);
            if (!helper.ok) {
                callback({ ok: false, message: helper.message, log: res.log || "" });
                return;
            }
            waitForAudioPresetHelper(helper, presetName, function (helperResult) {
                helperResult.log = res.log || "";
                callback(helperResult);
            });
        });
    }

    function waitForMulticamHelper(helper, sequenceName, callback, attempt) {
        var currentAttempt = attempt || 0;
        if (!helperIsRunning(helper.pid)) {
            window.setTimeout(function () {
                if (helper.stderr) {
                    var fallback = sequenceName === "TALK track layout" ?
                        "Premiere did not complete Sequence > Add Tracks. " +
                            "Confirm the Timeline is active and retry." :
                        "Premiere did not complete the native multicam dialog.";
                    callback({
                        ok: false,
                        message: (sequenceName === "TALK track layout" ?
                            "TALK track helper failed: " : "Multicam helper failed: ") +
                            helperErrorDetail(helper.stderr, fallback),
                        log: ""
                    });
                } else {
                    callback({
                        ok: true,
                        message: "Submitted " + sequenceName + " to Premiere.",
                        log: ""
                    });
                }
            }, 300);
            return;
        }
        if (currentAttempt >= 450) {
            terminateProcess(helper.pid);
            callback({
                ok: false,
                message: "Timed out while creating " + sequenceName + ".",
                log: ""
            });
            return;
        }
        window.setTimeout(function () {
            waitForMulticamHelper(helper, sequenceName, callback, currentAttempt + 1);
        }, 100);
    }

    function waitForMulticamVerification(groupKey, callback, attempt, maxAttempts) {
        var currentAttempt = attempt || 0;
        var attemptLimit = maxAttempts === undefined ? 600 : maxAttempts;
        evalHost("up_verifyEpisodeMulticam('" + groupKey + "')", function (res) {
            // Audio synchronization across full podcast media can take several
            // minutes before the new source sequence appears in the project.
            if (res.ok || currentAttempt >= attemptLimit) {
                callback(res);
                return;
            }
            window.setTimeout(function () {
                waitForMulticamVerification(
                    groupKey,
                    callback,
                    currentAttempt + 1,
                    attemptLimit
                );
            }, 500);
        });
    }

    function runMulticamGroup(groupKey, callback) {
        evalHost("up_prepareEpisodeMulticam('" + groupKey + "')", function (prepared) {
            appendLogMulti(prepared.log);
            if (!prepared.ok) {
                callback(prepared);
                return;
            }
            if (String(prepared.message || "").indexOf(
                    "Skipped existing multicam source sequence "
                ) === 0) {
                callback(prepared);
                return;
            }

            var nameMatch = String(prepared.message || "").match(/Prepared ([A-Z]+-\d+) with/);
            if (!nameMatch) {
                callback({
                    ok: false,
                    message: "Could not determine the prepared multicam sequence name.",
                    log: ""
                });
                return;
            }
            var sequenceName = nameMatch[1];
            var helper = launchMulticamHelper(sequenceName);
            if (!helper.ok) {
                callback({ ok: false, message: helper.message, log: "" });
                return;
            }

            waitForMulticamHelper(helper, sequenceName, function (helperResult) {
                if (helperResult.ok) {
                    appendLog("\u2714 " + helperResult.message);
                }
                // Premiere may successfully accept the dialog and begin audio
                // synchronization even if macOS reports an accessibility error
                // while the dialog is closing. The project sequence is the
                // authoritative result, so verify it before treating stderr as
                // a failed operation.
                waitForMulticamVerification(
                    groupKey,
                    function (verified) {
                        if (verified.ok) {
                            if (!helperResult.ok) {
                                appendLog("   WARNING: The macOS helper reported an " +
                                    "error after Premiere accepted the multicam job.");
                            }
                            callback(verified);
                            return;
                        }
                        callback(helperResult.ok ? verified : helperResult);
                    },
                    0,
                    helperResult.ok ? 600 : 20
                );
            });
        });
    }

    function runTalkPostProcessing(callback) {
        evalHost("up_prepareTalkTrackLayout()", function (layout) {
            appendLogMulti(layout.log);
            if (!layout.ok) {
                callback(layout);
                return;
            }

            function finalizeLayout() {
                function runPlacementPass(attempt) {
                    evalHost("up_finalizeTalkMulticam()", function (pass) {
                        var waiting = pass.ok && String(pass.message || "") ===
                            "Waiting for Premiere to refresh TALK placements.";
                        if (!waiting || attempt >= 5) {
                            if (waiting) {
                                pass.ok = false;
                                pass.message = "Premiere did not refresh the staged " +
                                    "TALK placements. Original WAV clips were preserved; " +
                                    "close and reopen the TALK timeline, then retry.";
                            }
                            callback(pass);
                            return;
                        }
                        appendLogMulti(pass.log);
                        appendLog("   Premiere refresh pass " + (attempt + 1) + "/5…");
                        window.setTimeout(function () {
                            runPlacementPass(attempt + 1);
                        }, 1200);
                    });
                }
                window.setTimeout(function () { runPlacementPass(0); }, 400);
            }

            if (!layout.trackSetupNeeded) {
                appendLog("\u2714 " + layout.message);
                finalizeLayout();
                return;
            }

            appendLog("   " + layout.message);
            var helper = launchTalkTrackHelper(layout);
            if (!helper.ok) {
                callback(helper);
                return;
            }
            waitForMulticamHelper(helper, "TALK track layout", function (helperResult) {
                waitForPreparedTalkLayout(function (rechecked) {
                    if (rechecked.ok && !rechecked.trackSetupNeeded) {
                        if (!helperResult.ok) {
                            appendLog("   WARNING: The macOS helper reported an " +
                                "error after Premiere created the TALK tracks.");
                        }
                        appendLog("\u2714 Prepared V1-V5; existing audio tracks retained.");
                        finalizeLayout();
                    } else {
                        callback(helperResult.ok ? rechecked : helperResult);
                    }
                });
            });
        });
    }

    function waitForPreparedTalkLayout(callback, attempt) {
        var currentAttempt = attempt || 0;
        evalHost("up_prepareTalkTrackLayout()", function (layout) {
            if ((layout.ok && !layout.trackSetupNeeded) || currentAttempt >= 20) {
                callback(layout);
                return;
            }
            window.setTimeout(function () {
                waitForPreparedTalkLayout(callback, currentAttempt + 1);
            }, 500);
        });
    }

    function runEpisodeMulticamWorkflow() {
        if (!isMacOS()) {
            setStatus("Automatic multicam setup currently requires macOS.", "err");
            appendLog("\u2716 Automatic multicam setup currently requires macOS.");
            return;
        }

        setBusy(true);
        setStatus("Discovering episode multicams\u2026", "busy");
        appendLog("\u25B6 Creating INTRO and TALK multicam sequences");

        evalHost("up_previewEpisodeMulticams()", function (preview) {
            appendLogMulti(preview.log);
            if (!preview.ok) {
                setStatus(preview.message, "err");
                appendLog("\u2716 " + preview.message);
                setBusy(false);
                return;
            }
            appendLog("\u2714 " + preview.message);
            setStatus("Creating INTRO multicam\u2026", "busy");

            runMulticamGroup("intro", function (introResult) {
                appendLogMulti(introResult.log);
                if (!introResult.ok) {
                    setStatus(introResult.message, "err");
                    appendLog("\u2716 " + introResult.message);
                    setBusy(false);
                    return;
                }
                appendLog("\u2714 " + introResult.message);
                setStatus("Creating TALK multicam\u2026", "busy");

                runMulticamGroup("talk", function (talkResult) {
                    appendLogMulti(talkResult.log);
                    if (!talkResult.ok) {
                        setStatus(talkResult.message, "err");
                        appendLog("\u2716 " + talkResult.message);
                        setBusy(false);
                        return;
                    }
                    appendLog("\u2714 " + talkResult.message);
                    setStatus("Opening multicam timelines\u2026", "busy");
                    evalHost("up_openEpisodeMulticams()", function (opened) {
                        appendLogMulti(opened.log);
                        if (!opened.ok) {
                            setStatus(opened.message, "err");
                            appendLog("\u2716 " + opened.message);
                            refreshSetupStatusSoon();
                            setBusy(false);
                            return;
                        }
                        appendLog("\u2714 " + opened.message);
                        setStatus("Applying Lumetri to multicam clips…", "busy");
                        evalHost("up_applyLumetriEpisodeMulticams()", function (colored) {
                            appendLogMulti(colored.log);
                            if (!colored.ok) {
                                setStatus(colored.message, "err");
                                appendLog("\u2716 " + colored.message);
                                refreshSetupStatusSoon();
                                setBusy(false);
                            } else {
                                appendLog("\u2714 " + colored.message);
                                setStatus("Analyzing both multicam camera groups…", "busy");
                                window.UnscriptedIntelligentColor
                                    .autoAnalyzeEpisodeMulticams()
                                    .then(function (colorResult) {
                                        var done = "INTRO and TALK multicams are ready with intelligent color.";
                                        appendLogMulti(colorResult.log);
                                        setStatus(done, "ok");
                                        appendLog("\u2714 " + done);
                                        refreshSetupStatusSoon();
                                        window.setTimeout(refreshEpisodeSetupStatus, 1800);
                                        setBusy(false);
                                    }).catch(function (colorError) {
                                        var message = "Multicams are ready, but automatic camera color failed: " +
                                            colorError.message;
                                        setStatus(message, "err");
                                        appendLog("\u2716 " + message);
                                        refreshSetupStatusSoon();
                                        setBusy(false);
                                    });
                            }
                        });
                    });
                });
            });
        });
    }

    function runFinishTalkWorkflow() {
        if (!isMacOS()) {
            setStatus("Automatic TALK finishing currently requires macOS.", "err");
            appendLog("\u2716 Automatic TALK finishing currently requires macOS.");
            return;
        }
        setBusy(true);
        setStatus("Finishing TALK layout\u2026", "busy");
        appendLog("\u25B6 Finishing TALK audio and Zencastr layout");
        runTalkPostProcessing(function (result) {
            appendLogMulti(result.log);
            if (!result.ok) {
                setStatus(result.message, "err");
                appendLog("\u2716 " + result.message);
            } else {
                setStatus(result.message, "ok");
                appendLog("\u2714 " + result.message);
            }
            setBusy(false);
        });
    }

    function runMacAudioPresetSequence(callback) {
        appendLog("\u25B6 Configuring footage audio with saved presets");

        runMacAudioPresetStep("mxf", "Unscripted-MXF1", function (mxfResult) {
            appendLogMulti(mxfResult.log);
            if (!mxfResult.ok) {
                callback(mxfResult);
                return;
            }
            appendLog("\u2714 " + mxfResult.message);

            runMacAudioPresetStep("wav", "Unscripted-WAV3", function (wavResult) {
                appendLogMulti(wavResult.log);
                if (!wavResult.ok) {
                    callback(wavResult);
                } else {
                    var done = "Footage audio configured with Unscripted-MXF1 and " +
                        "Unscripted-WAV3.";
                    appendLog("\u2714 " + wavResult.message);
                    callback({ ok: true, message: done, log: "" });
                }
            });
        });
    }

    function runEpisodeIdentityStep(callback) {
        evalHost("up_applyEpisodeIdentity()", callback);
    }

    function runImportAndConfigureWorkflow() {
        setBusy(true);
        setStatus("Applying episode number and sequence name\u2026", "busy");
        appendLog("\u25B6 Preparing episode identity, footage, and audio");

        runEpisodeIdentityStep(function (identity) {
            appendLogMulti(identity.log);
            if (!identity.ok) {
                setStatus(identity.message, "err");
                appendLog("\u2716 " + identity.message);
                setBusy(false);
                refreshSetupStatusSoon();
                return;
            }
            appendLog("\u2714 " + identity.message);
            setStatus("Importing footage\u2026", "busy");

            evalHost("up_importFootage()", function (imported) {
            appendLogMulti(imported.log);
            if (!imported.ok) {
                setStatus(imported.message, "err");
                appendLog("\u2716 " + imported.message);
                setBusy(false);
                refreshSetupStatusSoon();
                return;
            }
            appendLog("\u2714 " + imported.message);
            setStatus("Configuring MXF/WAV audio\u2026", "busy");

            function finishAudio(audioResult) {
                appendLogMulti(audioResult.log);
                if (!audioResult.ok) {
                    setStatus(audioResult.message, "err");
                    appendLog("\u2716 " + audioResult.message);
                    setBusy(false);
                    refreshSetupStatusSoon();
                    return;
                }
                appendLog("\u2714 " + audioResult.message);
                evalHost("up_applyFootageColorLabels()", function (labels) {
                    appendLogMulti(labels.log);
                    if (!labels.ok) {
                        appendLog("   WARNING: " + labels.message);
                    }
                    var done = "Episode identity, footage, and audio are ready.";
                    setStatus(done, "ok");
                    appendLog("\u2714 " + done);
                    setBusy(false);
                    refreshSetupStatusSoon();
                });
            }

            if (isMacOS()) {
                runMacAudioPresetSequence(finishAudio);
            } else {
                evalHost("up_configureFootageAudio()", finishAudio);
            }
            });
        });
    }

    // ---- Auto Cut ---------------------------------------------------------

    var NODE_CANDIDATES = [
        "/opt/homebrew/bin/node",
        "/usr/local/bin/node",
        "/opt/local/bin/node",
        "/usr/bin/node"
    ];

    var AUTO_CUT_CHUNK = 25;

    function fileExists(filePath) {
        try {
            var stat = window.cep.fs.stat(filePath);
            return !!(stat && stat.err === 0);
        } catch (e) {
            return false;
        }
    }

    function resolveNodePath() {
        for (var i = 0; i < NODE_CANDIDATES.length; i++) {
            if (fileExists(NODE_CANDIDATES[i])) { return NODE_CANDIDATES[i]; }
        }
        return null;
    }

    /**
     * The analyzer emits newline-delimited JSON. CEP hands back arbitrary
     * chunks, so lines are buffered until they are complete.
     */
    function launchAutoCutAnalyzer(inspect, onEvent, onExit) {
        var extensionPath = cs.getSystemPath(SystemPath.EXTENSION);
        var nodePath = resolveNodePath();
        if (!nodePath) {
            onExit("Node.js was not found. Install it with: brew install node");
            return;
        }

        var launched = window.cep.process.createProcess(
            nodePath,
            extensionPath + "/scripts/autocut/analyze.js",
            inspect.jobPath,
            inspect.planPath,
            extensionPath + "/config/autocut.json"
        );
        if (!launched || launched.err !== 0 || !launched.data) {
            onExit("Could not start the Auto Cut analyzer.");
            return;
        }

        var pid = launched.data;
        var buffer = "";
        var stderr = "";
        var settled = false;

        function consume(text) {
            buffer += text;
            var newline = buffer.indexOf("\n");
            while (newline !== -1) {
                var line = buffer.substring(0, newline).replace(/\r$/, "");
                buffer = buffer.substring(newline + 1);
                if (line) {
                    try { onEvent(JSON.parse(line)); } catch (e) { appendLog("   " + line); }
                }
                newline = buffer.indexOf("\n");
            }
        }

        try {
            window.cep.process.stdout(pid, function (chunk) {
                consume(typeof chunk === "string" ? chunk : (chunk && chunk.data) || "");
            });
            window.cep.process.stderr(pid, function (chunk) {
                stderr += typeof chunk === "string" ? chunk : (chunk && chunk.data) || "";
            });
        } catch (e) {}

        function poll(attempt) {
            if (helperIsRunning(pid)) {
                if (attempt >= 36000) {
                    terminateProcess(pid);
                    if (!settled) { settled = true; onExit("Auto Cut analysis timed out."); }
                    return;
                }
                window.setTimeout(function () { poll(attempt + 1); }, 100);
                return;
            }
            // Let the last stdout chunk land before deciding how it ended.
            window.setTimeout(function () {
                if (settled) { return; }
                settled = true;
                consume(buffer.indexOf("\n") === -1 ? "\n" : "");
                onExit(stderr.trim() ? stderr.trim().split("\n").pop() : null);
            }, 600);
        }

        poll(0);
    }

    function applyAutoCutChunk(fromIndex, total) {
        evalHost("up_autoCutApplyChunk(" + fromIndex + ", " + AUTO_CUT_CHUNK + ")",
            function (chunk) {
                appendLogMulti(chunk.log);
                if (!chunk.ok) {
                    setStatus(chunk.message, "err");
                    appendLog("\u2716 " + chunk.message);
                    setBusy(false);
                    return;
                }
                setStatus("Building shot " + chunk.nextIndex + " of " + total + "\u2026",
                    "busy");
                if (!chunk.done) {
                    window.setTimeout(function () {
                        applyAutoCutChunk(chunk.nextIndex, total);
                    }, 0);
                    return;
                }
                var done = "Auto Cut placed " + total + " shots on the top video track.";
                setStatus(done, "ok");
                appendLog("\u2714 " + done);
                appendLog("   Delete that track's clips to undo, then re-run to try " +
                    "different rules from config/autocut.json.");
                setBusy(false);
            });
    }

    function runAutoCutWorkflow() {
        setBusy(true);
        setStatus("Reading the timeline\u2026", "busy");
        appendLog("\u25B6 Auto Cut");

        evalHost("up_autoCutInspect()", function (inspect) {
            appendLogMulti(inspect.log);
            if (!inspect.ok) {
                setStatus(inspect.message, "err");
                appendLog("\u2716 " + inspect.message);
                setBusy(false);
                return;
            }
            if (!isMacOS()) {
                var unsupported = "Auto Cut currently requires macOS.";
                setStatus(unsupported, "err");
                appendLog("\u2716 " + unsupported);
                setBusy(false);
                return;
            }

            setStatus("Listening to the microphones\u2026", "busy");
            var result = null;

            launchAutoCutAnalyzer(inspect, function (event) {
                if (event.event === "progress") {
                    setStatus(event.message, "busy");
                    appendLog("   " + event.message);
                } else if (event.event === "result") {
                    result = event;
                }
            }, function (error) {
                if (!result) {
                    var message = error || "The Auto Cut analyzer stopped unexpectedly.";
                    setStatus(message, "err");
                    appendLog("\u2716 " + message);
                    setBusy(false);
                    return;
                }
                if (!result.ok) {
                    setStatus(result.message, "err");
                    appendLog("\u2716 " + result.message);
                    setBusy(false);
                    return;
                }

                for (var s = 0; s < result.speakers.length; s++) {
                    var speaker = result.speakers[s];
                    appendLog("   " + speaker.label + ": " +
                        Math.round(speaker.speakingSeconds) + "s speaking.");
                }
                appendLog("   " + result.summary.cutCount + " shots, average " +
                    result.summary.averageShotSeconds.toFixed(1) + "s.");
                for (var h = 0; h < result.summary.shots.length; h++) {
                    var share = result.summary.shots[h];
                    appendLog("   " + share.shot + ": " +
                        Math.round(share.share * 100) + "% of screen time.");
                }

                setStatus("Building the cut\u2026", "busy");
                evalHost("up_autoCutBegin()", function (begin) {
                    appendLogMulti(begin.log);
                    if (!begin.ok) {
                        setStatus(begin.message, "err");
                        appendLog("\u2716 " + begin.message);
                        setBusy(false);
                        return;
                    }
                    applyAutoCutChunk(0, begin.count);
                });
            });
        });
    }

    els.markClips.addEventListener("click", function () {
        runTask("Marking clips", "up_markClips()");
    });

    els.autoCut.addEventListener("click", function () {
        runAutoCutWorkflow();
    });

    els.importFootage.addEventListener("click", function () {
        runImportAndConfigureWorkflow();
    });

    els.createMulticams.addEventListener("click", function () {
        runEpisodeMulticamWorkflow();
    });

    els.finishTalk.addEventListener("click", function () {
        runFinishTalkWorkflow();
    });

    els.exportDraftMP4.addEventListener("click", function () {
        runFirstDraftMP4Workflow();
    });

    els.exportOMF.addEventListener("click", function () {
        runFirstDraftOMFWorkflow();
    });

    els.render.addEventListener("click", function () {
        runTask("Queueing final exports", "up_renderUnscripted()");
    });

    els.clearLog.addEventListener("click", function () {
        els.log.textContent = "";
        setStatus("Ready.");
    });

    els.toggleLog.addEventListener("click", function () {
        var expanded = els.app.classList.toggle("is-log-expanded");
        els.toggleLog.textContent = expanded ? "Show Setup" : "Expand Log";
        els.toggleLog.title = expanded ? "Show episode setup actions" :
            "Expand activity log";
        if (expanded) { els.log.scrollTop = els.log.scrollHeight; }
    });

    setStatus("Ready.");
    appendLog("Unscripted-Podcast panel loaded.");
    try {
        cs.addEventListener("com.smart.camera.color.applied",
            refreshEpisodeSetupStatus);
    } catch (colorEventError) {}
    window.addEventListener("focus", refreshEpisodeSetupStatus);
    refreshEpisodeSetupStatus();
})();
