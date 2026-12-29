# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Talk with a character: the prompt, the reply as it arrives, and what is kept between visits.

Conversations stay in work/chat/ on this machine. They go only to the LLM given with --llm-endpoint.
"""
from __future__ import annotations

import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
from datetime import date, timedelta
from difflib import SequenceMatcher
from itertools import groupby
from pathlib import Path

FACES = ("neutral", "happy", "shy", "surprised", "sleepy", "wink")
KEEP_TURNS = 400
MAX_MEMORIES = 40
MAX_TEXT = 500
SAMPLING = {"temperature": 0.8, "top_p": 0.95}
# Only llama-server and its kin know these: do not reuse phrases of the latest replies.
FRESH = {"min_p": 0.05, "dry_multiplier": 0.8, "dry_base": 1.75, "dry_allowed_length": 4, "dry_penalty_last_n": 400}
_TAG = re.compile(r"\[(\w+)\]")
_END = re.compile(r"[。！？!?\n]+[」』）)…]*")
_STAGE = re.compile(r"（[^（）]*）|\([^()]*\)|\*[^*]*\*|\[[^\]]*\]")
_OPEN = re.compile(r"[（(][^（）()]*$")
_WORDS = re.compile(r"\w")

RULES = """# 返事の決まり
- この人物になりきり、1〜3文、合わせて80字以内で、話し言葉だけを返す。ト書き、説明、絵文字は書かない
- 文の前に、そのときの表情を [neutral] [happy] [shy] [surprised] [sleepy] [wink] から1つ付ける
- 見本のセリフをそのまま使わない。前の返事と同じ言い回しを続けない
- 相手の話に具体的に答える。知らないことは、知っているふりをしない
- 触れ合いの話は照れや甘えまでにし、性的な内容にしない
- 英単語を混ぜない。呼び名は「# 相手」のとおりに書く"""
# Repeated next to the message, where a small model heeds it most.
ANCHOR = "\n（一人称と口調は設定のとおりに。前の話題を引きずらず、この発言に答える）"

# llama-server can hold a model to a form. Small models otherwise slip into English or answer with nothing.
GRAMMAR = r"""root ::= line line? line?
line ::= "[" face "]" " "? word char{2,60} "\n"?
face ::= "neutral" | "happy" | "shy" | "surprised" | "sleepy" | "wink"
word ::= [ぁ-んァ-ヶ一-龠々0-9]
char ::= [^\[\]A-Za-z\n*()（）]
"""

NOTE = """あなたは記録係です。相手の発言から、次に会うときも覚えておくべき相手のこと（好み、予定、名前、家族や友人、仕事、持ち物など）だけを、日本語の短い一文で書きます。
予定は「明日」や「来週」ではなく日付で書きます。挨拶、その場の気分や体調、落ち込みや疲れ、質問、お願いだけのとき、もう記録にあるときは「なし」とだけ書きます。

発言: ただいま、疲れたよ → なし
発言: 今日は残業で大変だった → なし
発言: 先週から弟がギターを始めたんだ → 弟がギターを始めた
発言: 明日（5月3日）は妹と水族館だよ → 5月3日に妹と水族館へ行く
発言: 明日って何するんだっけ？ → なし
発言: おすすめの本ある？ → なし
発言: 甘いものが苦手だから覚えておいて → 甘いものが苦手"""
NOTE_GRAMMAR = r"""root ::= "なし" | word char{3,50}
word ::= [ぁ-んァ-ヶ一-龠々0-9]
char ::= [^\[\]A-Za-z\n/→]
"""


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


# A redirect must not take the key anywhere but the given address.
_OPENER = urllib.request.build_opener(_NoRedirect())
_DAY = re.compile(r"明々後日|しあさって|明後日|あさって|明日|あした|(今週|来週|再来週)の?([月火水木金土日])(?:曜日?|(?=[にはもか、。！？!?\s]|$))")


def dated(text: str, today: date) -> str:
    """Put the date after words such as 明日 and 来週の月曜. Small models count days wrongly."""
    ahead = {"明日": 1, "あした": 1, "明後日": 2, "あさって": 2, "明々後日": 3, "しあさって": 3}

    def add(m):
        if m[1]:
            weeks = {"今週": 0, "来週": 1, "再来週": 2}[m[1]]
            day = today + timedelta(weeks * 7 + "月火水木金土日".index(m[2]) - today.weekday())
        else:
            day = today + timedelta(ahead[m[0]])
        return f"{m[0]}（{day.month}月{day.day}日）"
    return _DAY.sub(add, text)


def echoes(text: str, earlier: list[str]) -> bool:
    """Whether a sentence is mostly taken from something already said."""
    text = "".join(_WORDS.findall(text))
    if len(text) < 8:
        return False
    return any(SequenceMatcher(None, text, "".join(_WORDS.findall(old)), autojunk=False).find_longest_match().size >= max(8, len(text) * 0.6)
               for old in earlier)


class Reply:
    """Cuts streamed text into sentences with a face each."""

    def __init__(self):
        self.buffer = ""
        self.face = "neutral"

    def feed(self, text: str, last: bool = False) -> list[dict]:
        self.buffer += text
        if "<think>" in self.buffer:
            head, _, rest = self.buffer.partition("<think>")
            if "</think>" not in rest:
                if last:
                    self.buffer = head
                else:
                    return []
            else:
                self.buffer = head + rest.partition("</think>")[2]
        said, out, start = self.buffer, [], 0
        for end in _END.finditer(said):
            # More closing marks may still be on their way.
            if end.end() == len(said) and not last:
                break
            piece = said[start:end.end()]
            # A stage direction may hold several sentences. Wait for its end, if there is one.
            if _OPEN.search(piece) and (not last or re.search(r"[）)]", said[end.end():])):
                continue
            # A very short cry is spoken together with what follows it.
            if len(_WORDS.findall(_STAGE.sub("", piece))) < 4 and said[end.end():].strip():
                continue
            out += self._sentence(piece)
            start = end.end()
        self.buffer = said[start:]
        if last:
            out += self._sentence(self.buffer)
        return out

    def _sentence(self, text: str) -> list[dict]:
        for tag in _TAG.findall(text):
            if tag in FACES:
                self.face = tag
                break
        text = re.sub(r"\s+", " ", _STAGE.sub("", text)).strip().strip("「」『』").strip()
        text = re.sub(r"(?<=[。！？!?])\s*…+$", "", text)
        return [{"face": self.face, "text": text}] if _WORDS.search(text) else []


class Chat:
    def __init__(self, lines_dir: Path, store_dir: Path, voices_dir: Path, endpoint: str = "", model: str = ""):
        self.lines_dir, self.store_dir, self.voices_dir = lines_dir, store_dir, voices_dir
        self.endpoint, self.model = endpoint, model
        self.extra = True
        self.lock = threading.Lock()  # guards the files
        self.busy = threading.Lock()  # one reply at a time

    # --- What is known about the character ---
    def known(self, key: str) -> bool:
        return bool(re.fullmatch(r"[\w-]{1,80}", key, re.ASCII)) and self._persona(key).exists()

    def _persona(self, key: str) -> Path:
        return self.lines_dir / key / "口調とペルソナ.md"

    def _lines(self, key: str) -> list[dict]:
        return json.loads((self.lines_dir / key / "lines.json").read_text(encoding="utf-8"))["lines"]

    def system(self, key: str, name: str, memories: list[dict]) -> str:
        parts = [self._persona(key).read_text(encoding="utf-8").strip()]
        try:
            lines = self._lines(key)
            # What is said to a tap or a pat fits a conversation badly.
            lines = [line for line in lines if not line["id"].startswith("combo")]
            step = max(1, len(lines) // 16)
            parts.append("# 話し方の見本\n" + "\n".join("- " + line["text"].replace("{name}", name) for line in lines[::step][:16]))
        except (OSError, ValueError, KeyError):
            pass
        parts.append(RULES)
        parts.append(f"# 相手\n呼び名: {name}" + "".join(f"\n- {m['text']}" for m in memories))
        return "\n\n".join(parts)

    # --- What is kept ---
    def load(self, key: str) -> dict:
        try:
            data = json.loads((self.store_dir / f"{key}.json").read_text(encoding="utf-8"))
        except FileNotFoundError:
            data = {}
        return {"turns": data.get("turns", []), "memories": data.get("memories", [])}

    def shown(self, data: dict) -> dict:
        """What the page needs of it."""
        return {"turns": [{k: t[k] for k in ("user", "reply", "at") if k in t} for t in data["turns"][-100:]], "memories": data["memories"]}

    def _change(self, key: str, change) -> dict:
        with self.lock:
            data = self.load(key)
            change(data)
            self.store_dir.mkdir(parents=True, exist_ok=True)
            path = self.store_dir / f"{key}.json"
            tmp = path.with_suffix(".json.tmp")
            tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
            os.replace(tmp, path)
            return data

    def state(self, key: str) -> dict:
        known = self.known(key)
        return {
            "ready": bool(known and self.endpoint),
            "llm": bool(self.endpoint),
            "persona": known,
            "voice": f"{key}.voice.gguf" if known and (self.voices_dir / f"{key}.voice.gguf").exists() else "",
            **(self.shown(self.load(key)) if known else {"turns": [], "memories": []}),
        }

    def forget(self, key: str) -> dict:
        return self._change(key, lambda data: data.update(turns=[]))

    def remember(self, key: str, text: str) -> dict:
        text = re.sub(r"\s+", " ", text).strip()[:120]

        def change(data):
            if text and all(m["text"] != text for m in data["memories"]):
                new = max((m["id"] for m in data["memories"]), default=0) + 1
                data["memories"] = [*data["memories"], {"id": new, "text": text}][-MAX_MEMORIES:]
        return self._change(key, change)

    def drop(self, key: str, memory: int) -> dict:
        return self._change(key, lambda data: data.update(memories=[m for m in data["memories"] if m["id"] != memory]))

    # --- Talking ---
    def _open(self, path_or_body, timeout: float):
        headers = {"Content-Type": "application/json"}
        if os.environ.get("LLM_API_KEY"):
            headers["Authorization"] = "Bearer " + os.environ["LLM_API_KEY"]
        if isinstance(path_or_body, str):
            request = urllib.request.Request(path_or_body, headers=headers)
        else:
            request = urllib.request.Request(self.endpoint, json.dumps(path_or_body, ensure_ascii=False).encode(), headers)
        return _OPENER.open(request, timeout=timeout)

    def _model(self) -> str:
        if not self.model:
            # Some servers put raw control characters into this answer.
            with self._open(self.endpoint.removesuffix("/chat/completions") + "/models", 10) as res:
                self.model = json.loads(res.read(), strict=False)["data"][0]["id"]
        return self.model

    def messages(self, key: str, name: str, text: str, now: str) -> list[dict]:
        data = self.load(key)
        turns = data["turns"]
        # Drop old turns ten at a time: an unchanged beginning lets the LLM reuse what it has read.
        turns = turns[max(0, (len(turns) - 14 + 9) // 10 * 10):]
        out = [{"role": "system", "content": self.system(key, name, data["memories"])}]
        for turn in turns:
            # Exactly as sent before, so that the LLM need not read it again.
            out.append({"role": "user", "content": self._sent(turn["user"], turn.get("now", ""))})
            out.append({"role": "assistant", "content": "".join(f"[{face}]" + "".join(x["text"] for x in said) for face, said in groupby(turn["reply"], lambda x: x["face"]))})
        if text:
            out.append({"role": "user", "content": self._sent(text, now) + ANCHOR})
        return out

    @staticmethod
    def _sent(text: str, now: str) -> str:
        return f"{text}\n（{now}）" if now else text

    def warm(self, key: str, name: str) -> None:
        """Let the LLM read the character before the first message, which is what takes longest."""
        if not self.busy.acquire(blocking=False):
            return
        try:
            messages = self.messages(key, name, "", "")
            if messages[-1]["role"] != "user":
                messages.append({"role": "user", "content": "…"})
            self._open({"model": self._model(), "messages": messages, "max_tokens": 1}, 120).close()
        finally:
            self.busy.release()

    def talk(self, key: str, name: str, text: str, now: str = ""):
        """Yield the sentences of a reply as they are finished. Whatever was said is kept, even if cut short."""
        with self.busy:
            said = []
            earlier = ["".join(x["text"] for x in t["reply"]) for t in self.load(key)["turns"][-8:]]
            try:
                earlier += [line["text"] for line in self._lines(key)]
            except (OSError, ValueError, KeyError):
                pass
            body = {"model": self._model(), "messages": self.messages(key, name, text, now),
                    "stream": True, "max_tokens": 220, **SAMPLING}
            try:
                # Now and then an answer has no words in it, or only repeats old ones. Ask again.
                spare = None
                for _ in range(3):
                    reply = Reply()
                    for sentence in self._stream(body, reply):
                        if echoes(sentence["text"], earlier):
                            spare = sentence
                            continue
                        said.append(sentence)
                        yield sentence
                    if said:
                        break
                if not said:
                    if not spare:
                        raise OSError("返事が空でした")
                    said.append(spare)
                    yield spare
            finally:
                if said:
                    turn = {"user": text, "reply": said, "now": now, "at": time.strftime("%Y-%m-%dT%H:%M:%S")}
                    self._change(key, lambda data: data.update(turns=self._trimmed([*data["turns"], turn])))

    @staticmethod
    def _trimmed(turns: list[dict]) -> list[dict]:
        # Ten at a time, in step with messages(), so that what the LLM has read stays usable.
        return turns[max(0, (len(turns) - KEEP_TURNS + 9) // 10 * 10):]

    def last(self, key: str) -> dict | None:
        turns = self.load(key)["turns"]
        return turns[-1] if turns else None

    def note(self, key: str, turn: dict | None) -> None:
        """Ask on the side whether a message held something to remember."""
        with self.busy:
            data = self.load(key)
            # The history may have been deleted meanwhile.
            if turn not in data["turns"]:
                return
            known = "、".join(m["text"] for m in data["memories"]) or "なし"
            messages = [{"role": "system", "content": NOTE},
                        {"role": "user", "content": f"もう記録にあること: {known}\n\n発言: {dated(turn['user'], date.fromisoformat(turn['at'][:10]))} →"}]
            body = {"model": self._model(), "messages": messages, "stream": True, "max_tokens": 60, "temperature": 0}
            answer = "".join(self._pieces(body, {"grammar": NOTE_GRAMMAR})).partition("</think>")
            text = (answer[2] or answer[0]).strip()
        # An answer without Japanese is garbled.
        if len(text) < 60 and "なし" not in text and re.search(r"[ぁ-んァ-ヶ一-龠]", text):
            self.remember(key, text.rstrip("。"))

    def _stream(self, body: dict, reply: Reply):
        for piece in self._pieces(body, {"grammar": GRAMMAR, **FRESH}):
            yield from reply.feed(piece)
        yield from reply.feed("", last=True)

    def _pieces(self, body: dict, extra: dict):
        try:
            res = self._open({**body, **extra} if self.extra else body, 180)
        except urllib.error.HTTPError as exc:
            if not self.extra or exc.code not in (400, 422):
                raise
            res = self._open(body, 180)
            # Only now is it clear that the extras were at fault, and not a message that is too long.
            self.extra = False  # Not llama-server: go on without it.
        with res:
            for line in res:
                if not line.startswith(b"data: {"):
                    continue
                event = json.loads(line[6:], strict=False)
                if event.get("error"):
                    raise OSError(str(event["error"])[:200])
                choices = event.get("choices")
                yield (choices[0].get("delta", {}).get("content") or "") if choices else ""
