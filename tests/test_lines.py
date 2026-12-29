# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""The line writer's checks and the files it hands over."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / 'skills/character-tap-lines'


class LinesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.spec = json.loads((SKILL / 'assets/example_spec.json').read_text(encoding='utf-8'))

    def build(self):
        path = self.tmp / 'spec.json'
        path.write_text(json.dumps(self.spec, ensure_ascii=False), encoding='utf-8')
        done = subprocess.run([sys.executable, '-X', 'utf8', SKILL / 'scripts/build.py', path, self.tmp / 'out'],
                              capture_output=True, text=True, encoding='utf-8')
        return done.returncode, done.stdout + done.stderr

    def message(self):
        return (self.tmp / 'out/Museに渡す文.md').read_text(encoding='utf-8')

    def test_example_is_clean_and_current(self):
        code, log = self.build()
        self.assertEqual(code, 0, log)
        self.assertNotIn('警告', log)
        built = (self.tmp / 'out/lines.json').read_text(encoding='utf-8')
        self.assertEqual(built, (ROOT / 'lines/pink-hoodie/lines.json').read_text(encoding='utf-8'))
        rig = json.loads((ROOT / 'assets/models' / self.spec['model'] / 'rig.json').read_text(encoding='utf-8'))
        self.assertEqual(self.spec['hit_zones']['canvas'], rig['canvasSize'])
        self.assertIn('【揺れ】', self.message())
        self.assertNotRegex(self.message(), r'\{\{|<!--')

    def test_voice_source_and_chest_change_the_message(self):
        self.spec['voice_source'] = 'recording'
        self.spec['hit_zones']['zones'] = [z for z in self.spec['hit_zones']['zones'] if z['part'] != 'chest']
        self.spec['lines'] = [l for l in self.spec['lines'] if l['part'] != 'chest']
        self.assertEqual(self.build()[0], 0)
        self.assertIn('本人が了承', self.message())
        self.assertNotIn('【揺れ】', self.message())
        self.assertNotRegex(self.message(), r'\{\{|<!--')

    def test_mistakes_stop_the_build(self):
        self.spec['lines'][0]['expression'] = 'angry'
        self.spec['lines'][1]['text'] = self.spec['lines'][2]['text']
        code, log = self.build()
        self.assertNotEqual(code, 0)
        self.assertIn('angry', log)
        self.assertIn('同じ文', log)
        self.assertFalse((self.tmp / 'out').exists())


if __name__ == '__main__':
    unittest.main()
