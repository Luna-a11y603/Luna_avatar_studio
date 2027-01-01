# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Per-character expression materials, made by any image generator or by hand.

work/models/<source>/materials/face/<key>.png   kit/face.png edited as a whole (opaque)
work/models/<source>/materials/parts/<key>.png  a transparent cut-out drawn or prepared by hand
"""
import json

import cv2 as cv
import numpy as np
from PIL import Image

EYES = ('eyes_half', 'eyes_closed', 'eyes_happy')
MOUTHS = ('mouth_closed', 'mouth_a', 'mouth_o', 'mouth_smile')
KEYS = EYES + MOUTHS
# Width compared with the mouth in the original: what to aim for, and where the change starts to look abrupt.
MOUTH_SIZE = {'mouth_a': (1.1, 1.25), 'mouth_o': (.7, .9), 'mouth_smile': (1.2, 1.55)}
# Closed-eye lash height down from the top of the open aperture (0 = top lid, 1 = lower lid):
# practical rigging/animation targets sit around 0.67–1.0 (blinkH = 0–33% from bottom).
BLINK_DROP = (0.67, 1.05)


def face_box(spec):
    """Return the square [x, y, side] of the original that holds the whole face."""
    w, h = spec['size']
    ox, oy = spec['origin']
    (lx, ly), (rx, ry), (mx, my) = [f['center'] for f in (*spec['eyes'], spec['mouth'])]
    side = min(w, h, round(3 * max(np.hypot(rx - lx, ry - ly), np.hypot(mx - (lx + rx) / 2, my - (ly + ry) / 2))))
    cx, cy = ox + (lx + rx + mx) / 3, oy + (ly + ry + my) / 3
    return [int(np.clip(cx - side / 2, 0, w - side)), int(np.clip(cy - side / 2, 0, h - side)), int(side)]


def find(folder):
    """Return {key: (kind, path)} and refuse names that would otherwise be ignored silently."""
    found = {}
    for kind, suffixes in (('face', {'.png', '.jpg', '.jpeg', '.webp'}), ('parts', {'.png', '.webp'})):
        for path in sorted((folder / 'materials' / kind).glob('*')):
            if path.name.startswith('.'):
                continue
            if path.stem not in KEYS or path.suffix.lower() not in suffixes:
                raise ValueError(f'{path}: 使える名前は {", ".join(KEYS)}、形式は {" ".join(sorted(suffixes))} です')
            if path.stem in found:
                raise ValueError(f'{path.stem} の素材が複数あります。1 つだけ残してください')
            found[path.stem] = (kind, path)
    return found


def mouth_ratio(drawn, spec):
    """Width of the drawn mouth along the line of the eyes, compared with the mouth in the original."""
    ys, xs = np.nonzero(drawn)
    if not len(xs):
        return 0.
    (lx, ly), (rx, ry) = [e['center'] for e in spec['eyes']]
    along = (xs * (rx - lx) + ys * (ry - ly)) / np.hypot(rx - lx, ry - ly)
    return float(np.ptp(along) + 1) / spec['mouth']['width']


def eye_drop(layer, spec):
    """Where each eye's closed lash sits vertically along the eye's downward normal (0 = aperture top, 1 = bottom)."""
    h, w = layer.shape[:2]
    ox, oy = spec['origin']
    split = ox + (spec['eyes'][0]['center'][0] + spec['eyes'][1]['center'][0]) / 2
    alpha = layer[:, :, 3] > 120
    rgb = layer[:, :, :3].astype(np.float32)
    lum = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    # Dark lashes or saturated eyeliner strokes inside the drawn eye patch.
    ink = alpha & ((lum < 135) | ((rgb[:, :, 0] - rgb[:, :, 1] > 45) & (lum < 180)))
    yy, xx = np.indices((h, w), dtype=np.float32)
    out = []
    for i, e in enumerate(spec['eyes']):
        ap = np.array(e['aperture'], dtype=np.float32) + [ox, oy]
        cx, cy = np.array(e['center'], dtype=np.float32) + [ox, oy]
        ux, uy = 1.0, float(e['slope'])
        norm = float(np.hypot(ux, uy))
        ux, uy = ux / norm, uy / norm
        nx, ny = -uy, ux
        pu = (ap[:, 0] - cx) * ux + (ap[:, 1] - cy) * uy
        pn = (ap[:, 0] - cx) * nx + (ap[:, 1] - cy) * ny
        u_mid, u_half = 0.5 * (pu.min() + pu.max()), 0.5 * (pu.max() - pu.min())
        n_top, n_bot = float(pn.min()), float(pn.max())
        eye_h = max(1.0, n_bot - n_top)
        du = (xx - cx) * ux + (yy - cy) * uy
        dn = (xx - cx) * nx + (yy - cy) * ny
        side = (xx < split) if i == 0 else (xx >= split)
        roi = side & ink & (np.abs(du - u_mid) < u_half * 1.1) & (dn > n_top - eye_h * 0.35) & (dn < n_bot + eye_h * 0.45)
        out.append(float((np.median(dn[roi]) - n_top) / eye_h) if roi.any() else None)
    return out


def shift_eye_drop(layer, spec, target_drop):
    """Rigidly shift each eye's transparent lash sprite along its downward normal to target_drop (0 = top, 1 = bottom)."""
    drops = eye_drop(layer, spec)
    h, w = layer.shape[:2]
    ox, oy = spec['origin']
    split = int(round(ox + (spec['eyes'][0]['center'][0] + spec['eyes'][1]['center'][0]) / 2))
    yy, xx = np.indices((h, w), dtype=np.float32)
    out = np.zeros_like(layer)
    for i, (e, cur) in enumerate(zip(spec['eyes'], drops)):
        x0, x1 = (0, split) if i == 0 else (split, w)
        piece = layer[:, x0:x1].copy()
        if cur is None:
            out[:, x0:x1] = piece
            continue
        ap = np.array(e['aperture'], dtype=np.float32) + [ox, oy]
        cx, cy = np.array(e['center'], dtype=np.float32) + [ox, oy]
        ux, uy = 1.0, float(e['slope'])
        norm = float(np.hypot(ux, uy))
        ux, uy = ux / norm, uy / norm
        nx, ny = -uy, ux
        pu = (ap[:, 0] - cx) * ux + (ap[:, 1] - cy) * uy
        pn = (ap[:, 0] - cx) * nx + (ap[:, 1] - cy) * ny
        u_mid, u_half = 0.5 * (pu.min() + pu.max()), 0.5 * (pu.max() - pu.min())
        n_top, n_bot = float(pn.min()), float(pn.max())
        eye_h = max(1.0, n_bot - n_top)
        # Trim stray hair/bangs specks outside the eye's own lash window before translating.
        du = (xx[:, x0:x1] - cx) * ux + (yy[:, x0:x1] - cy) * uy
        dn = (xx[:, x0:x1] - cx) * nx + (yy[:, x0:x1] - cy) * ny
        keep = (np.abs(du - u_mid) <= u_half * 1.42) & (dn >= n_top - eye_h * 0.45) & (dn <= n_bot + eye_h * 0.65)
        piece[~keep] = 0
        if abs(target_drop - cur) < 0.01:
            out[:, x0:x1] = piece
            continue
        shift = (target_drop - cur) * eye_h
        mat = np.array([[1.0, 0.0, shift * nx], [0.0, 1.0, shift * ny]], dtype=np.float32)
        out[:, x0:x1] = cv.warpAffine(piece, mat, (x1 - x0, h), flags=cv.INTER_CUBIC,
                                      borderMode=cv.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
    return out


def _edges(rgb, size):
    gray = cv.resize(cv.cvtColor(rgb, cv.COLOR_RGB2GRAY), (size, size), interpolation=cv.INTER_AREA).astype(np.float32)
    mag = cv.GaussianBlur(np.hypot(cv.Sobel(gray, cv.CV_32F, 1, 0), cv.Sobel(gray, cv.CV_32F, 0, 1)), (0, 0), 1.5)
    return mag / (mag.max() + 1e-6)


def align(edited, reference, ignore, name):
    """Register an edited face onto the reference crop, judging only the parts that should not have changed."""
    side = reference.shape[0]
    h, w = edited.shape[:2]
    if abs(w / h - 1) > .02:
        raise ValueError(f'{name}: 正方形ではありません（{w}×{h}）。kit/face.png と同じ構図の正方形にしてください')
    edited = cv.resize(edited, (side, side), interpolation=cv.INTER_AREA if w > side else cv.INTER_CUBIC)
    size = min(side, 512)
    keep = 255 - cv.resize(ignore, (size, size), interpolation=cv.INTER_NEAREST)
    warp = np.eye(2, 3, dtype=np.float32)
    try:
        score, warp = cv.findTransformECC(_edges(reference, size), _edges(edited, size), warp, cv.MOTION_AFFINE,
                                          (cv.TERM_CRITERIA_EPS | cv.TERM_CRITERIA_COUNT, 200, 1e-6), keep, 5)
    except cv.error:
        score = 0
    linear, shift = warp[:, :2], np.abs(warp @ [size / 2, size / 2, 1] - size / 2).max() / size
    if score < .6 or np.abs(linear - np.eye(2)).max() > .08 or shift > .06:
        raise ValueError(f'{name}: 元の顔と重なりません（一致度 {score:.2f}）。目と口以外を変えずに作り直してください')
    warp[:, 2] *= side / size
    moved = cv.warpAffine(edited, warp, (side, side), flags=cv.INTER_CUBIC | cv.WARP_INVERSE_MAP, borderMode=cv.BORDER_REPLICATE)
    return moved, score


def _distance(a, b):
    """Color distance from a to the closest of b's neighbours: hair may be off by a pixel after alignment."""
    padded = cv.copyMakeBorder(b, 2, 2, 2, 2, cv.BORDER_REPLICATE)
    h, w = a.shape[:2]
    return np.min([np.linalg.norm(a - padded[y:y + h, x:x + w], axis=2) for y in range(5) for x in range(5)], axis=0)


def _compare(edited, original, base, region):
    """Return the window around region, the tone-matched edit and its distance from base."""
    pad = 8
    ys, xs = np.nonzero(region)
    window = np.s_[max(ys.min() - pad, 0):ys.max() + pad + 1, max(xs.min() - pad, 0):xs.max() + pad + 1]
    edited, original, base, region = [a[window].astype(np.float32) for a in (edited, original, base, region)]
    # Generators drift in tone, so match the untouched rim around the feature first.
    rim = (cv.dilate(region, np.ones((13, 13))) > 0) & (region == 0)
    edited = np.clip(edited + np.median((original - edited)[rim], axis=0), 0, 255)
    diff = _distance(edited, base)
    diff[region == 0] = 0
    return window, edited, diff, region


def _matte(edited, original, bed, region, solid, name):
    """Cut out what the edit drew inside region, comparing it with the bare skin bed."""
    window, edited, diff, region = _compare(edited, original, bed, region)
    if diff.max() < 45:
        raise ValueError(f'{name}: 目か口の変化が見つかりません。違う絵を置いていないか確認してください')
    count, labels = cv.connectedComponents((diff > 30).astype(np.uint8))
    # Real strokes are strong somewhere; blush and shading changes stay weak all over.
    strokes = [i for i in range(1, count) if diff[labels == i].max() > .6 * diff.max() and (labels == i).sum() > 12]
    core = np.isin(labels, strokes).astype(np.uint8)
    if solid:
        # Teeth and tongue can match the skin; keep everything inside the lips.
        outline = cv.morphologyEx(core, cv.MORPH_CLOSE, cv.getStructuringElement(cv.MORPH_ELLIPSE, (5, 5)))
        contours, _ = cv.findContours(outline, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_NONE)
        cv.drawContours(core, contours, -1, 1, cv.FILLED)
        inner = cv.erode(core, np.ones((3, 3), np.uint8))
    else:
        inner = np.zeros_like(core)
    near = cv.dilate(core, cv.getStructuringElement(cv.MORPH_ELLIPSE, (7, 7)))
    alpha = np.maximum(np.clip((diff - 12) / 28, 0, 1) * near, inner) * (region / 255)
    return window, np.dstack([edited, alpha * 255]).round().astype(np.uint8)


def _load_face(path, box, original, ignore):
    with Image.open(path) as im:
        edited = np.array(im.convert('RGB'))
    x, y, side = box
    crop = np.s_[y:y + side, x:x + side]
    alpha = original[crop][:, :, 3:] / 255.
    flat = np.rint(original[crop][:, :, :3] * alpha + 255 * (1 - alpha)).astype(np.uint8)
    moved, score = align(edited, flat, ignore[crop], path.name)
    return crop, moved, score


def moving(path, box, original, regions, ignore):
    """Return one mask per eye holding only what closing it changed, so hair in front of it stays put."""
    crop, moved, _ = _load_face(path, box, original, ignore)
    masks = []
    for region in regions:
        rgb = original[crop][:, :, :3]
        window, edited, diff, area = _compare(moved, rgb, rgb, region[crop])
        # The other direction finds thin lashes that the edit removed.
        diff = np.maximum(diff, _distance(rgb[window].astype(np.float32), edited) * (area > 0))
        core = cv.morphologyEx((diff > 24).astype(np.uint8), cv.MORPH_CLOSE, cv.getStructuringElement(cv.MORPH_ELLIPSE, (7, 7)))
        contours, _ = cv.findContours(core, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_NONE)
        if not contours:
            raise ValueError(f'{path.name}: 目の変化が見つかりません。違う絵を置いていないか確認してください')
        # Changes that stay near the border belong to the face outline or hair, not to the eye.
        inside = cv.distanceTransform((area > 0).astype(np.uint8), cv.DIST_L2, 5) > .07 * np.ptp(np.nonzero(area)[1])
        core[:] = 0
        for contour in contours:
            shape = cv.drawContours(np.zeros_like(core), [contour], -1, 255, cv.FILLED)
            if (inside & (shape > 0)).any():
                core |= shape
        mask = np.zeros(original.shape[:2], np.uint8)
        mask[crop][window] = np.minimum(cv.dilate(core, np.ones((7, 7), np.uint8)), region[crop][window])
        masks.append(mask)
    return masks


def patch(path, box, original, masks, regions, ignore):
    """Return the edited eyes with the lid and hair around them, faded into the untouched face."""
    crop, moved, score = _load_face(path, box, original, ignore)
    out = np.zeros_like(original)
    for mask, region in zip(masks, regions):
        rgb = original[crop][:, :, :3]
        window, edited, _, _ = _compare(moved, rgb, rgb, region[crop])
        alpha = cv.GaussianBlur(cv.dilate(mask, np.ones((9, 9), np.uint8)), (5, 5), 0)[crop][window]
        view = out[crop][window]
        view[alpha > 0] = np.dstack([edited.round().astype(np.uint8), alpha])[alpha > 0]
    return out, score


def from_face(path, box, original, bed, regions, ignore, solid):
    """Return a full-canvas layer holding the features drawn in an edited face picture."""
    crop, moved, score = _load_face(path, box, original, ignore)
    out = np.zeros_like(original)
    view = out[crop]
    for region in regions:
        window, piece = _matte(moved, original[crop][:, :, :3], bed[crop][:, :, :3], region[crop], solid, path.name)
        target = view[window]
        mask = piece[:, :, 3] > target[:, :, 3]
        target[mask] = piece[mask]
    return out, score


def _opening(level, alpha, axis, skin):
    """Trace the line around the open mouth and return the polygon inside it."""
    turns, steps, reach = 360, 220, 4
    ys, xs = np.nonzero(alpha > .3)
    centre = np.array([xs.mean(), ys.mean()])
    u, v = np.array([np.cos(axis), np.sin(axis)]), np.array([-np.sin(axis), np.cos(axis)])
    points = np.stack([xs, ys], 1) - centre
    t, r = np.arange(turns) * 2 * np.pi / turns, np.linspace(0, 1.05, steps)
    grid = centre + (np.outer(np.cos(t), r) * (np.abs(points @ u).max() + 3))[..., None] * u \
        + (np.outer(np.sin(t), r) * (np.abs(points @ v).max() + 3))[..., None] * v
    # Gloss on the lips would leave dark gaps that look like the line.
    matt = cv.morphologyEx(level, cv.MORPH_OPEN, cv.getStructuringElement(cv.MORPH_ELLIPSE, (7, 7)))
    polar = cv.remap(matt, *[grid[..., i].astype(np.float32) for i in (0, 1)], cv.INTER_CUBIC, borderValue=skin)
    line = cv.morphologyEx(polar, cv.MORPH_CLOSE, np.ones((1, 41), np.uint8)) - polar
    line = np.minimum(np.maximum(line, 150 - polar), 45)
    line += np.linspace(0, 6, steps) * (line > 12)
    line[:, :40] = -30
    # The best closed path round the centre bridges the places where the line fades out.
    line = np.vstack([line] * 3)
    best, back = line[0].copy(), np.zeros(line.shape, int)
    for i in range(1, len(line)):
        padded = np.pad(best, reach, constant_values=-1e9)
        options = np.stack([padded[reach + d:reach + d + steps] - 7 * abs(d) for d in range(-reach, reach + 1)])
        choice = options.argmax(0)
        back[i], best = np.arange(steps) + choice - reach, options.max(0) + line[i]
    path = [int(best.argmax())]
    for i in range(len(line) - 1, 0, -1):
        path.append(back[i][path[-1]])
    path = path[::-1][turns:2 * turns]
    for i, start in enumerate(path):
        while path[i] + 1 < steps and path[i] - start < 14 and polar[i, path[i] + 1] < polar[i, start] + 12:
            path[i] += 1
    return grid[np.arange(turns), path]


def thin_lips(layer, axis, skin, keep, reach):
    """Fade the lips painted around an open mouth, leaving the line and everything inside it."""
    x, y, r, b = Image.fromarray(layer[:, :, 3]).getbbox()
    window = np.s_[max(y - 6, 0):b + 6, max(x - 6, 0):r + 6]
    im = layer[window]
    alpha = im[:, :, 3] / 255.
    level = (im[:, :, 1] * alpha + skin * (1 - alpha)).astype(np.float32)
    inside = np.zeros(level.shape, np.uint8)
    cv.fillPoly(inside, [np.rint(_opening(level, alpha, axis, skin) * 16).astype(np.int32)], 255, cv.LINE_AA, 4)
    # Dark corners reach past the traced line but stay connected to it; a contour under the lower lip does not.
    _, labels = cv.connectedComponents(((level < 125) | (inside > 127)).astype(np.uint8))
    votes = np.bincount(labels[inside > 127], minlength=labels.max() + 1)
    votes[0] = 0
    solid = (labels == votes.argmax()).astype(np.uint8)
    contours, _ = cv.findContours(solid, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_NONE)
    cv.drawContours(solid, contours, -1, 1, cv.FILLED)
    away = cv.distanceTransform(1 - solid, cv.DIST_L2, 5)
    fade = np.maximum(np.clip(2.2 - away, 0, 1), keep * np.clip(1 - (away - 2) / reach, 0, 1))
    out = layer.copy()
    out[window][:, :, 3] = np.rint(im[:, :, 3] * fade)
    return out


def read_part(path):
    with Image.open(path) as im:
        part = np.array(im.convert('RGBA'))
    if part[:, :, 3].min() == 255 or not part[:, :, 3].any():
        raise ValueError(f'{path.name}: 背景を透明にした画像を使ってください')
    return part


def split_eyes(part, name):
    """Split a cut-out holding both eyes at the transparent gap between them."""
    x, y, r, b = Image.fromarray(part[:, :, 3]).getbbox()
    part = part[y:b, x:r]
    empty = np.flatnonzero(~(part[:, :, 3] > 8).any(axis=0))
    middle = part.shape[1] / 2
    if not len(empty) or abs(empty - middle).min() > middle / 2:
        raise ValueError(f'{name}: 両目の間に透明なすき間が必要です')
    cut = empty[abs(empty - middle).argmin()]
    return part[:, :cut], part[:, cut:]


def saved_box(folder, spec):
    path = folder / 'kit/kit.json'
    if not path.is_file():
        raise ValueError('kit/kit.json がありません。先に scripts/make_kit.py を実行してください')
    kit = json.loads(path.read_text())
    x, y, side = kit['box']
    if kit['size'] != spec['size'] or min(x, y) < 0 or side < 1 or x + side > kit['size'][0] or y + side > kit['size'][1]:
        raise ValueError('kit.json が原画と合いません。scripts/make_kit.py を実行し直してください')
    return kit['box']
