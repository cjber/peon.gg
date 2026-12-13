#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""Fetch the game's own icons for everything the tools name: peon/icons/*.webp and peon/data/icons.json.

    uv run scripts/tools-data/icons.py <addons dir> <tables dir> <cache dir>

Run it after professions.lua and gathering.py: their files in peon/data/ say which items, recipes and nodes need
an icon. Every icon is named by its file ID in the client, and icons.json gives that ID for each item, for each
recipe that makes no item (its spell's icon), for each profession by slug, and for each gathering node by ID.

- <tables dir> holds Item, ItemAppearance, ItemModifiedAppearance, SpellMisc and SkillLine as <name>.csv, from
  https://wago.tools/db2/<name>/csv?build=1.60.1.71346
- <addons dir> holds the Gathering Guide Forever checkout, read only. Its Data/Items.lua says which item a node gives.
- <cache dir> keeps the downloaded game files, so a second run fetches only what is new.

An item with no icon in Item takes the one of its first appearance, as the client does. Icons no tool names any
more are deleted.
"""

import csv
import io
import json
import re
import struct
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from PIL import Image

BUILD = "1.60.1.71346"
PEON = Path(__file__).resolve().parents[2] / "peon"
DATA = PEON / "data"
ICONS = PEON / "icons"
# The bevel the game paints around every 64 pixel icon; the site draws its own frame.
BEVEL = 4
NODE_LIST = re.compile(r'\["([^"]+)"\] = \{([^}]*)\}')
ITEM_ID = re.compile(r'\["([^"]+)"\] = (\d+)')


def table(tables: Path, name: str) -> list[dict[str, str]]:
    with (tables / f"{name}.csv").open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def item_icons(tables: Path) -> dict[int, int]:
    """Each item's icon file ID; an item the client gives none is left out."""
    appearances = {row["ID"]: int(row["DefaultIconFileDataID"]) for row in table(tables, "ItemAppearance")}
    icons = {}
    for row in sorted(table(tables, "ItemModifiedAppearance"), key=lambda row: int(row["ItemAppearanceModifierID"])):
        icon = appearances.get(row["ItemAppearanceID"])
        if icon:
            icons.setdefault(int(row["ItemID"]), icon)
    for row in table(tables, "Item"):
        if row["IconFileDataID"] != "0":
            icons[int(row["ID"])] = int(row["IconFileDataID"])
    return icons


def node_items(path: Path) -> dict[str, int]:
    """The item each gathering node gives, by node name. A herb's node has the herb's own name."""
    text = path.read_text()
    ids = {name: int(item) for name, item in ITEM_ID.findall(text)}
    given = dict(ids)
    for item, nodes in NODE_LIST.findall(text):
        for node in re.findall(r'"([^"]+)"', nodes):
            given[node] = ids[item]
    return given


def decode(blp: bytes) -> Image.Image:
    """One BLP2 texture. Pillow reads the compressed kinds; encoding 3 is plain BGRA, which it does not."""
    if not blp.startswith(b"BLP2") or blp[8] != 3:
        return Image.open(io.BytesIO(blp), formats=["BLP"]).convert("RGB")
    size = struct.unpack_from("<2I", blp, 12)
    start, length = struct.unpack_from("<I", blp, 20)[0], struct.unpack_from("<I", blp, 84)[0]
    return Image.frombytes("RGBA", size, blp[start : start + length], "raw", "BGRA").convert("RGB")


def fetch(icon: int, cache: Path) -> None:
    """Download one icon from the pinned build, unless it is cached, and write it as peon/icons/<id>.webp."""
    source = cache / f"{icon}.blp"
    if not source.exists():
        url = f"https://wago.tools/api/casc/{icon}?version={BUILD}"
        request = urllib.request.Request(url, headers={"User-Agent": "tools-data"})
        while not source.exists():
            try:
                with urllib.request.urlopen(request, timeout=60) as response:
                    blp = response.read()
                decode(blp)  # so that only a real icon is kept
                source.write_bytes(blp)
            except urllib.error.HTTPError as error:
                if error.code != 429:
                    raise
                time.sleep(int(error.headers.get("Retry-After", 60)))
        time.sleep(1)  # wago.tools refuses quick runs of requests
    image = decode(source.read_bytes())
    edge = image.width * BEVEL // 64
    image = image.crop((edge, edge, image.width - edge, image.height - edge))
    image.resize((56, 56), Image.Resampling.LANCZOS).save(ICONS / f"{icon}.webp", quality=82, method=6)


def main(argv: list[str]) -> int:
    if len(argv) != 4:
        raise SystemExit("usage: icons.py <addons dir> <tables dir> <cache dir>")
    addons, tables, cache = (Path(value) for value in argv[1:])
    cache /= BUILD
    by_item = item_icons(tables)
    by_spell = {
        int(row["SpellID"]): int(row["SpellIconFileDataID"])
        for row in table(tables, "SpellMisc")
        if row["DifficultyID"] == "0"
    }
    by_skill = {int(row["ID"]): int(row["SpellIconFileID"]) for row in table(tables, "SkillLine")}
    gives = node_items(addons / "gathering-guide-forever/Data/Items.lua")

    professions = json.loads((DATA / "professions.json").read_text())["professions"]
    nodes = json.loads((DATA / "gathering.json").read_text())["nodes"]
    icons = {
        "professions": {entry["slug"]: by_skill[entry["id"]] for entry in professions},
        "nodes": {str(node["id"]): by_item[gives[node["name"]]] for node in nodes},
        "items": {},
        "spells": {},
    }
    for entry in professions:
        data = json.loads((DATA / f"profession-{entry['slug']}.json").read_text())
        icons["items"] |= {item: by_item[int(item)] for item in data["items"]}
        icons["spells"] |= {str(recipe["id"]): by_spell[recipe["id"]] for recipe in data["recipes"] if not recipe["output"]}
    icons["items"] = dict(sorted(icons["items"].items(), key=lambda pair: int(pair[0])))

    wanted = {icon for group in icons.values() for icon in group.values()}
    ICONS.mkdir(exist_ok=True)
    cache.mkdir(parents=True, exist_ok=True)
    for icon in sorted(wanted):
        fetch(icon, cache)
    for path in ICONS.glob("*.webp"):
        if int(path.stem) not in wanted:
            path.unlink()
    (DATA / "icons.json").write_text(json.dumps(icons, separators=(",", ":")) + "\n")
    size = sum(path.stat().st_size for path in ICONS.glob("*.webp"))
    print(f"{len(wanted)} icons, {size // 1024} KiB")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
