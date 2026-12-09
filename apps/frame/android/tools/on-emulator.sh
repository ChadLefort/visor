# Sourced from apps/frame/android by the scripts that run on the frame's emulator (tools/emulator.sh)
# against the fake Visor (tools/fake-visor.fixture.ts).
ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
# The frame's emulator only, never a device on USB: adb and Gradle's connected tests both follow
# ANDROID_SERIAL, so nothing installs anywhere else.
export ANDROID_SERIAL=emulator-5584

# Waits up to $1 seconds for the command after it to succeed.
until_true() {
  local end=$((SECONDS + $1))
  shift
  until "$@"; do
    [ $SECONDS -lt $end ] || return 1
    sleep 0.2
  done
}

# Boots the emulator, and stops unless ANDROID_SERIAL is one.
emulator_up() {
  tools/emulator.sh start
  [ "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1 ] || {
    echo "$ANDROID_SERIAL isn't an emulator" >&2
    exit 1
  }
}

# Starts the fake Visor on ports 5180 and 5181 and sets `fake` to its PID, for the caller's exit
# trap. Stops with its log when it exits or isn't listening within 30 s.
fake_visor_up() {
  local log end
  log="$(mktemp -t visor-frame-fake)"
  bun tools/fake-visor.fixture.ts 5180 5181 >"$log" 2>&1 &
  fake=$!
  end=$((SECONDS + 30))
  until grep -q "Fake Visor on" "$log"; do
    if ! kill -0 "$fake" 2>/dev/null || [ $SECONDS -ge $end ]; then
      kill "$fake" 2>/dev/null || true
      echo "The fake Visor didn't start:" >&2
      cat "$log" >&2
      exit 1
    fi
    sleep 0.2
  done
}
