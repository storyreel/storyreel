"""Draws Storyreel's icon as a Windows .ico file: the mark from the board's top bar (three frames side by side, in
copper lines) on the board's dark grey.

    python make_icon.py storyreel.ico [<preview.png>]

Only needed when the icon changes: storyreel.ico lies in this folder, and Storyreel.exe gets it from there. Needs
Pillow (ComfyUI's Python has it).

The mark is the one in board.html: on a 24 grid, a frame from 2.5,5.5 that is 19 wide and 13 high with corners of 1.5,
two upright lines at 9 and 15, all 1.6 thick. Here it sits on a 32 grid, 22 wide, in the middle of a dark square with
round corners. Each size is drawn eight times as large and then made smaller, so the edges come out smooth; in the
smallest sizes the lines stay at least one dot thick.
"""
import sys

from PIL import Image, ImageDraw

SIZES = (16, 20, 24, 32, 40, 48, 64, 128, 256)
DARK, COPPER = (0x1a, 0x1b, 0x1e, 255), (0xb5, 0x8d, 0x78, 255)
S = 22 / 19                                  # the mark's 24 grid onto the icon's 32 grid
X, Y, W, H = 5.0, 16 - 13 * S / 2, 22.0, 13 * S
RX, LINE = 1.5 * S, 1.6 * S
UPRIGHT = (X + (9 - 2.5) * S, X + (15 - 2.5) * S)


def draw(size, back=True):
    big = size * 8
    k = big / 32
    line = max(LINE * k, 8.0)                # 8 big dots are one dot of the finished size
    im = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if back:
        d.rounded_rectangle((0, 0, big - 1, big - 1), radius=3 * k, fill=DARK)
    # the frame: a line of that thickness with the frame's edge running through its middle
    d.rounded_rectangle((X * k - line / 2, Y * k - line / 2, (X + W) * k + line / 2, (Y + H) * k + line / 2),
                        radius=RX * k + line / 2, outline=COPPER, width=round(line))
    for x in UPRIGHT:
        d.rectangle((x * k - line / 2, Y * k, x * k + line / 2, (Y + H) * k), fill=COPPER)
    return im.resize((size, size), Image.LANCZOS)


def main():
    out = sys.argv[1]
    pics = [draw(s) for s in SIZES]
    pics[-1].save(out, format="ICO", sizes=[(s, s) for s in SIZES], append_images=pics[:-1])
    if len(sys.argv) > 2:                    # a sheet to look at: large, then small ones at three times their size, on dark and on light
        sheet = Image.new("RGBA", (256 + 30 + 4 * 150, 256 + 20 + 170), (0x2c, 0x2e, 0x33, 255))
        ImageDraw.Draw(sheet).rectangle((0, 276, sheet.width, sheet.height), fill=(0xf3, 0xf1, 0xec, 255))
        sheet.alpha_composite(pics[-1], (0, 0))
        for row, top in enumerate((20, 296)):
            for i, s in enumerate((16, 24, 32, 48)):
                p = draw(s).resize((s * 3, s * 3), Image.NEAREST)
                sheet.alpha_composite(p, (286 + i * 150, top))
        for i, s in enumerate((16, 24, 32, 48)):     # and at their real size, as Explorer shows them
            sheet.alpha_composite(draw(s), (20 + i * 60, 300))
        sheet.save(sys.argv[2])
    print("%s: sizes %s" % (out, ", ".join(str(s) for s in SIZES)))


if __name__ == "__main__":
    main()
