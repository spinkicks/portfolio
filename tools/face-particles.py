"""
Generate a clean 90,000-particle 2D portrait point cloud (FPC1) from a photo.

Uses BiRefNet-lite for clean hair/portrait matting and stratified jittered
sampling directly in 2D image space for exact 1:1 facial likeness with zero
Poisson clumping or 2.5D depth distortion.
"""

import argparse
import os
import struct

import numpy as np
import onnxruntime as ort
from huggingface_hub import hf_hub_download
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter

Image.MAX_IMAGE_PIXELS = None

IMAGENET_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
IMAGENET_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)
MATTE_REPO = "onnx-community/BiRefNet_lite"


def infer_matte(img: Image.Image) -> np.ndarray:
    path = hf_hub_download(MATTE_REPO, "onnx/model.onnx")
    so = ort.SessionOptions()
    so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    sess = ort.InferenceSession(path, so, providers=["CPUExecutionProvider"])
    inp = sess.get_inputs()[0]
    w, h = img.size

    resized = img.resize((1024, 1024), Image.Resampling.BILINEAR)
    x = np.asarray(resized, dtype=np.float32) / 255.0
    x = (x - IMAGENET_MEAN) / IMAGENET_STD
    x = x.transpose(2, 0, 1)[None]

    out = sess.run(None, {inp.name: x})[-1]
    matte = np.squeeze(out).astype(np.float32)
    if matte.min() < -0.05 or matte.max() > 1.05:
        matte = 1.0 / (1.0 + np.exp(-np.clip(matte, -30.0, 30.0)))
    matte = np.clip(matte, 0.0, 1.0)

    matte_img = Image.fromarray((matte * 65535.0).astype(np.uint16)).resize(
        (w, h), Image.Resampling.BICUBIC
    )
    return np.asarray(matte_img, dtype=np.float32) / 65535.0


def bilinear_sample(grid: np.ndarray, ys: np.ndarray, xs: np.ndarray) -> np.ndarray:
    h, w = grid.shape
    x0 = np.clip(np.floor(xs).astype(np.int32), 0, w - 1)
    y0 = np.clip(np.floor(ys).astype(np.int32), 0, h - 1)
    x1 = np.clip(x0 + 1, 0, w - 1)
    y1 = np.clip(y0 + 1, 0, h - 1)
    fx = xs - x0
    fy = ys - y0
    return (
        grid[y0, x0] * (1.0 - fx) * (1.0 - fy)
        + grid[y0, x1] * fx * (1.0 - fy)
        + grid[y1, x0] * (1.0 - fx) * fy
        + grid[y1, x1] * fx * fy
    )


def build_2d_point_cloud(
    img: Image.Image,
    matte: np.ndarray,
    count: int,
    seed: int = 42,
):
    rgb = np.asarray(img, dtype=np.float32) / 255.0
    h, w, _ = rgb.shape

    alpha = np.clip((matte - 0.05) / 0.90, 0.0, 1.0)
    y_norm = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    x_norm = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]

    # Soft bottom & outer-corner feather so the shoulders fade organically
    bottom_fade = np.clip((0.975 - y_norm) / 0.14, 0.0, 1.0)
    bottom_fade = bottom_fade * bottom_fade * (3.0 - 2.0 * bottom_fade)
    side_fade = np.clip(1.0 - np.maximum(0.0, np.abs(x_norm - 0.5) - 0.45) / 0.05, 0.0, 1.0)
    bust_alpha = alpha * bottom_fade * side_fade

    fg_mask = alpha > 0.5

    # Silhouette edge distance (used for subtle hair/shoulder rim highlight & edge looseness)
    dist_inside = distance_transform_edt(alpha > 0.25).astype(np.float32)
    edge_band = np.exp(-dist_inside / max(min(h, w) * 0.025, 1.0))

    # Faithful B&W portrait luminance (slight warm skin weighting keeps eyes/brows crisp)
    luma = 0.35 * rgb[:, :, 0] + 0.55 * rgb[:, :, 1] + 0.10 * rgb[:, :, 2]
    luma_fg = luma[fg_mask]
    p_lo = float(np.percentile(luma_fg, 1.0))
    p_hi = float(np.percentile(luma_fg, 99.0))
    luma_norm = np.clip((luma - p_lo) / max(p_hi - p_lo, 1e-5), 0.0, 1.0)

    # Crisp micro-contrast for eyes, eyelashes, lips, hair strands, collar
    local_blur = gaussian_filter(luma_norm, sigma=max(h, w) * 0.01)
    detail = luma_norm - local_blur

    face_mask = np.exp(-(((x_norm - 0.505) / 0.19) ** 2 + ((y_norm - 0.43) / 0.21) ** 2))
    face_mask = np.clip(face_mask * 1.35, 0.0, 1.0)

    # Photographic contrast on the face; gentle shadow lift + rim on dark hair & suit
    face_tone = np.power(luma_norm, 0.90) + 0.48 * detail
    face_shade = np.where(luma_norm < 0.26, 0.55 * (luma_norm * 0.68) + 0.45 * face_tone, face_tone)

    hair_strands = np.maximum(detail, 0.0) * 1.25
    outer_shade = 0.15 + 0.68 * np.power(luma_norm, 0.72) + hair_strands + 0.16 * edge_band

    shade = face_mask * face_shade + (1.0 - face_mask) * outer_shade
    shade = np.clip(shade, 0.02, 1.0)

    # Stratified jittered grid sampling directly across the portrait (zero holes / clumping)
    rng = np.random.default_rng(seed)
    ys_fg, xs_fg = np.where(bust_alpha > 0.06)
    y_min, y_max = int(ys_fg.min()), int(ys_fg.max())
    x_min, x_max = int(xs_fg.min()), int(xs_fg.max())
    box_w = x_max - x_min + 1
    box_h = y_max - y_min + 1
    fg_frac = float((bust_alpha[y_min : y_max + 1, x_min : x_max + 1] > 0.06).mean())

    est_cells = count / max(fg_frac * 0.93, 0.1)
    aspect_box = box_w / max(box_h, 1)
    grid_h = int(np.ceil(np.sqrt(est_cells / aspect_box)))
    grid_w = int(np.ceil(grid_h * aspect_box))

    gy, gx = np.meshgrid(
        np.linspace(y_min, y_max, grid_h, dtype=np.float32),
        np.linspace(x_min, x_max, grid_w, dtype=np.float32),
        indexing="ij",
    )
    step_y = box_h / max(grid_h, 1)
    step_x = box_w / max(grid_w, 1)

    py_g = np.clip(
        gy.ravel() + rng.uniform(-0.36 * step_y, 0.36 * step_y, size=gy.size).astype(np.float32),
        0.0,
        h - 1.001,
    )
    px_g = np.clip(
        gx.ravel() + rng.uniform(-0.36 * step_x, 0.36 * step_x, size=gx.size).astype(np.float32),
        0.0,
        w - 1.001,
    )

    palpha_g = bilinear_sample(bust_alpha, py_g, px_g)
    keep = rng.uniform(0.0, 1.0, size=palpha_g.size) < np.power(palpha_g, 0.88)
    px = px_g[keep]
    py = py_g[keep]

    if len(px) > count:
        pick = rng.choice(len(px), size=count, replace=False)
        px = px[pick]
        py = py[pick]
    elif len(px) < count:
        deficit = count - len(px)
        fw = (bust_alpha * (0.25 + 0.75 * face_mask)).ravel().astype(np.float64)
        fw /= fw.sum()
        eidx = rng.choice(h * w, size=deficit, replace=True, p=fw)
        ey = np.clip((eidx // w).astype(np.float32) + rng.uniform(-0.5, 0.5, deficit).astype(np.float32), 0.0, h - 1.001)
        ex = np.clip((eidx % w).astype(np.float32) + rng.uniform(-0.5, 0.5, deficit).astype(np.float32), 0.0, w - 1.001)
        px = np.concatenate([px, ex])
        py = np.concatenate([py, ey])

    pshade = bilinear_sample(shade, py, px)
    palpha = bilinear_sample(bust_alpha, py, px)
    pedge = bilinear_sample(edge_band, py, px)
    pface = bilinear_sample(face_mask, py, px)

    # Pure 2D centered coordinates in [-0.9, 0.9]
    cx = float(xs_fg.mean())
    cy = float(y_min * 0.5 + y_max * 0.5)
    span = float(max(box_h, box_w)) * 0.53

    x2 = np.clip((px - cx) / span, -0.999, 0.999)
    y2 = np.clip(-(py - cy) / span, -0.999, 0.999)
    z2 = np.zeros(count, dtype=np.float32)

    size_w = np.clip(0.36 + 0.34 * pshade + rng.uniform(-0.04, 0.04, size=count), 0.22, 0.95)
    outer = np.clip(1.0 - pface * 1.15, 0.0, 1.0)
    looseness = np.clip(0.02 + 0.45 * outer * pedge + 0.35 * (1.0 - palpha), 0.02, 0.85)

    # Deterministic shuffle so mobile prefix slices stay spatially uniform
    perm = rng.permutation(count)
    return (
        x2[perm],
        y2[perm],
        z2[perm],
        pshade[perm],
        size_w[perm],
        looseness[perm],
    )


def write_fpc1(path: str, x, y, z, shade, size_w, looseness):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    count = len(x)
    qx = np.clip(np.round((x + 1.0) * 0.5 * 65535.0), 0, 65535).astype("<u2")
    qy = np.clip(np.round((y + 1.0) * 0.5 * 65535.0), 0, 65535).astype("<u2")
    qz = np.clip(np.round((z + 0.5) * 65535.0), 0, 65535).astype("<u2")
    qs = np.clip(np.round(shade * 255.0), 0, 255).astype("u1")
    qsz = np.clip(np.round(size_w * 15.0), 0, 15).astype("u1")
    qlo = np.clip(np.round(looseness * 15.0), 0, 15).astype("u1")
    qmeta = (qlo << 4) | qsz

    dtype = np.dtype(
        [("x", "<u2"), ("y", "<u2"), ("z", "<u2"), ("s", "u1"), ("m", "u1")]
    )
    arr = np.empty(count, dtype=dtype)
    arr["x"] = qx
    arr["y"] = qy
    arr["z"] = qz
    arr["s"] = qs
    arr["m"] = qmeta

    header = struct.pack("<4sIfI", b"FPC1", count, 1.0, 0)
    with open(path, "wb") as f:
        f.write(header)
        f.write(arr.tobytes())
    print(f"Wrote {path} ({count:,} particles, {os.path.getsize(path):,} bytes)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--count", type=int, default=90000)
    args = ap.parse_args()

    img = Image.open(args.src).convert("RGB")
    matte = infer_matte(img)
    pts = build_2d_point_cloud(img, matte, args.count)
    write_fpc1(args.out, *pts)


if __name__ == "__main__":
    main()
