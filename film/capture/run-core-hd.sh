#!/bin/zsh
# Films the whole core in 2x, in order; stops at the first failed take.
cd "${0:A:h}/.." # the film folder
step() { echo "=== $1"; node "${@:2}" > notes/howto/run-$1.log 2>&1; if grep -q "FAILED" notes/howto/run-$1.log; then grep "FAILED" notes/howto/run-$1.log; echo "STOPPED at $1"; exit 1; fi; grep "master.mp4" notes/howto/run-$1.log; }
step c1c2 capture/h01-c1c2-account-student.mjs hd-c1c2-take3
step c3c4 capture/h10-c3c4-lesson-debrief.mjs hd-c3c4-take1
step review capture/h20-c5c7c10-review.mjs hd-review-take1
step send capture/h30-c8c9c11-send-play-results.mjs hd1
echo "=== ALL DONE"
