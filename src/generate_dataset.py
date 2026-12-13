#!/usr/bin/env python3
"""
Smart Cloth Pattern Cutter - dataset generator  (v1.0, Dec 2026)
NUTECH - Data Science semester project.

It makes a large dataset with EXACT ground truth, because every picture is drawn by
this script (we know where every cloth corner is):

  images/            cloth photos (JPG): plain cloth on a table or floor, seen by a "phone"
  masks/             cloth masks (PNG): *_full.png (whole cloth) and *_visible.png (not hidden)
  labels/            one JSON per photo + index.csv (one row per photo, good for EDA)
  coco/              coco_train.json, coco_val.json, coco_test.json (polygon + 4 corner keypoints)
  videos/            short hand-held clips (MP4) + one JSON per clip with corners for every frame
  tables/            customers_clean.csv, customers_raw.csv (dirty on purpose), customers_answer_key.csv
  jobs/              jobs.jsonl: one cutting job per customer, every pattern piece as a polygon (inches)
  dataset_card.json  counts and settings

Install:     pip install numpy opencv-python
Quick test:  python generate_dataset.py --out test_ds --images 20 --videos 1 --customers 200
Full set:    python generate_dataset.py --out scpc_dataset --images 6000 --videos 60 --customers 10000
Keep templates.json in the same folder as this script, or pass --templates path/to/templates.json

Everything is reproducible: the same --seed gives the same files.
"""
import argparse
import csv
import json
import math
import os
import sys
import time

import numpy as np
import cv2

CLOTH_PPI = 12      # pixels per inch of the flat cloth texture
RECTIFY_PPI = 20    # pixels per inch of the "flat top view" used in the homography label

# name, colour in BGR (OpenCV order). Phase 1 = plain single-colour cloth.
FABRIC_COLOURS = [
    ("white", (238, 240, 242)), ("off-white", (214, 228, 236)), ("cream", (190, 222, 238)),
    ("beige", (160, 196, 220)), ("khaki", (120, 170, 195)), ("light grey", (190, 190, 186)),
    ("charcoal", (70, 66, 64)), ("black", (32, 30, 30)), ("navy", (92, 40, 30)),
    ("royal blue", (170, 90, 40)), ("sky blue", (230, 200, 150)), ("maroon", (40, 30, 125)),
    ("red", (45, 40, 190)), ("pink", (190, 160, 240)), ("mustard", (40, 170, 215)),
    ("olive", (60, 120, 110)), ("bottle green", (60, 90, 30)), ("mint", (190, 225, 175)),
    ("brown", (50, 80, 120)), ("purple", (120, 50, 100)), ("peach", (160, 190, 245)),
    ("teal", (130, 130, 30)),
]

# name: (weave strength, common widths in inches, templates it is used for)
# Widths are typical market values. Check them with a local cloth shop.
FABRICS = {
    "lawn":          (0.030, [40, 44, 50], ["qameez", "shalwar"]),
    "cambric":       (0.030, [40, 44], ["qameez", "kurta"]),
    "cotton":        (0.050, [44, 54, 58], ["kurta", "qameez", "shalwar"]),
    "wash-and-wear": (0.025, [54, 58, 60], ["kurta", "shalwar"]),
    "khaddar":       (0.100, [44, 54], ["kurta", "qameez", "shalwar"]),
    "karandi":       (0.080, [44, 54], ["kurta", "qameez"]),
    "linen":         (0.080, [44, 54, 58], ["kurta", "qameez"]),
    "silk":          (0.015, [40, 44], ["qameez"]),
}

MEAS_COLS = ["height_in", "chest_in", "waist_in", "hip_in", "shoulder_in", "sleeve_in",
             "garment_length_in", "neck_in", "shalwar_length_in", "bottom_width_in"]
COL_OF = {"chest": "chest_in", "waist": "waist_in", "hip": "hip_in", "shoulder": "shoulder_in",
          "sleeve": "sleeve_in", "length": "garment_length_in", "neck": "neck_in",
          "shalwar_length": "shalwar_length_in", "bottom_width": "bottom_width_in"}


# --------------------------------------------------------------------------- small helpers
def pick(rs, seq):
    return seq[int(rs.integers(len(seq)))]


def clip(v, lo, hi):
    return float(min(max(v, lo), hi))


def q(v, step=0.25):
    return round(round(float(v) / step) * step, 2)


def poly_area(p):
    p = np.asarray(p, np.float64)
    x, y = p[:, 0], p[:, 1]
    return float(0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))))


def smooth_noise(rs, h, w, scale):
    """Noise with blobs about `scale` pixels big, mean 0, std 1."""
    sh, sw = max(2, int(h / scale)), max(2, int(w / scale))
    n = rs.standard_normal((sh, sw)).astype(np.float32)
    n = cv2.resize(n, (w, h), interpolation=cv2.INTER_CUBIC)
    n -= n.mean()
    n /= (n.std() + 1e-6)
    return n


# --------------------------------------------------------------------------- backgrounds
def bg_wood(rs, h, w):
    base = np.array(pick(rs, [(40, 70, 110), (60, 95, 140), (30, 50, 80), (80, 120, 160), (55, 75, 95)]), np.float32)
    yy = np.repeat(np.arange(h, dtype=np.float32)[:, None], w, axis=1)
    warp = smooth_noise(rs, h, w, 60) * 25
    grain = 0.5 + 0.5 * np.sin((yy + warp) * rs.uniform(0.05, 0.12))
    plank = rs.uniform(120, 260)
    seams = (np.mod(yy + warp * 0.1, plank) < 2.5).astype(np.float32) * 0.25
    f = 0.82 + 0.22 * grain + smooth_noise(rs, h, w, 2) * 0.04 - seams
    return base[None, None, :] * f[..., None]


def bg_tiles(rs, h, w):
    base = np.array(pick(rs, [(200, 205, 210), (170, 185, 200), (215, 215, 215), (150, 160, 170), (120, 150, 190)]), np.float32)
    t = int(rs.uniform(90, 200))
    yy, xx = np.mgrid[0:h, 0:w]
    grout = ((xx % t) < 3) | ((yy % t) < 3)
    f = 1.0 + smooth_noise(rs, h, w, 30) * 0.04 + smooth_noise(rs, h, w, 1.5) * 0.02
    img = base[None, None, :] * f[..., None]
    img[grout] *= 0.72
    return img


def bg_concrete(rs, h, w):
    base = np.array(pick(rs, [(150, 150, 150), (120, 125, 130), (175, 170, 165), (95, 100, 105)]), np.float32)
    f = (1.0 + smooth_noise(rs, h, w, 40) * 0.07 + smooth_noise(rs, h, w, 6) * 0.04
         + smooth_noise(rs, h, w, 1.2) * 0.05)
    return base[None, None, :] * f[..., None]


def bg_cutting_mat(rs, h, w):
    base = np.array(pick(rs, [(70, 120, 40), (55, 55, 55), (140, 90, 40)]), np.float32)
    g = int(rs.uniform(25, 45))
    yy, xx = np.mgrid[0:h, 0:w]
    minor = ((xx % g) < 1) | ((yy % g) < 1)
    major = ((xx % (g * 5)) < 2) | ((yy % (g * 5)) < 2)
    f = 1.0 + smooth_noise(rs, h, w, 20) * 0.03
    img = base[None, None, :] * f[..., None]
    img[minor] = img[minor] * 0.75 + 60
    img[major] = img[major] * 0.6 + 100
    return img


def bg_rug(rs, h, w):
    c1 = np.array(pick(rs, [(40, 40, 150), (120, 60, 30), (40, 110, 160), (90, 90, 90)]), np.float32)
    c2 = np.array(pick(rs, [(200, 200, 210), (40, 150, 200), (60, 60, 60), (150, 170, 180)]), np.float32)
    sw = rs.uniform(20, 70)
    yy = np.repeat(np.arange(h, dtype=np.float32)[:, None], w, axis=1)
    s = (np.floor((yy + smooth_noise(rs, h, w, 50) * 6) / sw) % 2)[..., None]
    img = c1 * (1 - s) + c2 * s
    img = img * (1.0 + smooth_noise(rs, h, w, 1.0) * 0.06)[..., None]
    return img


BACKGROUNDS = {"wood": bg_wood, "tiles": bg_tiles, "concrete": bg_concrete,
               "cutting_mat": bg_cutting_mat, "striped_rug": bg_rug}


def make_bg(rs, bgname, ext):
    """Background texture big enough to fill the whole photo. Returns texture + matrix texture->world."""
    half = ext * 1.05 + 16
    T = int(max(64, min(2 * half, 1600)))
    k = 2 * half / T
    tex = BACKGROUNDS[bgname](rs, T, T).astype(np.float32)
    M = np.array([[k, 0, -half], [0, k, -half], [0, 0, 1.0]])
    return tex, M


# --------------------------------------------------------------------------- cloth
def sample_cloth_size(rs):
    if rs.random() < 0.6:
        L = pick(rs, [36, 45, 54, 72, 80, 90, 98, 108, 118, 126])
        W = pick(rs, [36, 40, 44, 45, 50, 54, 58, 60])
    else:
        L = rs.uniform(30, 130)
        W = rs.uniform(28, 62)
    if W > L:
        L, W = W, L
    return q(L), q(W)


def make_cloth(rs, length_in, width_in, colour, fabric):
    wpx, hpx = int(round(length_in * CLOTH_PPI)), int(round(width_in * CLOTH_PPI))
    amp = FABRICS[fabric][0]
    base = np.array(colour, np.float32)
    f = 1.0 + smooth_noise(rs, hpx, wpx, 0.8) * amp + smooth_noise(rs, hpx, wpx, 8) * amp * 0.6
    yy, xx = np.mgrid[0:hpx, 0:wpx].astype(np.float32)
    for _ in range(int(rs.integers(0, 5))):           # soft folds and creases
        ang = rs.uniform(0, math.pi)
        off = rs.uniform(-0.5, 0.5) * (wpx + hpx) / 2
        d = (xx - wpx / 2) * math.cos(ang) + (yy - hpx / 2) * math.sin(ang) - off
        width = rs.uniform(3, 18)
        f += rs.uniform(-0.12, 0.10) * np.exp(-(d / width) ** 2)
    if fabric == "silk":                                # shine
        f += smooth_noise(rs, hpx, wpx, 80) * 0.10
    img = base[None, None, :] * f[..., None]
    s = max(2, int(0.4 * CLOTH_PPI))                    # selvedge on the two long edges
    img[:s] *= 0.92
    img[-s:] *= 0.92
    return np.clip(img, 0, 255).astype(np.float32), wpx, hpx


# --------------------------------------------------------------------------- camera
def rot_x(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def rot_y(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def rot_z(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def camera_matrix(OW, OH, f, pitch, yaw, roll, D, tx, ty):
    """Homography from the table plane (world pixels) to the photo (pinhole camera)."""
    R = rot_z(roll) @ rot_x(pitch) @ rot_y(yaw)
    K = np.array([[f, 0, OW / 2.0], [0, f, OH / 2.0], [0, 0, 1.0]])
    Rt = np.column_stack([R[:, 0], R[:, 1], np.array([tx, ty, D])])
    H = K @ Rt
    return H / H[2, 2]


def place_cloth(wpx, hpx, theta):
    """Cloth pixels -> world pixels: cloth centre at the origin, turned by theta on the table."""
    c, s = math.cos(theta), math.sin(theta)
    return np.array([[c, -s, -(c * wpx / 2 - s * hpx / 2)],
                     [s, c, -(s * wpx / 2 + c * hpx / 2)],
                     [0, 0, 1.0]])


def project(H, pts):
    p = np.asarray(pts, np.float64).reshape(-1, 1, 2)
    return cv2.perspectiveTransform(p, H).reshape(-1, 2)


def back_extent(Hcam, OW, OH):
    """How far the photo reaches on the table. None if the photo sees the horizon."""
    Hinv = np.linalg.inv(Hcam)
    m = 0.0
    for u, v in [(0, 0), (OW, 0), (OW, OH), (0, OH), (OW / 2, 0), (OW / 2, OH), (0, OH / 2), (OW, OH / 2)]:
        p = Hinv @ np.array([u, v, 1.0])
        if p[2] <= 1e-9:
            return None
        m = max(m, abs(p[0] / p[2]), abs(p[1] / p[2]))
    return m


def sample_camera(rs, OW, OH, wpx, hpx, theta, fill, pmax=0.5):
    f = rs.uniform(0.75, 1.05) * max(OW, OH)
    c, s = abs(math.cos(theta)), abs(math.sin(theta))
    bw, bh = wpx * c + hpx * s, wpx * s + hpx * c
    D = f * max(bw / OW, bh / OH) / fill
    du = rs.uniform(-1, 1) * (1 - fill) / 2 * OW * 0.8
    dv = rs.uniform(-1, 1) * (1 - fill) / 2 * OH * 0.8
    return dict(f=f, pitch=rs.uniform(-pmax, pmax), yaw=rs.uniform(-0.2, 0.2), roll=rs.uniform(-0.17, 0.17),
                D=D, tx=du * D / f, ty=dv * D / f)


def corners_inside(corners, OW, OH, frac):
    m = frac * min(OW, OH)
    return bool(np.all((corners[:, 0] > m) & (corners[:, 0] < OW - m) &
                       (corners[:, 1] > m) & (corners[:, 1] < OH - m)))


# --------------------------------------------------------------------------- drawing the photo
def sample_look(rs, OW, OH):
    yy, xx = np.mgrid[0:OH, 0:OW].astype(np.float32)
    gx, gy = rs.uniform(-1, 1, 2)
    light = 1.0 + rs.uniform(0.0, 0.35) * ((xx / OW - 0.5) * gx + (yy / OH - 0.5) * gy)
    r2 = ((xx / OW - 0.5) ** 2 + (yy / OH - 0.5) ** 2) / 0.5
    light *= 1.0 - rs.uniform(0.0, 0.35) * r2
    light *= rs.uniform(0.8, 1.15)
    cast = np.array([rs.uniform(0.92, 1.08), 1.0, rs.uniform(0.92, 1.08)], np.float32)
    return dict(light=light.astype(np.float32), cast=cast, sx=rs.uniform(-12, 12), sy=rs.uniform(2, 16),
                sblur=rs.uniform(4, 18), sstr=rs.uniform(0.15, 0.45))


def anti_alias(cloth, scale):
    if scale < 0.7:
        return cv2.GaussianBlur(cloth, (0, 0), 0.5 / max(scale, 0.05))
    return cloth


def compose(bg_tex, Hbi, cloth, Hci, OW, OH, look):
    bg = cv2.warpPerspective(bg_tex, Hbi, (OW, OH), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)
    ones = np.ones(cloth.shape[:2], np.float32)
    alpha = cv2.warpPerspective(ones, Hci, (OW, OH), flags=cv2.INTER_LINEAR,
                                borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    cl = cv2.warpPerspective(cloth, Hci, (OW, OH), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    M = np.float32([[1, 0, look["sx"]], [0, 1, look["sy"]]])
    shadow = cv2.GaussianBlur(cv2.warpAffine(alpha, M, (OW, OH)), (0, 0), look["sblur"])
    img = bg * (1 - look["sstr"] * shadow[..., None])
    a = alpha[..., None]
    img = img * (1 - a) + cl * a
    img = img * look["light"][..., None] * look["cast"][None, None, :]
    return img, alpha


def add_occluder(rs, img, corners):
    """A measuring tape or a hand on the cloth. Returns image, occluder mask, kind."""
    OH, OW = img.shape[:2]
    occ = np.zeros((OH, OW), np.uint8)
    S = float(min(OW, OH))
    cen = corners.mean(axis=0)
    if rs.random() < 0.55:
        kind = "measuring_tape"
        ang = rs.uniform(0, math.pi)
        d = np.array([math.cos(ang), math.sin(ang)])
        span = rs.uniform(0.25, 0.7) * S
        off = rs.uniform(-0.25, 0.25, 2) * S
        p1, p2 = cen + off - d * span / 2, cen + off + d * span / 2
        th = int(max(6, 0.022 * S))
        cv2.line(occ, (int(p1[0]), int(p1[1])), (int(p2[0]), int(p2[1])), 255, th)
        col = np.array(pick(rs, [(40, 200, 235), (230, 230, 230), (60, 170, 230)]), np.float32)
        img[occ > 0] = col * rs.uniform(0.85, 1.05)
        n = int(span / max(4.0, th * 0.6))
        nrm = np.array([-d[1], d[0]])
        for i in range(n):                              # tick marks
            p = p1 + d * span * i / max(n, 1)
            a = p + nrm * th * 0.45
            b = p + nrm * th * (0.1 if i % 5 else -0.3)
            cv2.line(img, (int(a[0]), int(a[1])), (int(b[0]), int(b[1])), (30, 30, 30), 1)
    else:
        kind = "hand"
        i, t = int(rs.integers(4)), rs.uniform(0.2, 0.8)
        e = corners[i] * (1 - t) + corners[(i + 1) % 4] * t
        inward = cen - e
        inward /= (np.linalg.norm(inward) + 1e-6)
        palm = e - inward * 0.03 * S
        ang = math.degrees(math.atan2(inward[1], inward[0]))
        cv2.ellipse(occ, (int(palm[0]), int(palm[1])), (int(0.07 * S), int(0.05 * S)), ang, 0, 360, 255, -1)
        side = np.array([-inward[1], inward[0]])
        for j, sh in enumerate([-1.5, -0.5, 0.5, 1.5]):
            base = palm + inward * 0.06 * S + side * sh * 0.022 * S
            tip = base + inward * (0.05 + 0.01 * (j % 2)) * S
            cv2.line(occ, (int(base[0]), int(base[1])), (int(tip[0]), int(tip[1])), 255, max(3, int(0.02 * S)))
        skin = np.array(pick(rs, [(110, 150, 200), (90, 125, 175), (70, 100, 145), (140, 175, 220)]), np.float32)
        occ_f = cv2.GaussianBlur(occ.astype(np.float32) / 255.0, (0, 0), 1.2)[..., None]
        img = img * (1 - occ_f) + skin[None, None, :] * occ_f
    return img, occ > 127, kind


def degrade(rs, img, blur_sigma=None):
    if blur_sigma is None:
        r = rs.random()
        if r < 0.70:
            blur_sigma = rs.uniform(0, 0.6)
        elif r < 0.95:
            blur_sigma = rs.uniform(0.6, 1.5)
        else:
            blur_sigma = -1.0                           # -1 means motion blur
    if blur_sigma < 0:
        n = int(rs.integers(7, 16))
        k = np.zeros((n, n), np.float32)
        k[n // 2, :] = 1.0
        Mr = cv2.getRotationMatrix2D((n / 2 - 0.5, n / 2 - 0.5), rs.uniform(0, 180), 1.0)
        k = cv2.warpAffine(k, Mr, (n, n))
        k /= max(float(k.sum()), 1e-6)
        img = cv2.filter2D(img, -1, k)
    elif blur_sigma > 0.05:
        img = cv2.GaussianBlur(img, (0, 0), blur_sigma)
    img = img + rs.normal(0, rs.uniform(0, 6), img.shape).astype(np.float32)
    return np.clip(img, 0, 255).astype(np.uint8), float(blur_sigma)


def difficulty(img_u8, mask, pitch, blur, occluded):
    lab = cv2.cvtColor(img_u8, cv2.COLOR_BGR2LAB).astype(np.float32)
    k = np.ones((21, 21), np.uint8)
    ring = cv2.dilate(mask, k) & ~mask
    inner = cv2.erode(mask, k)
    if ring.sum() == 0 or inner.sum() == 0:
        contrast = 0.0
    else:
        contrast = float(np.linalg.norm(lab[inner > 0].mean(0) - lab[ring > 0].mean(0)))
    tilt = abs(math.degrees(pitch))
    if contrast < 25 or occluded or tilt > 22 or blur < 0 or blur > 1.2:
        lvl = "hard"
    elif contrast > 60 and tilt < 12 and blur < 0.6:
        lvl = "easy"
    else:
        lvl = "medium"
    return lvl, round(contrast, 1)


def typed_size(rs, L, W):
    """What a tailor might type into the app (sometimes wrong, to test the warning)."""
    r = rs.random()
    if r < 0.88:
        return q(L, 0.5), q(W, 0.5), "exact"
    if r < 0.95:
        return q(L * rs.uniform(0.97, 1.03), 0.5), q(W * rs.uniform(0.97, 1.03), 0.5), "small_measuring_error"
    if rs.random() < 0.5:
        return q(W, 0.5), q(L, 0.5), "length_width_swapped"
    return q(L, 0.5), q(W * rs.uniform(0.7, 0.85), 0.5), "wrong_width_aspect_mismatch"


def r2(v):
    return round(float(v), 2)


# --------------------------------------------------------------------------- one photo
def render_photo(rs, idx, out, args):
    portrait = rs.random() < 0.35
    OW, OH = (args.height, args.width) if portrait else (args.width, args.height)
    L, W = sample_cloth_size(rs)
    fabric = pick(rs, list(FABRICS))
    cname, colour = pick(rs, FABRIC_COLOURS)
    bgname = pick(rs, list(BACKGROUNDS))
    cloth, wpx, hpx = make_cloth(rs, L, W, colour, fabric)
    theta = rs.uniform(-0.35, 0.35) + (math.pi / 2 if rs.random() < 0.1 else 0.0)
    allow_cut = rs.random() < 0.04
    fill = rs.uniform(0.45, 0.88)
    C = [(0, 0), (wpx, 0), (wpx, hpx), (0, hpx)]
    for _ in range(40):
        cam = sample_camera(rs, OW, OH, wpx, hpx, theta, fill)
        Hcam = camera_matrix(OW, OH, **cam)
        ext = back_extent(Hcam, OW, OH)
        if ext is None or ext > 40000:
            fill *= 0.97
            continue
        Hci = Hcam @ place_cloth(wpx, hpx, theta)
        corners = project(Hci, C)
        if corners_inside(corners, OW, OH, 0.01) or allow_cut:
            break
        fill *= 0.95
    else:
        return None

    tex, Mbg = make_bg(rs, bgname, ext)
    look = sample_look(rs, OW, OH)
    cloth_aa = anti_alias(cloth, cam["f"] / cam["D"])
    img, alpha = compose(tex, Hcam @ Mbg, cloth_aa, Hci, OW, OH, look)

    occ = np.zeros((OH, OW), bool)
    occ_kind = None
    if rs.random() < args.occlusion:
        img, occ, occ_kind = add_occluder(rs, img, corners)
    img_u8, blur = degrade(rs, img)

    mask_full = (alpha > 0.5).astype(np.uint8) * 255
    mask_vis = mask_full.copy()
    mask_vis[occ] = 0
    level, contrast = difficulty(img_u8, mask_full, cam["pitch"], blur, occ_kind is not None)
    cut_off = not corners_inside(corners, OW, OH, 0.0)

    name = "img_%06d" % idx
    cv2.imwrite(os.path.join(out, "images", name + ".jpg"), img_u8, [cv2.IMWRITE_JPEG_QUALITY, int(rs.integers(70, 96))])
    cv2.imwrite(os.path.join(out, "masks", name + "_full.png"), mask_full)
    cv2.imwrite(os.path.join(out, "masks", name + "_visible.png"), mask_vis)

    rect = np.float32([[0, 0], [L * RECTIFY_PPI, 0], [L * RECTIFY_PPI, W * RECTIFY_PPI], [0, W * RECTIFY_PPI]])
    Hflat = cv2.getPerspectiveTransform(corners.astype(np.float32), rect)
    vis = []
    for x, y in corners:
        inside = 0 <= x < OW and 0 <= y < OH
        hidden = inside and bool(occ[int(y), int(x)])
        vis.append(2 if inside and not hidden else 1)
    tL, tW, entry_case = typed_size(rs, L, W)
    label = {
        "image": name + ".jpg",
        "mask_full": name + "_full.png",
        "mask_visible": name + "_visible.png",
        "width": OW, "height": OH,
        "corner_order": "c1=(0,0) c2=(length,0) c3=(length,width) c4=(0,width) in the cloth's own frame",
        "corners_px": [[r2(x), r2(y)] for x, y in corners],
        "corner_visibility": vis,
        "real_length_in": L, "real_width_in": W, "real_area_in2": r2(L * W),
        "typed_length_in": tL, "typed_width_in": tW, "typed_case": entry_case,
        "rectify_ppi": RECTIFY_PPI,
        "H_image_to_flat": [[float(v) for v in row] for row in Hflat],
        "fabric": fabric, "colour": cname, "background": bgname,
        "camera": {"focal_px": r2(cam["f"]), "pitch_deg": r2(math.degrees(cam["pitch"])),
                   "yaw_deg": r2(math.degrees(cam["yaw"])), "roll_deg": r2(math.degrees(cam["roll"])),
                   "cloth_turn_on_table_deg": r2(math.degrees(theta))},
        "occluder": occ_kind, "cut_off": cut_off, "blur_sigma": r2(blur),
        "contrast_deltaE": contrast, "difficulty": level,
        "cloth_pixels_visible": int((mask_vis > 0).sum()),
    }
    with open(os.path.join(out, "labels", name + ".json"), "w", encoding="utf-8") as fh:
        json.dump(label, fh, indent=1)
    return label


# --------------------------------------------------------------------------- one video
def render_video(rs, idx, out, args):
    portrait = rs.random() < 0.3
    OW, OH = (720, 960) if portrait else (960, 720)
    N = args.fps * args.seconds
    L, W = sample_cloth_size(rs)
    fabric = pick(rs, list(FABRICS))
    cname, colour = pick(rs, FABRIC_COLOURS)
    bgname = pick(rs, list(BACKGROUNDS))
    cloth, wpx, hpx = make_cloth(rs, L, W, colour, fabric)
    theta = rs.uniform(-0.35, 0.35)
    C = [(0, 0), (wpx, 0), (wpx, hpx), (0, hpx)]
    P = place_cloth(wpx, hpx, theta)
    fill = rs.uniform(0.5, 0.8)
    for _ in range(40):
        cam0 = sample_camera(rs, OW, OH, wpx, hpx, theta, fill, pmax=0.35)
        H0 = camera_matrix(OW, OH, **cam0)
        if back_extent(H0, OW, OH) is not None and corners_inside(project(H0 @ P, C), OW, OH, 0.05):
            break
        fill *= 0.95
    else:
        return None

    amps = {"pitch": rs.uniform(0.02, 0.12), "yaw": rs.uniform(0.02, 0.08), "roll": rs.uniform(0.01, 0.06),
            "D": rs.uniform(0.03, 0.12), "tx": rs.uniform(0.02, 0.08), "ty": rs.uniform(0.02, 0.08)}
    freq = {k: rs.uniform(0.3, 1.2) for k in amps}
    phase = {k: rs.uniform(0, 2 * math.pi) for k in amps}
    Hs = []
    for t in range(N):
        c = dict(cam0)
        for k, a in amps.items():
            wv = math.sin(2 * math.pi * freq[k] * t / N + phase[k])
            if k in ("pitch", "yaw", "roll"):
                c[k] = cam0[k] + a * wv
            elif k == "D":
                c["D"] = cam0["D"] * (1 + a * wv)
            else:
                c[k] = cam0[k] + a * wv * cam0["D"]
        Hs.append(camera_matrix(OW, OH, **c))
    exts = [back_extent(H, OW, OH) for H in Hs]
    if any(e is None or e > 40000 for e in exts):
        return None
    tex, Mbg = make_bg(rs, bgname, max(exts))
    look = sample_look(rs, OW, OH)
    cloth_aa = anti_alias(cloth, cam0["f"] / cam0["D"])

    name = "clip_%04d" % idx
    path = os.path.join(out, "videos", name + ".mp4")
    writer = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*"mp4v"), args.fps, (OW, OH))
    if not writer.isOpened():
        print("  ! could not open the video writer (OpenCV without mp4 support?)", file=sys.stderr)
        return None
    frames, prev = [], None
    for t, H in enumerate(Hs):
        Hci = H @ P
        img, _ = compose(tex, H @ Mbg, cloth_aa, Hci, OW, OH, look)
        corners = project(Hci, C)
        speed = 0.0 if prev is None else float(np.abs(corners - prev).max())
        prev = corners
        img_u8, _ = degrade(rs, img, blur_sigma=min(2.5, 0.12 * speed))
        writer.write(img_u8)
        frames.append({"frame": t, "corners_px": [[r2(x), r2(y)] for x, y in corners],
                       "all_corners_visible": corners_inside(corners, OW, OH, 0.0),
                       "motion_px_per_frame": r2(speed)})
    writer.release()
    label = {"video": name + ".mp4", "width": OW, "height": OH, "fps": args.fps, "frames": N,
             "corner_order": "c1=(0,0) c2=(length,0) c3=(length,width) c4=(0,width)",
             "real_length_in": L, "real_width_in": W, "fabric": fabric, "colour": cname,
             "background": bgname, "per_frame": frames}
    with open(os.path.join(out, "videos", name + ".json"), "w", encoding="utf-8") as fh:
        json.dump(label, fh, indent=1)
    return label


# --------------------------------------------------------------------------- customers
def make_customers(rs, n):
    """Body measurements in inches, rounded to 1/4 inch like a tailor's tape.
    Means and links between sizes are typical adult values (see README).
    They are NOT survey data. Replace with real measurements when you collect them."""
    rows = []
    for i in range(n):
        g = "M" if rs.random() < 0.5 else "F"
        if g == "M":
            h = clip(rs.normal(67.0, 2.8), 60, 76)
            chest = clip(rs.normal(39.5, 3.3), 32, 54)
            waist = clip(chest * 0.90 + rs.normal(0, 2.0), 26, 52)
            hip = clip(chest + rs.normal(1.5, 1.5), 32, 58)
            shoulder = clip(0.31 * chest + 5.2 + rs.normal(0, 0.6), 14, 22)
            neck = clip(0.25 * chest + 5.3 + rs.normal(0, 0.5), 12.5, 20)
            sleeve = clip(h * 0.36 + rs.normal(0, 0.6), 20, 28)
            length = clip(h * 0.60 + rs.normal(0, 1.2), 34, 48)
            sl = clip(h * 0.60 + rs.normal(0, 1.0), 34, 46)
            bw = clip(rs.normal(9.0, 0.7), 7, 12)
            template = "kurta" if rs.random() < 0.7 else "shalwar"
        else:
            h = clip(rs.normal(62.0, 2.6), 55, 70)
            chest = clip(rs.normal(36.0, 3.2), 28, 52)
            waist = clip(chest * 0.83 + rs.normal(0, 2.0), 22, 48)
            hip = clip(chest + rs.normal(3.0, 1.8), 30, 58)
            shoulder = clip(0.25 * chest + 5.6 + rs.normal(0, 0.5), 12, 18)
            neck = clip(0.20 * chest + 6.3 + rs.normal(0, 0.5), 11, 17)
            sleeve = clip(h * 0.355 + rs.normal(0, 0.6), 17, 26)
            length = clip(h * 0.62 + rs.normal(0, 2.0), 32, 48)
            sl = clip(h * 0.60 + rs.normal(0, 1.0), 32, 44)
            bw = clip(rs.normal(7.5, 0.8), 5.5, 11)
            template = "qameez" if rs.random() < 0.7 else "shalwar"
        rows.append({"customer_id": "C%06d" % (i + 1), "gender": g, "height_in": q(h), "chest_in": q(chest),
                     "waist_in": q(waist), "hip_in": q(hip), "shoulder_in": q(shoulder), "sleeve_in": q(sleeve),
                     "garment_length_in": q(length), "neck_in": q(neck), "shalwar_length_in": q(sl),
                     "bottom_width_in": q(bw), "template": template})
    return rows


def make_raw(rs, rows):
    """Dirty copy for the cleaning lab (Lecture 2): missing, disguised missing, cm typed as inch,
    decimal slips, noise, mixed labels, duplicate rows. The answer key lists every change."""
    raw, key = [], []
    for r in rows:
        rr = dict(r)
        for col in MEAS_COLS:
            u, v = rs.random(), r[col]
            if u < 0.04:
                rr[col], issue = "", "missing"
            elif u < 0.05:
                rr[col], issue = pick(rs, [0, 99, 999]), "disguised_missing"
            elif u < 0.065:
                rr[col], issue = round(v * 2.54, 1), "entered_in_cm"
            elif u < 0.075:
                rr[col], issue = round(v * 10, 1), "decimal_point_slip"
            elif u < 0.085:
                rr[col], issue = round(v + rs.normal(0, 1.5), 2), "noise"
            else:
                continue
            key.append({"customer_id": r["customer_id"], "column": col, "clean_value": v,
                        "raw_value": rr[col], "issue": issue})
        if rs.random() < 0.15:
            new = pick(rs, ["Male", "male", "m"] if r["gender"] == "M" else ["Female", "female", "f"])
            key.append({"customer_id": r["customer_id"], "column": "gender", "clean_value": r["gender"],
                        "raw_value": new, "issue": "inconsistent_label"})
            rr["gender"] = new
        raw.append(rr)
        if rs.random() < 0.005:
            raw.append(dict(rr))
            key.append({"customer_id": r["customer_id"], "column": "*", "clean_value": "",
                        "raw_value": "", "issue": "duplicate_row"})
    return raw, key


def write_csv(path, rows, fields):
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)


# --------------------------------------------------------------------------- jobs (pattern pieces)
SAFE = {"min": min, "max": max, "abs": abs, "round": round, "sqrt": math.sqrt}


def ev(expr, env):
    return float(eval(str(expr), {"__builtins__": {}}, {**SAFE, **env}))


def load_templates(path):
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    return {t["key"]: t for t in data["templates"]}, data["defaults"]


def build_pieces(tpl, meas, allow):
    env = dict(meas)
    env.update(allow)
    pieces = []
    for p in tpl["pieces"]:
        local = dict(env)
        for k, expr in p["vars"].items():
            local[k] = ev(expr, local)
        poly = [[round(ev(x, local), 3), round(ev(y, local), 3)] for x, y in p["polygon"]]
        xs, ys = [v[0] for v in poly], [v[1] for v in poly]
        for c in range(int(p["qty"])):
            pieces.append({"piece": p["key"], "name": p["name"], "copy": c + 1, "polygon_in": poly,
                           "width_in": r2(max(xs) - min(xs)), "height_in": r2(max(ys) - min(ys)),
                           "area_in2": r2(poly_area(poly)), "rotations_deg": p["rotations_deg"],
                           "mirror": bool(p.get("mirror", False))})
    return pieces


def make_jobs(rs, customers, templates, defaults, path):
    stats = {"normal": 0, "tight": 0, "too_small_by_area": 0}
    with open(path, "w", encoding="utf-8") as fh:
        for i, c in enumerate(customers):
            tpl = templates[c["template"]]
            meas = {m: c[COL_OF[m]] for m in tpl["measurements"]}
            allow = dict(defaults)
            if rs.random() < 0.2:
                allow["seam"] = pick(rs, [0.375, 0.5, 0.625])
                allow["hem"] = pick(rs, [1.0, 1.5, 2.0])
            pieces = build_pieces(tpl, meas, allow)
            total = sum(p["area_in2"] for p in pieces)
            fabric = pick(rs, [f for f, v in FABRICS.items() if c["template"] in v[2]])
            width = float(pick(rs, FABRICS[fabric][1]))
            r = rs.random()
            if r < 0.10:
                length = math.floor(total / width * rs.uniform(0.80, 0.97) / 2) * 2
            elif r < 0.25:
                length = math.ceil(total / (width * rs.uniform(0.86, 0.95)) / 2) * 2
            else:
                length = math.ceil(total / (width * rs.uniform(0.62, 0.84)) / 2) * 2
            length = max(float(length), 12.0)
            area = length * width
            if area < total:
                case = "too_small_by_area"
            elif total / area > 0.85:
                case = "tight"
            else:
                case = "normal"
            stats[case] += 1
            fits_alone = all((p["width_in"] <= length and p["height_in"] <= width) or
                             (p["height_in"] <= length and p["width_in"] <= width) for p in pieces)
            job = {"job_id": "J%06d" % (i + 1), "customer_id": c["customer_id"], "template": c["template"],
                   "measurements_in": meas, "allowances_in": allow,
                   "cloth": {"length_in": length, "width_in": width, "area_in2": r2(area),
                             "fabric": fabric, "colour": pick(rs, FABRIC_COLOURS)[0]},
                   "pieces": pieces, "pieces_count": len(pieces), "pieces_area_in2": r2(total),
                   "best_possible_utilization_pct": r2(min(100.0, 100.0 * total / area)),
                   "every_piece_fits_alone": fits_alone, "case": case,
                   "note": "too_small_by_area means NO layout can exist. tight/normal: the nesting step decides."}
            fh.write(json.dumps(job) + "\n")
    return stats


# --------------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description="Smart Cloth Pattern Cutter dataset generator")
    ap.add_argument("--out", default="scpc_dataset")
    ap.add_argument("--images", type=int, default=200)
    ap.add_argument("--videos", type=int, default=4)
    ap.add_argument("--customers", type=int, default=2000)
    ap.add_argument("--seed", type=int, default=2026)
    ap.add_argument("--templates", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "templates.json"))
    ap.add_argument("--occlusion", type=float, default=0.15, help="share of photos with a tape or hand on the cloth")
    ap.add_argument("--width", type=int, default=1280)
    ap.add_argument("--height", type=int, default=960)
    ap.add_argument("--fps", type=int, default=15)
    ap.add_argument("--seconds", type=int, default=4)
    args = ap.parse_args()

    for d in ["images", "masks", "labels", "coco", "videos", "tables", "jobs"]:
        os.makedirs(os.path.join(args.out, d), exist_ok=True)
    t0 = time.time()

    # ---- photos
    split_rs = np.random.default_rng([args.seed, 999])
    coco = {s: {"images": [], "annotations": []} for s in ("train", "val", "test")}
    index_rows = []
    made = 0
    for idx in range(args.images):
        lab = render_photo(np.random.default_rng([args.seed, 1, idx]), idx + 1, args.out, args)
        if lab is None:
            continue
        made += 1
        u = split_rs.random()
        split = "train" if u < 0.70 else ("val" if u < 0.85 else "test")
        cs = lab["corners_px"]
        xs, ys = [p[0] for p in cs], [p[1] for p in cs]
        x0, y0 = max(0.0, min(xs)), max(0.0, min(ys))
        x1, y1 = min(lab["width"], max(xs)), min(lab["height"], max(ys))
        kp = []
        for (x, y), v in zip(cs, lab["corner_visibility"]):
            kp += [x, y, v]
        coco[split]["images"].append({"id": idx + 1, "file_name": lab["image"], "width": lab["width"], "height": lab["height"]})
        coco[split]["annotations"].append({
            "id": idx + 1, "image_id": idx + 1, "category_id": 1, "iscrowd": 0,
            "segmentation": [[v for p in cs for v in p]], "area": r2(poly_area(cs)),
            "bbox": [r2(x0), r2(y0), r2(x1 - x0), r2(y1 - y0)],
            "keypoints": kp, "num_keypoints": sum(1 for v in lab["corner_visibility"] if v == 2)})
        index_rows.append({"image": lab["image"], "split": split, "real_length_in": lab["real_length_in"],
                           "real_width_in": lab["real_width_in"], "typed_length_in": lab["typed_length_in"],
                           "typed_width_in": lab["typed_width_in"], "typed_case": lab["typed_case"],
                           "fabric": lab["fabric"], "colour": lab["colour"], "background": lab["background"],
                           "pitch_deg": lab["camera"]["pitch_deg"], "occluder": lab["occluder"] or "",
                           "cut_off": lab["cut_off"], "blur_sigma": lab["blur_sigma"],
                           "contrast_deltaE": lab["contrast_deltaE"], "difficulty": lab["difficulty"]})
        if made % 50 == 0:
            print("photos: %d / %d  (%.0f s)" % (made, args.images, time.time() - t0))
    cat = [{"id": 1, "name": "cloth", "keypoints": ["c1", "c2", "c3", "c4"], "skeleton": [[1, 2], [2, 3], [3, 4], [4, 1]]}]
    for s, d in coco.items():
        with open(os.path.join(args.out, "coco", "coco_%s.json" % s), "w", encoding="utf-8") as fh:
            json.dump({"info": {"description": "Smart Cloth Pattern Cutter - synthetic cloth photos", "version": "1.0"},
                       "categories": cat, **d}, fh)
    if index_rows:
        write_csv(os.path.join(args.out, "labels", "index.csv"), index_rows, list(index_rows[0].keys()))

    # ---- videos
    vids = 0
    for idx in range(args.videos):
        if render_video(np.random.default_rng([args.seed, 2, idx]), idx + 1, args.out, args) is not None:
            vids += 1
            print("video %d / %d" % (vids, args.videos))

    # ---- customers + jobs
    rs = np.random.default_rng([args.seed, 3])
    customers = make_customers(rs, args.customers)
    fields = ["customer_id", "gender"] + MEAS_COLS + ["template"]
    write_csv(os.path.join(args.out, "tables", "customers_clean.csv"), customers, fields)
    raw, key = make_raw(rs, customers)
    write_csv(os.path.join(args.out, "tables", "customers_raw.csv"), raw, fields)
    write_csv(os.path.join(args.out, "tables", "customers_answer_key.csv"), key,
              ["customer_id", "column", "clean_value", "raw_value", "issue"])
    job_stats = {}
    if os.path.exists(args.templates):
        templates, defaults = load_templates(args.templates)
        job_stats = make_jobs(rs, customers, templates, defaults, os.path.join(args.out, "jobs", "jobs.jsonl"))
    else:
        print("! templates.json not found, jobs skipped:", args.templates, file=sys.stderr)

    card = {"name": "Smart Cloth Pattern Cutter dataset", "version": "1.0", "seed": args.seed,
            "photos": made, "videos": vids, "frames": vids * args.fps * args.seconds,
            "customers": len(customers), "raw_rows": len(raw), "injected_issues": len(key),
            "jobs": job_stats, "splits": {s: len(d["images"]) for s, d in coco.items()},
            "units": "inch", "seconds_taken": round(time.time() - t0, 1)}
    with open(os.path.join(args.out, "dataset_card.json"), "w", encoding="utf-8") as fh:
        json.dump(card, fh, indent=2)
    print(json.dumps(card, indent=2))


if __name__ == "__main__":
    main()
