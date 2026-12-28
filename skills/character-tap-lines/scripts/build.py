#!/usr/bin/env python3
# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""spec.json を点検し、lines.json・演技指定.md・Museに渡す文.md を書き出す。
使い方: build.py spec.json 出力フォルダ"""
import json, re, sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXPR = {"neutral": "通常", "happy": "笑顔", "shy": "照れ", "surprised": "驚き", "sleepy": "眠そう", "wink": "ウィンク"}
TIMES = {"any", "morning", "day", "evening", "night"}
SPECIAL = {"any", "combo", "greet", "idle"}
DEFAULTS = {
    "time_ranges": {"morning": ["05:00", "11:00"], "day": ["11:00", "17:00"], "evening": ["17:00", "23:00"], "night": ["23:00", "05:00"]},
    "rules": {"no_repeat_last": 5, "combo_window_sec": 4, "idle_after_sec": 90, "idle_max_in_a_row": 2,
              "on_tap_while_speaking": "fade_out_120ms_then_next"},
}
TTS = {"model": "irodori-tts-v5-mf", "codec_decoder": "original", "precision": "int8", "threads": 2,
       "note": "speechが読み上げ用(タグ入り)、textが字幕用。{name}はname.default_reading(設定の「読み」)に置き換える。seedは採用した番号を書き込む。"}


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    spec = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    out = Path(sys.argv[2])
    errors, warns = [], []
    for key in ("character", "model", "voice", "name", "tts", "hit_zones", "test_lines", "lines"):
        if key not in spec:
            errors.append(f"{key} がない")
    if errors:
        sys.exit("\n".join("エラー: " + e for e in errors))
    for key in ("default_display", "default_reading"):
        if not spec["name"].get(key):
            errors.append(f"name.{key} がない")
    ready = bool(spec["model"]) and bool(spec["hit_zones"].get("canvas")) and all(z.get("shapes") for z in spec["hit_zones"]["zones"])
    if not ready:
        warns.append("モデルか触れる場所の座標が未定。組み込みの文は書き出さない")
    if not spec["tts"].get("instructions"):
        errors.append("tts.instructions がない")

    listed = "\n".join(l.split(":", 1)[1] for l in (ROOT / "references/tags.md").read_text(encoding="utf-8").splitlines() if l.startswith("- "))
    known = {t.strip() for t in re.split(r"[,\n]", listed) if t.strip()}
    zones = {z["part"] for z in spec["hit_zones"]["zones"]}

    old = {}
    if (out / "lines.json").exists():
        old = {l["id"]: l for l in json.loads((out / "lines.json").read_text(encoding="utf-8"))["lines"]}

    count, seen, lines, taken = defaultdict(int), {}, [], {l["id"] for l in spec["lines"] if l.get("id")}
    if len(taken) != sum(1 for l in spec["lines"] if l.get("id")):
        errors.append("id が重複している")
    for n, src in enumerate(spec["lines"], 1):
        part = src.get("part", "")
        i = src.get("id")
        while not i:
            count[part] += 1
            c = f"{part}_{count[part]:02d}"
            if c not in taken:
                i = c
                taken.add(c)
        for k in ("part", "expression", "text", "speech"):
            if not src.get(k):
                errors.append(f"{i}: {k} がない（{n}行目）")
        if any(not src.get(k) for k in ("part", "expression", "text", "speech")):
            continue
        text, time = src["text"], src.get("time", "any")
        if part not in zones | SPECIAL:
            errors.append(f"{i}: part「{part}」が hit_zones にない")
        if src["expression"] not in EXPR:
            errors.append(f"{i}: 表情「{src['expression']}」は使えない")
        if time not in TIMES:
            errors.append(f"{i}: time「{time}」は使えない")
        if part == "greet" and time == "any":
            errors.append(f"{i}: greet には time が要る")
        if part == "combo" and not isinstance(src.get("taps"), int):
            errors.append(f"{i}: combo には taps が要る")
        if text in seen:
            errors.append(f"{i}: {seen[text]} と同じ文")
        seen[text] = i
        if len(text) > 50:
            warns.append(f"{i}: 長い（{len(text)}字）")
        if re.search(r"[\[\]<>]", text):
            errors.append(f"{i}: text にタグが入っている")
        named = "{name}" in text
        if named != ("{name}" in src["speech"]):
            errors.append(f"{i}: text と speech で {{name}} の有無が違う")
        if named and not (src.get("text_no_name") and src.get("speech_no_name")):
            errors.append(f"{i}: 名前なしの text_no_name と speech_no_name が要る")
        for k in ("speech", "speech_no_name"):
            s = src.get(k)
            if not s:
                continue
            if k == "speech_no_name" and "{name}" in s:
                errors.append(f"{i}: speech_no_name に {{name}} がある")
            if not re.match(r"(<\w+>)*\[", s):
                warns.append(f"{i}: {k} の頭に演技タグがない")
            for t in ("soft", "slow", "fast", "emphasis", "whisper", "forceful", "stress"):
                if s.count(f"<{t}>") != s.count(f"</{t}>"):
                    errors.append(f"{i}: <{t}> が閉じていない")
            for tag in re.findall(r"\[([^\]]*)\]", s):
                for t in (x.strip() for x in tag.split(",")):
                    if t not in known:
                        warns.append(f"{i}: 一覧にないタグ [{t}]")
            for laugh in ("ふふ", "えへへ", "あはは"):
                if laugh in s:
                    warns.append(f"{i}: 「{laugh}」がそのまま読まれる。笑いのタグにする")
            if "～" in s or "〜" in s:
                warns.append(f"{i}: {k} の「～」は「ー」にする")
        line = {"id": i, "part": part, "time": time, "expression": src["expression"], "text": text, "speech": src["speech"]}
        if "taps" in src:
            line["taps"] = src["taps"]
        line["voice"] = f"voice/{i}.wav"
        if named:
            line.update(text_no_name=src.get("text_no_name"), speech_no_name=src.get("speech_no_name"), voice_no_name=f"voice/{i}_nn.wav")
        prev = old.get(i, {})
        line["seed"] = src.get("seed") if src.get("seed") is not None else (prev.get("seed") if prev.get("speech") == src["speech"] else None)
        lines.append(line)

    total = len(lines)
    ids = {l["id"] for l in lines}
    errors += [f"test_lines の {t} がない" for t in spec["test_lines"] if t not in ids]
    named = sum("{name}" in l["text"] for l in lines)
    if total and named / total > 0.12:
        warns.append(f"呼び名入りが多い（{named}/{total}本）")
    for part in sorted(zones | SPECIAL):
        c = sum(l["part"] == part for l in lines)
        if c < 4:
            warns.append(f"{part} が{c}本しかない。繰り返しが目立つ")
    for t in TIMES - {"any"}:
        if not any(l["part"] == "greet" and l["time"] == t for l in lines):
            errors.append(f"greet に {t} がない")
    for end, c in Counter(re.sub(r"[。？！～〜…\s]+$", "", l["text"])[-5:] for l in lines).items():
        if c >= 4:
            warns.append(f"「…{end}」で終わる文が{c}本")
    for head, c in Counter(l["text"][:4] for l in lines if not l["text"].startswith("{name}")).items():
        if c >= 4:
            warns.append(f"「{head}…」で始まる文が{c}本")

    for w in warns:
        print("警告:", w)
    if errors:
        sys.exit("\n".join("エラー: " + e for e in errors))

    out.mkdir(parents=True, exist_ok=True)
    doc = {"version": 1, "character": spec["character"], "model": spec["model"], "voice": spec["voice"],
           "name": {"placeholder": "{name}", **spec["name"]},
           "time_ranges": spec.get("time_ranges", DEFAULTS["time_ranges"]), "rules": {**DEFAULTS["rules"], **spec.get("rules", {})},
           "tts": {**TTS, "voice": spec["voice"], **spec["tts"]}, "hit_zones": spec["hit_zones"],
           "test_lines": spec["test_lines"], "lines": lines}
    (out / "lines.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

    esc = lambda s: s.replace("<", "&lt;").replace(">", "&gt;").replace("|", "\\|")
    table = "\n".join(f"| {l['id']} | {EXPR[l['expression']]} | {esc(l['text'])} | {esc(l['speech'])} |" for l in lines)
    (out / "演技指定.md").write_text(
        f"# {spec['character']} 演技指定\n\n`[ ]` は声の演技や息、間の指定で、読み上げられません。直したい行は番号で伝えてください。\n\n"
        f"| 番号 | 表情 | 字幕 | 読み上げ文 |\n|---|---|---|---|\n{table}\n", encoding="utf-8")

    msg = (ROOT / "assets/muse_template.md").read_text(encoding="utf-8")
    head, body = msg.split("## 2. スペースの組み込み", 1)
    if not ready:
        body = "\n\nモデルと触れる場所が決まったら `spec.json` に入れて書き出し直す。ここに組み込みの文が入る。\n"
    msg = head + "## 2. スペースの組み込み" + body
    src = spec.get("voice_source", "recording")
    keep, drop = ("RECORDING", "DESIGN") if src == "recording" else ("DESIGN", "RECORDING")
    msg = re.sub(rf"<!--{drop}-->.*?<!--/{drop}-->\n?", "", msg, flags=re.S)
    msg = re.sub(rf"<!--/?{keep}-->\n?", "", msg)
    # The guidance on soft motion is only needed when the chest is one of the places to touch.
    msg = re.sub(r"<!--CHEST-->.*?<!--/CHEST-->\n?", "", msg, flags=re.S) if "chest" not in zones else re.sub(r"<!--/?CHEST-->\n?", "", msg)
    w, h = spec["hit_zones"].get("canvas") or (0, 0)
    for k, v in {"CHAR": spec["character"], "MODEL": spec["model"] or "", "DESCRIBE": src["describe"] if isinstance(src, dict) else "", "VOICE": spec["voice"], "HOST": spec.get("host", "いつものあなた"),
                 "READING": spec["name"]["default_reading"], "TESTS": " / ".join(spec["test_lines"]), "CANVAS": f"{w}×{h}"}.items():
        msg = msg.replace("{{" + k + "}}", v)
    (out / "Museに渡す文.md").write_text(msg, encoding="utf-8")
    print(f"{total}本（音声は{total + named}本）を書き出した:", out)


main()
