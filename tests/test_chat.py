# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Conversation checks against a stand-in LLM."""
import http.client
import json
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import server
import chat
from chat import Chat, Reply


class Llm(BaseHTTPRequestHandler):
    asked = []
    answer = ["[sh", "y]ふうん、そう。", "[happy]いい靴", "じゃない！"]
    note = "新しい靴を買った。"

    def do_GET(self):
        if self.path == "/away":
            self.strayed.append(self.path)
        self._send(b'{"data":[{"id":"first","note":"\n"}]}')

    strict = full = away = False
    strayed = []

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.away:
            self.send_response(302)
            self.send_header("Location", "/away")
            self.end_headers()
            return
        if self.full or self.strict and "grammar" in body:
            self.send_error(400)
            return
        self.asked.append(body)
        note = body["messages"][-1]["content"].startswith("もう記録")
        self._send(b"".join(b"data: " + json.dumps({"choices": [{"delta": {"content": t}}]}).encode() + b"\n\n" for t in ([self.note] if note else self.answer)) + b"data: [DONE]\n\n")

    def _send(self, body):
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def say(*chunks):
    reply = Reply()
    out = [s for c in chunks for s in reply.feed(c)] + reply.feed("", last=True)
    return [(s["face"], s["text"]) for s in out]


class ReplyTest(unittest.TestCase):
    def test_sentences(self):
        text = "[shy]くたくた、ねぇ。お前の顔、嫌いじゃないから。[wink]ほら、靴脱ぎなさい"
        want = [("shy", "くたくた、ねぇ。"), ("shy", "お前の顔、嫌いじゃないから。"), ("wink", "ほら、靴脱ぎなさい")]
        self.assertEqual(say(text), want)
        self.assertEqual(say(*text), want)

    def test_cleaning(self):
        self.assertEqual(say("<think>どう返す？。</think>[happy]（笑う）ただいま、って言えよ。*撫でる*"), [("happy", "ただいま、って言えよ。")])
        self.assertEqual(say("え！？ 本当に来たの？"), [("neutral", "え！？ 本当に来たの？")])
        self.assertEqual(say("……。"), [])
        self.assertEqual(say(*"[shy]（少し笑って。照れながら）おかえり、遅かったね。"), [("shy", "おかえり、遅かったね。")])
        self.assertEqual(say("（少し笑って。おかえり、遅かったね。"), [("neutral", "（少し笑って。"), ("neutral", "おかえり、遅かったね。")])
        self.assertEqual(say("[angry]知らない。\n"), [("neutral", "知らない。")])


class StartTest(unittest.TestCase):
    def test_without_llm(self):
        """Everything but the conversation works without an LLM."""
        started = subprocess.Popen([sys.executable, "-u", str(ROOT / "server.py"), "--port", "0"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        self.addCleanup(started.stdout.close)
        self.addCleanup(started.wait)
        self.addCleanup(started.kill)
        self.assertIn("running at", started.stdout.readline())


class ChatTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        (self.dir / "lines/hero").mkdir(parents=True)
        (self.dir / "lines/hero/口調とペルソナ.md").write_text("ひみつの設定", encoding="utf-8")
        (self.dir / "lines/hero/lines.json").write_text(json.dumps({"lines": [{"id": "any_01", "text": "やあ、{name}。"}]}), encoding="utf-8")
        (self.dir / "models.json").write_text('[{"id":"hero"}]')
        Llm.asked.clear()
        llm = self.start(HTTPServer(("127.0.0.1", 0), Llm))
        self.chat = Chat(self.dir / "lines", self.dir / "chat", self.dir / "voices", f"http://127.0.0.1:{llm}/v1/chat/completions")
        self.port = self.start(server.ReusableTCPServer(("127.0.0.1", 0), server.StudioRequestHandler, chat=self.chat))

    def start(self, httpd):
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        return httpd.server_address[1]

    def ask(self, body=None, headers=None, model="hero"):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        if body is None:
            c.request("GET", "/api/chat?model=" + model)
        else:
            c.request("POST", "/api/chat", json.dumps({"model": model, **body}), {"Content-Type": "application/json", **(headers or {})})
        res = c.getresponse()
        data = [json.loads(line) for line in res.read().decode().splitlines()]
        c.close()
        return res.status, data

    def settle(self):
        """Wait for the notes taken after a reply."""
        for t in threading.enumerate():
            if t.name.endswith("(_note)"):
                t.join(10)

    def test_dates(self):
        day = chat.date(2026, 12, 29)  # Tuesday
        for text, said in {"明日、映画": "明日（12月30日）、映画", "来週の月曜、出張": "来週の月曜（1月4日）、出張",
                           "今週の日曜日": "今週の日曜日（1月3日）", "明後日": "明後日（12月31日）", "来週の土、花見": "来週の土（1月9日）、花見",
                           "来週の水族館": "来週の水族館", "今週の日本代表": "今週の日本代表", "猫が好き": "猫が好き"}.items():
            self.assertEqual(chat.dated(text, day), said)

    def test_nothing_to_note(self):
        with mock.patch.object(Llm, "note", "なし"):
            self.ask({"do": "talk", "text": "a"})
            self.settle()
        self.assertEqual(self.ask()[1][0]["memories"], [])

    def test_talk(self):
        status, data = self.ask({"do": "talk", "text": "靴買った", "name": "ルカ", "now": "夜"})
        self.assertEqual((status, data), (200, [{"face": "shy", "text": "ふうん、そう。"}, {"face": "happy", "text": "いい靴じゃない！"}, {"done": True}]))
        self.settle()
        first = Llm.asked[0]
        self.assertEqual(first["model"], "first")
        for part in ("ひみつの設定", "やあ、ルカ。"):
            self.assertIn(part, first["messages"][0]["content"])
        state = self.ask()[1][0]
        self.assertTrue(state["ready"])
        self.assertNotIn("ひみつ", json.dumps(state, ensure_ascii=False))
        self.assertEqual([m["text"] for m in state["memories"]], ["新しい靴を買った"])
        self.assertNotIn("ひみつ", json.dumps(Llm.asked[1], ensure_ascii=False))
        self.ask({"do": "talk", "text": "またね"})
        self.settle()
        sent = Llm.asked[2]["messages"]
        self.assertEqual([m["role"] for m in sent], ["system", "user", "assistant", "user"])
        self.assertIn("新しい靴を買った", sent[0]["content"])
        self.assertEqual(self.ask({"do": "drop", "id": 1})[1][0]["memories"], [])
        self.assertEqual(len(self.ask({"do": "remember", "text": "犬派"})[1][0]["memories"]), 1)
        self.assertEqual(self.ask({"do": "forget"})[1][0]["turns"], [])
        self.assertEqual(len(self.ask()[1][0]["memories"]), 1)

    def test_empty_answer(self):
        with mock.patch.object(Llm, "answer", ["……。"]):
            self.assertIn("空", self.ask({"do": "talk", "text": "a"})[1][0]["error"])
        self.assertEqual(len(Llm.asked), 3)
        self.assertEqual(self.ask()[1][0]["turns"], [])

    def test_repeating(self):
        self.ask({"do": "talk", "text": "a"})
        self.settle()
        with mock.patch.object(Llm, "answer", ["[happy]ふうん、そう。いい靴じゃない！", "明日の朝ごはんは何にしようか。"]):
            said = self.ask({"do": "talk", "text": "b"})[1]
        self.assertEqual([s.get("text") for s in said], ["ふうん、そう。", "いい靴じゃない！", "明日の朝ごはんは何にしようか。", None])
        with mock.patch.object(Llm, "answer", ["[shy]明日の朝ごはんは、何にしようか。えっと、散歩に行こう。"]):
            said = self.ask({"do": "talk", "text": "c"})[1]
        self.assertEqual(said[0]["text"], "えっと、散歩に行こう。")

    def test_server_without_grammar(self):
        with mock.patch.object(Llm, "strict", True):
            for _ in range(2):
                self.assertEqual(self.ask({"do": "talk", "text": "a"})[1][-1], {"done": True})
        self.settle()
        self.assertNotIn("grammar", Llm.asked[-1])

    def test_refused_for_another_reason(self):
        """A message the LLM cannot take must not switch the grammar off for the next ones."""
        with mock.patch.object(Llm, "full", True):
            self.assertIn("error", self.ask({"do": "talk", "text": "a"})[1][0])
        self.assertEqual(self.ask({"do": "talk", "text": "a"})[1][-1], {"done": True})
        self.settle()
        self.assertIn("grammar", Llm.asked[-1])

    def test_redirect(self):
        """The key and the conversation go only to the address that was given."""
        with mock.patch.object(Llm, "away", True):
            self.assertIn("error", self.ask({"do": "talk", "text": "a"})[1][0])
        self.assertEqual(Llm.strayed, [])

    def test_note_of_its_own_turn(self):
        """Notes may be taken only after the next reply, or after the history was deleted."""
        first = list(self.chat.talk("hero", "ルカ", "靴買った")) and self.chat.last("hero")
        list(self.chat.talk("hero", "ルカ", "おやすみ"))
        self.chat.note("hero", first)
        self.assertIn("靴買った", Llm.asked[-1]["messages"][-1]["content"])
        self.chat.forget("hero")
        asked = len(Llm.asked)
        self.chat.note("hero", first)
        self.assertEqual(len(Llm.asked), asked)

    def test_full_history(self):
        """At the limit, too, the beginning sent to the LLM stays the same for several turns."""
        self.chat._change("hero", lambda d: d.update(turns=[{"user": str(i), "reply": [{"face": "happy", "text": "うん。"}]} for i in range(400)]))
        starts = set()
        for i in range(8):
            list(self.chat.talk("hero", "ルカ", f"次{i}"))
            starts.add(self.chat.messages("hero", "ルカ", "", "")[1]["content"])
        self.assertLessEqual(len(self.chat.load("hero")["turns"]), 400)
        self.assertLessEqual(len(starts), 2)

    def test_long_history(self):
        def fill(data):
            data["turns"] = [{"user": str(i), "reply": [{"face": "happy", "text": "うん。"}]} for i in range(57)]
        self.chat._change("hero", fill)
        starts = set()
        for _ in range(8):
            sent = self.chat.messages("hero", "ルカ", "次", "")
            self.assertLessEqual(len(sent), 2 + 14 * 2)
            starts.add(sent[1]["content"])
            self.chat._change("hero", lambda d: d["turns"].append({"user": "x", "reply": []}))
        self.assertLessEqual(len(starts), 2)

    def test_refusals(self):
        self.assertEqual(self.ask({"do": "talk", "text": "a"}, {"Origin": "http://evil.example"})[0], 403)
        self.assertEqual(self.ask({"do": "talk", "text": " "})[0], 400)
        for model in ("../hero", "nobody", ""):
            self.assertEqual(self.ask({"do": "talk", "text": "a"}, model=model)[0], 404)
        self.assertFalse(self.ask(model="nobody")[1][0]["ready"])
        self.chat.endpoint = "http://127.0.0.1:9/v1/chat/completions"
        self.chat.model = "x"
        self.assertIn("error", self.ask({"do": "talk", "text": "a"})[1][0])
        self.assertEqual(self.ask()[1][0]["turns"], [])
        self.chat.endpoint = ""
        self.assertEqual(self.ask({"do": "talk", "text": "a"})[0], 503)


if __name__ == "__main__":
    unittest.main()
