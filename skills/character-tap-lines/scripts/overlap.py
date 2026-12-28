#!/usr/bin/env python3
# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""公式セリフと似すぎた行を探す。使い方: overlap.py lines.json 公式セリフのテキスト [重なる文字数=7]
公式のテキストは一時フォルダに置き、成果物には入れない。"""
import json, re, sys

norm = lambda s: re.sub(r"[^\wぁ-んァ-ヶ一-龥]|[ー～〜っッ]", "", s.replace("{name}", "\n"))
n = int(sys.argv[3]) if len(sys.argv) > 3 else 7
official = "\n".join(norm(l) for l in open(sys.argv[2], encoding="utf-8"))
hits = 0
for l in json.load(open(sys.argv[1], encoding="utf-8"))["lines"]:
    t = norm(l["text"])
    found = [t[i:i + n] for i in range(len(t) - n + 1) if t[i:i + n] in official]
    if found:
        hits += 1
        print(l["id"], l["text"], "<-", found[0])
print(f"重なり {hits}行（{n}文字以上）")
