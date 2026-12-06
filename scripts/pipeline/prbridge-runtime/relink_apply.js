// Point every proxy clip in the open project at its full-res master.
// Reads the map written by `podcast-relink`; returns one record per file so the
// caller can see exactly what moved and what did not.
// Derived rather than hardcoded: this runs on both editing Macs, and a
// literal home folder here fails as "no relink map" on the other one.
var HOME = $.getenv("HOME") || new Folder("~").fsName;
var MAP_PATH = HOME + "/.prbridge/relink-map.json";
var out = { project: null, applied: [], skipped: [], failed: [] };

function readMap() {
    var f = new File(MAP_PATH);
    if (!f.exists) { throw new Error("no relink map at " + MAP_PATH); }
    f.open("r");
    var text = f.read();
    f.close();
    return eval("(" + text + ")");
}

function collectClips(item, acc, depth) {
    if (!item || depth > 8) { return acc; }
    try {
        if (item.children) {
            for (var i = 0; i < item.children.numItems; i++) {
                collectClips(item.children[i], acc, depth + 1);
            }
        }
    } catch (e) {}
    try {
        var p = item.getMediaPath ? item.getMediaPath() : "";
        if (p) { acc.push({ item: item, path: p }); }
    } catch (e2) {}
    return acc;
}

// Proxy and master share a basename by design and differ only in extension,
// so the stem is what identifies a clip — and it keeps matching after the
// clip has already been swapped once.
function stem(p) {
    var name = String(p).split("/").pop();
    var dot = name.lastIndexOf(".");
    return (dot > 0 ? name.substring(0, dot) : name).toLowerCase();
}

try {
    out.project = app.project ? app.project.name : null;
    var map = readMap();
    out.direction = map.direction;

    // Relinking the wrong project would report every file as "not in project"
    // and look like a silent success, so refuse rather than guess.
    if (map.expectedProject && out.project !== map.expectedProject) {
        out.error = "wrong project open: expected " + map.expectedProject + ", found " + out.project;
        return out;
    }

    var clips = collectClips(app.project.rootItem, [], 0);
    out.clipsInProject = clips.length;

    for (var m = 0; m < map.files.length; m++) {
        var entry = map.files[m];
        var want = stem(entry.to);
        var hit = null;
        for (var c = 0; c < clips.length; c++) {
            if (clips[c].path === entry.from || clips[c].path === entry.to || stem(clips[c].path) === want) {
                hit = clips[c];
                break;
            }
        }
        if (!hit) {
            out.skipped.push({ name: entry.name, reason: "not in project" });
            continue;
        }
        if (hit.path === entry.to) {
            out.skipped.push({ name: entry.name, reason: "already linked" });
            continue;
        }
        var ok = false, err = null;
        try {
            // second argument overrides Premiere's "media properties differ"
            // refusal, which the resolution change would otherwise trip
            ok = hit.item.changeMediaPath(entry.to, true);
        } catch (e3) { err = String(e3); }

        var now = "";
        try { now = hit.item.getMediaPath(); } catch (e4) {}

        if (now === entry.to) {
            out.applied.push({ name: entry.name, path: now });
        } else {
            out.failed.push({ name: entry.name, returned: ok, error: err, stillAt: now });
        }
    }

    try { app.project.save(); out.saved = true; } catch (e5) { out.saveErr = String(e5); }
} catch (fatal) {
    out.error = String(fatal);
}

return out;
