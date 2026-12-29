#!/usr/bin/env python3
"""Generate crisp retro-pixel PNG assets for VoxelHaven using pure Python stdlib."""
import os
import struct
import zlib

BASE = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "mods", "common", "src", "main", "resources", "assets", "voxelhaven",
)


def write_png(path: str, width: int, height: int, pixels: list[tuple[int, int, int, int]]) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    raw = bytearray()
    for y in range(height):
        raw.append(0)  # filter type None
        row = pixels[y * width:(y + 1) * width]
        for r, g, b, a in row:
            raw.extend((r, g, b, a))

    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def render_grid(grid: list[str], palette: dict[str, tuple[int, int, int, int]]) -> tuple[int, int, list[tuple[int, int, int, int]]]:
    h = len(grid)
    w = len(grid[0])
    out = []
    for row in grid:
        assert len(row) == w, f"Row length mismatch: {len(row)} != {w}"
        for ch in row:
            out.append(palette[ch])
    return w, h, out


def make_waystone_side():
    pal = {
        ".": (70, 74, 82, 255),
        "#": (52, 55, 62, 255),
        "L": (98, 103, 114, 255),
        "D": (34, 36, 42, 255),
        "C": (62, 212, 218, 255),
        "G": (165, 248, 252, 255),
        "A": (232, 185, 76, 255),
        "B": (146, 106, 38, 255),
    }
    grid = [
        "DDDDDDDDDDDDDDDD",
        "DLLLLLLLLLLLLLLD",
        "DL#AABBBBBAA##LD",
        "DL#B.......B##LD",
        "DL#..#CCC#..##LD",
        "DL#.#CGGGC#.##LD",
        "DL#.#C.G.C#.##LD",
        "DL#..#CGC#..##LD",
        "DL#...#C#...##LD",
        "DL#..#CCC#..##LD",
        "DL#..C.G.C..##LD",
        "DL#..#CCC#..##LD",
        "DL#B..#C#..B##LD",
        "DL#AABBBBBAA##LD",
        "DL############LD",
        "DDDDDDDDDDDDDDDD",
    ]
    return render_grid(grid, pal)


def make_waystone_top():
    pal = {
        ".": (72, 76, 84, 255),
        "#": (50, 53, 60, 255),
        "L": (106, 112, 124, 255),
        "D": (34, 36, 42, 255),
        "C": (62, 212, 218, 255),
        "G": (182, 252, 255, 255),
        "A": (232, 185, 76, 255),
    }
    grid = [
        "DDDDDDDDDDDDDDDD",
        "DLLLLLLLLLLLLLLD",
        "DL#AAAAAAAAAA#LD",
        "DL#A........A#LD",
        "DL#A..#CC#..A#LD",
        "DL#A.#CGGC#.A#LD",
        "DL#A.CG..GC.A#LD",
        "DL#A.CG..GC.A#LD",
        "DL#A.#CGGC#.A#LD",
        "DL#A..#CC#..A#LD",
        "DL#A........A#LD",
        "DL#AAAAAAAAAA#LD",
        "DL#..........#LD",
        "DL############LD",
        "DLLLLLLLLLLLLLLD",
        "DDDDDDDDDDDDDDDD",
    ]
    return render_grid(grid, pal)


def make_star_crystal_ore():
    pal = {
        ".": (104, 108, 116, 255),
        "#": (76, 80, 88, 255),
        "L": (132, 136, 145, 255),
        "D": (56, 58, 66, 255),
        "S": (250, 212, 78, 255),
        "G": (255, 245, 168, 255),
        "C": (78, 224, 228, 255),
        "B": (42, 142, 166, 255),
    }
    grid = [
        "##..LL..##..DD..",
        ".L..##..DD..LL#.",
        "..##..BCCC..##..",
        "DD..#CBGGBC#..LL",
        "..LL.#BCSB#.DD..",
        "##..D..##..##..L",
        ".D..SS#..LL..#..",
        "..#SGGS#...#CC#.",
        "LL.#SS#.DD.#CB#.",
        "..##..##..L..#..",
        ".#..BCCC..##..DD",
        "D..#CGSC#...LL..",
        "..L.#BSSB#.D..#.",
        "##..DD..##..#L..",
        ".LL..##..DD..##.",
        "D..##..LL..##..D",
    ]
    return render_grid(grid, pal)


def make_return_compass():
    pal = {
        " ": (0, 0, 0, 0),
        "D": (42, 34, 26, 255),
        "A": (232, 185, 76, 255),
        "B": (162, 116, 38, 255),
        "S": (36, 44, 62, 255),
        "C": (62, 216, 224, 255),
        "G": (196, 252, 255, 255),
        "R": (224, 92, 78, 255),
        "W": (244, 246, 250, 255),
    }
    grid = [
        "      AAAA      ",
        "    AABBBAAA    ",
        "   ADSSSSSSDA   ",
        "  ADSSGGGGSSDA  ",
        "  ADSSGWWGSSDA  ",
        " ABSSGCRRCGSSBA ",
        " ABSSGCCCGSSSBA ",
        " ABSSGGWWGSSSBA ",
        " ABSSSGCCCSSSBA ",
        "  ADSSSGCCSSDA  ",
        "  ADSSSCCCSSDA  ",
        "   ADSSSSSSDA   ",
        "    AABBBBAA    ",
        "      AAAA      ",
        "                ",
        "                ",
    ]
    return render_grid(grid, pal)


def make_star_shard():
    pal = {
        " ": (0, 0, 0, 0),
        "D": (44, 58, 72, 255),
        "B": (56, 152, 198, 255),
        "C": (92, 228, 238, 255),
        "G": (255, 230, 102, 255),
        "W": (255, 252, 224, 255),
    }
    grid = [
        "       DD       ",
        "      DCWD      ",
        "     DCGGWD     ",
        "    DBCGGWCD    ",
        "   DBCWGGBCD    ",
        "   DBCGWGBCD    ",
        "  DBCGGWGBBCD   ",
        "  DBCCGGGGBCD   ",
        "   DBCCGGCBCD   ",
        "    DBCCCBCD    ",
        "     DBCCBD     ",
        "      DBBD      ",
        "       DD       ",
        "                ",
        "                ",
        "                ",
    ]
    return render_grid(grid, pal)


def make_starlight_pickaxe():
    pal = {
        " ": (0, 0, 0, 0),
        "D": (40, 28, 18, 255),
        "W": (140, 96, 52, 255),
        "L": (182, 134, 78, 255),
        "B": (44, 132, 178, 255),
        "C": (82, 226, 236, 255),
        "G": (255, 226, 98, 255),
        "H": (255, 252, 210, 255),
    }
    grid = [
        "      BBCCCC    ",
        "    BBCCGGHHC   ",
        "   BCCGHGGCCCBD ",
        "  BBCCGCB   BBD ",
        "   BB    GG BCD ",
        "        DLW BCC ",
        "       DLW  BCD ",
        "      DLW   BD  ",
        "     DLW     D  ",
        "    DLW         ",
        "   DLW          ",
        "  DLW           ",
        " DLW            ",
        " GD             ",
        " DD             ",
        "                ",
    ]
    return render_grid(grid, pal)


def make_icon_64():
    w, h = 64, 64
    pixels: list[tuple[int, int, int, int]] = []
    for y in range(h):
        for x in range(w):
            # Rounded pixel border
            edge = x < 3 or x >= w - 3 or y < 3 or y >= h - 3
            inner_edge = x < 6 or x >= w - 6 or y < 6 or y >= h - 6
            if edge:
                pixels.append((34, 24, 16, 255))
            elif inner_edge:
                if y < 6 or x < 6:
                    pixels.append((196, 148, 86, 255))
                else:
                    pixels.append((102, 68, 34, 255))
            else:
                # Deep twilight sky gradient with voxel diamond emblem
                t = y / h
                r = int(28 + 38 * t)
                g = int(42 + 24 * t)
                b = int(78 - 18 * t)
                # Center floating cube/diamond rune
                dx = abs(x - 31.5)
                dy = abs(y - 31.5)
                dist = dx + dy
                if dist < 11:
                    if dx + dy < 4.5:
                        pixels.append((255, 248, 196, 255))
                    elif y < 32:
                        pixels.append((96, 236, 242, 255))
                    else:
                        pixels.append((54, 168, 206, 255))
                elif 14 <= dist <= 17:
                    pixels.append((238, 192, 78, 255))
                elif (x * 17 + y * 31) % 97 == 0 and y < 28:
                    pixels.append((245, 242, 210, 255))
                elif y >= 46:
                    # Grassy voxel ridge silhouette
                    ridge = 48 + ((x // 4) % 3) * 2
                    if y < ridge:
                        pixels.append((86, 174, 76, 255))
                    elif y < ridge + 3:
                        pixels.append((62, 134, 58, 255))
                    else:
                        pixels.append((112, 78, 48, 255))
                else:
                    pixels.append((r, g, b, 255))
    return w, h, pixels


def main():
    assets = {
        "textures/block/waystone_side.png": make_waystone_side(),
        "textures/block/waystone_top.png": make_waystone_top(),
        "textures/block/star_crystal_ore.png": make_star_crystal_ore(),
        "textures/item/return_compass.png": make_return_compass(),
        "textures/item/star_shard.png": make_star_shard(),
        "textures/item/starlight_pickaxe.png": make_starlight_pickaxe(),
        "icon.png": make_icon_64(),
    }
    for rel, (w, h, px) in assets.items():
        path = os.path.join(BASE, rel)
        write_png(path, w, h, px)
        print(f"Generated {rel} ({w}x{h})")


if __name__ == "__main__":
    main()
