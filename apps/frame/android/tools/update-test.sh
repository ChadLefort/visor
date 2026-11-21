#!/usr/bin/env bash
# Installs a real update on the frame's emulator the way Visor sends one: builds the app twice with
# the same debug key (version codes 1 and 2), installs the first and pairs it with the fake Visor
# (tools/fake-visor.fixture.ts), has the fake Visor offer the second on the stream, taps Install on
# Android's own screen, and checks the new version is installed, back on screen by itself and
# reconnected with its new version code. Run from apps/frame/android. Emulator only, as
# device-test.sh: it pins ANDROID_SERIAL and checks it's an emulator first. Leaves the app
# uninstalled and Unknown sources as it was.
set -euo pipefail
cd "$(dirname "$0")/.."
ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
export ANDROID_SERIAL=emulator-5584
CONTROL=http://127.0.0.1:5181

tools/emulator.sh start
[ "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1 ] || { echo "$ANDROID_SERIAL isn't an emulator" >&2; exit 1; }

out=build/update-test
rm -rf "$out"
mkdir -p "$out"
for code in 2 1; do
  VERSION_CODE=$code VERSION_NAME=0.0.$code ./gradlew --console=plain -q assembleDebug
  cp build/outputs/apk/debug/*-debug.apk "$out/v$code.apk"
done

log="$(mktemp -t visor-frame-fake)"
bun tools/fake-visor.fixture.ts 5180 5181 >"$log" 2>&1 &
fake=$!
sources="$(adb shell settings get secure install_non_market_apps | tr -d '\r')"
restore() {
  kill $fake 2>/dev/null || true
  adb shell settings put secure install_non_market_apps "$([ "$sources" = 1 ] && echo 1 || echo 0)" || true
  adb uninstall com.visor.frame >/dev/null 2>&1 || true
}
trap restore EXIT
until grep -q "Fake Visor on" "$log"; do sleep 0.2; done
adb reverse tcp:5180 tcp:5180 >/dev/null

# Waits up to $1 seconds for the command after it to succeed.
until_true() {
  local end=$((SECONDS + $1)); shift
  until "$@"; do
    [ $SECONDS -lt $end ] || return 1
    sleep 1
  done
}
build() { curl -s "$CONTROL/app" | bun -e 'console.log((await Bun.stdin.json()).build ?? "")'; }
focused() { adb shell dumpsys activity activities | grep -m1 -E 'mFocusedActivity|mResumedActivity' | tr -d '\r'; }

adb uninstall com.visor.frame >/dev/null 2>&1 || true
adb install "$out/v1.apk" >/dev/null
adb shell settings put secure install_non_market_apps 1
setup="$(bun -e 'console.log(Buffer.from(JSON.stringify({ v: 2, url: "http://127.0.0.1:5180", fingerprint: "0".repeat(64), code: "fixture-setup-code-0001" })).toString("base64url"))')"
adb shell am start -n com.visor.frame/.Setup --es setup "$setup" >/dev/null
until_true 30 test "$(build)" = 1 || { echo "FAIL: the old version never said its build"; exit 1; }
echo "ok: version code 1 paired and streaming, signer $(curl -s "$CONTROL/app" | bun -e 'console.log((await Bun.stdin.json()).signer)')"

curl -s -X POST "$CONTROL/update" -H 'content-type: application/json' \
  -d "{\"file\":\"$out/v2.apk\",\"versionCode\":2,\"versionName\":\"0.0.2\"}" >/dev/null
until_true 30 sh -c "adb shell dumpsys activity activities | grep -m1 -E 'mFocusedActivity|mResumedActivity' | grep -q packageinstaller" \
  || { echo "FAIL: Android's install screen never showed: $(focused)"; exit 1; }
echo "ok: Android's install screen is up"
adb shell screencap -p /sdcard/visor-update-prompt.png && adb pull /sdcard/visor-update-prompt.png "$out/prompt.png" >/dev/null && adb shell rm /sdcard/visor-update-prompt.png

# Its OK button reads Next while there's more to scroll, then Install: press it until it's gone.
for _ in 1 2 3 4; do
  adb shell uiautomator dump /sdcard/visor-ui.xml >/dev/null 2>&1 || true
  bounds="$(adb shell cat /sdcard/visor-ui.xml | tr '>' '\n' | grep 'packageinstaller:id/ok_button' | grep -o 'bounds="[^"]*"' || true)"
  [ -n "$bounds" ] || break
  read -r x1 y1 x2 y2 <<<"$(echo "$bounds" | tr -c '0-9' ' ')"
  adb shell input tap $(((x1 + x2) / 2)) $(((y1 + y2) / 2))
  sleep 2
done
adb shell rm -f /sdcard/visor-ui.xml

until_true 60 sh -c "adb shell dumpsys package com.visor.frame | grep -q 'versionCode=2 '" \
  || { echo "FAIL: version code 2 never installed"; exit 1; }
echo "ok: version code 2 installed"
until_true 30 sh -c "adb shell dumpsys activity activities | grep -m1 -E 'mFocusedActivity|mResumedActivity' | grep -q 'com.visor.frame/.MainActivity'" \
  || { echo "FAIL: the frame didn't come back by itself: $(focused)"; exit 1; }
echo "ok: the frame came back on screen by itself"
until_true 30 test "$(build)" = 2 || { echo "FAIL: the new version never reconnected"; exit 1; }
echo "ok: the new version reconnected with version code 2"
reports="$(curl -s "$CONTROL/calls" | bun -e 'console.log((await Bun.stdin.json()).filter((c) => c.path === "/update").map((c) => c.body.state).join(" "))')"
echo "ok: the frame reported: $reports"
adb logcat -d -s VisorFrame | grep -E "Update|App updated" | tail -5 || true
echo "update test passed"
