# master-clean.mp4: the take's own frames and timing, but every frame of the wrong
# size (taken while a full-page screenshot stretched the page) is replaced by the
# last normal frame. The original master.mp4 is never touched.
# python3 -I capture/clean-master.py take...
import sys, os, re, subprocess
from PIL import Image
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
for take in sys.argv[1:]:
    d = f"{root}/raw/{take}"
    lines = open(f"{d}/frames.ffconcat").read().split("\n")
    out, last_ok, fixed = [], None, 0
    for l in lines:
        m = re.match(r"file '(.+)'", l)
        if m:
            f = m.group(1)
            if Image.open(f"{d}/{f}").size == (3200, 1800):
                last_ok = f
            elif last_ok:
                f, fixed = last_ok, fixed + 1
            out.append(f"file '{f}'")
        else:
            out.append(l)
    open(f"{d}/frames-clean.ffconcat", "w").write("\n".join(out))
    subprocess.run(["npx", "remotion", "ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", "frames-clean.ffconcat",
                    "-vf", "scale=3200:1800:flags=lanczos,format=yuv420p", "-fps_mode", "cfr", "-r", "30",
                    "-c:v", "libx264", "-preset", "slow", "-crf", "12", "-movflags", "+faststart", "master-clean.mp4"], cwd=d, check=True)
    os.replace(f"{root}/public/footage/{take}.mp4", f"{root}/public/footage/{take}.mp4.old") if os.path.exists(f"{root}/public/footage/{take}.mp4") else None
    os.link(f"{d}/master-clean.mp4", f"{root}/public/footage/{take}.mp4")
    os.remove(f"{root}/public/footage/{take}.mp4.old") if os.path.exists(f"{root}/public/footage/{take}.mp4.old") else None
    print(take, "frames replaced:", fixed)
