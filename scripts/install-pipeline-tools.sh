#!/bin/bash
# Put the pipeline tools on PATH at ~/bin, from this repo.
#
# Most of them are symlinked, so editing the repo takes effect immediately and
# there is only ever one copy. Two cannot be:
#
#   podcast-watch is started by launchd, and podcast-proxies is started by
#   podcast-watch. This repo lives under ~/Desktop, which macOS protects, and
#   a launchd agent has no permission to read it — executing the symlink fails
#   with "Operation not permitted" and exit code 126, silently stopping the
#   proxy pipeline. So those two are copied instead, and `--check` reports when
#   a copy has drifted from the repo.
#
# Usage:
#   scripts/install-pipeline-tools.sh            # install or update
#   scripts/install-pipeline-tools.sh --check    # report drift, change nothing
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$REPO/scripts/pipeline"
BIN="${PODCAST_BIN_DIR:-$HOME/bin}"

# Run by a human from a terminal that already has permission to read the repo.
LINKED=(podcast-archive podcast-deliver podcast-portable-project podcast-relink podcast-status)
# Run by launchd, which does not. See the note above.
COPIED=(podcast-proxies podcast-watch)

CHECK=0
[[ "${1:-}" == "--check" ]] && CHECK=1

mkdir -p "$BIN"
problems=0

for tool in "${LINKED[@]}"; do
  want="$SRC/$tool"
  have="$BIN/$tool"
  [[ -f "$want" ]] || { echo "missing from repo: $tool"; problems=$((problems + 1)); continue; }
  if [[ -L "$have" && "$(readlink "$have")" == "$want" ]]; then
    echo "ok     $tool -> repo"
    continue
  fi
  if [[ "$CHECK" == 1 ]]; then
    echo "STALE  $tool is not a link to the repo"; problems=$((problems + 1)); continue
  fi
  ln -sfn "$want" "$have"
  echo "linked $tool"
done

for tool in "${COPIED[@]}"; do
  want="$SRC/$tool"
  have="$BIN/$tool"
  [[ -f "$want" ]] || { echo "missing from repo: $tool"; problems=$((problems + 1)); continue; }
  if [[ -L "$have" ]]; then
    # A symlink here is the failure mode this script exists to prevent.
    if [[ "$CHECK" == 1 ]]; then
      echo "BROKEN $tool is a symlink; launchd cannot execute it"
      problems=$((problems + 1)); continue
    fi
    rm -f "$have"
  fi
  if [[ -f "$have" ]] && cmp -s "$want" "$have"; then
    echo "ok     $tool (copy matches repo)"
    continue
  fi
  if [[ "$CHECK" == 1 ]]; then
    echo "DRIFT  $tool in $BIN differs from the repo"
    problems=$((problems + 1)); continue
  fi
  cp -p "$want" "$have"
  chmod +x "$have"
  echo "copied $tool"
done

if [[ "$problems" -gt 0 ]]; then
  [[ "$CHECK" == 1 ]] && echo "$problems problem(s); run without --check to fix"
  exit 1
fi
echo "pipeline tools in $BIN are up to date"
