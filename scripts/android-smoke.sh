#!/usr/bin/env bash
# Installs the release APK on an emulator, walks through onboarding with sample data,
# visits the main tabs and screenshots each step. Fails on a blank screen.
set -u
mkdir -p shots
PKG=app.pocket.finance
# Let the emulator settle so system apps don't throw "isn't responding" dialogs over ours.
adb shell settings put global window_animation_scale 0
adb shell settings put global hide_error_dialogs 1 2>/dev/null || true
sleep 40
adb install -r out/*.apk
adb logcat -c
ACT=$(adb shell cmd package resolve-activity --brief $PKG | tail -1 | tr -d '\r')
echo "Launcher activity: $ACT"
for attempt in 1 2 3; do
  adb shell am start -W -n "$ACT" | tr -d '\r'
  sleep 8
  PID=$(adb shell pidof $PKG | tr -d '\r')
  FG=$(adb shell dumpsys activity activities | grep -m1 -E "mResumedActivity|topResumedActivity" | tr -d '\r')
  echo "attempt $attempt: pid=[$PID] $FG"
  echo "$FG" | grep -q "$PKG" && break
done
adb exec-out screencap -p > shots/android-00a-launch.png
sleep 10
cap() { dismiss_anr; adb exec-out screencap -p > "shots/$1.png"; }

# Tap the centre of the first on-screen element whose text/content-desc contains $1.
# Dismiss emulator system "isn't responding" dialogs (not ours) by choosing Wait.
dismiss_anr() {
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  adb pull /sdcard/ui.xml ui.xml >/dev/null 2>&1
  if grep -q "isn't responding" ui.xml 2>/dev/null; then
    xy=$(python3 -c "
import re
x=open('ui.xml',encoding='utf-8',errors='ignore').read()
for m in re.finditer(r'<node [^>]*>', x):
    n=m.group(0)
    if 'text=\"Wait\"' in n:
        b=re.search(r'bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]\"', n)
        if b:
            a=list(map(int,b.groups())); print((a[0]+a[2])//2,(a[1]+a[3])//2); break
")
    [ -n "$xy" ] && adb shell input tap $xy && sleep 2
  fi
}

tap() {
  for attempt in 1 2 3 4 5; do
    dismiss_anr
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    adb pull /sdcard/ui.xml ui.xml >/dev/null 2>&1
    xy=$(python3 - "$1" <<'PY'
import re, sys
t = sys.argv[1]
x = open('ui.xml', encoding='utf-8', errors='ignore').read()
for m in re.finditer(r'<node [^>]*>', x):
    n = m.group(0)
    txt = (re.search(r' text="([^"]*)"', n) or [None, ''])[1] + ' ' + (re.search(r'content-desc="([^"]*)"', n) or [None, ''])[1]
    if t.lower() in txt.lower():
        b = re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', n)
        if b:
            x1, y1, x2, y2 = map(int, b.groups())
            print((x1 + x2) // 2, (y1 + y2) // 2)
            break
PY
)
    if [ -n "$xy" ]; then adb shell input tap $xy; sleep 2; return 0; fi
    sleep 2
  done
  echo "::warning::could not find '$1' on screen"
  return 1
}

cap android-00-welcome
tap "Get started"; cap android-01-name
tap "Continue"
tap "Explore with sample data"; cap android-02-account
tap "Continue"
tap "Skip for now"; sleep 6; cap android-03-home
tap "Activity"; sleep 2; cap android-04-activity
tap "Insights"; sleep 2; tap "Monthly plan"; sleep 2; cap android-05-plan
tap "More"; sleep 2; cap android-06-more
tap "Balance check"; sleep 2; cap android-07-check
tap "Add transaction"; sleep 2; cap android-08-add

adb logcat -d -b crash > shots/android-crash.txt 2>/dev/null || true
adb logcat -d | grep -v -iE "uiautomator|nativeloader|RuntimeInit|Using default boot image|lock profiling|Shutting down VM|Calling main entry" \
  | grep -iE "pocket|FATAL|AndroidRuntime|ActivityManager|ActivityTaskManager|chromium|Console|Tauri|RustStdoutStderr|DEBUG" | tail -300 > shots/android-logcat.txt || true
echo "--- crash buffer ---"; head -60 shots/android-crash.txt
echo "--- app lifecycle ---"; grep -iE "pocket" shots/android-logcat.txt | grep -iE "died|crash|kill|ANR|Force|finish|Start proc|Displayed" | head -20 || true
echo "--- web console ---"; grep -iE "Console|Uncaught" shots/android-logcat.txt | head -20 || true
status=0
for f in shots/*.png; do
  sd=$(python3 -c "
from PIL import Image, ImageStat
im = Image.open('$f').convert('L'); print(ImageStat.Stat(im).stddev[0] / 255)" 2>/dev/null || echo 1)
  echo "$f stddev=$sd"
  awk -v s="$sd" 'BEGIN{ exit !(s < 0.02) }' && { echo "::error::$f looks blank"; status=1; }
done
exit $status
