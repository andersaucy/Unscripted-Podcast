// After a relink: is the timeline still intact, and is it really on the master?
var out = { project: app.project.name, clips: [], sequence: null };

function walk(item, depth) {
    if (!item || depth > 8) { return; }
    try {
        if (item.children) {
            for (var i = 0; i < item.children.numItems; i++) { walk(item.children[i], depth + 1); }
        }
    } catch (e) {}
    try {
        var p = item.getMediaPath ? item.getMediaPath() : "";
        if (p && p.indexOf("RELINKTEST") !== -1) {
            out.clips.push({
                name: item.name,
                path: p,
                offline: item.isOffline ? item.isOffline() : null
            });
        }
    } catch (e2) {}
}
walk(app.project.rootItem, 0);

for (var s = 0; s < app.project.sequences.numSequences; s++) {
    var seq = app.project.sequences[s];
    if (seq.name !== "RELINKCHECK") { continue; }
    var info = { name: seq.name, video: [], audio: [] };
    try { info.frameSize = seq.frameSizeHorizontal + "x" + seq.frameSizeVertical; } catch (e3) {}
    for (var v = 0; v < seq.videoTracks.numTracks; v++) {
        var tr = seq.videoTracks[v];
        for (var c = 0; c < tr.clips.numItems; c++) {
            var clip = tr.clips[c];
            info.video.push({
                track: v,
                name: clip.name,
                start: clip.start.seconds,
                end: clip.end.seconds,
                duration: clip.duration.seconds,
                mediaPath: clip.projectItem ? clip.projectItem.getMediaPath() : null
            });
        }
    }
    for (var a = 0; a < seq.audioTracks.numTracks; a++) {
        var atr = seq.audioTracks[a];
        for (var ac = 0; ac < atr.clips.numItems; ac++) {
            info.audio.push({ track: a, name: atr.clips[ac].name, duration: atr.clips[ac].duration.seconds });
        }
    }
    out.sequence = info;
}
return out;
