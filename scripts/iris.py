# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Separate the iris from the white of the eye and complete both, so the iris can move without showing a cut edge."""
import cv2 as cv
import numpy as np

REACH = 1.12  # The drawn outline may lie slightly outside the annotated ellipse.
RAYS = 180


def _ellipse(size, ellipse, scale=1.):
    (x, y), (rx, ry), deg = ellipse
    mask = np.zeros(size, np.uint8)
    cv.ellipse(mask, (round(x*16), round(y*16)), (round(rx*scale*16), round(ry*scale*16)), deg, 0, 360, 255, -1, cv.LINE_AA, 4)
    return mask


def find_white(image, gate, ellipse):
    """Mark the drawn white of the eye inside `gate`, without highlights enclosed by the iris."""
    rgb = image[:, :, :3].astype(int)
    low, high = rgb.min(axis=2), rgb.max(axis=2)
    # The white is neutral; skin and blush are warmer.
    pale = (gate > 250) & (rgb[:, :, 0]-rgb[:, :, 1] <= 9) & (high-low < 45) & (low > 150)
    beyond = pale & (_ellipse(gate.shape, ellipse) == 0)
    if beyond.sum() < 20:
        return np.zeros(gate.shape, bool)
    # Lash shadow darkens the white but leaves it grey. A pale iris that dark still has a tint.
    level = np.median(low[beyond])
    pale &= (low > level-45) | ((low > level-60) & (high-low < 18))
    core = cv.morphologyEx(pale.astype(np.uint8), cv.MORPH_OPEN, np.ones((3, 3), np.uint8))
    _, labels = cv.connectedComponents(core, connectivity=4)
    touching = np.unique(labels[beyond & (core > 0)])
    white = np.isin(labels, touching[touching > 0]).astype(np.uint8)
    # Follow the thin strip between the iris and the lower lid, which the opening removed.
    for _ in range(5):
        white = cv.dilate(white, np.ones((3, 3), np.uint8)) & pale.astype(np.uint8)
    return white > 0


def outline(gate, white, ellipse):
    """Return the iris as drawn. Where the lid hides its edge, continue the visible edge."""
    whole = _ellipse(gate.shape, ellipse)
    if not white.any():
        return whole
    near = _ellipse(gate.shape, ellipse, REACH) > 127
    # The blended rim of the opening is neither white nor iris.
    clear = cv.erode((gate > 250).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    dark = (clear & near & ~white).astype(np.uint8)
    dark = cv.morphologyEx(dark, cv.MORPH_OPEN, np.ones((3, 3), np.uint8))
    count, labels, stats, _ = cv.connectedComponentsWithStats(dark, connectivity=4)
    if count < 2:
        return whole
    main = labels == 1+np.argmax(stats[1:, cv.CC_STAT_AREA])
    # A highlight on the rim leaves a dent, which the hull closes.
    hull = np.zeros(gate.shape, np.uint8)
    cv.fillConvexPoly(hull, cv.convexHull(cv.findNonZero(main.astype(np.uint8))), 1)

    (x, y), (rx, ry), deg = ellipse
    turn = np.arange(RAYS)*2*np.pi/RAYS
    c, s = np.cos(np.radians(deg)), np.sin(np.radians(deg))
    ray = np.stack([rx*np.cos(turn)*c-ry*np.sin(turn)*s, rx*np.cos(turn)*s+ry*np.sin(turn)*c], axis=1)
    steps = np.linspace(.4, REACH, 120)
    points = np.rint(np.array([x, y])+ray[:, None]*steps[None, :, None]).astype(int)
    px = points[:, :, 0].clip(0, gate.shape[1]-1)
    py = points[:, :, 1].clip(0, gate.shape[0]-1)
    inside = hull[py, px] > 0
    last = np.where(inside.any(axis=1), len(steps)-1-np.argmax(inside[:, ::-1], axis=1), 0)
    # Only an edge that meets the white is the iris's own; elsewhere the lid cuts it.
    ahead = np.minimum(last[:, None]+np.arange(1, 16), len(steps)-1)
    seen = white[py, px][np.arange(RAYS)[:, None], ahead].any(axis=1) & inside.any(axis=1)
    if seen.sum() < RAYS*.1:
        return whole
    radius = np.interp(turn, turn[seen], steps[last[seen]], period=2*np.pi)
    # Smooth single-pixel steps around the closed outline.
    kernel = cv.getGaussianKernel(13, 2.).ravel()
    radius = np.convolve(np.pad(radius, 6, mode='wrap'), kernel, 'valid')
    # One pixel more takes the blended rim of the outline along instead of leaving it on the white.
    radius += 1/np.linalg.norm(ray, axis=1)
    shape = np.zeros(gate.shape, np.uint8)
    edge = np.array([x, y])+ray*radius[:, None]
    cv.fillPoly(shape, [np.rint(edge*16).astype(np.int32)], 255, cv.LINE_AA, 4)
    return shape


def white_share(gate, white, ellipse):
    """How much of the visible ellipse is white. A large share means it does not fit the iris."""
    visible = (gate > 250) & (_ellipse(gate.shape, ellipse) > 127)
    return float((white & visible).sum()/max(visible.sum(), 1))


def fill_white(image, gate, white, shape):
    """Continue the drawn white and its shading behind the iris."""
    out = image.copy()
    grown = cv.dilate(shape, np.ones((5, 5), np.uint8))
    target = (grown > 0) & (gate > 0)
    if not target.any():
        return out
    yy, xx = np.where((gate > 0) | target)
    box = np.s_[yy.min():yy.max()+1, xx.min():xx.max()+1]
    # Pixels touching the iris or a lash are already mixed with it.
    known = (cv.erode(white.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0) & (grown == 0)
    known, area = known[box], ((gate > 0) | target)[box]
    rgb = image[box][:, :, :3].astype(np.float32)
    if known.sum() < 20:
        # No usable white is drawn, so fall back to a neutral shaded one.
        rows = np.linspace(0, 1, known.shape[0], dtype=np.float32)[:, None, None]
        paint = np.broadcast_to(np.float32([207, 204, 221])+rows*np.float32([37, 36, 22]), rgb.shape)
    else:
        # Start from a wide weighted average, then relax until the seam has no step in tone.
        k = known.astype(np.float32)
        paint = np.broadcast_to(np.median(rgb[known], axis=0), rgb.shape).astype(np.float32)
        for sigma in (24, 12, 6):
            weight = cv.GaussianBlur(k, (0, 0), sigma)[:, :, None]
            blur = cv.GaussianBlur(rgb*k[:, :, None], (0, 0), sigma)
            mix = np.clip(weight/.05, 0, 1)
            paint = paint*(1-mix)+blur/np.maximum(weight, 1e-6)*mix
        paint[known] = rgb[known]
        share = area.astype(np.float32)
        cross = np.float32([[0, 1, 0], [1, 0, 1], [0, 1, 0]])
        # Lids and lashes outside the area must not tint the white.
        total = np.maximum(cv.filter2D(share, -1, cross, borderType=cv.BORDER_CONSTANT), 1)[:, :, None]
        for _ in range(1500):
            paint = cv.filter2D(paint*share[:, :, None], -1, cross, borderType=cv.BORDER_CONSTANT)/total
            paint[known] = rgb[known]
    # The iris covers the lid edge only partly. White there would glitter along the lashes.
    amount = np.clip((gate[box].astype(np.float32)-128)/127, 0, 1)
    # Just outside the iris only its faint fringe goes. Lashes there stay, as nothing would cover the gap at rest.
    fringe = np.clip((80-np.abs(paint-rgb).max(axis=2))/50, 0, 1)*(grown[box] > 0)
    amount *= np.maximum(shape[box]/255., fringe)
    amount = amount[:, :, None]
    out[box][:, :, :3] = np.rint(paint*amount+rgb*(1-amount)).clip(0, 255)
    return out


def complete(image, gate, shape):
    """Return the whole iris. Its drawn pixels lie inside `gate`; the rest is painted in from them."""
    # Pixels at the lid are already mixed with lashes, so they are painted again as well.
    drawn = cv.erode((gate > 250).astype(np.uint8), np.ones((5, 5), np.uint8))
    hidden = ((shape > 0) & (drawn == 0)).astype(np.uint8)
    pad = 12
    yy, xx = np.where(shape > 0)
    box = np.s_[max(yy.min()-pad, 0):yy.max()+pad, max(xx.min()-pad, 0):xx.max()+pad]
    # Only the iris itself may bleed into the hidden part, never the lid around it.
    rgb = image[box][:, :, :3].copy()
    # A highlight at the lid would run upward as a pale streak.
    rows = np.indices(shape.shape)[0][box]
    shine = cv.dilate(((rgb.min(axis=2) > 200) & (rows < (yy.min()+yy.max())/2)).astype(np.uint8), np.ones((5, 5), np.uint8))
    outside = ((shape[box] == 0) | (hidden[box] > 0) | (shine > 0)).astype(np.uint8)
    out = image.copy()
    painted = cv.inpaint(rgb, outside, 4, cv.INPAINT_TELEA)
    out[box][:, :, :3][hidden[box] > 0] = painted[hidden[box] > 0]
    out[:, :, 3] = shape
    return out
