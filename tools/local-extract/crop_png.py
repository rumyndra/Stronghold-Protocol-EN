"""[CUSTOM 2026-12-13] crop_png.py <src.png> <dst.png> <x0> <y0> <x1> <y1> — one rectangle of a PNG (tools/cut-platform.mjs:
the platform block's part of its donor battlefield's lightmap)."""
import sys
from PIL import Image

src, dst, x0, y0, x1, y1 = sys.argv[1], sys.argv[2], *map(int, sys.argv[3:7])
Image.open(src).crop((x0, y0, x1, y1)).save(dst, optimize=True)
