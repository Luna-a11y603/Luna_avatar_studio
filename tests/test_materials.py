# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Expression material checks on pictures made for the sample avatar."""
import sys
import tempfile
import unittest
from pathlib import Path

import cv2 as cv
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import materials

SIZE = 1024
SKIN = (247, 235, 232)
BOX = [0, 0, SIZE]


def load(name):
    return np.array(Image.open(ROOT / 'tests/data' / name).convert('RGB'))


def ellipse(x, y, rx, ry):
    mask = np.zeros((SIZE, SIZE), np.uint8)
    cv.ellipse(mask, (x, y), (rx, ry), 0, 0, 360, 255, -1)
    return mask


class FaceTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.face = load('face.png')
        self.eyes = [ellipse(330, 480, 125, 85), ellipse(680, 400, 125, 85)]
        self.mouth = [ellipse(539, 657, 60, 50)]
        self.ignore = np.maximum.reduce(self.eyes + self.mouth)

    def cut(self, edited, regions, solid, tint=(1, 1, 1)):
        def paint(rgb):
            return np.rint(rgb * np.array(tint)).astype(np.uint8)
        path = self.tmp / 'edit.png'
        Image.fromarray(paint(edited)).save(path)
        original = np.dstack([paint(self.face), np.full((SIZE, SIZE), 255, np.uint8)])
        bed = original.copy()
        bed[np.maximum.reduce(regions) > 0, :3] = paint(np.array(SKIN))
        return materials.from_face(path, BOX, original, bed, regions, self.ignore, solid)[0][:, :, 3]

    def test_real_edits(self):
        # Light and dark skin: the cut must not depend on one character's colors.
        for tint in ((1, 1, 1), (.62, .45, .38)):
            with self.subTest(tint):
                lashes = self.cut(load('eyes_closed.png'), self.eyes, False, tint)
                for region in self.eyes:
                    drawn = (lashes[region > 0] > 128).mean()
                    self.assertTrue(.03 < drawn < .35, drawn)
                self.assertFalse(lashes[self.ignore == 0].any())
                mouth = self.cut(load('mouth_o.png'), self.mouth, True, tint)
                self.assertEqual(mouth[657, 539], 255)

    def test_hair_in_front_of_the_eye_stays_out_of_the_moving_area(self):
        # A lock crosses the upper part of the eye outline and is the same in both pictures.
        lock = np.s_[400:430, 240:330]
        face, edit = self.face.copy(), cv.resize(load('eyes_closed.png'), (SIZE, SIZE), interpolation=cv.INTER_AREA)
        face[lock] = edit[lock] = (120, 118, 125)
        path = self.tmp / 'edit.png'
        Image.fromarray(edit).save(path)
        original = np.dstack([face, np.full((SIZE, SIZE), 255, np.uint8)])
        masks = materials.moving(path, BOX, original, self.eyes, self.ignore)
        # Edges may blur into the mask by a few pixels, the lock itself must not move.
        self.assertFalse(masks[0][408:422, 248:322].any())
        self.assertGreater((masks[0] > 0).sum(), 2000)
        layer, _ = materials.patch(path, BOX, original, masks, self.eyes, self.ignore)
        self.assertTrue((layer[:, :, 3][masks[0] > 0] == 255).all())
        self.assertFalse(layer[:300, :, 3].any())

    def test_shifted_and_resized_edit_lands_in_place(self):
        edit = load('mouth_o.png')
        straight = self.cut(edit, self.mouth, True)
        moved = cv.warpAffine(edit, np.float32([[1, 0, 14], [0, 1, -10]]), edit.shape[1::-1], borderMode=cv.BORDER_REPLICATE)
        moved = self.cut(cv.resize(moved, (900, 900), interpolation=cv.INTER_AREA), self.mouth, True)
        both = ((straight > 128) & (moved > 128)).sum() / ((straight > 128) | (moved > 128)).sum()
        self.assertGreater(both, .85)

    def test_unusable_edits_are_refused(self):
        with self.assertRaisesRegex(ValueError, '正方形'):
            self.cut(self.face[:800], self.eyes, False)
        with self.assertRaisesRegex(ValueError, '重なりません'):
            self.cut(np.fliplr(self.face), self.eyes, False)
        # Same picture back from the generator: the bed equals the face, so nothing was drawn.
        plain = self.face.copy()
        plain[self.ignore > 0] = SKIN
        with self.assertRaisesRegex(ValueError, '変化が見つかりません'):
            self.cut(plain, self.mouth, True)


class FilesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for kind in ('face', 'parts'):
            (self.root / 'materials' / kind).mkdir(parents=True)

    def test_find(self):
        (self.root / 'materials/face/mouth_a.jpg').touch()
        (self.root / 'materials/parts/.DS_Store').touch()
        self.assertEqual(materials.find(self.root)['mouth_a'][0], 'face')
        self.assertEqual(materials.find(self.root / 'none'), {})
        (self.root / 'materials/parts/mouth_a.png').touch()
        with self.assertRaisesRegex(ValueError, '複数'):
            materials.find(self.root)

    def test_misnamed_file_is_reported(self):
        (self.root / 'materials/face/mouth_aa.png').touch()
        with self.assertRaisesRegex(ValueError, 'mouth_aa'):
            materials.find(self.root)

    def test_parts(self):
        part = np.zeros((20, 60, 4), np.uint8)
        part[5:9, 5:25] = part[5:9, 35:55] = 255
        left, right = materials.split_eyes(part, 'x')
        self.assertEqual([(p[:, :, 3] > 0).any(axis=0).sum() for p in (left, right)], [20, 20])
        part[5:9, 5:55] = 255
        with self.assertRaisesRegex(ValueError, 'すき間'):
            materials.split_eyes(part, 'x')
        Image.new('RGB', (4, 4)).save(self.root / 'solid.png')
        with self.assertRaisesRegex(ValueError, '透明'):
            materials.read_part(self.root / 'solid.png')


class ThinLipsTest(unittest.TestCase):
    def test_fades_the_lips_and_keeps_the_mouth(self):
        layer = np.zeros((120, 160, 4), np.uint8)
        cv.ellipse(layer, (80, 66), (34, 34), 0, 0, 360, (240, 160, 190, 255), -1)  # lips
        cv.ellipse(layer, (80, 58), (30, 22), 0, 0, 360, (60, 20, 40, 255), -1)  # line
        cv.ellipse(layer, (80, 58), (28, 20), 0, 0, 360, (225, 140, 160, 255), -1)  # tongue
        out = materials.thin_lips(layer, 0, 230, .5, 6)
        np.testing.assert_array_equal(out[:, :, :3], layer[:, :, :3])
        inside = np.zeros((120, 160), np.uint8)
        cv.ellipse(inside, (80, 58), (30, 22), 0, 0, 360, 1, -1)
        self.assertGreater(out[:, :, 3][inside > 0].min(), 250)
        self.assertLess(out[85, 80, 3], 140)
        self.assertEqual(out[96, 80, 3], 0)


if __name__ == '__main__':
    unittest.main()
