# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Write the face picture and prompts that any image generator or artist can work from."""
import argparse, json
from pathlib import Path
from PIL import Image
from materials import face_box

ROOT = Path(__file__).resolve().parents[1]
KEEP = ('Edit the attached anime face. Keep the exact same square framing, head position and size, face outline, hair, '
        'eyebrows, nose, colors, line art and background. Change only what is described below, '
        "matching the character's own style, line weight, eyelash color and skin tone. No text, no extra elements.")
PROMPTS = {
    'eyes_half': ('半目（前髪が目に重なる絵で使う。eyes_closed も必要）', 'Lower both upper eyelids halfway over the irises, keeping any hair in front of the eyes. Keep the gaze and the mouth unchanged.'),
    'eyes_closed': ('閉じ目', 'Close both eyes gently: downward-curving closed eyelashes with smooth skin above. Keep the mouth unchanged.'),
    'eyes_happy': ('笑顔の目', 'Close both eyes in a joyful smile: upward-curving arcs (^ ^). Keep the mouth unchanged.'),
    'mouth_a': ('「あ」の口', 'Open the mouth in a clear "ah" vowel while speaking, about as wide as the mouth is now. Keep the eyes unchanged.'),
    'mouth_o': ('「お」の口', 'Open the mouth in a small rounded "oh" vowel while speaking, narrower than the mouth is now. Keep the eyes unchanged.'),
    'mouth_smile': ('笑顔の口', 'Change the mouth to a warm open smile, only about 1.2 times as wide as the mouth is now. Keep the eyes unchanged.'),
}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('spec', type=Path)
    spec = json.loads(parser.parse_args().spec.read_text())
    folder = ROOT / 'work/models' / spec['source']
    original = Image.open(folder / 'original.png').convert('RGBA')
    if list(original.size) != spec['size']:
        raise SystemExit('原画の寸法が設計と違います')
    x, y, side = box = face_box(spec)
    # A flat, freshly saved picture carries no generation metadata to outside services.
    flat = Image.new('RGBA', original.size, 'white')
    flat.alpha_composite(original)
    face = flat.crop((x, y, x + side, y + side)).convert('RGB')
    if side < 1024:
        face = face.resize((1024, 1024), Image.LANCZOS)
    kit = folder / 'kit'
    kit.mkdir(exist_ok=True)
    clean = Image.new('RGB', face.size)
    clean.paste(face)
    clean.save(kit / 'face.png')
    (kit / 'kit.json').write_text(json.dumps({'size': spec['size'], 'box': box}) + '\n')
    for kind in ('face', 'parts'):
        (folder / 'materials' / kind).mkdir(parents=True, exist_ok=True)
    text = [f'# {spec["label"]} の表情素材\n\n`face.png` を画像生成に渡し、結果を `../materials/face/<名前>.png` に保存します。'
            '一部だけでも使えます。ない分は簡易の線画になります。\n']
    for key, (label, change) in PROMPTS.items():
        text.append(f'## {label} → `{key}.png`\n\n```text\n{KEEP}\n{change}\n```\n')
    (kit / 'PROMPTS.md').write_text('\n'.join(text))
    print(kit)

if __name__ == '__main__':
    main()
