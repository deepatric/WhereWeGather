"""Regenerate the offline Nanjing illustration from an OSM extract. See docs/map.md."""

import argparse
from collections import defaultdict
import json
import math
from pathlib import Path

import osmium
import shapely as geo


ROOT = Path(__file__).resolve().parents[1]
EXTENT = geo.box(118.50, 31.86, 119.10, 32.21)
URBAN = geo.box(118.65, 31.91, 118.986, 32.163)
INNER = geo.box(118.69, 31.95, 118.94, 32.126)
CENTER = geo.box(118.72, 31.98, 118.86, 32.106)
MIN_AREA = {"block": 1e-6, "park": 6e-7, "water": 4e-7, "wood": 1e-6, "campus": 1.5e-6}
LABEL_ORDER = ["exp", "main", "second", "third"]


def area_kind(tags):
    if tags.get("natural") == "water":
        return "water"
    if (tags.get("leisure") in ("park", "garden", "stadium", "golf_course", "nature_reserve")
            or tags.get("landuse") in ("grass", "recreation_ground", "meadow", "cemetery", "greenfield")):
        return "park"
    if tags.get("natural") in ("wood", "grassland", "scrub") or tags.get("landuse") == "forest":
        return "wood"
    if (tags.get("landuse") in ("commercial", "retail")
            or tags.get("amenity") in ("university", "school", "college")):
        return "campus"
    if tags.get("landuse") in ("residential", "industrial"):
        return "block"
    return None


def line_kind(tags):
    highway = tags.get("highway")
    if highway in ("motorway", "trunk"):
        return "exp"
    if highway in ("motorway_link", "trunk_link"):
        return "ramp"
    if highway == "primary":
        return "main"
    if highway in ("secondary", "primary_link"):
        return "second"
    if highway in ("tertiary", "secondary_link", "tertiary_link"):
        return "third"
    if highway in ("residential", "unclassified", "living_street", "pedestrian"):
        return "local"
    if tags.get("railway") == "rail" and not tags.get("service"):
        return "rail"
    if tags.get("waterway") in ("river", "canal"):
        return "river"
    if tags.get("waterway") in ("stream", "drain"):
        return "stream"
    return None


def read_features(source):
    """Construct true multipolygons from OSM ways and relations before clipping."""
    factory = osmium.geom.WKBFactory()
    keys = osmium.filter.KeyFilter("railway", "waterway", "highway", "leisure", "landuse", "natural", "amenity")
    for item in osmium.FileProcessor(str(source)).with_areas().with_filter(keys):
        tags = item.tags
        name = tags.get("name:zh", tags.get("name", ""))
        if item.is_node():
            if tags.get("railway") == "station" and tags.get("station") == "subway" and name:
                point = geo.Point(item.location.lon, item.location.lat)
                if URBAN.contains(point):
                    yield "metro", name, point
            continue

        try:
            if item.is_area():
                kind = area_kind(tags)
                if not kind:
                    continue
                shape = geo.from_wkb(factory.create_multipolygon(item))
            elif item.is_way():
                kind = line_kind(tags)
                if not kind:
                    continue
                shape = geo.from_wkb(factory.create_linestring(item))
            else:
                continue
        except (RuntimeError, osmium.InvalidLocationError, geo.errors.GEOSException):
            # Partial ways can occur near the source extract's edges.
            continue
        if not EXTENT.intersects(shape):
            continue
        inner = INNER.intersects(shape)
        if kind in MIN_AREA:
            scale = 1 if inner else 4 if URBAN.intersects(shape) else 19
            if shape.area <= MIN_AREA[kind] * scale:
                continue
            if not shape.is_valid:
                shape = geo.make_valid(shape)
            yield kind, name, shape.intersection(EXTENT)
            continue
        if not EXTENT.contains(shape):
            shape = shape.intersection(EXTENT)
        if kind == "local" and not inner and shape.length < (.0018 if URBAN.intersects(shape) else .006):
            continue
        if kind == "stream" and (not inner or shape.length <= .003):
            continue
        yield kind, name, shape


def project(x, y):
    return round((x - 118.5) * 10000), round((32.21 - y) * 10000 / .848)


def svg_line(shape):
    return "M" + " ".join("%d %d" % project(x, y) for x, y in shape.coords)


def svg_layer(kind, shapes):
    parts = []
    if kind in MIN_AREA:
        merged = geo.union_all(shapes).simplify(.00023)
        for patch in geo.get_parts(merged):
            if patch.geom_type == "Polygon":
                parts.append(svg_line(patch.exterior) + "Z")
                for hole in patch.interiors:
                    if geo.Polygon(hole).area > 8e-7:
                        parts.append(svg_line(hole) + "Z")
    else:
        # Join first so simplification cannot introduce gaps along continuous roads.
        for line in geo.get_parts(geo.line_merge(geo.GeometryCollection(shapes))):
            if line.length < (.0005 if kind == "local" else .00025):
                continue
            tolerance = .00012 if CENTER.intersects(line) else .00022 if URBAN.intersects(line) else .00036
            parts.append(svg_line(line.simplify(tolerance, preserve_topology=False)))
    return "".join(parts)


def road_labels(named_roads):
    labels = []
    for (name, kind), pieces in named_roads.items():
        roads = geo.line_merge(geo.GeometryCollection(pieces))
        if roads.is_empty:
            continue
        road = max(geo.get_parts(roads), key=lambda line: line.length)
        if road.length < .006:
            continue
        for ratio in ([.5, .2, .8] if road.length > .055 else [.5]):
            center = road.interpolate(ratio, normalized=True)
            start = road.interpolate(ratio * road.length - .003)
            end = road.interpolate(ratio * road.length + .003)
            angle = round(math.degrees(math.atan2((start.y - end.y) / .848, end.x - start.x)))
            if angle > 90:
                angle -= 180
            if angle < -90:
                angle += 180
            labels.append([name, *project(center.x, center.y), angle,
                           round(road.length * 10000), LABEL_ORDER.index(kind)])
    return sorted(labels, key=lambda label: (label[-1], -label[-2]))


def build(source):
    layers, named_roads, stations = defaultdict(list), defaultdict(list), {}
    for kind, name, shape in read_features(source):
        if kind == "metro":
            stations[name] = project(shape.x, shape.y)
            continue
        layers[kind].append(shape)
        if kind in LABEL_ORDER and 2 <= len(name) <= 7 and "隧道" not in name and name[-1] in "路道街桥巷":
            named_roads[name, kind].append(shape)

    data = {kind: svg_layer(kind, shapes) for kind, shapes in layers.items()}
    data["roads"] = road_labels(named_roads)
    data["metro"] = [[name, *position] for name, position in stations.items()]
    data["attribution"] = "© OpenStreetMap contributors · https://www.openstreetmap.org/copyright"
    data["license"] = "ODbL 1.0 · https://opendatacommons.org/licenses/odbl/1-0/"
    expected = set(MIN_AREA) | set(LABEL_ORDER) | {"rail", "ramp", "local", "river", "stream"}
    if not all(data.get(key) for key in expected) or not stations:
        raise ValueError("Incomplete map. Use a Jiangsu OSM extract containing all of Nanjing.")
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Path to the Jiangsu .osm.pbf file")
    parser.add_argument("--output", type=Path, default=ROOT / "src/data/map.json")
    args = parser.parse_args()
    encoded = json.dumps(build(args.source), separators=(",", ":"), ensure_ascii=False).encode()
    args.output.write_bytes(encoded)
    print(f"Wrote {args.output} ({len(encoded):,} bytes)")
