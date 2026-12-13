#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow", "scipy"]
# ///
"""Draw the tools' continent maps from the shortest-path-forever walking map.

    uv run scripts/tools-data/map.py --addon DIR [--out DIR] [--only 0,1,2991]

scripts/tools-data/map.lua extracts one map's walkable ground, heights, painted roads and zone squares from
the addon checkout (read only). This file colours each zone's ground, shades it from the stored heights, darkens
the rock nobody can walk on, and draws the roads, the coast and the zone borders. It writes
peon/data/map-<map>.webp and, on a run of every map, peon/data/maps.json.
"""

import argparse
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, label

LIMIT = 900 * 1024  # bytes a map image may take
QUALITY = 88
MAPS = (0, 1, 2991)
OPEN, WATER, STEEP = 1, 2, 3  # cell values; 0 is blocked ground

# The ground colour of each zone as the game shows it. A zone missing here takes its neighbours' colour.
TINTS = {
    "Durotar": (166, 88, 52),
    "Mulgore": (112, 132, 62),
    "The Barrens": (172, 136, 74),
    "Teldrassil": (82, 84, 124),
    "Darkshore": (70, 92, 104),
    "Ashenvale": (84, 104, 82),
    "Thousand Needles": (178, 112, 66),
    "Stonetalon Mountains": (120, 116, 78),
    "Desolace": (126, 116, 104),
    "Feralas": (66, 112, 60),
    "Dustwallow Marsh": (74, 90, 66),
    "Tanaris": (196, 162, 100),
    "Azshara": (158, 104, 60),
    "Felwood": (92, 106, 52),
    "Un'Goro Crater": (70, 118, 56),
    "Moonglade": (70, 104, 104),
    "Silithus": (166, 130, 76),
    "Winterspring": (186, 200, 212),
    "Thunder Bluff": (124, 128, 70),
    "Darnassus": (84, 84, 124),
    "Orgrimmar": (162, 84, 50),
    "Alterac Mountains": (164, 174, 184),
    "Arathi Highlands": (132, 128, 74),
    "Badlands": (164, 104, 62),
    "Blasted Lands": (156, 70, 48),
    "Tirisfal Glades": (84, 94, 74),
    "Silverpine Forest": (72, 90, 86),
    "Western Plaguelands": (136, 112, 66),
    "Eastern Plaguelands": (134, 92, 62),
    "Hillsbrad Foothills": (104, 126, 66),
    "The Hinterlands": (88, 116, 66),
    "Dun Morogh": (190, 202, 214),
    "Searing Gorge": (96, 78, 70),
    "Burning Steppes": (104, 66, 54),
    "Elwynn Forest": (96, 132, 60),
    "Deadwind Pass": (92, 90, 98),
    "Duskwood": (70, 80, 76),
    "Loch Modan": (120, 124, 74),
    "Redridge Mountains": (164, 100, 62),
    "Stranglethorn Vale": (64, 118, 58),
    "Swamp of Sorrows": (82, 96, 62),
    "Westfall": (184, 148, 76),
    "Wetlands": (88, 116, 74),
    "Stormwind City": (130, 130, 128),
    "Ironforge": (180, 190, 200),
    "Riverglades": (112, 126, 70),
    "Zephras Isle": (96, 122, 74),
    "Undercity": (84, 94, 74),
}
DEEP, SHALLOW, COAST = (15, 27, 38), (44, 86, 100), (10, 16, 22)
SHADOW, ROAD, BORDER = (16, 17, 22), (206, 182, 138), (236, 220, 180)


def parse_args():
    root = Path(__file__).resolve().parents[2]
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--addon", type=Path, required=True, help="shortest-path-forever checkout to read")
    parser.add_argument("--out", type=Path, default=root / "peon" / "data")
    parser.add_argument("--only", default=",".join(map(str, MAPS)), help="comma separated map ids")
    return parser.parse_args()


def mix(colour, other, amount):
    return colour + (np.asarray(other, float) - colour) * amount


def zone_raster(meta, squares):
    """The zone id of every pixel, its 64 yard squares rounded off so a border does not climb in steps."""
    height, width, res = meta["height"], meta["width"], meta["res"]
    rows, cols = squares.shape
    if not squares.size:
        return np.zeros((height, width), int)
    north = np.floor((meta["xMax"] - (np.arange(height) + 0.5) * res) / 64).astype(int)
    west = np.floor((meta["yMax"] - (np.arange(width) + 0.5) * res) / 64).astype(int)
    row, col = meta["zoneI0"] + rows - 1 - north, meta["zoneJ0"] + cols - 1 - west
    inside = ((row >= 0) & (row < rows))[:, None] & ((col >= 0) & (col < cols))[None]
    raw = np.where(inside, squares[np.clip(row, 0, rows - 1)[:, None], np.clip(col, 0, cols - 1)[None]], 0)
    best, zones = np.zeros(raw.shape, np.float32), np.zeros(raw.shape, int)
    for zone in np.unique(raw):
        share = gaussian_filter((raw == zone).astype(np.float32), 48 / res)
        zones = np.where(share > best, zone, zones)
        best = np.maximum(best, share)
    return zones


def ground_colour(meta, zones):
    """Each zone's tint, spread into the squares no zone claims and blended over each border."""
    if not meta["zones"]:  # an instance is one place, tinted by its own name
        return np.broadcast_to(np.array(TINTS[meta["name"]], float), (*zones.shape, 3))
    tint = np.zeros((*zones.shape, 3))
    known = np.zeros(zones.shape, bool)
    for zone in meta["zones"]:
        if zone["name"] in TINTS:
            at = zones == zone["id"]
            tint[at] = TINTS[zone["name"]]
            known |= at
    nearest = distance_transform_edt(~known, return_distances=False, return_indices=True)
    tint = tint[tuple(nearest)]
    return np.stack([gaussian_filter(tint[..., channel], 15) for channel in range(3)], -1)


def slope_light(heights, solid, res):
    """Light from a low north-west sun on each slope, measured against solid ground only."""
    weight = gaussian_filter(solid.astype(float), 2) + 1e-3
    smooth = np.where(solid, gaussian_filter(np.where(solid, heights, 0).astype(float), 2) / weight, np.nan)

    def rise(axis):
        ahead, behind = np.roll(smooth, -1, axis), np.roll(smooth, 1, axis)
        ahead, behind = np.where(np.isnan(ahead), smooth, ahead), np.where(np.isnan(behind), smooth, behind)
        return np.nan_to_num((ahead - behind) / (2 * res))

    east, north = rise(1), -rise(0)
    return (0.7071 + 0.5 * east - 0.5 * north) / np.sqrt(east**2 + north**2 + 1) - 0.7071


def render(share, meta):
    """The map as an RGB array, row 0 north and column 0 west."""
    shape = meta["height"], meta["width"]

    def read(name, kind, size=shape):
        return np.fromfile(share / f"{name}.bin", kind).reshape(size)

    cells, roads, heights = read("cells", "u1"), read("roads", "u1"), read("heights", "<i2")
    zones = zone_raster(meta, read("zones", "<u2", (meta["zoneRows"], meta["zoneCols"])))
    solid = (cells == OPEN) | (cells == STEEP)
    # Ground that is not walkable but reaches the image edge is sea. The rest is rock or a mountain basin.
    parts, _ = label(~solid)
    edge = np.unique(np.concatenate([parts[0], parts[-1], parts[:, 0], parts[:, -1]]))
    sea = np.isin(parts, edge[edge > 0])
    water = (cells == WATER) | ((cells == 0) & sea)

    colour = ground_colour(meta, zones)
    grey = colour.mean(-1, keepdims=True)
    colour = grey + (colour - grey) * 0.82
    light = slope_light(heights, solid, meta["res"])[..., None]
    land = colour * np.where(cells == STEEP, 0.51, 0.62)[..., None]
    land = mix(land, colour * 1.25 + 20, np.clip(light * 1.9, 0, 0.55))
    land = mix(land, SHADOW, np.clip(-light * 2, 0, 0.75))
    # Coverage is a painted weight: a wash over a wide area stays faint while a paved street reads as a line.
    land = mix(land, ROAD, np.where(cells == STEEP, 0, (roads / 63) ** 0.8 * 0.65)[..., None])

    # Blocked ground stores no height, so it gets a plain mottled rock rather than invented slopes.
    noise = np.random.default_rng(3).standard_normal(shape)
    mottle = gaussian_filter(noise, 1.5) / 0.19 * 0.07 + gaussian_filter(noise, 6) / 0.047 * 0.09
    rock = (colour * 0.36 + np.array([14, 15, 18])) * (1 + mottle[..., None])

    shore = distance_transform_edt(water)[..., None]
    depth = mix(np.array(DEEP, float), SHALLOW, np.exp(-shore / 11) * 0.85)
    picture = np.where(water[..., None], depth, np.where(solid[..., None], land, rock))
    picture = np.where(water[..., None] & (shore <= 1.2), COAST, picture)

    border = ((zones != np.roll(zones, 1, 0)) | (zones != np.roll(zones, 1, 1))) & (zones > 0) & ~water
    picture = mix(picture, BORDER, np.clip(gaussian_filter(border.astype(float), 0.6) * 0.32, 0, 0.3)[..., None])
    return np.clip(picture, 0, 255).astype("u1")


def entry(meta, image):
    """One map in maps.json, with the zones whose box touches the picture."""
    x_min = meta["xMax"] - meta["height"] * meta["res"]
    y_min = meta["yMax"] - meta["width"] * meta["res"]
    return {
        "name": meta["name"],
        "image": image,
        **{key: meta[key] for key in ("res", "xMax", "yMax", "width", "height")},
        "zones": [
            zone
            for zone in meta["zones"]
            if zone["maxX"] > x_min and zone["minX"] < meta["xMax"]
            and zone["maxY"] > y_min and zone["minY"] < meta["yMax"]
        ],
    }


def main():
    args = parse_args()
    addon = args.addon.resolve()
    lua = Path(__file__).with_name("map.lua").resolve()
    if shutil.which("luajit") is None:
        raise SystemExit("luajit is needed to extract the walking map")
    if not (addon / "Nav" / "Nav.xml").exists():
        raise SystemExit(f"{addon}: no Nav data")
    maps = [int(part) for part in args.only.split(",")]
    args.out.mkdir(parents=True, exist_ok=True)
    catalog = {}
    for map_id in maps:
        with tempfile.TemporaryDirectory(prefix="peon-map-") as folder:
            share = Path(folder)
            subprocess.run(
                ["luajit", lua, str(map_id), share, addon], cwd=addon, check=True, stdout=subprocess.DEVNULL
            )
            meta = json.loads((share / "meta.json").read_text())
            picture = render(share, meta)
        path = args.out / f"map-{map_id}.webp"
        Image.fromarray(picture).save(path, quality=QUALITY, method=6)
        size = path.stat().st_size
        if size > LIMIT:
            raise SystemExit(f"{path}: {size} bytes is over the {LIMIT} byte limit, lower QUALITY")
        print(f"map {map_id}: {meta['width']}x{meta['height']} px, {size // 1024} KB")
        catalog[str(map_id)] = entry(meta, path.name)
    if set(maps) == set(MAPS):
        (args.out / "maps.json").write_text(json.dumps(catalog, indent=2) + "\n")
    else:
        print("maps.json left alone: a full run of every map rewrites it")


if __name__ == "__main__":
    main()
