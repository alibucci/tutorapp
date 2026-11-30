# Finds frames in a take where the page is drawn squeezed (full-page screenshots, lost zoom):
# the content's horizontal extent shrinks well below its neighbours'. python3 -I capture/glitch-scan.py take...
import sys, subprocess, os, json
import numpy as np
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = 320, 180
for take in sys.argv[1:]:
    import tempfile, glob
    from PIL import Image
    d = tempfile.mkdtemp(dir=os.environ.get("TMPDIR_FILM"))
    subprocess.run(["npx", "remotion", "ffmpeg", "-loglevel", "error", "-i", f"{root}/raw/{take}/master.mp4",
                    "-vf", f"scale={W}:{H}", f"{d}/%05d.png"], cwd=root, check=True)
    fs = sorted(glob.glob(f"{d}/*.png"))
    fr = np.stack([np.asarray(Image.open(f).convert("L")) for f in fs]).astype(np.int16)
    for f in fs: os.remove(f)
    bg = np.median(fr[:, :, :8], axis=(1, 2))  # page background at the left edge
    ink = np.abs(fr - bg[:, None, None]) > 18
    cols = ink[:, 20:, :].any(axis=1)  # below the header strip
    ext = np.array([(np.flatnonzero(c)[-1] - np.flatnonzero(c)[0]) if c.any() else 0 for c in cols])
    bad = []
    for i in range(len(ext)):
        lo, hi = max(0, i - 30), min(len(ext), i + 31)
        ref = np.median(ext[lo:hi])
        if ref > 80 and ext[i] < 0.8 * ref:
            bad.append(i)
    spans = []
    for i in bad:
        if spans and i - spans[-1][1] <= 2: spans[-1][1] = i
        else: spans.append([i, i])
    ev = json.load(open(f"{root}/raw/{take}/events.json"))["events"]
    stills = [round(e["t"], 2) for e in ev if e["label"].startswith("still:") and e.get("fullPage")]
    print(take, "glitch spans (s):", [(round(a / 30, 2), round((b + 1) / 30, 2)) for a, b in spans], "| full-page stills:", stills)
