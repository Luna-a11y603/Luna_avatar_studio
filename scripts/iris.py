# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Complete an iris hidden behind the eyelids, so it can move without showing a cut edge."""
import cv2 as cv
import numpy as np


def complete(image, visible, ellipse):
    """Return the whole iris. `visible` marks its drawn pixels; the rest is painted in from them."""
    (x, y), (rx, ry), deg = ellipse
    whole = np.zeros(image.shape[:2], np.uint8)
    cv.ellipse(whole, (round(x*16), round(y*16)), (round(rx*16), round(ry*16)), deg, 0, 360, 255, -1, cv.LINE_AA, 4)
    # Pixels at the lid are already mixed with lashes, so they are painted again as well.
    drawn = cv.erode((visible > 250).astype(np.uint8), np.ones((5, 5), np.uint8))
    hidden = ((whole > 0) & (drawn == 0)).astype(np.uint8)
    pad = 12
    yy, xx = np.where(whole > 0)
    box = np.s_[max(yy.min()-pad, 0):yy.max()+pad, max(xx.min()-pad, 0):xx.max()+pad]
    # Only the iris itself may bleed into the hidden part, never the lid around it.
    rgb = image[box][:, :, :3].copy()
    # A highlight at the lid would run upward as a pale streak.
    shine = cv.dilate(((rgb.min(axis=2) > 200) & (np.indices(whole.shape)[0][box] < y)).astype(np.uint8), np.ones((5, 5), np.uint8))
    outside = ((whole[box] == 0) | (hidden[box] > 0) | (shine > 0)).astype(np.uint8)
    out = image.copy()
    painted = cv.inpaint(rgb, outside, 4, cv.INPAINT_TELEA)
    out[box][:, :, :3][hidden[box] > 0] = painted[hidden[box] > 0]
    out[:, :, 3] = whole
    return out
