# Frames in a take whose screencast size is not 3200x1800 (full-page screenshots stretch the page):
# prints their time spans in master.mp4. python3 -I capture/odd-frames.py take...
import sys, os, re, json
from PIL import Image
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = {}
for take in sys.argv[1:]:
    d = f"{root}/raw/{take}"
    lines = open(f"{d}/frames.ffconcat").read().split("\n")
    t, spans = 0.0, []
    for i, l in enumerate(lines):
        m = re.match(r"file '(.+)'", l)
        if not m or i + 1 >= len(lines) or not lines[i + 1].startswith("duration"): continue
        dur = float(lines[i + 1].split()[1])
        size = Image.open(f"{d}/{m.group(1)}").size
        if size != (3200, 1800):
            if spans and abs(spans[-1][1] - t) < 1e-3: spans[-1][1] = t + dur
            else: spans.append([t, t + dur])
        t += dur
    out[take] = [[round(a, 3), round(b, 3)] for a, b in spans]
    print(take, out[take])
json.dump(out, open(f"{root}/notes/howto/odd-frames.json", "w"), indent=1)
