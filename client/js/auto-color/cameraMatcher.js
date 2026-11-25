(function (root, factory) {
    "use strict";
    var api = factory();
    if (typeof module === "object" && module.exports) { module.exports = api; }
    else { root.UnscriptedCameraMatcher = api; }
}(this, function () {
    "use strict";

    var LIMITS = {
        exposure: [-0.75, 0.45],
        contrast: [-10, 12],
        highlights: [-45, 5],
        shadows: [-5, 35],
        whites: [-12, 12],
        blacks: [-10, 8],
        temperature: [-18, 18],
        tint: [-14, 14],
        saturation: [96, 106]
    };

    function number(value, fallback) {
        value = Number(value);
        return isFinite(value) ? value : fallback;
    }

    function clamp(value, minimum, maximum) {
        return Math.max(minimum, Math.min(maximum, value));
    }

    function rounded(value, places) {
        var scale = Math.pow(10, places);
        return Math.round(value * scale) / scale;
    }

    function median(values) {
        var usable = values.filter(function (value) { return isFinite(Number(value)); })
            .map(Number).sort(function (a, b) { return a - b; });
        if (!usable.length) { return 0; }
        var middle = Math.floor(usable.length / 2);
        return usable.length % 2 ? usable[middle] :
            (usable[middle - 1] + usable[middle]) / 2;
    }

    function uniqueStrings(collections) {
        var seen = {};
        var result = [];
        collections.forEach(function (collection) {
            (collection || []).forEach(function (item) {
                var text = String(item || "");
                if (text && !seen[text]) { seen[text] = true; result.push(text); }
            });
        });
        return result;
    }

    function medianObject(objects) {
        var keys = {};
        var result = {};
        objects.forEach(function (object) {
            Object.keys(object || {}).forEach(function (key) { keys[key] = true; });
        });
        Object.keys(keys).forEach(function (key) {
            var values = objects.map(function (object) { return object && object[key]; });
            result[key] = rounded(median(values), 4);
        });
        return result;
    }

    /** Collapse several frames from one camera into a robust camera analysis. */
    function aggregateAnalyses(analyses) {
        if (!analyses || !analyses.length) { throw new Error("No camera analyses were returned."); }
        var first = analyses[0];
        var metadata = first.media_metadata || {};
        for (var i = 1; i < analyses.length; i++) {
            var candidate = analyses[i].media_metadata || {};
            if (candidate.normalization_required) { metadata.normalization_required = true; }
        }
        return {
            ok: true,
            schema_version: first.schema_version || "1.0",
            analyzer: String(first.analyzer || "opencv-deterministic-v1") + "-multiframe",
            recommendations: medianObject(analyses.map(function (item) {
                return item.recommendations || {};
            })),
            metrics: medianObject(analyses.map(function (item) { return item.metrics || {}; })),
            confidence: rounded(median(analyses.map(function (item) {
                return number(item.confidence, 0);
            })), 2),
            warnings: uniqueStrings(analyses.map(function (item) { return item.warnings; })),
            media_metadata: metadata,
            sample_count: analyses.length
        };
    }

    function safeRecommendation(name, value) {
        var limit = LIMITS[name];
        return rounded(clamp(number(value, name === "saturation" ? 100 : 0),
            limit[0], limit[1]), name === "exposure" ? 2 : 1);
    }

    function extension(group) {
        var value = String(group.media_path || group.representative_name || "");
        var match = value.toLowerCase().match(/\.([a-z0-9]+)$/);
        return match ? match[1] : "";
    }

    function groupIdentity(group) {
        return (String(group.label || "") + " " +
            String(group.representative_name || "")).toUpperCase();
    }

    function isNamedWide(group) {
        var identity = groupIdentity(group);
        return /(?:^|[-_\s])WIDE(?:$|[-_\s])/.test(identity);
    }

    function isCam1(group) {
        return /(?:^|[-_\s])CAM(?:ERA)?[-_\s]*1(?:$|[-_\s])/.test(groupIdentity(group));
    }

    function conservativeStandalone(group) {
        var analysis = group.analysis;
        var raw = analysis.recommendations;
        var matched = {};
        Object.keys(LIMITS).forEach(function (name) {
            matched[name] = safeRecommendation(name, raw[name]);
        });
        analysis.raw_recommendations = raw;
        analysis.recommendations = matched;
        analysis.camera_match = {
            enabled: false,
            mode: "standalone",
            camera_count: 1
        };
    }

    /**
     * Match cameras to common predicted luminance and saturation targets.
     * Different source cameras retain different correction values; the target
     * appearance, rather than the numeric Lumetri settings, is shared.
     */
    function matchGroups(groups) {
        var usable = (groups || []).filter(function (group) {
            return group.analysis && group.analysis.recommendations;
        });
        if (!usable.length) { return groups || []; }

        var studio = usable.filter(function (group) { return extension(group) === "mxf"; });
        var standalone = usable.filter(function (group) { return extension(group) !== "mxf"; });
        standalone.forEach(conservativeStandalone);
        if (!studio.length) { return groups; }

        var reference = null;
        for (var r = 0; r < studio.length; r++) {
            if (isNamedWide(studio[r])) { reference = studio[r]; break; }
        }
        if (!reference) {
            for (var c = 0; c < studio.length; c++) {
                if (isCam1(studio[c])) { reference = studio[c]; break; }
            }
        }
        if (!reference) { reference = studio[0]; }

        var referenceMetrics = reference.analysis.metrics || {};
        var referenceCorrection = reference.analysis.recommendations || {};
        var referenceLuma = Math.max(0.02,
            number(referenceMetrics.median_luma, 0.36));
        var lumaTarget = clamp(referenceLuma * Math.pow(2,
            number(referenceCorrection.exposure, 0)), 0.30, 0.40);
        var referenceSaturation = Math.max(0.05,
            number(referenceMetrics.mean_saturation, 0.34));
        var saturationTarget = clamp(referenceSaturation *
            number(referenceCorrection.saturation, 100) / 100, 0.30, 0.36);

        var names = ["contrast", "highlights", "shadows", "whites", "blacks"];
        var sharedTone = {};
        names.forEach(function (name) {
            sharedTone[name] = number(referenceCorrection[name], 0);
        });

        studio.forEach(function (group) {
            var analysis = group.analysis;
            var raw = analysis.recommendations;
            var metrics = analysis.metrics || {};
            var matched = {};
            var sourceLuma = Math.max(0.02, number(metrics.median_luma, 0.36));
            var rawExposure = number(raw.exposure, 0);
            var targetExposure = Math.log(lumaTarget / sourceLuma) / Math.LN2;
            // Stay close to the highlight-aware analyzer recommendation while
            // allowing a small adjustment toward the common camera target.
            targetExposure = clamp(targetExposure, rawExposure - 0.35, rawExposure + 0.15);
            matched.exposure = safeRecommendation("exposure", targetExposure);

            names.forEach(function (name) {
                // A light common-treatment blend reduces camera-to-camera tone
                // swings without erasing the source-specific correction.
                var value = number(raw[name], 0) * 0.5 + sharedTone[name] * 0.5;
                matched[name] = safeRecommendation(name, value);
            });
            matched.temperature = safeRecommendation("temperature",
                number(raw.temperature, 0) * 0.9 +
                number(referenceCorrection.temperature, 0) * 0.1);
            matched.tint = safeRecommendation("tint",
                number(raw.tint, 0) * 0.9 +
                number(referenceCorrection.tint, 0) * 0.1);

            var sourceSaturation = Math.max(0.05,
                number(metrics.mean_saturation, 0.34));
            var targetSaturation = saturationTarget / sourceSaturation * 100;
            var rawSaturation = number(raw.saturation, 100);
            targetSaturation = clamp(targetSaturation,
                rawSaturation - 4, rawSaturation + 4);
            matched.saturation = safeRecommendation("saturation", targetSaturation);

            analysis.raw_recommendations = raw;
            analysis.recommendations = matched;
            analysis.camera_match = {
                enabled: true,
                mode: group === reference ? "wide-reference" : "match-to-wide",
                reference_label: String(reference.label || reference.representative_name || "Wide"),
                luminance_target: rounded(lumaTarget, 4),
                saturation_target: rounded(saturationTarget, 4),
                camera_count: studio.length
            };
        });
        return groups;
    }

    return {
        aggregateAnalyses: aggregateAnalyses,
        matchGroups: matchGroups,
        limits: LIMITS
    };
}));
