# Contact sheet of a take: one tile every STEP seconds, time stamped. python3 -I capture/strip.py take step
import sys, subprocess, os, tempfile, glob
from PIL import Image, ImageDraw
take, step = sys.argv[1], float(sys.argv[2])
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = f"{root}/raw/{take}/master.mp4"
d = tempfile.mkdtemp(dir=os.environ.get("TMPDIR_FILM"))
subprocess.run(["npx", "remotion", "ffmpeg", "-loglevel", "error", "-i", src, "-vf", "scale=400:225", "-r", f"{1/step:.4f}", f"{d}/%04d.png"], cwd=root, check=True)
fs = sorted(glob.glob(f"{d}/*.png")); cols = 5
rows = (len(fs) + cols - 1) // cols
sheet = Image.new("RGB", (cols * 400, rows * 225), "white")
for i, f in enumerate(fs):
    im = Image.open(f); dr = ImageDraw.Draw(im)
    dr.rectangle([0, 0, 58, 20], fill="black"); dr.text((4, 4), f"{i*step:.0f}s", fill="yellow")
    sheet.paste(im, ((i % cols) * 400, (i // cols) * 225))
sheet.save(f"{root}/notes/howto/strips/{take}.jpg", quality=85)
print(take, len(fs), sheet.size)
