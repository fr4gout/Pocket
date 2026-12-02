#!/usr/bin/env bash
# Runs the real built desktop app (Tauri + Rust + SQLCipher) under a virtual display,
# executes the storage self-test, and screenshots every screen. Fails on black screens.
set -u
mkdir -p shots
export POCKET_SELFTEST=1 POCKET_SELFTEST_OUT="$PWD/selftest.log"
export WEBKIT_DISABLE_COMPOSITING_MODE=1 LIBGL_ALWAYS_SOFTWARE=1 NO_AT_BRIDGE=1
rm -f selftest.log
Xvfb :99 -screen 0 1440x900x24 >/dev/null 2>&1 &
export DISPLAY=:99
sleep 2
BIN=src-tauri/target/release/pocket
"$BIN" > app.log 2>&1 &
PID=$!

shot() { import -window root "shots/$1.png" 2>/dev/null || true; }
brightness() { convert "$1" -colorspace Gray -format "%[fx:mean]" info: 2>/dev/null || echo 0; }

sleep 10
shot desktop-00-boot
done_lines=0
for i in $(seq 1 150); do
  sleep 1
  [ -f selftest.log ] || continue
  total=$(wc -l < selftest.log)
  while [ "$done_lines" -lt "$total" ]; do
    done_lines=$((done_lines + 1))
    line=$(sed -n "${done_lines}p" selftest.log)
    echo "selftest: $line"
    case "$line" in
      SCREEN*) shot "desktop-$(printf %02d "$done_lines")-${line#SCREEN }" ;;
    esac
  done
  grep -q "TOUR DONE" selftest.log && break
done
kill $PID 2>/dev/null || true

echo "--- app log ---"; tail -40 app.log
status=0
grep -q "PASS storage" selftest.log 2>/dev/null || { echo "::error::Storage self-test did not pass"; status=1; }
grep -q "^FAIL" selftest.log 2>/dev/null && { echo "::error::$(grep '^FAIL' selftest.log)"; status=1; }
grep -q "TOUR DONE" selftest.log 2>/dev/null || { echo "::error::Screen tour did not finish"; status=1; }
for f in shots/desktop-[1-9]*.png shots/desktop-0[1-9]*.png; do
  [ -f "$f" ] || continue
  b=$(brightness "$f")
  echo "$f brightness=$b"
  # A dark UI averages ~0.05–0.15; a blank black window is ~0.0x with no variation.
  sd=$(convert "$f" -colorspace Gray -format "%[fx:standard_deviation]" info: 2>/dev/null || echo 0)
  awk -v s="$sd" 'BEGIN{ exit !(s < 0.02) }' && { echo "::error::$f looks blank (std dev $sd)"; status=1; }
done
exit $status
