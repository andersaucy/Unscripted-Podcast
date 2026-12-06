#!/usr/bin/env bash
#
# Prepare a second Mac to edit a podcast episode out of the shared Dropbox
# folder. Everything here is idempotent, needs no sudo, and reports what it
# finds rather than assuming, so it is also the way to re-check a machine that
# has already been set up.
#
# The panel is an unsigned CEP extension loaded from a symlink, it drives
# Premiere's Audio Channels and export dialogs through named presets that live
# in Premiere's own profile folder, and it reads the episode from an absolute
# path. Each of those is a separate way for a second machine to fail with an
# unhelpful message, so each is checked here instead.
#
# Usage:  bash laptop2-setup.sh [episode-folder]

set -u

REPO_URL="https://github.com/andersaucy/Unscripted-Podcast.git"
REPO_DIR="$HOME/Desktop/_Scripts/Unscripted-Podcast"
EXTENSIONS_DIR="$HOME/Library/Application Support/Adobe/CEP/extensions"
EXTENSION_NAME="Unscripted-Podcast"
# Dropbox sits at ~/Dropbox on an older install and ~/Library/CloudStorage/Dropbox
# on a newer one; both are in use here. Find it by its contents so neither Mac
# needs a hand-made symlink.
DROPBOX=""
for candidate in "$HOME/Dropbox" "$HOME/Library/CloudStorage/Dropbox"; do
    if [ -d "$candidate/Podcast-Edit" ]; then DROPBOX="$candidate"; break; fi
done
EDIT_ROOT="${DROPBOX:-$HOME/Dropbox}/Podcast-Edit"
SHARED_GRAPHICS="$EDIT_ROOT/_Shared-Graphics"
EPISODE="${1:-}"

problems=0
warnings=0

say()  { printf '%s\n' "$*"; }
ok()   { printf '  ok    %s\n' "$*"; }
did()  { printf '  did   %s\n' "$*"; }
warn() { printf '  warn  %s\n' "$*"; warnings=$((warnings + 1)); }
bad()  { printf '  FAIL  %s\n' "$*"; problems=$((problems + 1)); }
step() { printf '\n%s\n' "$*"; }

# ---------------------------------------------------------------- identity ---

step "Account and paths"

if [ -z "$DROPBOX" ]; then
    bad "No Podcast-Edit under ~/Dropbox or ~/Library/CloudStorage/Dropbox."
    bad "Sign in to Dropbox and let it sync; nothing below will work."
else
    ok "Dropbox folder: $DROPBOX"
fi

# Premiere stores an absolute path for the shared graphics and falls back to a
# relative one. The relative fallback is repaired to be home-independent, but
# the absolute path is still what it tries first, so a different account name
# means every graphic resolves on the slow path or not at all.
if [ "$HOME" != "/Users/anderputer" ]; then
    warn "Home is $HOME, not /Users/anderputer, which the projects were written"
    warn "against. Graphics resolve by their relative path instead, and the relink"
    warn "re-roots the manifest onto this Mac, so both work — but if any clip shows"
    warn "as offline that it should not, this is the first thing to suspect."
else
    ok "Home folder matches the path recorded in the projects"
fi

# ------------------------------------------------------------------- panel ---

step "CEP panel"

if [ -d "$REPO_DIR/.git" ]; then
    if git -C "$REPO_DIR" pull --ff-only >/dev/null 2>&1; then
        did "Pulled latest into $REPO_DIR"
    else
        warn "Could not fast-forward $REPO_DIR. Resolve by hand:  git -C '$REPO_DIR' status"
    fi
elif [ -e "$REPO_DIR" ]; then
    bad "$REPO_DIR exists but is not a git checkout. Move it aside and re-run."
else
    mkdir -p "$(dirname "$REPO_DIR")"
    if git clone "$REPO_URL" "$REPO_DIR" >/dev/null 2>&1; then
        did "Cloned the extension to $REPO_DIR"
    else
        bad "Could not clone $REPO_URL"
    fi
fi

if [ -d "$REPO_DIR" ]; then
    say "        at $(git -C "$REPO_DIR" log -1 --format='%h %s' 2>/dev/null || echo 'unknown revision')"
fi

mkdir -p "$EXTENSIONS_DIR"
link="$EXTENSIONS_DIR/$EXTENSION_NAME"
if [ -L "$link" ] && [ "$(readlink "$link")" = "$REPO_DIR" ]; then
    ok "Panel is linked into Premiere's extensions folder"
elif [ -e "$link" ]; then
    warn "$link already exists and does not point at $REPO_DIR; left untouched"
else
    ln -s "$REPO_DIR" "$link" && did "Linked the panel into Premiere's extensions folder"
fi

# The panel is unsigned, so Premiere refuses to load it unless debug mode is on
# for whichever CSXS generation the installed Premiere uses.
for csxs in 9 10 11 12; do
    current="$(defaults read "com.adobe.CSXS.$csxs" PlayerDebugMode 2>/dev/null || true)"
    if [ "$current" = "1" ]; then
        ok "Unsigned extensions allowed (CSXS.$csxs)"
    else
        defaults write "com.adobe.CSXS.$csxs" PlayerDebugMode 1
        did "Allowed unsigned extensions (CSXS.$csxs)"
    fi
done

# ----------------------------------------------------------------- presets ---

step "Premiere and Media Encoder presets"

# The import pass selects these by name in the Audio Channels dialog. Without
# them the dialog simply has nothing to choose and the step fails with no clue.
acpresets_installed=0
for profile in "$HOME/Documents/Adobe/Premiere Pro/"*/Profile-*; do
    [ -d "$profile" ] || continue
    target="$profile/Audio Channels Presets"
    mkdir -p "$target"
    for preset in "$REPO_DIR/presets/"*.acpreset; do
        [ -f "$preset" ] || continue
        name="$(basename "$preset")"
        if cmp -s "$preset" "$target/$name"; then
            ok "$name already in ${profile#"$HOME/Documents/Adobe/Premiere Pro/"}"
        else
            cp "$preset" "$target/$name" && did "Installed $name into ${profile#"$HOME/Documents/Adobe/Premiere Pro/"}"
        fi
        acpresets_installed=$((acpresets_installed + 1))
    done
done
if [ "$acpresets_installed" -eq 0 ]; then
    bad "Found no Premiere profile folder. Launch Premiere once, then re-run this."
fi

# The draft export looks for the highest Media Encoder version that actually
# holds the preset, so installing it into every version present is enough.
epr_installed=0
for ame in "$HOME/Documents/Adobe/Adobe Media Encoder/"*/; do
    version="$(basename "$ame")"
    case "$version" in
        [0-9]*) ;;
        *) continue ;;
    esac
    target="${ame%/}/Presets"
    mkdir -p "$target"
    if cmp -s "$REPO_DIR/presets/Draft-Export.epr" "$target/Draft-Export.epr"; then
        ok "Draft-Export.epr already in Media Encoder $version"
    else
        cp "$REPO_DIR/presets/Draft-Export.epr" "$target/Draft-Export.epr" \
            && did "Installed Draft-Export.epr into Media Encoder $version"
    fi
    epr_installed=$((epr_installed + 1))
done
if [ "$epr_installed" -eq 0 ]; then
    bad "Found no Media Encoder version folder. Launch Media Encoder once, then re-run."
fi

# ----------------------------------------------------------------- episode ---

step "Episode media"

if [ -z "$EPISODE" ]; then
    EPISODE="$(find "$EDIT_ROOT" -maxdepth 1 -type d -name 'Podcast *' 2>/dev/null | sort | tail -1)"
fi

# A Dropbox online-only file reports its real size but occupies no blocks.
# Premiere would open it and then stall fetching every clip it touched.
hydrated() {
    set -- $(stat -f '%z %b' "$1" 2>/dev/null)
    [ "${1:-0}" -eq 0 ] || [ "${2:-0}" -gt 0 ]
}

check_tree() {
    local label="$1" root="$2" count=0 dehydrated=0
    while IFS= read -r file; do
        count=$((count + 1))
        hydrated "$file" || dehydrated=$((dehydrated + 1))
    done < <(find "$root" -type f ! -name '.*' 2>/dev/null)
    if [ "$count" -eq 0 ]; then
        bad "$label is empty: $root"
    elif [ "$dehydrated" -gt 0 ]; then
        bad "$label: $dehydrated of $count files are online-only placeholders."
        bad "      Right-click the Podcast-Edit folder in Finder, Make Available Offline."
    else
        ok "$label: $count files, all on local disk"
    fi
}

if [ -z "$EPISODE" ] || [ ! -d "$EPISODE" ]; then
    bad "No episode folder found under $EDIT_ROOT"
else
    say "  episode: $(basename "$EPISODE")"
    check_tree "Footage" "$EPISODE/01_Assets/Footage"
    project="$(find "$EPISODE/00_Projects" -maxdepth 1 -name '*.prproj' 2>/dev/null | head -1)"
    if [ -n "$project" ] && hydrated "$project"; then
        ok "Project file: $(basename "$project")"
    else
        bad "No downloaded .prproj in $EPISODE/00_Projects"
    fi
fi

if [ -d "$SHARED_GRAPHICS" ]; then
    check_tree "Shared graphics" "$SHARED_GRAPHICS"
else
    bad "Missing $SHARED_GRAPHICS; the project's titles and bumpers will be offline"
fi

# ------------------------------------------------------------------ relink ---

step "Full-resolution relink"

# Editing runs on proxies, but the masters sit at the same absolute path in
# Dropbox on both Macs, so whichever machine has them downloaded can do the
# final export. That only needs the relink tool and the scripting bridge it
# drives, so both are installed here rather than living on one laptop.
bridge_link="$EXTENSIONS_DIR/com.imake.prbridge"
bridge_src="$REPO_DIR/scripts/pipeline/prbridge"
if [ ! -d "$bridge_src" ]; then
    warn "No bridge in the repo; the scripted relink will not be available"
elif [ -L "$bridge_link" ] && [ "$(readlink "$bridge_link")" = "$bridge_src" ]; then
    ok "Scripting bridge is linked into Premiere"
elif [ -e "$bridge_link" ]; then
    ok "A scripting bridge is already installed; left untouched"
else
    ln -s "$bridge_src" "$bridge_link" && did "Linked the scripting bridge into Premiere"
fi

mkdir -p "$HOME/.prbridge"
for helper in "$REPO_DIR/scripts/pipeline/prbridge-runtime/"*; do
    [ -f "$helper" ] || continue
    name="$(basename "$helper")"
    if cmp -s "$helper" "$HOME/.prbridge/$name"; then
        ok "$name up to date"
    else
        cp "$helper" "$HOME/.prbridge/$name" && did "Installed $name into ~/.prbridge"
    fi
done
chmod +x "$HOME/.prbridge/pr.py" 2>/dev/null || true

mkdir -p "$HOME/bin"
for tool in podcast-relink podcast-portable-project podcast-archive podcast-deliver; do
    src="$REPO_DIR/scripts/pipeline/$tool"
    [ -f "$src" ] || continue
    if [ -L "$HOME/bin/$tool" ] && [ "$(readlink "$HOME/bin/$tool")" = "$src" ]; then
        ok "$tool available in ~/bin"
    elif [ -e "$HOME/bin/$tool" ]; then
        ok "$tool already present in ~/bin; left untouched"
    else
        ln -s "$src" "$HOME/bin/$tool" && did "Linked $tool into ~/bin"
    fi
done

# The masters are the one thing Dropbox is not asked to keep downloaded, since
# they are an order of magnitude larger than the proxies and only the machine
# doing the final export needs them.
if [ -n "${EPISODE:-}" ] && [ -f "$EPISODE/00_Projects/relink-manifest.json" ]; then
    masters_here="$(DROPBOX="$DROPBOX" python3 - "$EPISODE/00_Projects/relink-manifest.json" <<'PY' 2>/dev/null || echo "?"
import json, os, re, sys

# Same re-rooting podcast-relink does: the manifest records the account name of
# whichever Mac cut the proxies, so a literal check would report 0/8 here.
PREFIX = re.compile(r"^/Users/[^/]+/(?:Library/CloudStorage/)?Dropbox/")
root = os.environ.get("DROPBOX", "").rstrip("/")

def here(p):
    return p if os.path.exists(p) or not root else PREFIX.sub(root + "/", p)

m = json.load(open(sys.argv[1]))
proxies = [f for f in m["files"] if f["kind"] == "proxy"]
have = sum(
    1 for f in proxies
    if os.path.exists(here(f["original"])) and os.stat(here(f["original"])).st_blocks
)
print(f"{have}/{len(proxies)}")
PY
)"
    case "$masters_here" in
        0/*) say "  note  Masters not downloaded here ($masters_here). Fine unless this Mac" ;;
        */*) ok "Masters on local disk: $masters_here — this Mac can do the final export" ;;
    esac
    case "$masters_here" in
        0/*) say "        does the final full-resolution export." ;;
    esac
fi

# -------------------------------------------------------------- permission ---

step "Permissions and optional tools"

# Audio Channels, the multicam build and the OMF export all drive Premiere's
# own dialogs through System Events, which macOS blocks silently without this.
say "  Grant Premiere Pro Accessibility access if you have not already:"
say "    System Settings > Privacy & Security > Accessibility > add Adobe Premiere Pro"
say "    open 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'"
warn "Accessibility cannot be verified from a script; confirm it by eye."

if command -v node >/dev/null 2>&1; then
    ok "Node.js present ($(node --version)); Auto Cut can run"
else
    say "  note  Node.js absent. Only Auto Cut needs it, so this is fine to ignore."
fi

# ----------------------------------------------------------------- summary ---

step "Summary"
if [ "$problems" -eq 0 ]; then
    say "  Ready. Open the project, then use the panel in order:"
    say "    Window > Extensions > Unscripted-Podcast"
    say "    1. Import & Configure Footage"
    say "    2. Episode Identity, Multicam, Mark Clips as usual"
    say "    3. Export Draft MP4 / Export OMF Audio"
    say ""
    say "  $warnings warning(s) above are worth reading but do not block you."
else
    say "  $problems blocking problem(s) above. Fix those and run this again."
fi

[ "$problems" -eq 0 ]
