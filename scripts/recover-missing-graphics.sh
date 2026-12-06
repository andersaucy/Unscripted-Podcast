#!/usr/bin/env bash
#
# Recover the two template graphics that went offline across drive migrations.
#
# Chinuncensored_up.psd and Common Images/Movie Box CU.png are referenced by
# every episode and have not been on a connected disk for years, so each
# project carries them marked deliberately offline to stop Premiere throwing a
# modal dialog on open. They were last seen on an external drive. Run this on
# whichever machine has that drive plugged in: it copies them into the shared
# graphics folder, where Dropbox carries them to both machines, and then
# clears the offline flag on every project that referenced them.
#
# Safe to run with the drive absent — it reports and changes nothing.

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

# Each wanted file, as the path it must end up at relative to _Shared-Graphics,
# paired with the path it had on the drive relative to that drive's root.
WANTED_DEST=(
    "Chinuncensored_up.psd"
    "Common Images/Movie Box CU.png"
)
WANTED_SOURCE=(
    "America Uncovered/Chinuncensored_up.psd"
    "America Uncovered/Common Images/Movie Box CU.png"
)

red() { printf '\033[31m%s\033[0m\n' "$*"; }
green() { printf '\033[32m%s\033[0m\n' "$*"; }
say() { printf '%s\n' "$*"; }

[ -d "$SHARED" ] || { red "No $SHARED — is Dropbox synced on this Mac?"; exit 1; }
[ -x "$PORTABLE" ] || { red "Missing $PORTABLE"; exit 1; }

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

say "Looking for the missing graphics on mounted drives..."

# Prefer the exact folder the projects remember, but accept the same layout on
# any volume: the drive has been renamed at least twice already.
locate_source() {
    local tail="$1" vol base
    for vol in /Volumes/*; do
        [ -d "$vol" ] || continue
        if [ -f "$vol/$tail" ]; then
            printf '%s' "$vol/$tail"
            return 0
        fi
    done
    # The folder may sit one or two levels in rather than at the drive root.
    for vol in /Volumes/*; do
        [ -d "$vol" ] || continue
        while IFS= read -r base; do
            if [ -f "$base/$tail" ]; then
                printf '%s' "$base/$tail"
                return 0
            fi
        done < <(find "$vol" -maxdepth 2 -type d ! -name '.*' 2>/dev/null)
    done
    return 1
}

copied=0
missing=0
for i in "${!WANTED_DEST[@]}"; do
    dest="$SHARED/${WANTED_DEST[$i]}"
    tail="${WANTED_SOURCE[$i]}"
    name="$(basename "$dest")"

    if [ -f "$dest" ]; then
        green "  already present   $name"
        continue
    fi

    if ! src="$(locate_source "$tail")"; then
        red "  not found         $name"
        missing=$((missing + 1))
        continue
    fi

    mkdir -p "$(dirname "$dest")"
    cp -p "$src" "$dest"

    # A half-copied file is worse than a missing one: the project would link it
    # and bake a corrupt frame into the export rather than showing Media Offline.
    if [ "$(stat -f '%z' "$src")" != "$(stat -f '%z' "$dest")" ]; then
        rm -f "$dest"
        red "  copy mismatch     $name — removed, try again"
        missing=$((missing + 1))
        continue
    fi

    green "  recovered         $name  ($(stat -f '%z' "$dest") bytes)"
    say   "                    from $src"
    copied=$((copied + 1))
done

if [ "$copied" -eq 0 ] && [ "$missing" -gt 0 ]; then
    say
    red "Nothing recovered. The drive holding these may not be mounted."
    say "Mounted volumes right now:"
    ls -1 /Volumes
    exit 1
fi

if [ "$premiere_running" -eq 1 ]; then
    say
    green "$copied file(s) recovered into $SHARED."
    red "Premiere Pro is open, so the projects were left untouched — rewriting"
    red "one underneath an open session would be undone on the next save."
    say
    say "You can keep editing. To bring the clips back online right now, use"
    say "Premiere's own Link Media on them; the files are in place for it to find."
    say "Otherwise quit Premiere and run this again to clear the flags."
    exit 0
fi

say
say "Clearing the offline flag on projects that referenced them..."

# Backups go outside Dropbox: a .bak beside the project syncs to the other Mac
# and sits there looking like a second, equally valid project to open.
BACKUPS="$HOME/Documents/Unscripted-Podcast-Backups/prproj"
mkdir -p "$BACKUPS"

touched=0
while IFS= read -r project; do
    case "$project" in
        *.bak) continue ;;
        # Auto-save snapshots are a history of what the project used to be.
        # Rewriting them would destroy the record and they are never opened
        # directly, so they are left exactly as Premiere wrote them.
        *"Adobe Premiere Pro Auto-Save"*) continue ;;
    esac
    # Check before touching, so projects with nothing to fix are left alone
    # and do not collect a backup apiece every time this is run. Match the
    # per-clip lines, which are indented; the closing summary names every
    # category including the ones with a count of zero.
    # A recovered file reaches a project one of two ways: the clip's offline
    # flag is cleared, or a clip still pointed at the retired drive is moved to
    # the shared copy. Only the first was checked, so an episode needing the
    # second was silently skipped.
    if ! "$PORTABLE" --dry-run "$project" 2>&1 | grep -qE '^  (back online|repointed)'; then
        continue
    fi
    cp -p "$project" "$BACKUPS/$(basename "$project").$(date +%Y%m%d-%H%M%S).bak"
    say "  $(basename "$project")"
    "$PORTABLE" --no-backup "$project" 2>&1 | sed -n 's/^/    /p'
    touched=$((touched + 1))
done < <(
    find "$EDIT_ROOT" -name '*.prproj' -not -path '*/.*' 2>/dev/null
    # The Post Haste template seeds every future episode, so leaving its flags
    # set would quietly reintroduce the problem on the next podcast. It lives
    # on the machine that records, so it is simply absent on the other one.
    find "$TEMPLATE_DIR" -name '*.prproj' 2>/dev/null
)

say
if [ "$touched" -gt 0 ]; then
    green "Done. $copied file(s) recovered, $touched project(s) brought back online."
    say "Dropbox will carry both to the other Mac; nothing to do there."
else
    green "Done. $copied file(s) recovered."
    say "No project needed its offline flag cleared."
fi

if [ "$missing" -gt 0 ]; then
    say
    red "$missing file(s) still missing — see $SHARED/MISSING-ASSETS.txt"
    exit 1
fi
