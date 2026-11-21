#!/usr/bin/env bash
# Measures the native frame's budgets on the emulator (tools/emulator.sh) with the release APK,
# against the fake Visor. Run from apps/frame/android after ./gradlew assembleRelease.
#   steady PSS under 60 MB, no frames and about 0 CPU while idle between photo swaps, cold start to
#   first photo under 1.5 s, crossfade and tab switch without janky frames, APK under 8 MB.
set -euo pipefail
cd "$(dirname "$0")/.."
ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
# The frame's emulator only, never a device on USB: adb and Gradle's connected tests both follow
# ANDROID_SERIAL, so nothing installs anywhere else.
export ANDROID_SERIAL=emulator-5584
APP=com.visor.frame
APK=build/visor-frame.apk

tools/emulator.sh start >/dev/null
[ "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1 ] || { echo "$ANDROID_SERIAL isn't an emulator" >&2; exit 1; }
log="$(mktemp -t visor-frame-fake)"
bun tools/fake-visor.fixture.ts 5180 5181 >"$log" 2>&1 &
fake=$!
trap 'kill $fake 2>/dev/null || true' EXIT
until grep -q "Fake Visor on" "$log"; do sleep 0.2; done
# The emulator's dumpsys meminfo reports no PSS, so it's summed from smaps, which needs adb root.
# adbd restarts as root, so before the reverse ports.
adb root >/dev/null 2>&1 || true
adb wait-for-device
adb reverse tcp:5180 tcp:5180 >/dev/null
adb reverse tcp:5181 tcp:5181 >/dev/null
push() { curl -s -XPOST "localhost:5181/$1" -d "$2" >/dev/null; }

adb uninstall "$APP" >/dev/null 2>&1 || true
adb install -r "$APK" >/dev/null
echo "APK: $(stat -f%z "$APK" 2>/dev/null || stat -c%s "$APK") bytes"

setup=$(printf '{"v":2,"url":"http://127.0.0.1:5180","fingerprint":"%s","code":"fixture-setup-code-0001"}' \
  "$(printf '0%.0s' $(seq 64))" | base64 | tr '+/' '-_' | tr -d '=\n')
adb shell am start -n "$APP/.Setup" --es setup "$setup" >/dev/null
sleep 8

# Cold start: from the process starting to the first photo drawn, by logcat's own clock.
adb shell am force-stop "$APP"
sleep 2
adb logcat -c
adb shell am start -W -n "$APP/.MainActivity" | grep -E "TotalTime" || true
for _ in $(seq 50); do adb logcat -d -s VisorFrame:I | grep -q "First photo" && break; sleep 0.2; done
# Android 6's logcat has no epoch format, so the times of day are subtracted.
adb logcat -d -v time | awk '
  function ms(t, p) { split(t, p, /[:.]/); return ((p[1] * 60 + p[2]) * 60 + p[3]) * 1000 + p[4] }
  /Start proc .*com.visor.frame/ && !start { start = ms($2) }
  /First photo on screen/ && !photo { photo = ms($2) }
  END { if (start && photo) printf "Cold start to first photo: %d ms\n", photo - start; else print "Cold start: not measured" }'

# Idle: a long photo time, then 30 s between swaps with nothing touched.
push push '{"name":"photos","data":{"album":"Family","seconds":120,"photos":[{"id":"one"},{"id":"two"}]}}'
sleep 6
pid=$(adb shell ps | tr -d '\r' | awk -v app="$APP" '$NF == app { print $2 }')
pss() { adb shell cat "/proc/$pid/smaps" | awk '/^Pss:/ { kb += $2 } END { printf "%.1f MB", kb / 1024 }'; }
ticks() { adb shell cat "/proc/$pid/stat" | awk '{ print $14 + $15 }'; }
adb shell dumpsys gfxinfo "$APP" reset >/dev/null
before=$(ticks)
sleep 30
after=$(ticks)
echo "Idle 30 s: $(adb shell dumpsys gfxinfo "$APP" | grep -m1 'Total frames rendered' | tr -d '\r'), CPU $(((after - before) * 10)) ms of 30000 ms"
echo "Steady PSS: $(pss)"

# Each window's frames: how many, how many janky, the percentiles, and where the time went. From
# framestats: the UI thread (vsync to the sync with the render thread: input, animation, layout,
# recording the display lists), issuing the draw commands, and the render thread from the sync to
# the frame done, which takes in the GPU's work (Android 6 doesn't split the GPU out).
frames() {
  local stats
  stats=$(adb shell dumpsys gfxinfo "$APP" framestats | tr -d '\r')
  printf '%s: %s\n' "$1" "$(printf '%s\n' "$stats" | grep -m7 -E 'Total frames|Janky|percentile|Slow UI|Slow issue|Missed Vsync' | sed 's/^ *//' | paste -sd ',' -)"
  printf '%s\n' "$stats" | awk -F, -v label="$1" '
    /---PROFILEDATA---/ { inside = !inside; next }
    inside && $1 == "Flags" { for (i = 1; i <= NF; i++) col[$i] = i; next }
    inside && $1 == "0" {
      ui[n] = ($(col["SyncQueued"]) - $(col["IntendedVsync"])) / 1e6
      draw[n] = ($(col["SwapBuffers"]) - $(col["IssueDrawCommandsStart"])) / 1e6
      gpu[n] = ($(col["FrameCompleted"]) - $(col["SyncStart"])) / 1e6
      n++
    }
    function median(a, count, i, j, t) {
      for (i = 0; i < count; i++) for (j = i + 1; j < count; j++) if (a[j] < a[i]) { t = a[i]; a[i] = a[j]; a[j] = t }
      return count ? a[int(count / 2)] : 0
    }
    END {
      if (n) printf "%s timing: %d frames, medians: UI thread %.1f ms, issuing draw commands %.1f ms, render thread to frame done %.1f ms\n", label, n, median(ui, n), median(draw, n), median(gpu, n)
    }'
}

# A crossfade: a 5 s album. Once one crossfade ends, the window opens and runs 6.6 s, which holds
# the next 5 s wait and exactly one 1.2 s crossfade, and closes before the one after.
push push '{"name":"photos","data":{"album":"Family","seconds":5,"photos":[{"id":"one"},{"id":"two"},{"id":"three"}]}}'
fades() { adb logcat -d -s VisorFrame:D | grep -c "Crossfade done" || true; }
seen=$(fades)
until [ "$(fades)" -gt "$seen" ]; do sleep 0.1; done
adb shell dumpsys gfxinfo "$APP" reset >/dev/null
seen=$(fades)
sleep 6.6
echo "Crossfades in the window: $(($(fades) - seen))"
frames "Crossfade"

# Tab switches on the dashboard: Home, Weather, Today, twice.
adb shell input tap 640 300
sleep 3
adb shell dumpsys gfxinfo "$APP" reset >/dev/null
for x in 691 791 599 691 791 599; do adb shell input tap "$x" 48; sleep 1; done
frames "Tab switches"
echo "PSS after the dashboard: $(pss)"

# Tapped shows, timed by the app's own log ("Shown <screen> first|again: click, build, bind, layout,
# draw, total"): from a cold start, 3 s after the first photo, wake, each tab, an event's card over
# Today and a chat's screen, back to the photos, then all of it again.
described() {
  adb shell uiautomator dump /sdcard/visor-ui.xml >/dev/null
  adb shell cat /sdcard/visor-ui.xml | tr '>' '\n' | grep -F "content-desc=\"$1\"" | head -1 |
    sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/'
}
tapDescribed() {
  local box
  box=$(described "$1")
  [ -n "$box" ] || { echo "Nothing on screen says \"$1\"" >&2; return 1; }
  set -- $box
  adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2))
  sleep 1.5
}
adb shell am force-stop "$APP"
sleep 2
adb logcat -c
adb shell am start -n "$APP/.MainActivity" >/dev/null
for _ in $(seq 50); do adb logcat -d -s VisorFrame:I | grep -q "First photo" && break; sleep 0.2; done
sleep 3
for _ in 1 2; do
  adb shell input tap 640 300
  sleep 1.5
  for x in 691 791 599; do adb shell input tap "$x" 48; sleep 1.5; done
  tapDescribed "Dentist"
  tapDescribed "Close"
  tapDescribed "Porch lights at sunset"
  tapDescribed "Back to Today"
  tapDescribed "Back to photos"
done
adb logcat -d -s VisorFrame:I | grep -o "Shown .*" || echo "Tapped shows: none logged"
