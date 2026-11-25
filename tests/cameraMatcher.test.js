"use strict";

var assert = require("assert");
var matcher = require("../client/js/auto-color/cameraMatcher.js");

function analysis(luma, saturation, exposure, saturationValue) {
    return {
        schema_version: "1.0",
        analyzer: "test",
        confidence: 0.9,
        warnings: [],
        media_metadata: {},
        metrics: { median_luma: luma, mean_saturation: saturation },
        recommendations: {
            exposure: exposure,
            contrast: 8,
            highlights: -20,
            shadows: 18,
            whites: -4,
            blacks: -3,
            temperature: 2,
            tint: -1,
            saturation: saturationValue
        }
    };
}

var combined = matcher.aggregateAnalyses([
    analysis(0.25, 0.20, 0.4, 106),
    analysis(0.35, 0.30, 0.1, 101),
    analysis(0.45, 0.40, -0.2, 96)
]);
assert.strictEqual(combined.sample_count, 3);
assert.strictEqual(combined.metrics.median_luma, 0.35);
assert.strictEqual(combined.recommendations.saturation, 101);

var groups = [
    { label: "CAM1", representative_name: "SHOW-CAM1.MXF",
        media_path: "/show/SHOW-CAM1.MXF", analysis: analysis(0.33, 0.31, 0.1, 101) },
    { label: "CAM2", representative_name: "SHOW-CAM2.MXF",
        media_path: "/show/SHOW-CAM2.MXF", analysis: analysis(0.20, 0.18, 0.7, 112) },
    { label: "CAM3", representative_name: "SHOW-CAM3.MXF",
        media_path: "/show/SHOW-CAM3.MXF", analysis: analysis(0.48, 0.43, -0.3, 92) },
    { label: "CALL", representative_name: "SHOW-ZENCASTR.mov",
        media_path: "/show/SHOW-ZENCASTR.mov", analysis: analysis(0.18, 0.16, 0.4, 106) }
];
matcher.matchGroups(groups);

groups.forEach(function (group) {
    var values = group.analysis.recommendations;
    assert(values.exposure >= -0.75 && values.exposure <= 0.45);
    assert(values.saturation >= 96 && values.saturation <= 106);
    assert(group.analysis.camera_match);
});

assert.strictEqual(groups[0].analysis.camera_match.mode, "wide-reference");
assert.strictEqual(groups[1].analysis.camera_match.mode, "match-to-wide");
assert.strictEqual(groups[2].analysis.camera_match.mode, "match-to-wide");
assert.strictEqual(groups[3].analysis.camera_match.mode, "standalone");
assert.strictEqual(groups[3].analysis.camera_match.enabled, false);

var correctedLuma = groups.slice(0, 3).map(function (group) {
    return group.analysis.metrics.median_luma *
        Math.pow(2, group.analysis.recommendations.exposure);
});
var sourceSpread = 0.48 - 0.20;
var correctedSpread = Math.max.apply(Math, correctedLuma) -
    Math.min.apply(Math, correctedLuma);
assert(correctedSpread < sourceSpread, "camera matching should reduce luminance spread");

var namedWideGroups = [
    { label: "CAM1", representative_name: "SHOW-CAM1.MXF",
        media_path: "/show/SHOW-CAM1.MXF", analysis: analysis(0.30, 0.30, 0.1, 100) },
    { label: "WIDE", representative_name: "SHOW-WIDE.MXF",
        media_path: "/show/SHOW-WIDE.MXF", analysis: analysis(0.35, 0.32, 0.0, 100) }
];
matcher.matchGroups(namedWideGroups);
assert.strictEqual(namedWideGroups[0].analysis.camera_match.reference_label, "WIDE");
assert.strictEqual(namedWideGroups[1].analysis.camera_match.mode, "wide-reference");

console.log("Camera matching tests passed.");
