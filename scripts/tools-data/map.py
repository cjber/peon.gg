#!/usr/bin/env python3
"""Draw the tools' continent maps from the shortest-path-forever walking map.

    python3 scripts/tools-data/map.py --addon DIR [--out DIR] [--preview DIR] [--scratch DIR] [--only 0,1,2991]

scripts/tools-data/map.lua extracts one map's walkable ground, heights, painted roads and zone squares from
the addon checkout (read only). This file turns those rasters into an antique parchment atlas: hillshade from
the stored heights, calm blue-grey water, dark relief on steep ground, stippled bare rock where the walking map
has no ground, thin warm roads and faint dashed zone borders. It writes site/tools/data/map-<map>.webp and
site/tools/data/maps.json. Pillow writes the WebP when it is installed (numpy is not needed); otherwise the
rasters go to ImageMagick from a PPM.
"""

import argparse
import array
import json
import math
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

LIMIT = 900 * 1024  # contract ceiling for one map image
QUALITIES = (82, 76, 70, 66, 62, 58, 54, 50, 46)
MAPS = (0, 1, 2991)
LAND = (1, 3)  # ground and steep ground

# Palette: warm parchment land, blue-grey water, warm ink lines, chosen to stay readable under coloured markers.
PARCHMENT = (207, 191, 158)
MOUNTAIN = (152, 134, 106)
ROCK = (164, 148, 125)
STIPPLE = 0.8  # ink of a rock stipple dot
SEA = (175, 189, 190)
LAKE = (192, 203, 201)
ROAD = (168, 118, 52)
BORDER = (122, 98, 66)
COAST = (80, 63, 41)
LIGHT_X, LIGHT_Y, LIGHT_Z = -0.5, 0.5, 0.7071  # a low sun from the north-west
FLAT = LIGHT_Z


def parse_args(argv=None):
    root = Path(__file__).resolve().parents[2]
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--addon", type=Path, required=True, help="shortest-path-forever checkout to read")
    parser.add_argument("--out", type=Path, default=root / "site" / "tools" / "data")
    parser.add_argument("--preview", type=Path, help="directory for a downscaled preview PNG of each map")
    parser.add_argument("--scratch", type=Path, help="directory for the extracted rasters, default the system temp")
    parser.add_argument("--only", default=",".join(str(m) for m in MAPS), help="comma separated map ids")
    return parser.parse_args(argv)


def scratch_dir(base):
    base.mkdir(parents=True, exist_ok=True)
    return Path(tempfile.mkdtemp(prefix="wow-maps-", dir=base))


def extract(lua, addon, dump, maps):
    for map_id in maps:
        share = dump / str(map_id)
        share.mkdir()
        subprocess.run(
            ["luajit", str(lua), str(map_id), str(share), str(addon)],
            cwd=addon,
            check=True,
            stdout=subprocess.DEVNULL,
        )
    return dump


def load_raster(share, meta):
    width, height = meta["width"], meta["height"]
    count = width * height
    cells = (share / "cells.bin").read_bytes()
    roads = (share / "roads.bin").read_bytes()
    heights = array.array("h")
    heights.frombytes((share / "heights.bin").read_bytes())
    zones = array.array("H")
    zones.frombytes((share / "zones.bin").read_bytes())
    if sys.byteorder != "little":
        heights.byteswap()
        zones.byteswap()
    for name, raster, expected in (
        ("cells", cells, count),
        ("roads", roads, count),
        ("heights", heights, count),
        ("zones", zones, meta["zoneRows"] * meta["zoneCols"]),
    ):
        if len(raster) != expected:
            raise SystemExit(f"{share}: {name} has {len(raster)} entries, expected {expected}")
    return cells, heights, roads, zones


def open_water(cells, width, height):
    """Mark every pixel open to the image edge through non-land: sea, not an enclosed mountain basin or lake."""
    sea = bytearray(width * height)
    stack = []

    def enter(at):
        if not sea[at] and cells[at] not in LAND:
            sea[at] = 1
            stack.append(at)

    for c in range(width):
        enter(c)
        enter((height - 1) * width + c)
    for r in range(height):
        enter(r * width)
        enter(r * width + width - 1)
    while stack:
        at = stack.pop()
        for other in neighbours(at, width, len(cells)):
            enter(other)
    return sea


def neighbours(at, width, count):
    c = at % width
    return tuple(
        other
        for other in (
            at - 1 if c else None,
            at + 1 if c + 1 < width else None,
            at - width if at >= width else None,
            at + width if at + width < count else None,
        )
        if other is not None
    )


def smooth_heights(heights, solid, width, height, radius=3):
    """A box blur over solid ground only (about 50 yards across), so the per-cell steps read as slopes."""
    horizontal = array.array("h", bytes(width * height * 2))
    for r in range(height):
        row = r * width
        total = found = 0
        for c in range(radius + 1):
            if solid[row + c]:
                total += heights[row + c]
                found += 1
        for c in range(width):
            horizontal[row + c] = total // found if found else heights[row + c]
            enter, leave = c + radius + 1, c - radius
            if enter < width and solid[row + enter]:
                total += heights[row + enter]
                found += 1
            if leave >= 0 and solid[row + leave]:
                total -= heights[row + leave]
                found -= 1
    out = array.array("h", bytes(width * height * 2))
    for c in range(width):
        total = found = 0
        for r in range(radius + 1):
            at = r * width + c
            if solid[at]:
                total += horizontal[at]
                found += 1
        for r in range(height):
            at = r * width + c
            out[at] = total // found if found else horizontal[at]
            enter, leave = (r + radius + 1) * width + c, (r - radius) * width + c
            if r + radius + 1 < height and solid[enter]:
                total += horizontal[enter]
                found += 1
            if r - radius >= 0 and solid[leave]:
                total -= horizontal[leave]
                found -= 1
    return out


def incline(heights, solid, at, width, count, res):
    """Eastward and northward rise in yards per yard, against solid ground only, never lake or sea bed."""
    value = heights[at]
    west = heights[at - 1] if at % width and solid[at - 1] else value
    east = heights[at + 1] if at % width + 1 < width and solid[at + 1] else value
    north = heights[at - width] if at >= width and solid[at - width] else value
    south = heights[at + width] if at + width < count and solid[at + width] else value
    return (east - west) / (2 * res), (north - south) / (2 * res)


def render(meta, rasters):
    """The composited RGB raster, in image order (row 0 north, column 0 west)."""
    cells, heights, roads, zones = rasters
    width, height, res = meta["width"], meta["height"], meta["res"]
    count = width * height
    sea = open_water(cells, width, height)
    solid = bytearray(1 if cells[at] in LAND else 0 for at in range(count))
    relief = smooth_heights(heights, solid, width, height)

    zone_rows, zone_cols = meta["zoneRows"], meta["zoneCols"]
    zone_last_i = meta["zoneI0"] + zone_rows - 1
    zone_last_j = meta["zoneJ0"] + zone_cols - 1
    column_zone = []
    for c in range(width):
        j = math.floor((meta["yMax"] - (c + 0.5) * res) / 64)
        column_zone.append(zone_last_j - j if zone_cols and meta["zoneJ0"] <= j <= zone_last_j else -1)

    rgb = bytearray(count * 3)
    at = 0
    north_zone = [-1] * width
    for r in range(height):
        row = r * width
        i = math.floor((meta["xMax"] - (r + 0.5) * res) / 64)
        zone_row = zone_last_i - i if zone_rows and meta["zoneI0"] <= i <= zone_last_i else -1
        zone_base = zone_row * zone_cols
        this_zone = north_zone  # the row above, for its part in a border
        north_zone = [-1] * width
        for c in range(width):
            index = row + c
            value = cells[index]
            zone = zones[zone_base + column_zone[c]] if zone_row >= 0 and column_zone[c] >= 0 else -1
            north_zone[c] = zone
            if value == 2 or (value == 0 and sea[index]):
                red, green, blue = LAKE if value == 2 and not sea[index] else SEA
            elif value == 0:
                # Blocked ground stores no height, so relief would be invented: stipple it as bare rock.
                red, green, blue = (
                    (ROCK[0] * STIPPLE, ROCK[1] * STIPPLE, ROCK[2] * STIPPLE)
                    if ((index * 1103515245 + 12345) >> 16) % 4 == 0
                    else ROCK
                )
            else:
                steep = value == 3
                base = MOUNTAIN if steep else PARCHMENT
                dx, dy = incline(relief, solid, index, width, count, res)
                shadow = ((LIGHT_Z - LIGHT_X * dx - LIGHT_Y * dy) / math.sqrt(dx * dx + dy * dy + 1)) - FLAT
                lift = max(0.6, min(1.16 if steep else 1.13, 1 + (1.1 if steep else 0.85) * shadow))
                red, green, blue = base[0] * lift, base[1] * lift, base[2] * lift
                coverage = roads[index]
                if coverage and not steep:
                    # Coverage is a painted weight, so a faint wash over a wide area stays faint while a paved
                    # street reads gold, and the road takes the same light as the ground under it.
                    f = 0.7 * (coverage / 63) ** 0.8
                    red, green, blue = (
                        red + (ROAD[0] * lift - red) * f,
                        green + (ROAD[1] * lift - green) * f,
                        blue + (ROAD[2] * lift - blue) * f,
                    )
                if (
                    (c and cells[index - 1] == 2)
                    or (c + 1 < width and cells[index + 1] == 2)
                    or (index >= width and cells[index - width] == 2)
                    or (index + width < count and cells[index + width] == 2)
                    or (c and sea[index - 1] and cells[index - 1] == 0)
                    or (c + 1 < width and sea[index + 1] and cells[index + 1] == 0)
                    or (index >= width and sea[index - width] and cells[index - width] == 0)
                    or (index + width < count and sea[index + width] and cells[index + width] == 0)
                ):
                    red, green, blue = (
                        red + (COAST[0] - red) * 0.55,
                        green + (COAST[1] - green) * 0.55,
                        blue + (COAST[2] - blue) * 0.55,
                    )
                # Borders live on the land and only between two known, named squares: the zone bake does not
                # reach every corner of the crop, and open water belongs to no zone.
                vertical = c and north_zone[c - 1] > 0 and north_zone[c - 1] != zone
                if zone > 0 and (vertical or (r and this_zone[c] > 0 and this_zone[c] != zone)):
                    if ((r if vertical else c) % 11) < 6:
                        red, green, blue = (
                            red + (BORDER[0] - red) * 0.42,
                            green + (BORDER[1] - green) * 0.42,
                            blue + (BORDER[2] - blue) * 0.42,
                        )
            grain = ((index * 1103515245 + 12345) >> 16) % 5 - 2
            rgb[at] = max(0, min(255, int(red) + grain))
            rgb[at + 1] = max(0, min(255, int(green) + grain))
            rgb[at + 2] = max(0, min(255, int(blue) + grain))
            at += 3
    return rgb


def pillow():
    try:
        from PIL import Image
    except ImportError:
        return None
    return Image


def write_webp(image_module, rgb, width, height, path, scratch):
    """Save under the size ceiling, easing the quality down; ImageMagick does it from a PPM without Pillow."""
    if image_module:
        image = image_module.frombytes("RGB", (width, height), bytes(rgb))
        for quality in QUALITIES:
            image.save(path, "WEBP", quality=quality, method=6)
            if path.stat().st_size < LIMIT:
                return quality, image
        raise SystemExit(f"{path}: still {path.stat().st_size} bytes at quality {QUALITIES[-1]}")
    if shutil.which("magick") is None:
        raise SystemExit("Pillow or ImageMagick is needed to write WebP")
    ppm = scratch / (path.stem + ".ppm")
    ppm.write_bytes(b"P6\n%d %d\n255\n" % (width, height) + bytes(rgb))
    for quality in QUALITIES:
        subprocess.run(["magick", str(ppm), "-quality", str(quality), str(path)], check=True)
        if path.stat().st_size < LIMIT:
            return quality, None
    raise SystemExit(f"{path}: still {path.stat().st_size} bytes at quality {QUALITIES[-1]}")


def write_preview(image_module, image, ppm, path):
    """A downscaled PNG for reading the drawing by eye, from the Pillow image or the fallback's PPM."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if image is not None:
        scale = 1400 / max(image.size)
        size = (max(1, round(image.size[0] * scale)), max(1, round(image.size[1] * scale)))
        image.resize(size, image_module.LANCZOS).save(path, "PNG")
    else:
        subprocess.run(["magick", str(ppm), "-resize", "1400x1400>", str(path)], check=True)


def main(argv=None):
    args = parse_args(argv)
    repo = Path(__file__).resolve().parents[2]
    lua = repo / "scripts" / "tools-data" / "map.lua"
    addon = args.addon.resolve()
    if shutil.which("luajit") is None:
        raise SystemExit("luajit is needed to extract the walking map")
    if not (addon / "Nav" / "Nav.xml").exists() or not lua.exists():
        raise SystemExit(f"{addon}: no Nav data, or {lua} is missing")
    maps = [int(part) for part in args.only.split(",") if part.strip()]
    dump = extract(lua, addon, scratch_dir(args.scratch or Path(tempfile.gettempdir())), maps)
    args.out.mkdir(parents=True, exist_ok=True)
    image_module = pillow()
    catalog = {}
    try:
        for map_id in maps:
            share = dump / str(map_id)
            meta = json.loads((share / "meta.json").read_text())
            rgb = render(meta, load_raster(share, meta))
            path = args.out / f"map-{map_id}.webp"
            quality, image = write_webp(image_module, rgb, meta["width"], meta["height"], path, share)
            if args.preview:
                write_preview(image_module, image, share / f"map-{map_id}.ppm", args.preview / f"preview-{map_id}.png")
            print(
                f"map {map_id}: {meta['width']}x{meta['height']} px, quality {quality}, "
                f"{path.stat().st_size // 1024} KB"
            )
            x_min = meta["xMax"] - meta["height"] * meta["res"]
            y_min = meta["yMax"] - meta["width"] * meta["res"]
            catalog[str(map_id)] = {
                "name": meta["name"],
                "image": f"map-{map_id}.webp",
                "res": meta["res"],
                "xMax": meta["xMax"],
                "yMax": meta["yMax"],
                "width": meta["width"],
                "height": meta["height"],
                "zones": [
                    zone
                    for zone in meta["zones"]
                    if zone["maxX"] > x_min and zone["minX"] < meta["xMax"]
                    and zone["maxY"] > y_min and zone["minY"] < meta["yMax"]
                ],
            }
    finally:
        shutil.rmtree(dump)
    if set(maps) == set(MAPS):
        (args.out / "maps.json").write_text(json.dumps(catalog, indent=2) + "\n")
    else:
        print("maps.json left alone: a full run of every map rewrites it")
    return 0


if __name__ == "__main__":
    sys.exit(main())
