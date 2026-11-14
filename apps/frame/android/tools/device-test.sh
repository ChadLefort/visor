#!/usr/bin/env bash
# Runs the instrumented tests on the frame's emulator (tools/emulator.sh) against the fake Visor
# (tools/fake-visor.fixture.ts), reached through adb reverse on 127.0.0.1. Run from apps/frame/android.
# Extra arguments go to Gradle, like -Pandroid.testInstrumentationRunnerArguments.class=com.visor.frame.FrameTest#showsTheWeather
set -euo pipefail
cd "$(dirname "$0")/.."
ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
# The frame's emulator only, never a device on USB: adb and Gradle's connected tests both follow
# ANDROID_SERIAL, so nothing installs anywhere else.
export ANDROID_SERIAL=emulator-5584

tools/emulator.sh start
[ "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1 ] || { echo "$ANDROID_SERIAL isn't an emulator" >&2; exit 1; }
log="$(mktemp -t visor-frame-fake)"
bun tools/fake-visor.fixture.ts 5180 5181 >"$log" 2>&1 &
fake=$!
# Windows open and close at once, so a screenshot never catches the app sliding in over the
# launcher, which no view of the app can see; the app's own animations still run. Put back after.
scales=(window_animation_scale transition_animation_scale)
before=()
for scale in "${scales[@]}"; do
  before+=("$(adb shell settings get global "$scale" | tr -d '\r')")
  adb shell settings put global "$scale" 0
done
restore() {
  kill $fake 2>/dev/null || true
  for i in "${!scales[@]}"; do
    case "${before[$i]}" in
      null | '') adb shell settings delete global "${scales[$i]}" >/dev/null || true ;;
      *) adb shell settings put global "${scales[$i]}" "${before[$i]}" || true ;;
    esac
  done
}
trap restore EXIT
until grep -q "Fake Visor on" "$log"; do sleep 0.2; done
adb reverse tcp:5180 tcp:5180 >/dev/null
adb reverse tcp:5181 tcp:5181 >/dev/null
# The contact sheets (ContactSheetTest) outlive the app's uninstall in shared storage; pulled even
# when a test fails, so the sheets show what went wrong.
adb shell rm -rf /sdcard/Download/visor-contact-sheets
status=0
./gradlew --console=plain connectedDebugAndroidTest "$@" || status=$?
rm -rf build/contact-sheets
adb pull /sdcard/Download/visor-contact-sheets build/contact-sheets >/dev/null 2>&1 || true
exit $status
