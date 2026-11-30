#!/bin/zsh
cd "${0:A:h}/.." # the film folder
step() { echo "=== $1"; env ${=ENVV} node "${@:2}" > notes/howto/run-$1.log 2>&1; if grep -q "FAILED" notes/howto/run-$1.log; then grep "FAILED" notes/howto/run-$1.log; echo "STOPPED at $1"; exit 1; fi; grep "master.mp4" notes/howto/run-$1.log; }
ENVV="" step c1c2 capture/h01-c1c2-account-student.mjs hd-c1c2-take4
ENVV="PARTS=c7" step c7 capture/h20-c5c7c10-review.mjs hd-review-c7-take2
ENVV="" step send capture/h30-c8c9c11-send-play-results.mjs hd1
echo "=== ALL DONE"
