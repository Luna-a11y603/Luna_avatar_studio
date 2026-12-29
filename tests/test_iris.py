# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""The white uncovered by a moving iris must match the white drawn around it."""
import sys
import unittest
from pathlib import Path

import cv2 as cv
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import iris

SIZE = (200, 300)
CENTER, RADII = (150, 100), (32, 40)


def disc(center, radii):
    mask = np.zeros(SIZE, np.uint8)
    cv.ellipse(mask, center, radii, 0, 0, 360, 255, -1)
    return mask


class IrisTest(unittest.TestCase):
    def setUp(self):
        # A cool white, darker at the top, under a lid that cuts the iris.
        self.gate = disc(CENTER, (100, 45))
        self.gate[:72] = 0
        shade = np.linspace(190, 240, SIZE[0])[:, None]
        self.white = np.stack([np.broadcast_to(shade-8, SIZE), np.broadcast_to(shade, SIZE), np.broadcast_to(shade, SIZE)], axis=2)
        self.image = np.full((*SIZE, 4), 255, np.uint8)
        self.image[:, :, :3] = (250, 232, 226)
        self.image[self.gate > 0, :3] = np.rint(self.white[self.gate > 0])
        self.eye = (self.gate > 0) & (disc(CENTER, RADII) > 0)
        self.image[self.eye, :3] = (60, 90, 170)

    def parts(self, radii=RADII):
        ellipse = (CENTER, radii, 0)
        white = iris.find_white(self.image, self.gate, ellipse)
        return white, iris.outline(self.gate, white, ellipse)

    def test_white_continues_behind_the_iris(self):
        white, shape = self.parts()
        out = iris.fill_white(self.image, self.gate, white, shape)
        inside = cv.erode((self.gate > 0).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
        off = np.abs(out[:, :, :3]-self.white).max(axis=2)[inside]
        self.assertLess(np.percentile(off, 99), 8)
        self.assertLess(off.max(), 40)

    def test_skin_stays(self):
        white, shape = self.parts()
        out = iris.fill_white(self.image, self.gate, white, shape)
        np.testing.assert_array_equal(out[self.gate == 0], self.image[self.gate == 0])

    def test_oversized_ellipse_leaves_the_white_behind(self):
        big = (44, 50)
        white, shape = self.parts(big)
        rows = slice(85, 115)
        extra = (shape[rows] > 127) & ~self.eye[rows]
        self.assertLess(extra.sum(), 150)
        self.assertGreater((shape[self.eye] > 127).mean(), .97)
        self.assertGreater(iris.white_share(self.gate, white, (CENTER, big, 0)), .15)

    def test_highlight_on_the_rim_stays_with_the_iris(self):
        self.image[disc((CENTER[0]-RADII[0]+3, 110), (6, 4)) > 0, :3] = 255
        _, shape = self.parts()
        self.assertGreater((shape[self.eye] > 127).mean(), .97)

    def test_pale_tinted_iris_is_not_white(self):
        self.image[(self.gate > 0) & ~self.eye, :3] = (236, 240, 242)
        self.image[self.eye, :3] = (178, 216, 196)
        white, shape = self.parts()
        self.assertEqual((white & self.eye).sum(), 0)
        self.assertGreater((shape[self.eye] > 127).mean(), .97)

    def test_no_visible_white_keeps_the_ellipse(self):
        self.image[(self.gate > 0) & ~self.eye, :3] = (120, 70, 60)
        white, shape = self.parts()
        self.assertFalse(white.any())
        self.assertGreater((shape[self.eye] > 127).mean(), .97)
        iris.fill_white(self.image, self.gate, white, shape)


if __name__ == '__main__':
    unittest.main()
