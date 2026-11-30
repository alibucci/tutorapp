#!/bin/zsh
# frame.sh <take> <seconds> -> notes/howto/frames/<take>-<seconds>.jpg (half size)
cd "${0:A:h}/.." # the film folder
npx remotion ffmpeg -loglevel error -y -ss $2 -i raw/$1/master.mp4 -frames:v 1 -vf scale=1600:-1 notes/howto/frames/$1-$2.jpg 2>/dev/null
