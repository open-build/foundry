#!/usr/bin/env python3
"""Build docs/data/region-map.json: Oregon, Washington, and Idaho outlines plus city points.

Needs two public-domain Census downloads (only when a new city appears):
  counties-10m.json  https://cdn.jsdelivr.net/npm/us-atlas@3/counties-10m.json
  gazetteer .txt     https://www2.census.gov/geo/docs/maps-data/data/gazetteer/ (places, unzipped)

Usage: build_region_map.py counties-10m.json 2024_Gaz_place_national.txt
"""

from __future__ import annotations

import csv
import json
import math
import sys
from pathlib import Path

OUTPUT = Path(__file__).resolve().parents[2] / "docs" / "data" / "region-map.json"
STATES = {"41": "OR", "53": "WA", "16": "ID"}
WEST, EAST, SOUTH, NORTH = -124.9, -110.9, 41.9, 49.1
WIDTH = 1000
SQUEEZE = math.cos(math.radians(45.5))  # keeps shapes true near Portland's latitude
SCALE = WIDTH / ((EAST - WEST) * SQUEEZE)


def project(lon: float, lat: float) -> list[float]:
    return [round((lon - WEST) * SQUEEZE * SCALE, 1), round((NORTH - lat) * SCALE, 1)]


def main() -> None:
    topo = json.loads(Path(sys.argv[1]).read_text())
    (sx, sy), (tx, ty) = topo["transform"]["scale"], topo["transform"]["translate"]
    arcs = []
    for arc in topo["arcs"]:
        x = y = 0
        points = []
        for dx, dy in arc:
            x, y = x + dx, y + dy
            point = project(x * sx + tx, y * sy + ty)
            if not points or points[-1] != point:
                points.append(point)
        arcs.append(points)

    def rings(geometry: dict) -> list:
        polygons = geometry["arcs"] if geometry["type"] == "MultiPolygon" else [geometry["arcs"]]
        return [ring for polygon in polygons for ring in polygon]

    def index(number: int) -> int:
        return number if number >= 0 else ~number

    def path(points: list, close: bool = False) -> str:
        return "M" + "L".join(f"{x:g},{y:g}" for x, y in points) + ("Z" if close else "")

    states = []
    border_arcs = set()
    for geometry in topo["objects"]["states"]["geometries"]:
        if geometry["id"] not in STATES:
            continue
        shape = ""
        for ring in rings(geometry):
            points = []
            for number in ring:
                border_arcs.add(index(number))
                part = arcs[number] if number >= 0 else arcs[~number][::-1]
                points += part[1:] if points else part
            shape += path(points, close=True)
        states.append({"state": STATES[geometry["id"]], "path": shape})
    county_arcs = {
        index(number)
        for geometry in topo["objects"]["counties"]["geometries"] if geometry["id"][:2] in STATES
        for ring in rings(geometry) for number in ring
    }
    counties = "".join(path(arcs[i]) for i in sorted(county_arcs - border_arcs) if len(arcs[i]) > 1)

    cities = {}
    with open(sys.argv[2], encoding="utf-8") as handle:
        for row in csv.DictReader(handle, delimiter="\t"):
            row = {key.strip(): value.strip() for key, value in row.items()}
            if row["USPS"] in STATES.values():
                name = row["NAME"].removesuffix(" CDP").removesuffix(" city").removesuffix(" town")
                cities[f"{name}, {row['USPS']}"] = project(float(row["INTPTLONG"]), float(row["INTPTLAT"]))
    # The gazetteer says "Boise City" and no longer lists Clackamas.
    cities["Boise, ID"] = cities["Boise City, ID"]
    cities["Clackamas, OR"] = project(-122.570, 45.408)
    data = json.loads((OUTPUT.parent / "startups.json").read_text())
    used = {f"{c['city']}, {c['state']}" for c in data["companies"] if c.get("city")}
    missing = used - cities.keys()
    if missing:
        raise SystemExit(f"No coordinates for: {sorted(missing)}")
    OUTPUT.write_text(json.dumps({
        "width": WIDTH,
        "height": project(WEST, SOUTH)[1],
        "states": states,
        "counties": counties,
        "cities": {name: cities[name] for name in sorted(used)},
    }, separators=(",", ":")) + "\n")
    print(f"{OUTPUT}: {len(used)} cities, {OUTPUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
