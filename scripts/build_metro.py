"""Extract directed rail sections of Nanjing Metro lines 1–4. See docs/map.md."""

import argparse
from collections import defaultdict
import json
from pathlib import Path

import osmium
import shapely as geo


ROOT = Path(__file__).resolve().parents[1]
# Each endpoint pair bounds the subset used by the offline network in demo.ts.
LIMITS = {
    "1": ("百家湖", "迈皋桥"),
    "2": ("油坊桥", "经天路"),
    "3": ("南京南站", "南京站"),
    "4": ("龙江", "金马路"),
}
ALIASES = {
    "南京林业大学·新庄": "南京林业大学",
    "徐庄·苏宁总部": "徐庄",
    "草场门·南艺·二师": "草场门",
}


def read_network(source):
    # Keep up/down tracks separate. Platforms are not part of the physical line.
    routes, ways, stops = {}, {}, {}
    relations = osmium.FileProcessor(source, osmium.osm.RELATION)
    for rel in relations.with_filter(osmium.filter.TagFilter(("route", "subway"))):
        ref = rel.tags.get("ref")
        if ref not in LIMITS or not rel.tags.get("name", "").startswith("南京地铁"):
            continue
        tracks = [m.ref for m in rel.members if m.type == "w" and m.role in ("", "forward", "backward")]
        nodes = [m.ref for m in rel.members if m.type == "n" and m.role.startswith("stop")]
        if tracks and nodes:
            routes[rel.id] = ref, tracks, nodes

    ids = {identifier for _, tracks, nodes in routes.values() for identifier in tracks + nodes}
    if not ids:
        raise ValueError("No subway routes found. Use an OSM extract containing Nanjing.")
    factory = osmium.geom.WKBFactory()
    elements = osmium.FileProcessor(source, osmium.osm.NODE | osmium.osm.WAY).with_locations()
    for item in elements.with_filter(osmium.filter.IdFilter(ids)):
        if item.is_node():
            name = item.tags.get("name:zh", item.tags.get("name", ""))
            stops[item.id] = ALIASES.get(name, name), (item.location.lon, item.location.lat)
        elif item.is_way() and item.tags.get("railway") == "subway":
            ways[item.id] = geo.from_wkb(factory.create_linestring(item))
    return routes, ways, stops


def for_canvas(coord):
    # Identical local alignment to BaseMap.tsx, never used for external navigation.
    x, y = coord
    return [round(x + .0053, 6), round(y - .0022, 6)]


def sections(line, tracks, stops):
    # line_merge only joins connected ways. Never bridge gaps, transfer platforms
    # or a stop that does not occur as an actual vertex on the same continuous rail.
    parts = geo.get_parts(geo.line_merge(geo.MultiLineString(tracks)))
    coordinates = [list(part.coords) for part in parts]
    indices = defaultdict(list)
    for k, coords in enumerate(coordinates):
        for j, xy in enumerate(coords):
            indices[xy].append((k, j))

    names = [stop[0] for stop in stops]
    low, high = sorted(names.index(name) for name in LIMITS[line])
    for i in range(low, high):
        (a, start), (b, end) = stops[i], stops[i + 1]
        matches = [(k, u, v) for k, u in indices[start] for m, v in indices[end] if k == m]
        if len(matches) != 1 or not a or not b:
            print(f"Skipping disconnected/ambiguous section {line}: {a} → {b}")
            continue
        k, u, v = matches[0]
        coords = coordinates[k][min(u, v):max(u, v) + 1]
        if len(coords) < 3:
            print(f"Skipping underspecified section {line}: {a} → {b}")
            continue
        if u > v:
            coords.reverse()
        yield f"{line}:{a}>{b}", [for_canvas(xy) for xy in coords]


def build(source):
    routes, ways, stops = read_network(str(source))
    segments = {}
    for ref, tracks, nodes in routes.values():
        for key, geometry in sections(ref, [ways[w] for w in tracks if w in ways], [stops[n] for n in nodes]):
            if key in segments:
                raise ValueError(f"Ambiguous rail section {key}. Review updated OSM relations.")
            segments[key] = geometry
    if not all(any(k.startswith(line + ":") for k in segments) for line in LIMITS):
        raise ValueError("Missing subway lines in extract.")
    return {
        "attribution": "© OpenStreetMap contributors · https://www.openstreetmap.org/copyright",
        "license": "ODbL 1.0 · https://opendatacommons.org/licenses/odbl/1-0/",
        "relations": sorted(routes),
        "segments": dict(sorted(segments.items())),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "src/data/metroPaths.json")
    args = parser.parse_args()
    result = build(args.source)
    args.output.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(result['segments'])} directed sections to {args.output}")
