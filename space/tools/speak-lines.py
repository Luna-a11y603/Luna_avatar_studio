#!/usr/bin/env python3
# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Record what the character says when touched, once, in Muse's VM.

  python3 speak-lines.py --config <space>/server/src/character.json --lines lines.json

Uses the irodori-cpu server that muse-talk's speak-reply.py keeps, and writes
<space>/shared/voice/line-<id>.wav. Lines already made are left alone, so it can be
stopped and run again; a line is made anew when its text, the voice or the user's name
changed. --only head_01,cheek_02 limits it, --list shows what is missing.

Only the Python standard library is used.
"""
import argparse
import hashlib
import importlib.util
import json
import sys
import time
from pathlib import Path


def load_speaker(repo: Path):
    path = repo / "scripts" / "speak-reply.py"
    spec = importlib.util.spec_from_file_location("speak_reply", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def requests(lines: dict, character: dict, voice: list) -> dict[str, dict]:
    """File name → what to ask the voice server for."""
    name = lines.get("name", {})
    mark = name.get("placeholder", "{name}")
    called = character["userName"]
    # A name the lines were written with may be read differently from how it is spelled.
    reading = character.get("userNameReading") or (name.get("default_reading") if called == name.get("default_display") else None) or called
    out = {}
    for line in lines["lines"]:
        for text, path in (("speech", "voice"), ("speech_no_name", "voice_no_name")):
            if line.get(text) and line.get(path):
                out["line-" + Path(line[path]).stem + ".wav"] = {
                    "input": line[text].replace(mark, reading), "seed": line.get("seed", 1),
                    "instructions": lines.get("tts", {}).get("instructions", ""), "voice": voice}
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--config", required=True, type=Path, help="the space's server/src/character.json")
    parser.add_argument("--lines", required=True, type=Path)
    parser.add_argument("--only", default="", help="ids, separated by commas")
    parser.add_argument("--list", action="store_true", help="only show what is missing")
    args = parser.parse_args()
    character = json.loads(args.config.read_text(encoding="utf-8"))
    lines = json.loads(args.lines.read_text(encoding="utf-8"))
    speaker = load_speaker(Path(character["install"]["repoDir"]))
    cfg = speaker.Config(args.config)
    engine = cfg.engine
    if engine.name != "irodori-cpu":
        sys.exit("日本語のキャラクター専用です")
    if not engine.voice_file.exists():
        sys.exit(f"{engine.voice_file} がありません。先に声を作ってください。")
    wanted = requests(lines, character, [str(engine.voice_file), engine.voice_file.stat().st_mtime])
    if args.only:
        ids = {f"line-{x.strip()}{end}.wav" for x in args.only.split(",") for end in ("", "_nn")}
        wanted = {k: v for k, v in wanted.items() if k in ids}
    cfg.out.mkdir(parents=True, exist_ok=True)
    book_path = cfg.out / "lines-made.json"
    try:
        book = json.loads(book_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        book = {}
    marks = {name: hashlib.sha256(json.dumps(body, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:16]
             for name, body in wanted.items()}
    todo = [name for name in wanted if book.get(name) != marks[name] or not (cfg.out / name).exists()]
    if args.list:
        print(json.dumps({"made": len(wanted) - len(todo), "missing": todo}, ensure_ascii=False))
        return
    failed = []
    began = time.monotonic()
    for at, name in enumerate(todo, 1):
        body = {**wanted[name], "voice": engine.voice_name, "response_format": "pcm", "codec_decoder": "fast-24k"}
        if not body["instructions"]:
            del body["instructions"]
        try:
            # Muse may restart the VM, or a change of voice the server, in the middle of a long run.
            speaker.ensure_server(cfg)
            with engine.post("/v1/audio/speech", body) as res:
                pcm, rate = res.read(), int(res.headers.get("X-Sample-Rate", "24000"))
            speaker.write_atomic(cfg.out / name, speaker.wav_bytes(pcm, rate))
        except OSError as exc:
            failed.append(name)
            print(f"{name}: {exc}", file=sys.stderr, flush=True)
            continue
        book[name] = marks[name]
        speaker.write_atomic(book_path, json.dumps(book, ensure_ascii=False).encode())
        print(f"{at}/{len(todo)} {name}", file=sys.stderr, flush=True)
    print(json.dumps({"made": len(todo) - len(failed), "kept": len(wanted) - len(todo), "failed": failed,
                      "totalSec": round(time.monotonic() - began, 1)}, ensure_ascii=False))
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
