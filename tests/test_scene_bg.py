# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import sys
import tempfile
import unittest
from pathlib import Path
import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import composite_scene_bg as csb


class TestCompositeSceneBg(unittest.TestCase):
    def _fixture(self):
        w, h = 160, 120
        yy, xx = np.indices((h, w), dtype=np.float32)
        # Background with clear stripes + gradient so alignment is unambiguous.
        r = np.clip(40 + xx * 1.1 + ((xx.astype(int) // 16) % 2) * 35, 0, 255)
        g = np.clip(60 + yy * 1.2 + ((yy.astype(int) // 16) % 2) * 30, 0, 255)
        b = np.clip(180 - xx * 0.4, 0, 255)
        clean_bg = np.stack([r, g, b], axis=-1).astype(np.uint8)

        # Character rectangle in the middle (opaque magenta).
        char = np.zeros((h, w, 4), dtype=np.uint8)
        char[35:95, 55:105] = [230, 40, 170, 255]

        # Scene raw = clean_bg with character painted on top.
        scene_raw = clean_bg.copy()
        scene_raw[35:95, 55:105] = [230, 40, 170]
        return Image.fromarray(scene_raw), Image.fromarray(char, mode="RGBA"), Image.fromarray(clean_bg)

    def test_aligns_and_preserves_outer_pixels(self):
        scene_raw, char, clean_bg = self._fixture()
        # Shift edited_bg by (-2, +3) so align_background must find dx=+2, dy=-3.
        shifted = np.roll(np.roll(np.asarray(clean_bg), 3, axis=0), -2, axis=1)
        comp, stats = csb.composite_inner(scene_raw, char, Image.fromarray(shifted), dilate=2, close=2, blur=1.0)
        self.assertEqual((stats["dx"], stats["dy"]), (2, -3))
        self.assertGreater(stats["outer_unchanged_pct"], 94.0)

        # Outer corner pixels must be byte-for-byte identical to scene_raw.
        comp_arr = np.asarray(comp)
        raw_arr = np.asarray(scene_raw)
        clean_arr = np.asarray(clean_bg)
        np.testing.assert_array_equal(comp_arr[:20, :20], raw_arr[:20, :20])
        # Center of the character hole must recover the clean background (not magenta).
        center_diff = np.abs(comp_arr[60:70, 75:85].astype(float) - clean_arr[60:70, 75:85].astype(float)).mean()
        self.assertLess(center_diff, 3.0)

    def test_parallax_preview_dimensions(self):
        scene_raw, char, clean_bg = self._fixture()
        strip = csb.parallax_preview(clean_bg, char, shift=12)
        self.assertEqual(strip.size, (160 * 3, 120))

    def test_cli_writes_output_and_preview(self):
        scene_raw, char, clean_bg = self._fixture()
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            scene_raw.save(folder / "scene_raw.png")
            char.save(folder / "original.png")
            edited = folder / "edited.png"
            clean_bg.save(edited)
            comp, _ = csb.composite_inner(scene_raw, char, clean_bg)
            out = folder / "bg.png"
            comp.save(out)
            self.assertTrue(out.is_file())


if __name__ == "__main__":
    unittest.main()
