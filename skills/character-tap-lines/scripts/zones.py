#!/usr/bin/env python3
# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""触れる場所を絵に重ねて描く。使い方: zones.py spec.json モデルのフォルダ 出力.png（Pillow が要る）"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw

spec = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
model = Path(sys.argv[2])
size = tuple(json.loads((model / "rig.json").read_text(encoding="utf-8"))["canvasSize"])
if list(size) != spec["hit_zones"]["canvas"]:
    sys.exit(f"canvas が違う: 絵は {size}、spec は {spec['hit_zones']['canvas']}")
body = Image.open(model / "parts/body.png").convert("RGBA")
if body.size != size:
    sys.exit(f"body.png の大きさ {body.size} が canvasSize {size} と違う。位置を手で合わせる")
img = Image.new("RGBA", size, (90, 90, 90, 255))
img.alpha_composite(body)
layer = Image.new("RGBA", size, (0, 0, 0, 0))
d = ImageDraw.Draw(layer)
colors = [(255, 80, 80), (80, 200, 90), (90, 140, 255), (255, 190, 40), (220, 90, 230), (40, 210, 220)]
zones = spec["hit_zones"]["zones"]
for n, z in reversed(list(enumerate(zones))):
    c = colors[n % len(colors)]
    for x, y, rx, ry in z["shapes"]:
        d.ellipse([x - rx, y - ry, x + rx, y + ry], fill=c + (90,), outline=c + (255,), width=5)
        d.text((x, y), f"{n + 1} {z['part']}", fill="white", stroke_fill="black", stroke_width=3, font_size=48, anchor="mm")
img.alpha_composite(layer)
img.thumbnail((1000, 1400))
img.convert("RGB").save(sys.argv[3])
