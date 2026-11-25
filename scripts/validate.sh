#!/usr/bin/env bash

set -eu

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
temp_dir="$(mktemp -d)"
trap 'rm -rf "$temp_dir"' EXIT

cd "$repo_root"

command -v node >/dev/null 2>&1 || {
    echo "error: Node.js is required for JavaScript validation." >&2
    exit 1
}

command -v xmllint >/dev/null 2>&1 || {
    echo "error: xmllint is required for manifest validation." >&2
    exit 1
}

echo "Checking panel JavaScript..."
node --check client/js/main.js
for source in client/js/auto-color/*.js scripts/autocut/*.js; do
    node --check "$source"
done

echo "Checking ExtendScript task modules..."
for source in host/episodeIdentity.jsx host/markClips.jsx host/renderUnscripted.jsx host/episodeSetup.jsx host/multicamSetup.jsx host/colorSetup.jsx host/intelligentColor.jsx host/collectEpisode.jsx host/exportFirstDraft.jsx host/autoCut.jsx; do
    target="$temp_dir/$(basename "$source" .jsx).js"
    cp "$source" "$target"
    node --check "$target"
done

echo "Checking Python color engine..."
python3 -m py_compile python/*.py

echo "Testing multicam discovery and Zencastr proxy placement..."
node tests/multicamSetup.test.js

echo "Testing episode setup indicators and footage labels..."
node tests/episodeSetupStatus.test.js

echo "Testing episode graphic and LowRes identity..."
node tests/episodeIdentity.test.js

echo "Testing multicam Lumetri application..."
node tests/colorSetup.test.js

echo "Testing intelligent camera grouping and Lumetri values..."
node tests/intelligentColor.test.js

echo "Testing conservative cross-camera matching..."
node tests/cameraMatcher.test.js

echo "Testing first-draft native OMF and MP4 queue workflow..."
node tests/exportFirstDraft.test.js

echo "Testing collect-before-final-export workflow..."
node tests/renderUnscripted.test.js

echo "Testing Mark Clips range validation and undo..."
node tests/markClips.test.js

echo "Testing Auto Cut speaker detection and shot selection..."
node tests/autoCut.test.js

echo "Checking CEP manifest..."
xmllint --noout CSXS/manifest.xml

echo "Checking required entry points..."
test -f client/index.html
test -f client/scripts/applyAudioChannelPreset.applescript
test -f client/scripts/createEpisodeMulticam.applescript
test -f client/scripts/prepareTalkTracks.applescript
test -f client/scripts/exportFirstDraftOMF.applescript
test -f host/index.jsx
test -f host/autoCut.jsx
test -f config/autocut.json
test -f scripts/autocut/analyze.js
test -f host/colorSetup.jsx
test -f host/intelligentColor.jsx
test -f python/server.py
test -f python/requirements.txt
grep -q 'function up_detectClipCount' host/markClips.jsx
grep -q 'function up_applyLumetriEpisodeMulticams' host/colorSetup.jsx
grep -q 'function up_prepareIntelligentColorAnalysis' host/intelligentColor.jsx
grep -q 'id="btnAnalyzeCameraGroups"' client/index.html
grep -q 'id="btnAutoCut"' client/index.html
grep -q 'function up_autoCutInspect' host/autoCut.jsx
grep -q 'autoCut.jsx' host/index.jsx
grep -q '<MainPath>./client/index.html</MainPath>' CSXS/manifest.xml
grep -q '<ScriptPath>./host/index.jsx</ScriptPath>' CSXS/manifest.xml
grep -q 'Choose a preset audio channel configuration' client/scripts/applyAudioChannelPreset.applescript
grep -q 'Unscripted-MXF1' client/js/main.js
grep -q 'Unscripted-WAV3' client/js/main.js
grep -q 'Create Multi-Camera Source Sequence' client/scripts/createEpisodeMulticam.applescript
grep -q 'Add Tracks' client/scripts/prepareTalkTracks.applescript

echo "Validation passed."
