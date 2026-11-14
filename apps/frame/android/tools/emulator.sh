#!/usr/bin/env bash
# The frame's test emulator: Android 6 (API 23) arm64 at 1280 by 800, 160 dpi, 1 GB of RAM, like the
# BIUFRAME. Needs the Android SDK's emulator and the system image:
#   sdkmanager --sdk_root="$ANDROID_HOME" emulator platform-tools "system-images;android-23;google_apis;arm64-v8a"
#
#   emulator.sh start   makes the AVD if it's missing, boots it without a window and waits for it
#   emulator.sh stop    stops the emulator this script started (by the PID it wrote)
#
#   EMULATOR_GPU        the emulator's renderer: swiftshader_indirect (the default, a software GPU
#                       that works anywhere), host or auto (the Mac's GPU)
#   EMULATOR_WINDOW=1   shows the emulator's window, which the host GPU may need on macOS
set -euo pipefail

ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
AVD=visor-frame-23
# Its own console port, and every adb call pinned to it: a real frame may be on this Mac's USB, and
# nothing here may ever reach it.
PORT=5584
export ANDROID_SERIAL="emulator-$PORT"
IMAGE="system-images;android-23;google_apis;arm64-v8a"
STATE="${TMPDIR:-/tmp}/visor-frame-emulator"
mkdir -p "$STATE"

make_avd() {
  echo no | avdmanager create avd -n "$AVD" -k "$IMAGE" --force >/dev/null
  local config="$HOME/.android/avd/$AVD.avd/config.ini"
  local key
  for setting in hw.lcd.width=1280 hw.lcd.height=800 hw.lcd.density=160 hw.ramSize=1024 vm.heapSize=128 \
    hw.keyboard=yes hw.gpu.enabled=yes hw.gpu.mode=swiftshader_indirect hw.initialOrientation=landscape \
    disk.dataPartition.size=2048M; do
    key="${setting%%=*}"
    grep -v "^$key=" "$config" >"$config.tmp" || true
    mv "$config.tmp" "$config"
    echo "$setting" >>"$config"
  done
}

case "${1:-}" in
  start)
    emulator -list-avds | grep -qx "$AVD" || make_avd
    if [ -f "$STATE/pid" ] && kill -0 "$(cat "$STATE/pid")" 2>/dev/null; then
      echo "Emulator already running (pid $(cat "$STATE/pid"))"
    else
      window=(-no-window)
      [ "${EMULATOR_WINDOW:-}" = 1 ] && window=()
      nohup emulator -avd "$AVD" -port "$PORT" "${window[@]}" -no-audio -no-boot-anim -no-snapshot \
        -gpu "${EMULATOR_GPU:-swiftshader_indirect}" >"$STATE/emulator.log" 2>&1 &
      echo $! >"$STATE/pid"
    fi
    adb wait-for-device
    until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do sleep 2; done
    # The frame's landscape, unlocked and awake. This AVD is landscape by nature, so rotation 0 is
    # landscape: any other lets Android flip to reverse landscape between tests, mirroring the taps.
    adb shell settings put system accelerometer_rotation 0
    adb shell settings put system user_rotation 0
    adb shell input keyevent 82
    adb shell svc power stayon true
    echo "Emulator up: $(adb shell getprop ro.build.version.release | tr -d '\r'), $(adb shell wm size | tr -d '\r')"
    ;;
  stop)
    # Only this frame's AVD, asked by name, so another emulator on the machine is left alone.
    if [ "$(adb emu avd name 2>/dev/null | head -1 | tr -d '\r')" = "$AVD" ]; then
      adb emu kill >/dev/null
    fi
    rm -f "$STATE/pid"
    ;;
  *)
    echo "Usage: emulator.sh start|stop" >&2
    exit 1
    ;;
esac
