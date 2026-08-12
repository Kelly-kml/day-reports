#!/usr/bin/env python3
"""生成插件图标 PNG（渐变圆角底 + 白色提交链与日报文本行）。

用法：python3 icons/generate_icons.py
依赖：Pillow

16px 单独用简化版（两行、更粗更疏），否则细笔画在工具栏尺寸下会糊成一团。
"""

from pathlib import Path

from PIL import Image, ImageDraw

OUT_DIR = Path(__file__).parent

SS = 8            # 超采样倍数，用于抗锯齿
CANVAS = 128      # 逻辑画布尺寸

GRAD_FROM = (0x4F, 0x6E, 0xF7)   # #4f6ef7，与 popup header 渐变一致
GRAD_TO = (0x7C, 0x5C, 0xF0)     # #7c5cf0
WHITE = (255, 255, 255, 255)


def render(size, *, corner, chain_x, rows, line_w, node_r, text_w, text_x):
    """按逻辑坐标（128×128）绘制后缩放到 size。rows 为 (y, 文本行右端 x) 列表。"""
    w = CANVAS * SS
    scale = lambda v: int(v * SS)

    # 135° 线性渐变
    bg = Image.new("RGB", (w, w))
    px = bg.load()
    for y in range(w):
        for x in range(w):
            t = (x + y) / (2 * (w - 1))
            px[x, y] = tuple(
                round(a + (b - a) * t) for a, b in zip(GRAD_FROM, GRAD_TO)
            )

    corner_mask = Image.new("L", (w, w), 0)
    ImageDraw.Draw(corner_mask).rounded_rectangle(
        [0, 0, w - 1, w - 1], radius=scale(corner), fill=255
    )

    icon = Image.new("RGBA", (w, w), (0, 0, 0, 0))
    icon.paste(bg, (0, 0), corner_mask)
    draw = ImageDraw.Draw(icon)

    ys = [y for y, _ in rows]

    # 提交链：竖线 + 节点
    draw.line(
        [(scale(chain_x), scale(ys[0])), (scale(chain_x), scale(ys[-1]))],
        fill=WHITE,
        width=scale(line_w),
    )
    for y in ys:
        r = scale(node_r)
        draw.ellipse(
            [scale(chain_x) - r, scale(y) - r, scale(chain_x) + r, scale(y) + r],
            fill=WHITE,
        )

    # 日报文本行（两端补圆做圆头效果）
    for y, x_end in rows:
        draw.line(
            [(scale(text_x), scale(y)), (scale(x_end), scale(y))],
            fill=WHITE,
            width=scale(text_w),
        )
        r = scale(text_w) // 2
        for x in (text_x, x_end):
            draw.ellipse(
                [scale(x) - r, scale(y) - r, scale(x) + r, scale(y) + r], fill=WHITE
            )

    return icon.resize((size, size), Image.LANCZOS)


def main():
    detailed = dict(
        corner=28,
        chain_x=35,
        rows=[(35, 101), (64, 88), (93, 101)],
        line_w=8,
        node_r=11,
        text_w=11,
        text_x=60,
    )
    # 16px 简化版：两行、更粗的笔画、更大的间距
    compact = dict(
        corner=26,
        chain_x=36,
        rows=[(44, 104), (84, 92)],
        line_w=9,
        node_r=13,
        text_w=15,
        text_x=64,
    )

    for size, params in ((128, detailed), (48, detailed), (16, compact)):
        path = OUT_DIR / f"icon{size}.png"
        render(size, **params).save(path)
        print(f"wrote {path.relative_to(OUT_DIR.parent)}")


if __name__ == "__main__":
    main()
