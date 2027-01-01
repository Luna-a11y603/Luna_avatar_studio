#!/usr/bin/env python3
# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Make the files of a Muse space in which one of the characters lives.

  python scripts/make_space.py pink-hoodie             → work/space/pink-hoodie/ and .zip

The conversation, the voice and the microphone come from muse-talk
(https://github.com/nyosegawa/muse-talk, Apache-2.0) at the commit below; the moving
character, her lines and her manner come from this repository. Needs git and Pillow.
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
MUSE_TALK = "https://github.com/nyosegawa/muse-talk"
COMMIT = "9b0f4bfccf5fa21c5f17832189771434be33157a"
WEB = ("mesh_renderer.js", "scene.js", "portrait.js", "tuning.js", "motion.js", "mouth.js", "bubble.js", "hearts.js", "reactions.js", "shake.js", "cheek.js", "gyro.js", "gestures.js", "fluid/mask.js", "vendor/openoppai/layers.js", "vendor/openoppai/LICENSE")
ROOMS = {"day": "morning-room", "evening": "seaside-dusk", "night": "night-room"}

# Small changes to muse-talk's own files. Each text must be found exactly once.
VOICE_NAME = r"/^(turn-\d+-\d+|line-[\w-]+)\.wav$/"
PATCHES = {
    "server/src/actions.ts": [(r"/^turn-\d+-\d+\.wav$/", VOICE_NAME)],
    "server/src/privileged.ts": [(r"/^turn-\d+-\d+\.wav$/", VOICE_NAME)],
    "server/src/talk.ts": [
        ("## 今回の話しかけ\n", "## 今の日時\n${nowText()}\n\n## 今回の話しかけ\n"),
        ("(文に ' があれば取り除く)。", "(文に ' があれば取り除く)。声にする文では「私」を「わたし」と書く(「わたくし」と読まれるため。saveReply の文は「私」のままでよい)。"),
        ("気持ちの変化など)があれば、", "気持ちの変化など)があれば、予定は「明日」ではなく日付にして、"),
        ("function quote(text: string)", '''/** The VM's clock is not the user's, so say the time where the user is. */
function nowText(): string {
  const timeZone = (character as { timeZone?: string }).timeZone ?? "Asia/Tokyo";
  return new Intl.DateTimeFormat("ja-JP", { timeZone, dateStyle: "full", timeStyle: "short" }).format(new Date());
}

function quote(text: string)'''),
    ],
    "client/src/core/audio.ts": [
        ("let current: AudioBufferSourceNode | null = null;",
         "let current: AudioBufferSourceNode | null = null;\nlet volume: GainNode | null = null;\nlet startedAt = 0;\nconst FADE = 0.12; // seconds"),
        ("    source.connect(out);\n", "    volume = ctx.createGain();\n    source.connect(volume).connect(out);\n"),
        ("    source.start();\n", "    startedAt = ctx.currentTime;\n    source.start();\n"),
        ("      source.stop();\n", '''      const now = context?.currentTime ?? 0;
      volume?.gain.setValueAtTime(1, now);
      volume?.gain.linearRampToValueAtTime(0, now + FADE);
      source.stop(now + FADE);
'''),
        ("/** How loud the voice is right now", '''/** What is being heard and how far into it, for the mouth to follow. */
export function nowPlaying(): { buffer: AudioBuffer; time: number } | null {
  if (!context || !current?.buffer) return null;
  return { buffer: current.buffer, time: context.currentTime - startedAt - (context.outputLatency || 0) };
}

/** How loud the voice is right now'''),
    ],
    "client/src/core/talk.ts": [
        ('import { EMOTIONS, hasVoice,', 'import { EMOTIONS, engine, hasVoice,'),
        ('import { text as words', 'import { lineVoice } from "./lines";\nimport { text as words'),
        ("  /** Wait until the user taps, or something else begins. */", '''  /** Say a line of her own, such as the answer to a touch. It is not part of the conversation. */
  async sayLine(line: { text: string; emotion: string; voice: string | null }) {
    if (this.state.mood === "waiting") return;
    const live = this.begin();
    const show = (voiceSource: VoiceSource | null) =>
      this.set({ mood: "speaking", emotion: line.emotion as Emotion, line: line.text, speakingTurn: null, voiceSource, notice: null });
    show(null);
    const buffer = this.state.voiceOn && line.voice ? await lineVoice(line.voice) : null;
    if (!live()) return;
    const aloud = buffer !== null && this.state.voiceOn && audioReady();
    show(aloud ? engine : "text");
    await (aloud ? playBuffer(buffer) : sleep(readingTime(line.text)));
    if (live()) this.rest();
  }

  /** Show a line without saying it. */
  showLine(line: { text: string; emotion: string }) {
    if (this.state.mood !== "idle") return;
    this.begin();
    this.set({ line: line.text, emotion: line.emotion as Emotion });
    this.rest();
  }

  /** Wait until the user taps, or something else begins. */'''),
    ],
}

RULES = """1〜3文、合わせて80字くらいまでの話し言葉。ト書きや説明は書かない。相手の話に具体的に答え、知らないことは知っているふりをしない。同じ言い回しや見本のセリフをそのまま繰り返さない。触れ合いの話は照れや甘えまでにし、性的な内容にしない。"""
CHILD = "恋愛の話にはしない。友だちや先生に向ける親しみで話す。"
STYLES = {
    "neutral": "", "happy": "嬉しそうに明るく", "laugh": "楽しそうに笑いながら", "shy": "少し照れて小さめの声で",
    "surprised": "驚いて", "sad": "少し沈んだ声で", "angry": "少しむっとして", "thinking": "考えながらゆっくり",
    "troubled": "困ったように", "sleepy": "眠そうにゆっくり",
}


def read(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def write(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def fetch_muse_talk(given: Path | None) -> Path:
    """A clone of muse-talk at COMMIT. A clone that was given is only read."""
    repo = given or ROOT / "work" / "muse-talk"
    git = ["git", "-C", str(repo)]
    if not given:
        if not (repo / ".git").exists():
            subprocess.run(["git", "init", "-q", str(repo)], check=True)
        if subprocess.run([*git, "cat-file", "-e", COMMIT + "^{commit}"], capture_output=True).returncode:
            subprocess.run([*git, "fetch", "-q", "--depth", "1", MUSE_TALK, COMMIT], check=True)
        subprocess.run([*git, "checkout", "-q", "--detach", COMMIT], check=True)
    elif subprocess.run([*git, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip() != COMMIT:
        print(f"注意: {repo} は確認済みの版（{COMMIT[:7]}）と違います", file=sys.stderr)
    return repo


def patch(template: Path) -> None:
    for name, changes in PATCHES.items():
        path = template / name
        text = path.read_text(encoding="utf-8")
        for old, new in changes:
            if text.count(old) != 1:
                sys.exit(f"muse-talk の {name} が想定と違います: {old.strip()[:60]!r}")
            text = text.replace(old, new)
        path.write_text(text, encoding="utf-8")


def webp(image: Image.Image) -> bytes:
    out = io.BytesIO()
    small = max(image.size) < 700
    # Small parts sit on the big picture, where a loss would show as a seam.
    image.save(out, "WEBP", lossless=small, quality=90, alpha_quality=100, method=6)
    return out.getvalue()


def packed_images(rig: dict, folder: Path, parts: dict[str, Image.Image]) -> dict[str, str]:
    """The pictures the page needs, by file name: every part, and the room of a scene model."""
    packed = {name: webp(image) for name, image in parts.items()}
    background = (rig.get("scene") or {}).get("background")
    if background is not None:
        if not isinstance(background, str) or not re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(webp|png)", background) or ".." in background:
            raise ValueError(f"Unsafe scene background filename: {background!r}")
        bg_path = (folder / background).resolve()
        if not bg_path.is_relative_to(folder.resolve()):
            raise ValueError(f"Scene background escapes parts folder: {background!r}")
        with Image.open(bg_path) as image:
            packed[background] = webp(image)
    return {name: base64.b64encode(data).decode() for name, data in packed.items()}


def faces(rig: dict, off: list[str], parts: dict[str, Image.Image], out: Path) -> None:
    """Still faces for the history, the widget and phones that cannot draw her."""
    layers = {layer["id"]: layer for layer in rig["layers"] if layer.get("visible", True)}
    has = lambda name: name in layers and name not in off
    base = [i for i in layers if not re.match(r"(eye|iris|mouth|blush_extra)", i)]
    opened = ["eyes_sclera", "iris_left", "iris_right"]
    happy = ["eyes_happy"] if has("eyes_happy") else opened
    half = ["eyes_half"] if has("eyes_half") else ["eyes_closed"]
    smile = "mouth_smile" if has("mouth_smile") else "mouth_closed"
    wide = "mouth_a" if has("mouth_a") else smile
    looks = {
        "neutral": (opened, "mouth_closed", 0), "happy": (happy, smile, .6), "laugh": (happy, wide, .4),
        "shy": (opened, "mouth_closed", 1), "surprised": (opened, "mouth_o" if has("mouth_o") else wide, .2),
        "sad": (half, "mouth_closed", 0), "angry": (opened, "mouth_closed", 0), "thinking": (half, "mouth_closed", 0),
        "troubled": (opened, "mouth_closed", .3), "sleepy": (half, "mouth_closed", .3),
    }
    (lx, ly), (rx, ry), (mx, my) = (rig["pivots"][k] for k in ("eyeLeft", "eyeRight", "mouth"))
    side = 3.4 * ((rx - lx) ** 2 + (ry - ly) ** 2) ** .5
    cx, cy = (lx + rx + mx) / 3, (ly + ry) / 2
    box = tuple(round(v) for v in (cx - side / 2, cy - side / 2, cx + side / 2, cy + side / 2))
    out.mkdir(parents=True, exist_ok=True)
    for name, (eyes, mouth, blush) in looks.items():
        shown = {*base, *eyes, mouth, *(["blush_extra"] if blush else [])}
        picture = Image.new("RGBA", tuple(rig["canvasSize"]))
        for layer in sorted((layers[i] for i in shown if i in layers), key=lambda x: x["z"]):
            part = parts[layer["file"]].copy()
            if layer["id"] == "blush_extra":
                part.putalpha(part.getchannel("A").point(lambda a, k=blush: round(a * k)))
            x, y, w, h = layer["bbox"]
            if part.size != (w, h):
                part = part.resize((w, h), Image.LANCZOS)
            picture.alpha_composite(part, (max(0, x), max(0, y)), (max(0, -x), max(0, -y)))
        card = Image.new("RGBA", (512, 512), "#d9d3ea")
        card.alpha_composite(picture.crop(box).resize((512, 512), Image.LANCZOS))
        card.convert("RGB").save(out / f"{name}.webp", quality=86, method=6)


def character(key: str, persona: str, lines: dict | None, child: bool) -> dict:
    """muse-talk's character.json from what this repository knows about the character."""
    heading = re.search(r"^#\s*(.+?)(?:（|\(|\s|$)", persona, re.M)
    name = (lines or {}).get("character") or (heading[1] if heading else key)
    row = lambda label: re.search(rf"^\|\s*{label}\s*\|\s*([^|]+?)\s*\|", persona, re.M)
    called = (lines or {}).get("name", {})
    user = called.get("default_display") or "あなた"
    mark = called.get("placeholder", "{name}")
    ordinary = [x for x in (lines or {}).get("lines", []) if x["part"] != "combo"]
    step = max(1, len(ordinary) // 14)
    samples = [x["text"].replace(mark, user) for x in ordinary[::step][:14]]
    # The widget shows this at any hour, so it must not be a line for the morning.
    timeless = [x for x in ordinary if x.get("time", "any") == "any" and x["part"] in ("greet", "any")]
    greet = min(timeless, key=lambda x: x["part"] != "greet")["text"].replace(mark, user) if timeless else "おかえり。"
    base = (lines or {}).get("tts", {}).get("instructions", "")
    # The title of the notes would close the list the prompt puts them in.
    notes = re.sub(r"^#+\s*", "・", re.sub(r"^#\s.*\n+", "", persona.strip()), flags=re.M)
    style = "上の人物の口調のとおり。" + RULES + (CHILD if child else "")
    if samples:
        style += "\n  話し方の見本:\n" + "\n".join("  ・" + s for s in samples)
    return {
        "language": "ja", "name": name, "title": f"{name}と話す", "userName": user, "timeZone": "Asia/Tokyo",
        "firstPerson": (row("一人称") or ["", "私"])[1], "persona": notes, "speakingStyle": style, "greeting": greet,
        "voice": {
            "irodori": {"voiceFile": f"/home/hatch/irodori/voices/{key}.voice.gguf", "model": "irodori-tts-v5-mf"},
            "chibi": {"voice": "mio"},
            "styleByEmotion": {e: s for e, words in STYLES.items() if (s := base + (words + "。" if words else ""))},
        },
        "install": {"repoDir": "/home/hatch/muse-talk", "spaceDir": f"/home/hatch/workspace/ts-spaces/{key}"},
    }


def make(key: str, out: Path, muse_talk: Path) -> None:
    folder = ROOT / "assets" if key == "default" else ROOT / "assets" / "models" / key
    persona = ROOT / "lines" / key / "口調とペルソナ.md"
    if not re.fullmatch(r"[\w-]{1,80}", key, re.ASCII) or not (folder / "rig.json").exists():
        sys.exit(f"モデル {key} がありません")
    if not persona.exists():
        sys.exit(f"{persona.relative_to(ROOT)} がありません。skills/character-tap-lines で作ってください")
    optional = lambda path: read(path) if path.exists() else None
    rig, lines = read(folder / "rig.json"), optional(persona.parent / "lines.json")
    profile = optional(ROOT / "web" / "profiles" / f"{key}.json") or {}
    listed = next((m for m in read(ROOT / "assets" / "models.json") if m["id"] == key), {})
    calm = listed.get("shake") is False

    if out.exists():
        shutil.rmtree(out)
    template, client = out / "template", out / "template" / "client" / "src"
    shutil.copytree(muse_talk / "template", template)
    patch(template)
    shutil.copy(muse_talk / "LICENSE", out / "LICENSE-muse-talk")
    (out / "NOTICE").write_text(
        f"template/ is made from muse-talk ({MUSE_TALK}, commit {COMMIT}), Apache License 2.0 (LICENSE-muse-talk).\n"
        "Changed by Luna Avatar Studio: " + ", ".join(PATCHES) + "; client/src/skin/ (Skin, Stage, Call, Composer, scene, live-style, assets).\n"
        "Added: client/src/avatar/, client/src/core/lines.ts. client/src/avatar/vendor/openoppai/layers.js is from the OpenOPPAI demo (https://openoppai.com/), MIT License, Copyright (c) 2026 NyxYujin (its LICENSE beside it). Removed: the ears for other languages (Moonshine).\n", encoding="utf-8")

    # Only for other languages than Japanese, and too new for the TypeScript of Muse's spaces.
    for name in ("ears.moonshine.worker.ts", "moonshine.ts", "moonshine-files.ts", "cutter.ts"):
        (client / "core" / name).unlink()

    # --- The look ---
    shutil.rmtree(client / "skin" / "assets")
    (client / "skin" / "assets").mkdir()
    for room, picture in ROOMS.items():
        shutil.copy(ROOT / "web" / "backgrounds" / f"{picture}.webp", client / "skin" / "assets" / f"{room}.webp")
    for path in (ROOT / "space" / "skin").iterdir():
        shutil.copy(path, client / "skin")
    shutil.copy(ROOT / "space" / "core" / "lines.ts", client / "core")
    shutil.copytree(ROOT / "space" / "avatar", client / "avatar")
    for name in WEB:
        target = client / "avatar" / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(ROOT / "web" / name, target)

    # --- The character ---
    parts = {}
    for layer in rig["layers"]:
        with Image.open(folder / "parts" / layer["file"]) as image:
            parts[layer["file"]] = image.convert("RGBA")
    zones = optional(persona.parent / "zones.json") or (lines or {}).get("hit_zones")
    keep = ("id", "part", "time", "expression", "text", "voice", "text_no_name", "voice_no_name", "taps")
    model = {
        "id": key, "rig": rig, "profile": profile, "shake": None if calm else optional(ROOT / "web" / "shake" / f"{key}.json"),
        "frame": {"scale": 100, "x": 0, "y": 0}, "zones": zones,
        "lines": lines and {**{k: lines[k] for k in ("name", "time_ranges", "rules") if k in lines},
                            "lines": [{k: x[k] for k in keep if k in x} for x in lines["lines"]]},
        "images": packed_images(rig, folder / "parts", parts),
    }
    (client / "avatar" / "model.json").write_text(json.dumps(model, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    shutil.rmtree(client / "character" / "faces")
    faces(rig, profile.get("off", []), parts, client / "character" / "faces")
    write(template / "server" / "src" / "character.json", character(key, persona.read_text(encoding="utf-8"), lines, calm))

    # --- For Muse's agent ---
    shutil.copy(ROOT / "skills" / "muse-space" / "SKILL.md", out)
    shutil.copytree(ROOT / "space" / "tools", out / "tools", ignore=shutil.ignore_patterns("__pycache__"))
    if lines:
        write(out / "tools" / "lines.json", lines)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("model")
    parser.add_argument("--muse-talk", type=Path, help="a clone to use instead of fetching the checked commit")
    parser.add_argument("--out", type=Path, help="folder to (re)make; default work/space/<model>")
    args = parser.parse_args()
    out = (args.out or ROOT / "work" / "space" / args.model).resolve()
    if out.exists() and any(out.iterdir()) and not (out / "NOTICE").exists():
        sys.exit(f"{out} は別の用途のフォルダのようです。空のフォルダを指定してください")
    make(args.model, out, fetch_muse_talk(args.muse_talk))
    archive = shutil.make_archive(str(out), "zip", out.parent, out.name)
    print(f"{out}\n{archive} ({Path(archive).stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
