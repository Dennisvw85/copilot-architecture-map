#!/usr/bin/env python3
"""Turns one architecture JSON file into a clickable HTML map, a draw.io file and PNG/PDF.

Usage: python3 build.py <map.json> [--out <folder>] [--png] [--pdf] [--check] [--neutral-icons]
Standard library only (Python 3.9+). PNG and PDF need Chrome, Edge or Chromium.
"""
import argparse, base64, html, json, os, re, shutil, subprocess, sys, tempfile
from collections import defaultdict
from pathlib import Path

ASSETS = Path(__file__).resolve().parent.parent / "assets"
CARD_W, CARD_H = 214, 96
COL_GAP, ZONE_GAP = 58, 72          # space between columns inside a zone, and between zones
ROW_GAP, PAD, HEAD = 50, 16, 64     # space between rows, zone padding, zone heading
STEP_W, STEP_H, STEP_GAP = 252, 72, 18
LEVELS = ["use", "read", "edit", "manage"]
CLASSES = ["none", "public", "internal", "confidential", "sensitive"]
STATUSES = ["existing", "new", "changing", "unconfirmed"]
COST_TYPES = ["usage", "fixed", "included"]
SEVERITIES = ["high", "medium", "low"]
RISK_STATUSES = ["open", "partly", "covered"]
DECIDERS = ["agent", "rule", "user", "human"]
ZONE_COLORS = {"people": "#64748b", "m365": "#2f7fd1", "powerplatform": "#7a4fc0", "foundry": "#5046d6",
               "azure": "#0b87c9", "external": "#64748b", "identity": "#0f8f8c", "operations": "#d9622b"}
SECRETS = r"(sig=[\w%]{20,}|AccountKey=|client_secret|eyJ[\w-]{20,}\.|-----BEGIN|gh[pousr]_\w{30,}|sk-[\w-]{20,})"
use_neutral = False


def icon_path(name):
    """Official Microsoft icons win when the user imported them, see import_icons.py."""
    official = ASSETS / "icons-microsoft" / f"{name}.svg"
    return official if official.exists() and not use_neutral else ASSETS / "icons" / f"{name}.svg"


# ---------------------------------------------------------------- check

def check(d):
    err, warn = [], []
    for k in ("title", "customer", "date", "zones", "components", "connections"):
        if k not in d or (k != "connections" and not d[k]): err.append(f"'{k}' is missing")
    if err: return err, warn
    if not (ASSETS / "i18n" / f"{d.get('language', 'en')}.json").exists(): err.append(f"language '{d['language']}' has no file in assets/i18n")
    for k in ("accent", "accentDark"):
        v = d.get("brand", {}).get(k)
        if v and not re.fullmatch(r"#[0-9a-fA-F]{6}", v): err.append(f"brand.{k} must look like #1a2b3c")
    if re.search(r"[;{}<>]", d.get("brand", {}).get("font", "")): err.append("brand.font may only hold font names")
    zones = {z["id"]: z for z in d["zones"]}
    for z in d["zones"]:
        if z.get("color") and not re.fullmatch(r"#[0-9a-fA-F]{6}", z["color"]): err.append(f"zone {z['id']}: color must look like #1a2b3c")
        if z.get("position", "middle") not in ("top", "middle", "bottom"): err.append(f"zone {z['id']}: position must be top, middle or bottom")
    roles = {r["id"] for r in d.get("roles", [])}
    envs = {e["id"] for e in d.get("environments", [])}
    ids, spots = set(), {}
    for c in d["components"]:
        n = c.get("id", "?")
        if n in ids: err.append(f"component '{n}' appears twice")
        ids.add(n)
        if c.get("zone") not in zones: err.append(f"{n}: unknown zone '{c.get('zone')}'"); continue
        if not c.get("name"): err.append(f"{n}: name is missing")
        if not (ASSETS / "icons" / f"{c.get('icon')}.svg").exists(): err.append(f"{n}: icon '{c.get('icon')}' does not exist")
        if c.get("status", "existing") not in STATUSES: err.append(f"{n}: status must be {', '.join(STATUSES)}")
        if zones[c["zone"]].get("position", "middle") == "middle":
            zone, col, row = c["zone"], c.get("col", 1), c.get("row", 1)
            for (z, k, r), other in spots.items():
                if z == zone and k == col and abs(r - row) < 1: err.append(f"{n} and {other} are in the same spot")
            spots[zone, col, row] = n
        for p in c.get("permissions", []):
            if p.get("role") not in roles: err.append(f"{n}: unknown role '{p.get('role')}'")
            if p.get("level") not in LEVELS: err.append(f"{n}: level must be {', '.join(LEVELS)}")
        if c.get("data") and c["data"].get("class") not in CLASSES: err.append(f"{n}: data class must be {', '.join(CLASSES)}")
        if c.get("cost") and (c["cost"].get("type") not in COST_TYPES or not c["cost"].get("model")): err.append(f"{n}: cost needs a model, and a type: {', '.join(COST_TYPES)}")
        for e in c.get("perEnvironment", {}):
            if e not in envs: err.append(f"{n}: unknown environment '{e}'")
        if max((len(x) for x in re.split(r"[\s-]", c.get("name", ""))), default=0) > 16: warn.append(f"{n}: the name has a word that is too long for the card")
        if len(c.get("name", "")) > 28 or len(c.get("short", "")) > 34: warn.append(f"{n}: name or short text is too long for the card")
        for field in ("what", "owner", "source"):
            if not c.get(field): warn.append(f"{n}: '{field}' is empty")
        if not c.get("permissions") and c["zone"] != "people": warn.append(f"{n}: no permissions filled in")
    for i, k in enumerate(d["connections"]):
        k.setdefault("id", f"k{i + 1}")
        for end in ("from", "to"):
            if k.get(end) not in ids: err.append(f"connection {k['id']}: unknown component '{k.get(end)}'")
        if not k.get("what"): err.append(f"connection {k['id']}: 'what' is missing")
        if k.get("class", "none") not in CLASSES: err.append(f"connection {k['id']}: unknown data class")
        if not k.get("class"): warn.append(f"connection {k['id']}: data class is not filled in")
        if not k.get("identity"): warn.append(f"connection {k['id']}: identity is not filled in")
    links = {k["id"] for k in d["connections"]}
    if len(links) != len(d["connections"]): err.append("two connections have the same id")
    for i, s in enumerate(d.get("story", []), 1):
        for x in s.get("connections", []):
            if x not in links: err.append(f"story step {i}: unknown connection '{x}'")
        for x in s.get("components", []):
            if x not in ids: err.append(f"story step {i}: unknown component '{x}'")
        if not s.get("connections") and not s.get("components"): err.append(f"story step {i}: points at nothing")
    for r in d.get("risks", []):
        if r.get("severity") not in SEVERITIES: err.append(f"risk '{r.get('title')}': severity must be {', '.join(SEVERITIES)}")
        if r.get("status", "open") not in RISK_STATUSES: err.append(f"risk '{r.get('title')}': status must be {', '.join(RISK_STATUSES)}")
        for x in r.get("components", []):
            if x not in ids: err.append(f"risk '{r.get('title')}': unknown component '{x}'")
    if d.get("routes"): check_routes(d, ids, links, err, warn)
    if re.search(SECRETS, json.dumps(d)): err.append("the file seems to contain a secret (key, token or SAS link)")
    return err, warn


def check_routes(d, ids, links, err, warn):
    routes, steps = d["routes"], {}
    for s in routes.get("steps", []):
        n = s.get("id", "?")
        if n in steps: err.append(f"route step '{n}' appears twice")
        steps[n] = s
    if routes.get("start") not in steps: err.append(f"routes: start '{routes.get('start')}' does not exist"); return
    for n, s in steps.items():
        out = s.get("next", [])
        if s.get("kind") not in ("question", "action", "end"): err.append(f"route step {n}: kind must be question, action or end")
        if not s.get("title"): err.append(f"route step {n}: title is missing")
        if s.get("component") and s["component"] not in ids: err.append(f"route step {n}: unknown component '{s['component']}'")
        for x in s.get("connections", []):
            if x not in links: err.append(f"route step {n}: unknown connection '{x}'")
        for o in out:
            if o.get("step") not in steps: err.append(f"route step {n}: unknown next step '{o.get('step')}'")
            if len(out) > 1 and not o.get("when"): err.append(f"route step {n}: with several exits, each exit needs a 'when'")
            if len(o.get("when", "")) > 34: warn.append(f"route step {n}: '{o['when']}' is too long for the line")
        if s.get("kind") == "end" and out: err.append(f"route step {n}: nothing can follow an end")
        if s.get("kind") != "end" and not out: err.append(f"route step {n}: dead end, there is no next step")
        if s.get("kind") == "question":
            if s.get("decides") not in DECIDERS: err.append(f"route step {n}: decides must be {', '.join(DECIDERS)}")
            if len(out) < 2: warn.append(f"route step {n}: a choice with only one exit")
            if s.get("decides") == "agent" and not any(o.get("fallback") for o in out): warn.append(f"route step {n}: no exit marked 'fallback', so it is unclear what happens when nothing fits")
        if s.get("kind") == "action" and not s.get("connector"): warn.append(f"route step {n}: connector is not filled in")
        if len(s.get("title", "")) > 40: warn.append(f"route step {n}: title is too long for the card")
    if err: return
    reached, todo = set(), [routes["start"]]
    while todo:
        n = todo.pop()
        if n not in reached: reached.add(n); todo += [o["step"] for o in steps[n].get("next", [])]
    for n in steps:
        if n not in reached: err.append(f"route step {n}: no route leads here")
    for i, v in enumerate(routes.get("examples", []), 1):
        path = v.get("route", [])
        if not v.get("question") or not path: err.append(f"route example {i}: question or route is missing"); continue
        if path[0] != routes["start"]: err.append(f"route example {i}: does not begin at the start")
        for a, b in zip(path, path[1:]):
            if a not in steps or b not in [o["step"] for o in steps[a].get("next", [])]: err.append(f"route example {i}: you cannot go from '{a}' to '{b}'")
        if path[-1] in steps and steps[path[-1]].get("kind") != "end": warn.append(f"route example {i}: stops before the end")
    single = [s["id"] for s in steps.values() if s["kind"] == "action" and len(s["next"]) == 1 and s.get("connector")]
    if single: warn.append(f"routes: no exit for failure or an empty result at {', '.join(single)}")
    first = steps[routes["start"]].get("component"); used = {x for s in steps.values() for x in s.get("connections", [])}
    for k in d["connections"]:
        if k["from"] == first and k["id"] not in used: warn.append(f"routes: connection '{k['id']}' from {first} is in no route")


# ---------------------------------------------------------------- layout

def layout_routes(d):
    """Places the routes as a tree from left to right. A step that is already placed becomes a reference, so lines never cross."""
    routes = d["routes"]; steps = {s["id"]: s for s in routes["steps"]}
    nodes, lines, seen, labelled = [], [], set(), defaultdict(bool)

    def place(step_id, depth, node_id, reference=False):
        """Returns the node, all nodes below it, and the top and bottom edge per column, so branches can nest."""
        node = {"id": node_id, "step": step_id, "depth": depth, "h": 40 if reference else STEP_H, "yc": 0}
        nodes.append(node); below, children, edge = [node], [], {}
        if reference: node["reference"] = True
        else: seen.add(step_id)
        for i, o in enumerate([] if reference else steps[step_id].get("next", [])):
            target, child_id = o["step"], f"{node_id}>{i}"
            labelled[depth] |= bool(o.get("when"))
            again = target in seen
            child, child_below, child_edge = place(target, depth + 1, child_id if again else target, again and steps[target]["kind"] != "end")
            shift = max([edge[q][1] + STEP_GAP - child_edge[q][0] for q in child_edge if q in edge] or [0])
            for n in child_below: n["yc"] += shift
            for q, (top, bottom) in child_edge.items(): edge[q] = (min(edge[q][0], top + shift) if q in edge else top + shift, bottom + shift)
            below += child_below; children.append(child)
            lines.append({"from": node_id, "to": child["id"], "target": target, "when": o.get("when", "")})
        if children: node["yc"] = (children[0]["yc"] + children[-1]["yc"]) / 2
        edge[depth] = (node["yc"] - node["h"] / 2, node["yc"] + node["h"] / 2)
        return node, below, edge

    place(routes["start"], 0, routes["start"])
    top = min(n["yc"] - n["h"] / 2 for n in nodes)
    for n in nodes: n["yc"] -= top
    height = max(n["yc"] + n["h"] / 2 for n in nodes)
    xs = [0]
    for i in range(max(n["depth"] for n in nodes)): xs.append(xs[-1] + STEP_W + (168 if labelled[i] else 46))
    by_id = {n["id"]: n for n in nodes}
    for n in nodes: n["x"], n["y"] = xs[n["depth"]], round(n["yc"] - n["h"] / 2, 1)
    for l in lines:
        a, b = by_id[l["from"]], by_id[l["to"]]; x1, x2 = a["x"] + STEP_W, b["x"]; m = x1 + 22
        l["points"] = [[x1, a["yc"]], [x2, b["yc"]]] if abs(a["yc"] - b["yc"]) < 1 else [[x1, a["yc"]], [m, a["yc"]], [m, b["yc"]], [x2, b["yc"]]]
    for n in nodes: n.pop("yc"); n.pop("depth")
    routes.update(nodes=nodes, lines=lines, size={"w": xs[-1] + STEP_W, "h": height, "cw": STEP_W})


def layout(d):
    """Calculates the position of every zone, card and line."""
    comps = {c["id"]: c for c in d["components"]}
    inside = defaultdict(list)
    for c in d["components"]: inside[c["zone"]].append(c)
    band = {p: [z for z in d["zones"] if z.get("position") == p] for p in ("top", "bottom")}
    slots = defaultdict(list)
    for z in d["zones"]:
        z.setdefault("color", ZONE_COLORS.get(z["id"], "#64748b"))
        if z.get("position", "middle") == "middle": slots[z.get("column", 1)].append(z)
    y0 = 0
    for z in band["top"]: z["y"], z["h"] = y0, CARD_H + 2 * PAD; y0 += z["h"] + 26
    rows = lambda z: max([c.get("row", 1) for c in inside[z["id"]]] or [1])
    zone_h = lambda z: HEAD + rows(z) * (CARD_H + ROW_GAP) - ROW_GAP + PAD
    total = max(sum(zone_h(z) for z in s) + 30 * (len(s) - 1) for s in slots.values())
    x, col_x = 0, []                # col_x: every column on the map, from left to right
    for nr in sorted(slots):
        slot = slots[nr]
        cols = max(int(max([c.get("col", 1) for c in inside[z["id"]]] or [1])) for z in slot)
        width, first = 2 * PAD + cols * CARD_W + (cols - 1) * COL_GAP, len(col_x)
        col_x += [x + PAD + i * (CARD_W + COL_GAP) for i in range(cols)]
        extra = (total - sum(zone_h(z) for z in slot) - 30 * (len(slot) - 1)) / len(slot)
        y = y0
        for z in slot:
            z.update(x=x, y=y, w=width, h=zone_h(z) + extra)
            for c in inside[z["id"]]:
                c["_col"] = first + int(c.get("col", 1)) - 1
                c["x"], c["y"] = col_x[c["_col"]], y + HEAD + extra / 2 + (c.get("row", 1) - 1) * (CARD_H + ROW_GAP)
            y += z["h"] + 30
        x += width + ZONE_GAP
    width = x - ZONE_GAP
    # A full band (top or bottom) must fit its cards next to the heading.
    need = max([176 + PAD + len(inside[z["id"]]) * (CARD_W + 20) for z in band["top"] + band["bottom"]] or [0])
    if need > width:
        for c in d["components"]:
            if "_col" in c: c["x"] += (need - width) / 2
        for s in slots.values():
            for z in s: z["x"] += (need - width) / 2
        col_x = [v + (need - width) / 2 for v in col_x]; width = need
    y = y0 + total + 26
    for z in band["bottom"]: z["y"], z["h"] = y, CARD_H + 2 * PAD; y += z["h"] + 26
    for z in band["top"] + band["bottom"]:
        z.update(x=0, w=width, band=True)
        n = len(inside[z["id"]]); left = 176
        gap = (width - left - PAD - n * CARD_W) / max(n, 1)
        for i, c in enumerate(inside[z["id"]]): c["x"], c["y"] = left + gap / 2 + i * (CARD_W + gap), z["y"] + PAD
    if d.get("routes"): layout_routes(d)
    d["size"] = {"w": width, "h": y - 26, "cw": CARD_W, "ch": CARD_H}
    layout_lines(d, comps, col_x)


def layout_lines(d, comps, col_x):
    """Routes every connection through the gaps between the cards."""
    mids = [c for c in d["components"] if "_col" in c]
    ports, gutter, lanes = defaultdict(list), defaultdict(list), defaultdict(int)

    def free(y, lo, hi, margin=10):
        return all(not (lo <= c["_col"] <= hi and c["y"] - margin < y < c["y"] + CARD_H + margin) for c in mids)

    lines = []
    for k in d["connections"]:
        a, b = comps[k["from"]], comps[k["to"]]
        if "_col" not in a or "_col" not in b: k["points"] = []; continue
        r = {"k": k, "a": a, "b": b}
        if a["_col"] == b["_col"]:
            if any(c["_col"] == a["_col"] and min(a["y"], b["y"]) < c["y"] < max(a["y"], b["y"]) for c in mids):
                r.update(shape="loop", side_a="r", side_b="r"); gutter[a["_col"]].append(r)
            else: r.update(shape="straight", side_a="b" if b["y"] > a["y"] else "t", side_b="t" if b["y"] > a["y"] else "b")
        else:
            forward = b["_col"] > a["_col"]
            r.update(side_a="r" if forward else "l", side_b="l" if forward else "r")
            r["g1"] = a["_col"] if forward else a["_col"] - 1
            r["g2"] = b["_col"] - 1 if forward else b["_col"]
            ya, yb = a["y"] + CARD_H / 2, b["y"] + CARD_H / 2
            if r["g1"] == r["g2"]: r["shape"] = "direct"; gutter[r["g1"]].append(r)
            else:
                lo, hi = sorted((a["_col"], b["_col"]))
                if free(ya, lo + 1, hi - 1): r["shape"] = "late"; gutter[r["g2"]].append(r)
                elif free(yb, lo + 1, hi - 1): r["shape"] = "early"; gutter[r["g1"]].append(r)
                else:
                    options = sorted({c["y"] - ROW_GAP / 2 for c in mids} | {c["y"] + CARD_H + ROW_GAP / 2 for c in mids},
                                     key=lambda y: abs(y - ya) + abs(y - yb))
                    lane = next((y for y in options if free(y, lo + 1, hi - 1)), (ya + yb) / 2)
                    n = lanes[round(lane)]; lanes[round(lane)] += 1
                    r.update(shape="lane", lane=lane + (n + 1) // 2 * (9 if n % 2 else -9))
                    gutter[r["g1"]].append(r); gutter[r["g2"]].append(r)
        ports[a["id"], r["side_a"]].append((b["y"], b["x"], r, "pa")); ports[b["id"], r["side_b"]].append((a["y"], a["x"], r, "pb"))
        lines.append(r)
    for (cid, side), l in ports.items():
        c = comps[cid]; l.sort(key=lambda t: t[:2]); n = len(l)
        for i, (_, _, r, end) in enumerate(l):
            off = (i - (n - 1) / 2) * min(18, 66 / n)
            r[end] = {"r": (c["x"] + CARD_W, c["y"] + CARD_H / 2 + off), "l": (c["x"], c["y"] + CARD_H / 2 + off),
                      "t": (c["x"] + CARD_W / 2 + off, c["y"]), "b": (c["x"] + CARD_W / 2 + off, c["y"] + CARD_H)}[side]
    # Remove tiny kinks: put the free side at the same height.
    for r in lines:
        if r["shape"] == "direct" and 0 < abs(r["pa"][1] - r["pb"][1]) <= 26:
            if len(ports[r["b"]["id"], r["side_b"]]) == 1: r["pb"] = (r["pb"][0], r["pa"][1])
            elif len(ports[r["a"]["id"], r["side_a"]]) == 1: r["pa"] = (r["pa"][0], r["pb"][1])
    gx = defaultdict(dict)
    for g, l in gutter.items():
        left = col_x[g] + CARD_W; right = col_x[g + 1] if g + 1 < len(col_x) else left + ZONE_GAP + 2 * PAD
        # Lines going down turn first when they start at the bottom: that saves crossings.
        l.sort(key=lambda r: (-r["pa"][1] if r["pb"][1] > r["pa"][1] else r["pa"][1]) * (1 if r["side_a"] == "r" else -1))
        n = len(l); step = min(13, max((right - left - 30) / max(n, 1), min(6.5, (right - left - 16) / max(n, 1))))
        for i, r in enumerate(l): gx[g][id(r)] = (left + right) / 2 + (i - (n - 1) / 2) * step
    for r in lines:
        (ax, ay), (bx, by), shape = r["pa"], r["pb"], r["shape"]
        if shape == "straight": m = (ay + by) / 2; p = [(ax, ay), (ax, m), (bx, m), (bx, by)]
        elif shape == "lane":
            x1, x2, m = gx[r["g1"]][id(r)], gx[r["g2"]][id(r)], r["lane"]
            p = [(ax, ay), (x1, ay), (x1, m), (x2, m), (x2, by), (bx, by)]
        else:
            x = gx[r["a"]["_col"] if shape == "loop" else r["g2"] if shape == "late" else r["g1"]][id(r)]
            p = [(ax, ay), (x, ay), (x, by), (bx, by)]
        out = [p[0]]
        for q in p[1:]:
            if abs(q[0] - out[-1][0]) + abs(q[1] - out[-1][1]) < .5: continue
            if len(out) > 1 and ((out[-2][0] == out[-1][0] == q[0]) or (out[-2][1] == out[-1][1] == q[1])): out[-1] = q
            else: out.append(q)
        r["k"]["points"] = [[round(u, 1), round(v, 1)] for u, v in out]
    for c in d["components"]: c.pop("_col", None)
    # Lines on top of each other read as one line: report them, so a card can move.
    parts = [(r["k"], p, q) for r in lines for p, q in zip(r["k"]["points"], r["k"]["points"][1:])]
    told = set()
    for i, (k, p, q) in enumerate(parts):
        for (m, s, t) in parts[i + 1:]:
            if k is m or (k["id"], m["id"]) in told: continue
            for u, w in ((0, 1), (1, 0)):
                if abs(p[u] - q[u]) < 1 and abs(s[u] - t[u]) < 1 and abs(p[u] - s[u]) < 6 and \
                   min(max(p[w], q[w]), max(s[w], t[w])) - max(min(p[w], q[w]), min(s[w], t[w])) > 12:
                    told.add((k["id"], m["id"])); print(f"WARNING  lines '{k['id']}' and '{m['id']}' partly overlap: move a component to another row")


# ---------------------------------------------------------------- output

def b64(p): return base64.b64encode(Path(p).read_bytes()).decode()


def labels(d):
    """English is the base, so a translation with a missing text still works."""
    load = lambda l: json.loads((ASSETS / "i18n" / f"{l}.json").read_text(encoding="utf-8"))
    return {**load("en"), **load(d.get("language", "en"))}


def logo_tags(brand, base):
    out = []
    light, dark = brand.get("logo"), brand.get("logoDark") or brand.get("logo")
    for path, cls in ((light, "on-light"), (dark, "on-dark")):
        if not path: continue
        p = base / path
        if not p.exists(): sys.exit(f"ERROR  logo '{path}' not found, looked in {base}")
        mime = {".svg": "image/svg+xml", ".jpg": "image/jpeg", ".jpeg": "image/jpeg"}.get(p.suffix.lower(), "image/png")
        out.append(f'<img class="{cls}" alt="{html.escape(brand.get("name", ""), quote=True)}" src="data:{mime};base64,{b64(p)}">')
    return "".join(out)


def brand_css(brand):
    css = []
    if brand.get("accent"): css.append(f"[data-theme=light]{{--accent:{brand['accent']}}}")
    dark = brand.get("accentDark") or (brand.get("accent") and f"color-mix(in srgb,{brand['accent']} 45%,white)")
    if dark: css.append(f"[data-theme=dark]{{--accent:{dark}}}")
    if brand.get("font"): css.append(f":root{{--font:{brand['font']},system-ui,sans-serif}}")
    return "".join(css)


def make_html(d, out, base):
    icons = {c["icon"]: "data:image/svg+xml;base64," + b64(icon_path(c["icon"])) for c in d["components"]}
    text = (ASSETS / "map.html").read_text(encoding="utf-8")
    safe = lambda o: json.dumps(o, ensure_ascii=False).replace("<", "\\u003c").replace("\u2028", "\\u2028")
    brand = d.get("brand", {})
    # The file names of the logo are nobody's business in the shared page.
    public = {k: v for k, v in d.items() if k != "brand"}
    fill = {"LANG": html.escape(d.get("language", "en"), quote=True), "TITLE": html.escape(f"{d['title']} - {d['customer']}"), "BRANDCSS": brand_css(brand),
            "LOGO": logo_tags(brand, base), "CSS": (ASSETS / "map.css").read_text(encoding="utf-8"),
            "SCRIPT": (ASSETS / "map.js").read_text(encoding="utf-8"), "LABELS": safe(labels(d)), "ICONS": safe(icons), "DATA": safe(public)}
    out.write_text(re.sub(r"@@([A-Z]+)@@", lambda m: fill[m[1]], text), encoding="utf-8")


def make_drawio(d, out):
    L = labels(d); esc = lambda s: html.escape(str(s), quote=True)
    cells, dx, dy = [], 40, 110
    EDGE = "edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;strokeColor=#5b6470;strokeWidth=1.5;endArrow=block;endFill=1;endSize=5;"
    CARD = "absoluteArcSize=1;html=1;whiteSpace=wrap;align=left;verticalAlign=middle;spacingRight=6;fontColor=#1c2127;fontSize=14;"
    TITLE = "text;html=1;align=left;verticalAlign=middle;fontSize=26;fontColor=#1c2127;"

    def box(i, text, style, x, y, w, h, tip=""):
        cells.append(f'<UserObject id="{esc(i)}" label="{esc(text)}" tooltip="{esc(tip)}"><mxCell style="{esc(style)}" vertex="1" parent="1">'
                     f'<mxGeometry x="{x:.0f}" y="{y:.0f}" width="{w:.0f}" height="{h:.0f}" as="geometry"/></mxCell></UserObject>')

    def icon(i, name, x, y, tip=""):
        box(i, "", f"shape=image;html=1;aspect=fixed;imageAspect=0;image=data:image/svg+xml,{b64(icon_path(name))};", x, y, 38, 38, tip)

    def two_lines(a, b): return f"<b>{esc(a)}</b><br><font style='font-size:12px' color='#59626e'>{esc(b)}</font>"

    def way(points): return "".join(f'<mxPoint x="{q[0] + dx:.0f}" y="{q[1] + dy:.0f}"/>' for q in points[1:-1])

    def page(i, name, size):
        t = (f'<diagram id="{i}" name="{esc(name)}"><mxGraphModel dx="1200" dy="800" grid="0" page="1" pageScale="1" '
             f'pageWidth="{size["w"] + 80:.0f}" pageHeight="{size["h"] + 150:.0f}" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>{"".join(cells)}</root></mxGraphModel></diagram>')
        cells.clear(); return t

    under = " | ".join(x for x in (d["customer"], d.get("version"), d["date"]) if x)
    box("title", f"<b>{esc(d['title'])}</b><br><font style='font-size:14px'>{esc(under)}</font>", TITLE, dx, 20, 1100, 70)
    for z in d["zones"]:
        text = f"<b>{esc(z['name'])}</b>" + (f"<br><font style='font-size:11px'>{esc(z['subtitle'])}</font>" if z.get("subtitle") else "")
        style = "verticalAlign=middle;align=left;spacingLeft=16;" if z.get("band") else "verticalAlign=top;align=left;spacingLeft=14;spacingTop=8;"
        if z.get("band"): text = f"<div style='width:150px;white-space:normal'>{text}</div>"
        box("z-" + z["id"], text, f"rounded=1;arcSize=3;absoluteArcSize=1;html=1;whiteSpace=wrap;fillColor={z['color']};fillOpacity=7;strokeColor={z['color']};fontColor={z['color']};fontSize=15;{style}",
            z["x"] + dx, z["y"] + dy, z["w"], z["h"])
    comps, role = {c["id"]: c for c in d["components"]}, {r["id"]: r["name"] for r in d.get("roles", [])}
    for c in d["components"]:
        rights = "; ".join(f"{role[p['role']]}: {L[p['level']]}" for p in c.get("permissions", []))
        tip = "\n".join(x for x in (c["name"], c.get("what", ""), rights and f"{L['permissions']}: {rights}") if x)
        x, y = c["x"] + dx, c["y"] + dy
        box(c["id"], two_lines(c["name"], c.get("short", "")), f"rounded=1;arcSize=10;{CARD}spacingLeft=58;fillColor=#ffffff;strokeColor=#c8ced6;", x, y, CARD_W, CARD_H, tip)
        icon("i-" + c["id"], c["icon"], x + 12, y + 29, tip)
    nr = {}
    for i, s in enumerate(d.get("story", []), 1):
        for k in s.get("connections", []): nr.setdefault(k, i)
    for k in d["connections"]:
        p = k.get("points")
        if not p: continue
        rel = lambda q, c: (min(1, max(0, (q[0] - c["x"]) / CARD_W)), min(1, max(0, (q[1] - c["y"]) / CARD_H)))
        (ex, ey), (ix, iy) = rel(p[0], comps[k["from"]]), rel(p[-1], comps[k["to"]])
        tip = k["what"] + (f" ({k['identity']})" if k.get("identity") else "")
        cells.append(f'<UserObject id="c-{esc(k["id"])}" label="{nr.get(k["id"], "")}" tooltip="{esc(tip)}"><mxCell '
                     f'style="{EDGE}fontSize=11;fontStyle=1;labelBackgroundColor=#ffffff;exitX={ex:.3f};exitY={ey:.3f};exitDx=0;exitDy=0;entryX={ix:.3f};entryY={iy:.3f};entryDx=0;entryDy=0;" '
                     f'edge="1" parent="1" source="{esc(k["from"])}" target="{esc(k["to"])}"><mxGeometry relative="1" as="geometry"><Array as="points">{way(p)}</Array></mxGeometry></mxCell></UserObject>')
    pages = page("map", L["architecture"], d["size"])
    if d.get("routes"):
        R = d["routes"]; steps = {s["id"]: s for s in R["steps"]}; ids = {n["id"]: f"s{i}" for i, n in enumerate(R["nodes"])}
        box("title", f"<b>{esc(L['routesTitle'])}</b><br><font style='font-size:14px'>{esc(d['title'])} | {esc(d['customer'])}</font>", TITLE, dx, 20, 1100, 70)
        for n in R["nodes"]:
            s = steps[n["step"]]; c = comps.get(s.get("component")); x, y, i = n["x"] + dx, n["y"] + dy, ids[n["id"]]
            if n.get("reference"):
                box(i, esc(f"{L['continueAt']} {s['title']}"), "rounded=1;arcSize=50;html=1;whiteSpace=wrap;dashed=1;fillColor=#ffffff;strokeColor=#5b6470;fontColor=#59626e;fontSize=12;", x, y, STEP_W, n["h"]); continue
            small = L["by_" + s["decides"]] if s["kind"] == "question" else s.get("connector", "")
            fill, line = {"question": ("#f3f4f6", "#1c2127"), "action": ("#ffffff", "#c8ced6"), "end": ("#eaf5ef", "#0a7a4b")}[s["kind"]]
            box(i, two_lines(s["title"], small), f"rounded=1;arcSize={24 if s['kind'] == 'end' else 10};{CARD}spacingLeft={58 if c else 14};fillColor={fill};strokeColor={line};", x, y, STEP_W, n["h"], s.get("text", ""))
            if c: icon("i" + i, c["icon"], x + 12, y + 17)
        for i, l in enumerate(R["lines"]):
            p = l["points"]
            cells.append(f'<mxCell id="l{i}" value="" style="{EDGE}exitX=1;exitY=0.5;entryX=0;entryY=0.5;" '
                         f'edge="1" parent="1" source="{ids[l["from"]]}" target="{ids[l["to"]]}"><mxGeometry relative="1" as="geometry"><Array as="points">{way(p)}</Array></mxGeometry></mxCell>')
            if l["when"]: box(f"t{i}", esc(l["when"]), "text;html=1;whiteSpace=wrap;align=center;verticalAlign=middle;fillColor=#ffffff;fontColor=#1c2127;fontSize=12;fontStyle=1;", p[-1][0] - 142 + dx, p[-1][1] - 17 + dy, 126, 34)
        pages += page("routes", L["routes"], R["size"])
    out.write_text(f'<mxfile host="architecture-map">{pages}</mxfile>', encoding="utf-8")


def browser():
    if os.environ.get("CHROME_PATH"): return os.environ["CHROME_PATH"]
    for p in ("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
              r"C:\Program Files\Google\Chrome\Application\chrome.exe", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
              *map(shutil.which, ("google-chrome", "chromium", "chromium-browser", "microsoft-edge"))):
        if p and Path(p).exists(): return p
    sys.exit("ERROR  Chrome, Edge or Chromium not found. Set CHROME_PATH, or leave out --png and --pdf.")


def capture(page, out, fragment, pdf=False):
    out.unlink(missing_ok=True); exe = browser()
    for _ in range(3):              # headless Chrome sometimes hangs while closing or printing: try again
        profile = tempfile.mkdtemp()
        cmd = [exe, "--headless=new", "--disable-gpu", "--hide-scrollbars", f"--user-data-dir={profile}"]
        # No virtual clock for a PDF: it stalls while the icons in the routes are still loading, and Chrome hangs.
        cmd += ["--no-pdf-header-footer", f"--print-to-pdf={out}"] if pdf else ["--virtual-time-budget=4000", "--window-size=1920,1080", "--force-device-scale-factor=2", f"--screenshot={out}"]
        try: subprocess.run(cmd + [page.resolve().as_uri() + "#" + fragment], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=25)
        except subprocess.TimeoutExpired: pass
        shutil.rmtree(profile, ignore_errors=True)
        if out.exists() and out.stat().st_size: return
    sys.exit(f"ERROR  could not create {out.name}")


def main():
    global use_neutral
    p = argparse.ArgumentParser(description="Build a clickable architecture map from one JSON file.")
    p.add_argument("json"); p.add_argument("--out", help="output folder, default is next to the JSON")
    p.add_argument("--png", action="store_true"); p.add_argument("--pdf", action="store_true")
    p.add_argument("--check", action="store_true", help="only check the file, build nothing")
    p.add_argument("--neutral-icons", action="store_true", help="ignore imported Microsoft icons")
    a = p.parse_args(); use_neutral = a.neutral_icons
    source = Path(a.json); d = json.loads(source.read_text(encoding="utf-8"))
    errors, warnings = check(d)
    for w in warnings: print("WARNING ", w)
    if errors: sys.exit("\n".join(f"ERROR    {e}" for e in errors))
    print(f"Check passed: {len(d['components'])} components, {len(d['connections'])} connections, {len(warnings)} warnings")
    if a.check: return
    folder = Path(a.out).resolve() if a.out else source.resolve().parent; folder.mkdir(parents=True, exist_ok=True)
    name = source.stem; layout(d); page = folder / f"{name}.html"
    make_html(d, page, source.resolve().parent); make_drawio(d, folder / f"{name}.drawio"); made = [page.name, f"{name}.drawio"]
    shots = [("", "plate&theme=light"), ("-dark", "plate&theme=dark")] + ([("-routes", "plate&theme=light&view=routes")] if d.get("routes") else [])
    for suffix, fragment in shots if a.png else []:
        capture(page, folder / f"{name}{suffix}.png", fragment); made.append(f"{name}{suffix}.png")
    if a.pdf: capture(page, folder / f"{name}.pdf", "theme=light&view=documentation", pdf=True); made.append(f"{name}.pdf")
    print(f"Created in {folder}: {', '.join(made)}")


if __name__ == "__main__": main()
