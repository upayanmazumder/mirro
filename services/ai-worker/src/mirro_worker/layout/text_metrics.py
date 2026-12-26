"""Size diagram nodes for their labels.

The board draws shape text with the shared text contract:

- Font: 16 px "Atkinson Hyperlegible Next Variable", line height 1.3.
- Rectangle text area: (w - 24) x (h - 24).
- Ellipse text area: (w * SQRT1_2 - 12) x (h * SQRT1_2 - 12).
- Text breaks at spaces. A word wider than a line breaks between characters.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

FONT_SIZE = 16.0
LINE_HEIGHT = FONT_SIZE * 1.3
RECT_PADDING = 24.0
ELLIPSE_INSET = 12.0
MAX_TEXT_WIDTH = 200.0
MIN_WIDTH = 152.0
MIN_HEIGHT = 56.0
SIZE_STEP = 8.0
# Browsers apply kerning and hinting. The margin keeps our estimate above them.
WIDTH_SAFETY = 1.08
# 1 em is wider than any glyph in a Latin font. CJK glyphs measure about 1 em.
FALLBACK_ADVANCE = 1000

# Advance widths in 1/1000 em for the printable ASCII characters U+0020 to U+007E.
# Generated once from the font file that the web app ships
# (@fontsource-variable/atkinson-hyperlegible-next, latin wght-normal, default
# weight 400) with fontTools: `TTFont(path)["hmtx"][cmap[code]][0]` for each code.
# The font has 1000 units per em.
ASCII_ADVANCES: tuple[int, ...] = (
    280, 286, 301, 651, 592, 919, 731, 160, 299, 299, 485, 606,
    210, 362, 210, 387, 648, 407, 548, 576, 614, 588, 598, 510,
    615, 595, 210, 210, 553, 628, 553, 480, 778, 626, 613, 645,
    669, 569, 552, 694, 694, 392, 512, 631, 541, 824, 693, 714,
    592, 724, 614, 592, 558, 690, 593, 856, 623, 575, 607, 317,
    387, 344, 552, 372, 243, 525, 566, 485, 564, 538, 314, 558,
    550, 252, 245, 492, 262, 845, 550, 548, 566, 574, 349, 471,
    326, 540, 461, 684, 481, 449, 460, 344, 237, 344, 555,
)  # fmt: skip


@dataclass(frozen=True, slots=True)
class NodeSize:
    w: float
    h: float


def char_width(char: str) -> float:
    code = ord(char)
    advance = ASCII_ADVANCES[code - 32] if 32 <= code <= 126 else FALLBACK_ADVANCE
    return advance / 1000 * FONT_SIZE * WIDTH_SAFETY


def text_width(text: str) -> float:
    return sum(char_width(char) for char in text)


def wrap_text(text: str, max_width: float) -> list[str]:
    """Break text like the board does. Explicit newlines start a new line."""
    lines: list[str] = []
    for paragraph in text.split("\n"):
        lines.extend(_wrap_paragraph(paragraph, max_width))
    return lines or [""]


def _wrap_paragraph(paragraph: str, max_width: float) -> list[str]:
    lines: list[str] = []
    current = ""
    for word in paragraph.split(" "):
        candidate = f"{current} {word}" if current else word
        if text_width(candidate) <= max_width:
            current = candidate
            continue
        if current:
            lines.append(current)
            current = ""
        if text_width(word) <= max_width:
            current = word
            continue
        for char in word:
            if current and text_width(current + char) > max_width:
                lines.append(current)
                current = ""
            current += char
    lines.append(current)
    return lines


def _round_up(value: float) -> float:
    return math.ceil(value / SIZE_STEP) * SIZE_STEP


def node_size(label: str, *, ellipse: bool) -> NodeSize:
    """Return a shape size whose text area holds the wrapped label."""
    lines = wrap_text(label, MAX_TEXT_WIDTH)
    widest = max(text_width(line) for line in lines)
    height = len(lines) * LINE_HEIGHT
    if ellipse:
        width_needed = (widest + ELLIPSE_INSET) / math.sqrt(0.5)
        height_needed = (height + ELLIPSE_INSET) / math.sqrt(0.5)
    else:
        width_needed = widest + RECT_PADDING
        height_needed = height + RECT_PADDING
    return NodeSize(
        w=_round_up(max(MIN_WIDTH, width_needed)),
        h=_round_up(max(MIN_HEIGHT, height_needed)),
    )
