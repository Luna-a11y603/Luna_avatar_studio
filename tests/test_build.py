# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Build a small drawn face without any expression material."""
import contextlib
import io
import sys
import tempfile
import unittest
from pathlib import Path

import cv2 as cv
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import build_avatar


def box(x, y, rx, ry):
    return [[x - rx, y - ry], [x + rx, y - ry], [x + rx, y + ry], [x - rx, y + ry]]


class BuildTest(unittest.TestCase):
    def test_missing_expressions_are_drawn(self):
        face = np.zeros((400, 400, 4), np.uint8)
        cv.circle(face, (200, 200), 150, (250, 225, 210, 255), -1)
        for x in (140, 260):
            cv.ellipse(face, (x, 180), (30, 18), 0, 0, 360, (30, 20, 40, 255), -1)
            cv.ellipse(face, (x, 183), (25, 14), 0, 0, 360, (250, 250, 250, 255), -1)
            cv.circle(face, (x, 183), 11, (60, 90, 200, 255), -1)
        cv.line(face, (185, 270), (215, 270), (120, 50, 60, 255), 2)
        eyes = [{'center': [x, 182], 'slope': 0, 'span': 60, 'cut': box(x, 180, 33, 21), 'aperture': box(x, 183, 24, 12),
                 'skin': [[x, 215], [x, 145]], 'iris': [x, 183, 11, 11, 0]} for x in (140, 260)]
        spec = {'id': 'test', 'label': 'test', 'size': [400, 400], 'origin': [0, 0], 'head': [200, 300], 'eyes': eyes,
                'mouth': {'center': [200, 270], 'width': 30, 'angle': 0, 'cut': box(200, 270, 18, 5), 'skin': [[200, 290], [200, 250]]},
                'motion': {'headZone': [200, 200, 160, 160], 'chest': [200, 380, 90, 40], 'locks': []}}
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / 'original.png'
            Image.fromarray(face).save(source)
            with contextlib.redirect_stdout(io.StringIO()):
                rig = build_avatar.build(spec, source, Path(tmp) / 'out')
            size = {layer['id']: layer['bbox'][2:] for layer in rig['layers']}
            self.assertEqual(set(size), set(build_avatar.LAYERS) - {'eyes_half', 'accent', 'fringe'})
            for layer in rig['layers']:
                self.assertTrue((Path(tmp) / 'out/parts' / layer['file']).is_file())
            self.assertGreater(size['mouth_a'][0], size['mouth_o'][0])
            self.assertNotIn('materials', rig)


if __name__ == '__main__':
    unittest.main()
