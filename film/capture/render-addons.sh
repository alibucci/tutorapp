#!/bin/zsh
# Final add-on films: one bundle, then each chapter as its own file, then all of them together.
cd "${0:A:h}/.." # the film folder
BX=$(python3 -c 'import json;print(json.load(open("notes/render-browser.json"))["browserExecutable"])')
rm -rf build/addons && npx remotion bundle remotion/index.ts --out-dir build/addons >/dev/null || exit 1
mkdir -p out/addons
typeset -A NAMES
NAMES=(A1 group-lessons A2 wrong-student A3 extra-homework A4 profile-options A5 adult-learners A6 pronunciation-checks A7 own-picture A8 manage-homework A9 family-sign-in A10 weekly-note A11 notifications A12 archive-restore A13 first-note A14 teaching-in-the-room A15 interrupted-recording)
Q=(--browser-executable="$BX" --codec=h264 --crf=14 --x264-preset=slow --audio-bitrate=320k)
for i in ${=ONLY:-1 2 3 4 5 6 7 8 9 10 11 12 13 14 15}; do
  id=A$i; n=$(printf "A%02d" $i)
  npx remotion render build/addons HowTo$id "out/addons/aloudli-howto-$n-${NAMES[$id]}.mp4" $Q >/dev/null 2>notes/howto/render-$id.err && echo "done $id" || echo "FAILED $id"
done
npx remotion render build/addons HowToAddons out/addons/aloudli-howto-addons-all.mp4 $Q >/dev/null 2>notes/howto/render-all.err && echo "done all" || echo "FAILED all"
