#!/usr/bin/env bash
# Prepares a training root: the pinned microWakeWord and piper-sample-generator sources, the
# LibriTTS-R generator, and two Python 3.11 environments made with uv from the pinned
# requirements-*.txt (one per project, as their Torch and TensorFlow stacks differ). Runs on macOS
# (Apple Silicon); requirements-*.txt are resolved for it.
#
# Usage: setup.sh <root> [wheelhouse]
# With a wheelhouse directory (pip download of requirements-*.txt) nothing is fetched from PyPI.
# Downloads are capped at RATE (default 8M per second) and resume after an interruption.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="${1:?usage: setup.sh <root> [wheelhouse]}"
wheelhouse="${2:-}"
rate="${RATE:-8M}"
mkdir -p "$root/src" "$root/data" "$root/logs"
root="$(cd "$root" && pwd)"
cd "$root/src"

clone() { # <url> <directory> <ref>
  [ -d "$2" ] || git clone -q "$1" "$2"
  git -C "$2" fetch -q --tags
  git -C "$2" checkout -q "$3"
}
clone https://github.com/kahrendt/microWakeWord microWakeWord 4665173cd35f1cff9a61e06fc427f124766c488e
clone https://github.com/rhasspy/piper-sample-generator piper-sample-generator v3.1.0

generator=piper-sample-generator/models/en_US-libritts_r-medium.pt
if [ ! -f "$generator" ]; then
  curl -fL --limit-rate "$rate" -C - -o "$generator.part" \
    https://github.com/rhasspy/piper-sample-generator/releases/download/v2.0.0/en_US-libritts_r-medium.pt
  mv "$generator.part" "$generator"
fi

install() { # <venv> <requirements> <editable source>
  [ -d "$root/$1" ] || uv venv -q -p 3.11 "$root/$1"
  local source=() requirements="$here/$2"
  if [ -n "$wheelhouse" ]; then
    source=(--offline --no-index --find-links "$wheelhouse")
    # Offline, the audio-metadata fork comes from its wheel (pip wheel of the same commit).
    requirements="$root/logs/$2"
    sed 's|^audio-metadata @ git+.*|audio-metadata==0.12.0|' "$here/$2" > "$requirements"
  fi
  VIRTUAL_ENV="$root/$1" uv pip install -q "${source[@]}" -r "$requirements"
  # The editable install below builds without isolation, so setuptools must be in the venv.
  VIRTUAL_ENV="$root/$1" uv pip install -q "${source[@]}" setuptools
  VIRTUAL_ENV="$root/$1" uv pip install -q "${source[@]}" --no-deps --no-build-isolation -e "$3"
}
install venv-gen requirements-gen.txt "$root/src/piper-sample-generator"
install venv-mww requirements-mww.txt "$root/src/microWakeWord"
