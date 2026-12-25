#!/usr/bin/env python3
"""生成扩展图标（纯标准库，无第三方依赖）。

图标：Teams 紫圆角方块 + 三行白色字幕条 + 红色录制点。
用法：python3 scripts/make_icons.py
"""

from __future__ import annotations

import os
import struct
import zlib

BG = (98, 100, 167)  # Teams 紫 #6264a7
WHITE = (255, 255, 255)
RED = (239, 68, 68)

SIZES = [16, 32, 48, 128]


def write_png(path: str, width: int, height: int, pixels: list[list[tuple[int, int, int, int]]]) -> None:
    raw = b"".join(
        b"\x00" + b"".join(bytes(px) for px in row) for row in pixels
    )

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )
    with open(path, "wb") as fh:
        fh.write(png)


def in_rounded_rect(x: float, y: float, x0: float, y0: float, x1: float, y1: float, r: float) -> bool:
    if x < x0 or x > x1 or y < y0 or y > y1:
        return False
    cx = min(max(x, x0 + r), x1 - r)
    cy = min(max(y, y0 + r), y1 - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def in_circle(x: float, y: float, cx: float, cy: float, r: float) -> bool:
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def render(size: int) -> list[list[tuple[int, int, int, int]]]:
    """2x 超采样抗锯齿。"""

    def sample(px: float, py: float) -> tuple[int, int, int, int] | None:
        # 背景圆角方块
        if not in_rounded_rect(px, py, 0.04 * size, 0.04 * size, 0.96 * size, 0.96 * size, 0.22 * size):
            return None
        # 白色字幕条（三条，第三条稍短）
        bar_r = 0.045 * size
        bars = [
            (0.20, 0.28, 0.80, 0.37),
            (0.20, 0.45, 0.80, 0.54),
            (0.20, 0.62, 0.60, 0.71),
        ]
        for x0, y0, x1, y1 in bars:
            if in_rounded_rect(px, py, x0 * size, y0 * size, x1 * size, y1 * size, bar_r):
                return (*WHITE, 255)
        # 红色录制点
        if in_circle(px, py, 0.72 * size, 0.665 * size, 0.085 * size):
            return (*RED, 255)
        return (*BG, 255)

    pixels: list[list[tuple[int, int, int, int]]] = []
    for y in range(size):
        row = []
        for x in range(size):
            r = g = b = a = 0
            for dy in (0.25, 0.75):
                for dx in (0.25, 0.75):
                    color = sample(x + dx, y + dy)
                    if color is not None:
                        r += color[0]
                        g += color[1]
                        b += color[2]
                        a += color[3]
            a //= 4
            if a == 0:
                row.append((0, 0, 0, 0))
            else:
                row.append((r // 4, g // 4, b // 4, a))
        pixels.append(row)
    return pixels


def main() -> None:
    out_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "icons")
    os.makedirs(out_dir, exist_ok=True)
    for size in SIZES:
        path = os.path.join(out_dir, f"icon{size}.png")
        write_png(path, size, size, render(size))
        print("wrote", os.path.normpath(path))


if __name__ == "__main__":
    main()
