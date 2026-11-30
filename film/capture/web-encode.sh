#!/bin/zsh
# Web copies of the finished films for the site's Help page: ~1 Mbit/s 1080p H.264,
# moov atom first (plays before it has fully downloaded), plus a poster per film.
cd "${0:A:h}/.." # the film folder
OUT=out/web
enc() { # src name poster-second
  npx remotion ffmpeg -y -loglevel error -i "$1" -c:v libx264 -preset slow -crf 24 -maxrate 1400k -bufsize 2800k \
    -profile:v high -pix_fmt yuv420p -c:a aac -b:a 128k -movflags +faststart "$OUT/$2.mp4" &&
  npx remotion ffmpeg -y -loglevel error -ss "$3" -i "$1" -frames:v 1 -vf scale=1280:-2 "$OUT/$2.png" &&
  echo "$2 $(( $(stat -f %z "$OUT/$2.mp4") / 1024 )) KB"
}
enc out/aloudli-howto-core-v3.mp4 help-core-v3 3
for f in out/addons/aloudli-howto-A*-*.mp4; do
  n=$(basename "$f" .mp4 | sed -E 's/aloudli-howto-A0?([0-9]+)-.*/a\1/')
  enc "$f" "help-$n-v1" 1.2
done
