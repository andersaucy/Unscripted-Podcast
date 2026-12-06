#!/usr/bin/env bash
#
# Bring clips that live on an external drive into Dropbox, so the projects
# referencing them keep working once the drive is unplugged.
#
# The drive holding the graphics library has been renamed and migrated several
# times, and an edit in progress keeps pulling fresh art off it, so the list of
# files to rescue is not fixed. Rather than hardcode names, this asks each
# project which of its clips sit on a removable drive with no copy on a durable
# disk, finds those on whatever is mounted, copies them in, and then repoints
# the projects at the copies.
#
# Run it on whichever machine has the drive plugged in. Safe to run with the
# drive absent — it reports and changes nothing.

set -euo pipefail

# Dropbox is at ~/Dropbox on an older install and ~/Library/CloudStorage/Dropbox
# on a newer one. Both are in use across the two Macs, so look for the content
# rather than requiring a hand-made symlink to normalise the location.
dropbox_root() {
    local c
    for c in "$HOME/Dropbox" "$HOME/Library/CloudStorage/Dropbox"; do
        [ -d "$c/Podcast-Edit" ] && { printf '%s' "$c"; return 0; }
    done
    return 1
}

DROPBOX="$(dropbox_root || true)"
EDIT_ROOT="${DROPBOX:-$HOME/Dropbox}/Podcast-Edit"
SHARED="$EDIT_ROOT/_Shared-Graphics"
TEMPLATE_DIR="${PROXY_TEMPLATE:-$HOME/Library/Application Support/Digital Rebellion/Post Haste/Templates/UNSCRIPTED.pht/Files}/00_Projects"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORTABLE="$HERE/pipeline/podcast-portable-project"

red() { printf '\033[31m%s\033[0m\n' "$*"; }
green() { printf '\033[32m%s\033[0m\n' "$*"; }
say() { printf '%s\n' "$*"; }

[ -d "$SHARED" ] || { red "No $SHARED — is Dropbox synced on this Mac?"; exit 1; }
[ -x "$PORTABLE" ] || { red "Missing $PORTABLE"; exit 1; }

# Every project that is a project, rather than a record of one. Auto-saves are
# a history of what the project used to be and are never opened directly, and
# a .bak is our own copy.
projects() {
    {
        find "$EDIT_ROOT" -name '*.prproj' -not -path '*/.*' 2>/dev/null
        # The Post Haste template seeds every future episode, so leaving its
        # clips on the drive would quietly reintroduce the problem on the next
        # podcast. It lives on the machine that records, so it is simply absent
        # on the other one.
        find "$TEMPLATE_DIR" -name '*.prproj' 2>/dev/null
    } | grep -v '/Adobe Premiere Pro Auto-Save/' | grep -v '\.bak$' || true
}

# _Shared-Graphics mirrors the drive's "America Uncovered" library root, so a
# rescued file keeps whatever folders it had below that. Anything from outside
# that root has no agreed shape and goes in flat.
shared_tail() {
    local rest="${1#/Volumes/}"
    rest="${rest#*/}"
    case "$rest" in
        "America Uncovered/"*) printf '%s' "${rest#America Uncovered/}" ;;
        *) printf '%s' "$(basename "$1")" ;;
    esac
}

# Art that lived inside an episode's own asset folder belongs with that
# episode, not in the shared folder: podcast-archive copies the episode folder
# alone, so a still parked in _Shared-Graphics would be absent from the
# archived episode years later. Everything else is library art every episode
# draws on.
destination_for() {
    local project="$1" src="$2"
    case "$src" in
        */01_Assets/*)
            printf '%s/01_Assets/Graphics/%s' \
                "$(cd "$(dirname "$project")/.." && pwd)" "$(basename "$src")"
            ;;
        *)
            printf '%s/%s' "$SHARED" "$(shared_tail "$src")"
            ;;
    esac
}

# Prefer the exact path the project remembers, then the same layout on any
# volume, then the same layout a folder or two in: the drive has been renamed
# at least twice and may be mounted inside an enclosing folder.
locate_source() {
    local recorded="$1" tail vol base
    [ -f "$recorded" ] && { printf '%s' "$recorded"; return 0; }

    tail="${recorded#/Volumes/}"
    tail="${tail#*/}"
    for vol in /Volumes/*; do
        [ -d "$vol" ] || continue
        [ -f "$vol/$tail" ] && { printf '%s' "$vol/$tail"; return 0; }
    done
    for vol in /Volumes/*; do
        [ -d "$vol" ] || continue
        while IFS= read -r base; do
            [ -f "$base/$tail" ] && { printf '%s' "$base/$tail"; return 0; }
        done < <(find "$vol" -maxdepth 2 -type d ! -name '.*' 2>/dev/null)
    done
    return 1
}

# Premiere holds the project in memory and writes it back on save, so patching
# the file underneath an open project would be silently undone on the next
# save. Copying the files in is unaffected by that, so only the project rewrite
# below is gated on this. Match on the executable path rather than a process
# name, which is versioned and truncated.
#
# Counted rather than tested with `grep -q`: under `set -o pipefail` the early
# exit of `-q` kills `ps` with SIGPIPE, the pipeline reports 141, and the guard
# reads as "not running" however many copies of Premiere are open.
premiere_running=0
if [ "$(ps -Ao comm= | grep -c '/Adobe Premiere Pro' || true)" -gt 0 ]; then
    premiere_running=1
fi

say "Asking each project which of its clips are stranded on a removable drive..."

copied=0
missing=0
seen_any=0

while IFS= read -r project; do
    [ -n "$project" ] || continue
    while IFS= read -r src_path; do
        [ -n "$src_path" ] || continue
        seen_any=1
        name="$(basename "$src_path")"
        dest="$(destination_for "$project" "$src_path")"

        if [ -f "$dest" ]; then
            green "  already present   $name"
            continue
        fi

        if ! src="$(locate_source "$src_path")"; then
            red "  not found         $name"
            say  "                    wanted $src_path"
            missing=$((missing + 1))
            continue
        fi

        mkdir -p "$(dirname "$dest")"
        cp -p "$src" "$dest"

        # A half-copied file is worse than a missing one: the project would
        # link it and bake a corrupt frame into the export rather than showing
        # Media Offline.
        if [ "$(stat -f '%z' "$src")" != "$(stat -f '%z' "$dest")" ]; then
            rm -f "$dest"
            red "  copy mismatch     $name — removed, try again"
            missing=$((missing + 1))
            continue
        fi

        green "  recovered         $name  ($(stat -f '%z' "$dest") bytes)"
        say   "                    from $src"
        say   "                    into ${dest#"$EDIT_ROOT"/}"
        copied=$((copied + 1))
    done < <("$PORTABLE" --list-stranded "$project" 2>/dev/null || true)
done < <(projects)

if [ "$seen_any" -eq 0 ]; then
    green "  nothing stranded — every clip already has a copy on a durable disk"
fi

if [ "$copied" -eq 0 ] && [ "$missing" -gt 0 ]; then
    say
    red "Nothing recovered. The drive holding these may not be mounted."
    say "Mounted volumes right now:"
    ls -1 /Volumes
    exit 1
fi

if [ "$premiere_running" -eq 1 ]; then
    say
    green "$copied file(s) recovered."
    red "Premiere Pro is open, so the projects were left untouched — rewriting"
    red "one underneath an open session would be undone on the next save."
    say
    say "You can keep editing. To bring the clips back online right now, use"
    say "Premiere's own Link Media on them; the files are in place for it to find."
    say "Otherwise quit Premiere and run this again to repoint them for good."
    exit 0
fi

say
say "Repointing projects at the copies in Dropbox..."

# Backups go outside Dropbox: a .bak beside the project syncs to the other Mac
# and sits there looking like a second, equally valid project to open.
BACKUPS="$HOME/Documents/Unscripted-Podcast-Backups/prproj"
mkdir -p "$BACKUPS"

touched=0
while IFS= read -r project; do
    [ -n "$project" ] || continue
    # Check before touching, so projects with nothing to fix are left alone and
    # do not collect a backup apiece every time this is run. Match the per-clip
    # lines, which are indented; the closing summary names every category
    # including the ones with a count of zero.
    #
    # A recovered file reaches a project one of two ways: a clip still pointed
    # at the drive is moved to the copy in Dropbox, or an offline flag set
    # while the file was missing is cleared.
    if ! "$PORTABLE" --dry-run "$project" 2>&1 | grep -qE '^  (back online|repointed)'; then
        continue
    fi
    cp -p "$project" "$BACKUPS/$(basename "$project").$(date +%Y%m%d-%H%M%S).bak"
    say "  $(basename "$project")"
    "$PORTABLE" --no-backup "$project" 2>&1 | sed -n 's/^/    /p'
    touched=$((touched + 1))
done < <(projects)

say
if [ "$touched" -gt 0 ]; then
    green "Done. $copied file(s) recovered, $touched project(s) repointed."
    say "Dropbox will carry both to the other Mac; nothing to do there."
else
    green "Done. $copied file(s) recovered."
    say "No project needed repointing."
fi

if [ "$missing" -gt 0 ]; then
    say
    red "$missing file(s) still missing — see $SHARED/MISSING-ASSETS.txt"
    exit 1
fi
