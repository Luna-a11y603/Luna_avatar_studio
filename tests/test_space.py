# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import http.server
import json
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import make_space

PERSONA = "# ミナ（制服） 口調とペルソナ\n\n## 人物\n明るい。\n\n| 項目 | 内容 |\n|---|---|\n| 一人称 | あたし |\n"
LINES = {
    "character": "ミナ", "name": {"placeholder": "{name}", "default_display": "先輩", "default_reading": "せんぱい"},
    "tts": {"instructions": "明るく。"},
    "lines": [
        {"id": "greet_01", "part": "greet", "time": "morning", "text": "おはよう", "speech": "おはよう。", "voice": "voice/greet_01.wav", "seed": 3},
        {"id": "any_01", "part": "any", "time": "any", "text": "ねえ、{name}", "speech": "[happy]ねえ、{name}。", "voice": "voice/any_01.wav",
         "speech_no_name": "[happy]ねえ。", "voice_no_name": "voice/any_01_nn.wav"},
    ],
}
# Stands in for muse-talk's speak-reply.py, with the parts speak-lines.py uses.
SPEAKER = '''
import json, os, urllib.request
from pathlib import Path
class Engine:
    name, voice_name = "irodori-cpu", "mina"
    def __init__(self, voice): self.voice_file = Path(voice)
    def post(self, path, body):
        return urllib.request.urlopen(urllib.request.Request(os.environ["FAKE_TTS"] + path, json.dumps(body).encode(), {"Content-Type": "application/json"}))
class Config:
    def __init__(self, path):
        data = json.loads(Path(path).read_text())
        self.engine, self.out = Engine(data["voice"]["irodori"]["voiceFile"]), Path(data["install"]["spaceDir"]) / "shared/voice"
def ensure_server(cfg): pass
def wav_bytes(pcm, rate): return b"RIFF" + pcm
def write_atomic(path, data): path.write_bytes(data)
'''


class Character(unittest.TestCase):
    def test_from_notes_and_lines(self):
        made = make_space.character("mina", PERSONA, LINES, False)
        self.assertEqual((made["name"], made["firstPerson"], made["userName"]), ("ミナ", "あたし", "先輩"))
        self.assertEqual(made["greeting"], "ねえ、先輩")  # not the one for the morning
        self.assertNotIn("#", made["persona"])
        self.assertEqual(made["voice"]["styleByEmotion"]["happy"], "明るく。嬉しそうに明るく。")
        self.assertNotIn("恋愛", made["speakingStyle"])

    def test_without_lines_and_for_a_young_character(self):
        made = make_space.character("mina", PERSONA, None, True)
        self.assertEqual((made["name"], made["userName"]), ("ミナ", "あなた"))
        self.assertIn("恋愛の話にはしない", made["speakingStyle"])
        self.assertNotIn("neutral", made["voice"]["styleByEmotion"])


class SpeakLines(unittest.TestCase):
    def test_makes_only_what_is_missing_or_changed(self):
        asked = []

        class Voice(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                asked.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b"pcm")

            def log_message(self, *_):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Voice)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            (tmp / "scripts").mkdir()
            (tmp / "scripts" / "speak-reply.py").write_text(SPEAKER)
            (tmp / "mina.voice.gguf").write_bytes(b"voice")
            (tmp / "lines.json").write_text(json.dumps(LINES))
            config = {"userName": "先輩", "voice": {"irodori": {"voiceFile": str(tmp / "mina.voice.gguf")}},
                      "install": {"repoDir": str(tmp), "spaceDir": str(tmp / "space")}}

            def run(*more):
                asked.clear()
                (tmp / "character.json").write_text(json.dumps(config))
                done = subprocess.run([sys.executable, str(ROOT / "space/tools/speak-lines.py"), "--config", str(tmp / "character.json"),
                                       "--lines", str(tmp / "lines.json"), *more], capture_output=True, text=True, check=True,
                                      env={"FAKE_TTS": f"http://127.0.0.1:{server.server_port}", "PYTHONUTF8": "1"})
                return json.loads(done.stdout)

            self.assertEqual(run("--only", "greet_01")["made"], 1)
            self.assertEqual((asked[0]["seed"], asked[0]["instructions"], asked[0]["voice"]), (3, "明るく。", "mina"))
            self.assertEqual(run("--list")["missing"], ["line-any_01.wav", "line-any_01_nn.wav"])
            self.assertEqual(run()["made"], 2)
            self.assertIn("せんぱい", asked[0]["input"])
            self.assertEqual(run()["made"], 0)
            config["userName"] = "ハル"
            self.assertEqual(run()["made"], 1)
            self.assertEqual(asked[0]["input"], "[happy]ねえ、ハル。")
            self.assertTrue((tmp / "space/shared/voice/line-any_01.wav").exists())


if __name__ == "__main__":
    unittest.main()
