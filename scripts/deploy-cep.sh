#!/usr/bin/env bash

set -eu

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
default_target="$HOME/Library/Application Support/Adobe/CEP/extensions/Unscripted-Podcast"
target="${1:-$default_target}"

if [ ! -d "$target" ]; then
    echo "error: CEP extension target does not exist: $target" >&2
    echo "Create the extension directory or pass its path as the first argument." >&2
    exit 1
fi

# The CEP extension directory is often a symlink back to a working copy. If it
# points at this one there is nothing to deploy, and if it points at a
# different working copy this would overwrite that copy's files with ours.
resolved_target="$(cd "$target" && pwd -P)"
if [ "$resolved_target" = "$repo_root" ]; then
    echo "Premiere already loads this working copy directly ($resolved_target)."
    echo "Nothing to deploy; just restart Premiere Pro."
    exit 0
fi
if [ -d "$resolved_target/host" ] && [ ! -e "$repo_root/.deploy-over-working-copy" ]; then
    echo "error: $resolved_target looks like another working copy, not a plain" >&2
    echo "install target. Deploying would overwrite its files with this copy's." >&2
    echo "Confirm that is what you want with:" >&2
    echo "  touch \"$repo_root/.deploy-over-working-copy\"" >&2
    exit 1
fi

echo "Validating Unscripted-Podcast before deployment..."
"$repo_root/scripts/validate.sh"

echo "Deploying runtime files to: $target"
rsync -a "$repo_root/CSXS/" "$target/CSXS/"
rsync -a "$repo_root/client/" "$target/client/"
rsync -a "$repo_root/host/" "$target/host/"
rsync -a "$repo_root/config/" "$target/config/"

echo "Deployment complete. Fully restart Premiere Pro before testing."
