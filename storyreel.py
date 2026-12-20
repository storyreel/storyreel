# -*- coding: utf-8 -*-
"""storyreel: the board's work from the command line, for you or for an AI helper such as Claude Code.

    storyreel help          (storyreel.cmd on Windows, or this file run with Python 3)

It changes a film folder directly, with the board's own code (board_server.py next to this file), so a picture comes
out the same as from the board's buttons. The board does not have to run; colour and describe need ComfyUI running.
A board page that has the film open shows the change once it is loaded again (F5). Until then the board's server does
not let that page write its older state over the change (see changed_outside in board_server.py).
"""
import argparse
import base64
import hashlib
import io
import json
import math
import os
import random
import re
import sys
import time
import urllib.error
import urllib.request

APP = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, APP)                      # ComfyUI's own Python does not look next to the script by itself
import board_server as bs  # noqa: E402

HELP = """storyreel - the Storyreel board from the command line

  storyreel list                the film's shots and rows, and what each frame holds
  storyreel look                how each colour row is painted, and the named looks
  storyreel look "WORDS"        set how the colour row is painted: a named look, or your own words
                                (makes a colour row called Colour if the film has none yet)
  storyreel colour 4            colour shot 4 (a colour frame it already had goes onto the wall)
  storyreel colour 2 5 6        colour several shots
  storyreel colour --rest       colour every shot that has a sketch but no colour frame yet
  storyreel describe 4          let the model write shot 4's text from its sketch
                                (--replace to write over a text the shot already has)
  storyreel versions            the film's versions, and which one is open
  storyreel version new "NAME"  another cut of the film: a copy of the open version, which opens.
                                The version it was made from stays as it is
  storyreel version use "NAME"  open another version: the commands work on the open one
  storyreel skill               put the page that explains all this where AI helpers find it:
                                Claude Code, Codex and others (--to FOLDER for another tool)

A shot is named by the first word of its name as the board shows it (4 for "4 Forest"), by its full
name, or by #N for the N-th shot of the film. storyreel list shows them.

Options
  --film FOLDER   the film's folder (default: the film last opened in the board)
  --row NAME      which colour row (default: the first one)
  --seed N        another version of the picture (default 1)

colour and describe need ComfyUI running: start it with the ComfyUI button in the board. The board
itself does not have to be open. If it is, press F5 there afterwards to see the change."""

WROTE = [False]                              # True once this run changed the film


def say(*a, end="\n"):
    print(*a, end=end, flush=True)


def die(msg):
    print(msg, file=sys.stderr, flush=True)
    sys.exit(1)


# ---------- the film ----------
def open_film(given):
    """Points the board's code at the film: the folder given, or the one the board opened last. -> its folder"""
    path = (given or bs.settings()["project"] or "").strip().strip('"')
    if not path:
        die("Which film? The board has not opened one yet. Give its folder: --film FOLDER")
    path = os.path.normpath(os.path.abspath(path))
    if os.path.basename(path).lower() == "storyboard" and os.path.isfile(os.path.join(path, "board.json")):
        path = os.path.dirname(path)         # the film's storyboard folder was given: the film is the folder above it
    bs.use_project(path)
    with bs.V2LOCK:
        bs.versions_mend()                   # a switch between versions that was cut short is finished first
    board = board_file()
    if not os.path.isfile(board) or os.path.isfile(os.path.join(bs.board_dir(), "v2", "board.json")) or bs.first_version_file(board):
        die("%s has no board of this version yet. Open it in the board once, then try again." % path)
    return path


def board_file():
    return os.path.join(bs.board_dir(), "board.json")


def digest(raw):
    return hashlib.sha1(raw).hexdigest()


def read():
    """The board as it is now, and the hash of its file."""
    with open(board_file(), "rb") as f:
        raw = f.read()
    try:
        b = json.loads(raw.decode("utf-8"))
    except ValueError:
        die("storyboard/board.json cannot be read: it is not a board.")
    return bs.v2_fill(b), digest(raw)


def change(fn):
    """Reads the board as it is now, lets fn change it and writes it. If the board wrote it in the meantime, this starts
    again from what is there now, so nothing the board wrote is lost. -> what fn returned"""
    for _ in range(5):
        b, h = read()
        out = fn(b)
        with open(board_file(), "rb") as f:
            if digest(f.read()) != h:
                time.sleep(0.2)
                continue
        bs.v2_write(b)
        WROTE[0] = True
        return out
    die("The board kept changing while this was being saved. Try again.")


def board_hint():
    """If the board's server has this film open, a page may show it: say how to see the change there."""
    port = int(os.environ.get("STORYREEL_PORT") or bs.PORT)
    try:
        st = json.loads(urllib.request.urlopen("http://127.0.0.1:%d/api/project" % port, timeout=1).read())
    except Exception:
        return
    if os.path.normcase(os.path.normpath(st.get("project") or "-")) == os.path.normcase(bs.ROOT):
        say("The board has this film open: press F5 there to see the change.")


# ---------- shots, rows, cards ----------
def frames_of(s):
    """A shot's frames: its beats if it is split, else the shot itself."""
    return s.get("beats") or [s]


def number(b, s):
    return b["shots"].index(s) + 1


def label(b, s, f=None):
    beats = s.get("beats") or []
    inner = " frame %s" % (f.get("name") or beats.index(f) + 1) if f is not None and f is not s else ""
    return '"%s"%s (#%d)' % (s["name"], inner, number(b, s))


def find_shot(b, arg):
    """A shot by what the user calls it: the first or last word of its name, its full name, its id, or #N."""
    shots, a = b["shots"], str(arg).strip()
    low = a.lower()
    if re.fullmatch(r"#\d+", a):
        n = int(a[1:])
        if 1 <= n <= len(shots):
            return shots[n - 1]
        die("There is no shot %s: the film has %d." % (a, len(shots)))
    for s in shots:
        if low in (s["id"].lower(), s["name"].strip().lower()):
            return s
    hits = [s for s in shots if s["name"].split() and low in (s["name"].split()[0].lower(), s["name"].split()[-1].lower())]
    if len(hits) == 1:
        return hits[0]
    if hits:
        die('"%s" fits several shots: %s. Say which with its full name or #N.' % (a, ", ".join(label(b, s) for s in hits)))
    if a.isdigit() and 1 <= int(a) <= len(shots):
        return shots[int(a) - 1]
    die('There is no shot "%s". storyreel list shows them.' % a)


def colour_rows(b):
    return [r for r in b["rows"] if r.get("type") == "colour"]


def pick_row(b, name):
    rows = colour_rows(b)
    if name:
        low = name.strip().lower()
        for r in rows:
            if low in (r["key"].lower(), r["name"].strip().lower()):
                return r
        die('There is no colour row "%s". The colour rows: %s.' % (name, ", ".join(r["name"] for r in rows) or "none"))
    if not rows:
        die('This film has no colour row yet. Make one by giving it a look: storyreel look "how it is painted"')
    return rows[0]


def find_frame(b, fid):
    """-> (shot, frame) for a shot's or a beat's id, or None"""
    for s in b["shots"]:
        if s["id"] == fid:
            return s, s
        for bt in s.get("beats") or []:
            if bt["id"] == fid:
                return s, bt
    return None


def card_path(cid):
    return os.path.join(bs.board_dir(), "cards", cid + ".png")


def has_pic(cid):
    return bool(cid) and os.path.isfile(card_path(cid))


def state(cid):
    """A drawing as it is now, as a colour frame remembers what it was made from (the board's srcOf)."""
    return "%s@%d" % (cid, os.stat(card_path(cid)).st_mtime_ns)


def stale(b, f, key):
    """True if a frame's colour picture was made from another drawing, or from an earlier state of this one."""
    c, d = b["cards"].get(f["cards"].get(key) or ""), f["cards"].get("drawing")
    return bool(c and c.get("src") and has_pic(d) and c["src"] != state(d))


def b36(n):
    digits, out = "0123456789abcdefghijklmnopqrstuvwxyz", ""
    while True:
        n, r = divmod(n, 36)
        out = digits[r] + out
        if not n:
            return out


def new_id(b):
    """A new card id, made as the board makes them."""
    while True:
        cid = "c" + b36(int(time.time() * 1000)) + b36(random.randrange(1296))
        if cid not in b["cards"] and not os.path.exists(card_path(cid)):
            return cid


def to_wall(b, cid, text, row=None):
    """A card onto the wall, at the board's next free spot; it takes its frame's text along."""
    c, n = b["cards"][cid], len(b["wall"])
    if not c.get("text") and text:
        c["text"] = text
    if row:
        c["row"] = row
    b["bin"] = [k for k in b["bin"] if k != cid]
    b["wall"] = [k for k in b["wall"] if k != cid] + [cid]
    c["x"], c["y"] = 240 + (n % 6) * 34, 14 + (n % 6) * 26


def put(b, fid, key, cid, src):
    """A new colour picture into the frame fid of row key; the picture that was there goes onto the wall.
    -> the id of that old picture, or None"""
    b["cards"][cid] = {"row": key, "text": "", "src": src}
    where = find_frame(b, fid)
    if not where:                            # the shot was taken out meanwhile: the picture lies on the wall
        to_wall(b, cid, "")
        return None
    s, f = where
    old = f["cards"].get(key)
    f["cards"][key] = cid
    if old and old != cid and old in b["cards"]:
        to_wall(b, old, f.get("text") or s.get("text") or "", key)
        return old
    return None


# ---------- what the model is told, as the board tells it ----------
def picture(cid):
    """A card's picture as the board hands it to the model: 1024 x 576 on white."""
    try:
        from PIL import Image
    except ImportError:
        die("colour and describe need Pillow. Run storyreel with ComfyUI's Python: storyreel.cmd finds it.")
    with Image.open(card_path(cid)) as im:
        pic = im.convert("RGBA").resize((1024, 576), getattr(Image, "Resampling", Image).BILINEAR)
    out = Image.new("RGB", (1024, 576), "white")
    out.paste(pic, (0, 0), pic)
    buf = io.BytesIO()
    out.save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def expand(b, text):
    """The cast's descriptions in place of their names (the board's expand)."""
    cast = b.get("cast") or {}
    if not cast or not text:
        return text or ""
    keys = sorted(cast, key=len, reverse=True)
    return re.sub(r"\b(" + "|".join(keys) + r")\b", lambda m: cast[m.group(1)], text)


def name_of(c):
    """A colour in words, for the model: it does not read #hex (the board's nameOf)."""
    r, g, b = (v / 255 for v in c)
    mx, mn = max(r, g, b), min(r, g, b)
    l, d = (mx + mn) / 2, mx - mn
    sat = d / (1 - abs(2 * l - 1)) if d else 0
    if l < 0.07:
        return "black"
    if l > 0.94:
        return "white"
    if sat < 0.12:
        return "dark grey" if l < 0.3 else "light grey" if l > 0.7 else "grey"
    h = (math.fmod((g - b) / d, 6) if mx == r else (b - r) / d + 2 if mx == g else (r - g) / d + 4) * 60
    if h < 0:
        h += 360
    n = ("red" if h < 15 or h >= 340 else "orange" if h < 45 else "yellow" if h < 70 else "green" if h < 160
         else "blue-green" if h < 200 else "blue" if h < 255 else "violet" if h < 295 else "pink")
    if n in ("orange", "red") and l < 0.4 and sat < 0.75:
        n = "brown"
    elif n == "yellow" and l < 0.4:
        n = "olive"
    return ("very dark " if l < 0.2 else "dark " if l < 0.38 else "pale " if l > 0.78 else "") + ("muted " if sat < 0.35 else "") + n


def plan_words(s):
    """A shot's colour plan as the model is told it: #hex codes in words (the board's planWords)."""
    def words(m):
        h = m.group(0)[1:]
        h = "".join(x * 2 for x in h) if len(h) == 3 else h
        return name_of([int(h[i:i + 2], 16) for i in (0, 2, 4)])
    return re.sub(r"#[0-9a-f]{6}\b|#[0-9a-f]{3}\b", words, s.get("colour") or "", flags=re.I)


# Pictures go to ComfyUI under a name of their own, so a picture the board sends at the same moment does not replace it.
_upload = bs.upload
bs.upload = lambda png, name="board_scribble.png": _upload(png, "storyreel_" + name)


bs.WAIT = 900                                # nobody waits at a page here: a picture may wait behind other work in ComfyUI's queue


def need_engine():
    try:
        q = json.loads(bs.comfy("/queue", timeout=3))
    except Exception:
        die("ComfyUI is not running (%s). Start it with the ComfyUI button in the board, then try again." % bs.COMFY)
    ahead = len(q.get("queue_running", [])) + len(q.get("queue_pending", []))
    if ahead:
        say("ComfyUI is busy with %d other job%s, so this can take longer." % (ahead, "" if ahead == 1 else "s"))


def ask_model(work, body):
    """Runs one of the board's model calls. -> its answer; stops with the reason if it failed."""
    try:
        j = work(body)
    except urllib.error.URLError:
        j = {"error": "ComfyUI is not running (%s). Start it with the ComfyUI button in the board." % bs.COMFY}
    if j.get("error"):
        say("failed")
        die(j["error"])
    return j


# ---------- the commands ----------
def cmd_list(a):
    b, _ = read()
    renders, total = bs.v2_renders(b), sum(s["dur"] for s in b["shots"])
    say("%d shots, %s, %d fps" % (len(b["shots"]), "%d:%02d min" % divmod(round(total), 60) if total >= 60 else "%g s" % total, b.get("fps", 25)))
    say("Rows: " + " | ".join(row_name(r) + ("" if r["type"] == "drawing" else " (%s)" % r["type"]) for r in b["rows"]))
    for r in colour_rows(b):
        say("Look of %s: %s" % (r["name"], r.get("style") or '(none yet: storyreel look "...")'))
    say("")
    head = ["#", "Shot", "Length"] + [row_name(r) for r in b["rows"]] + ["Text"]
    table = []
    for i, s in enumerate(b["shots"], 1):
        beats = s.get("beats") or []
        name = short(s["name"], 22) + (" [%d frames]" % len(beats) if beats else "")
        table.append([str(i), name, "%g s" % s["dur"]] + [mark(b, s, r, renders) for r in b["rows"]] + [short(s.get("text", ""), 60)])
    widths = [max(len(x[k]) for x in [head] + table) for k in range(len(head))]
    for line in [head] + table:
        say("  ".join(x.ljust(w) for x, w in zip(line, widths)).rstrip())
    say("")
    say('"changed": the sketch was changed after the frame was coloured. A split shot shows how many of its frames have one.')


def row_name(r):
    return "Sketch" if r["type"] == "drawing" else r["name"]


def short(text, n):
    text = " ".join(str(text).split())
    return text if len(text) <= n else text[:n - 3].rstrip() + "..."


def mark(b, s, r, renders):
    """What a shot holds in a row, in a word."""
    if r["type"] == "render":
        return "yes" if renders.get(s["id"], {}).get(r["key"]) else "-"
    fr = frames_of(s)
    got = [f for f in fr if has_pic(f["cards"].get(r["key"]))]
    changed = r["type"] == "colour" and any(stale(b, f, r["key"]) for f in got)
    if len(fr) > 1:
        return "%d/%d" % (len(got), len(fr)) + (" changed" if changed else "")
    return "changed" if changed else "yes" if got else "-"


def cmd_look(a):
    b, _ = read()
    named, text = bs.v2_looks(), " ".join(" ".join(a.text).split())
    if not text:
        rows = colour_rows(b)
        if not rows:
            say('No colour row yet. storyreel look "how it is painted" makes one.')
        for r in rows:
            say("%s: %s" % (r["name"], r.get("style") or "(no look yet)"))
        say("")
        say("Named looks (give the name to use one):")
        for k, v in named.items():
            say("  %s: %s" % (k, v))
        return
    match = next((k for k in named if k.lower() == text.lower()), None)
    style, made = named[match] if match else text[:600], []

    def fn(nb):
        rows = colour_rows(nb)
        if a.row or rows:
            r = pick_row(nb, a.row)
        else:                                # the first colour row, named and keyed as the board names a new one
            if len(nb["rows"]) >= 12:
                die("The film has 12 rows already, the most a board can have.")
            used, k, name = {x["name"] for x in nb["rows"]}, 1, "Colour"
            while name in used:
                k += 1
                name = "Colour %d" % k
            key = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")[:30] or "row"
            while any(x["key"] == key for x in nb["rows"]):
                key += "2"
            r = {"key": key, "name": name, "type": "colour", "look": (match or name)[:60], "style": "", "on": True}
            nb["rows"].append(r)
            made.append(name)
        r["style"] = style
        if match:
            r["look"] = match
        return r["name"]
    name = change(fn)
    if made:
        say("Made a colour row: %s." % name)
    say('Row %s is now painted as: "%s"' % (name, style))


def cmd_colour(a):
    b, _ = read()
    row = pick_row(b, a.row)
    if not row.get("style"):
        die('Row %s has no look yet. Give it one: storyreel look "how it is painted"' % row["name"])
    if a.seed < 0:
        die("--seed is a number from 0 up.")
    todo = []                                # (shot, frame)
    if a.rest:
        if a.shots:
            die("Give shots or --rest, not both.")
        todo = [(s, f) for s in b["shots"] for f in frames_of(s) if has_pic(f["cards"].get("drawing")) and not has_pic(f["cards"].get(row["key"]))]
        if not todo:
            say("Every shot with a sketch has a frame in row %s already." % row["name"])
            changed = [label(b, s, f) for s in b["shots"] for f in frames_of(s) if stale(b, f, row["key"])]
            if changed:
                say("These were coloured before their sketch changed: %s. storyreel colour SHOT colours one again." % ", ".join(changed))
            return
    else:
        if not a.shots:
            die("Which shots? For example: storyreel colour 4, or storyreel colour --rest")
        seen = set()
        for arg in a.shots:
            s = find_shot(b, arg)
            if s["id"] in seen:
                continue
            seen.add(s["id"])
            for f in frames_of(s):
                if has_pic(f["cards"].get("drawing")):
                    todo.append((s, f))
                else:
                    say("%s has no sketch yet: nothing to colour." % label(b, s, f))
    if not todo:
        return
    need_engine()
    say("Colouring %d frame%s in row %s:" % (len(todo), "" if len(todo) == 1 else "s", row["name"]))
    for s, f in todo:
        say("  %s ... " % label(b, s, f), end="")
        d = f["cards"]["drawing"]
        text = s.get("text") or "" if f is s else ". ".join(x for x in (s.get("text"), f.get("text")) if x)
        src = state(d)
        j = ask_model(bs.v2_colour, {"image": picture(d), "look": row["style"], "tone": expand(b, s.get("tone", "")),
                                     "text": expand(b, text), "colours": plan_words(s), "seed": a.seed})
        cid = new_id(b)
        bs.v2_card({"id": cid, "image": j["image"]})
        old = change(lambda nb: put(nb, f["id"], row["key"], cid, src))
        say("done in %.1f s%s" % (j.get("seconds", 0), " (its old frame is on the wall now)" if old else ""))


def cmd_describe(a):
    b, _ = read()
    if not a.shots:
        die("Which shot? For example: storyreel describe 4")
    shots = []
    for arg in a.shots:
        s = find_shot(b, arg)
        if s not in shots:
            shots.append(s)
    ready = False
    for s in shots:
        name, old = label(b, s), (s.get("text") or "").strip()
        if s.get("beats"):
            say("%s is split into frames: describe works on whole shots for now." % name)
            continue
        if old and not a.replace:
            say('%s already has a text: "%s". Add --replace to write over it.' % (name, old))
            continue
        cid = s["cards"].get("drawing") if has_pic(s["cards"].get("drawing")) else \
            next((s["cards"][r["key"]] for r in reversed(colour_rows(b)) if has_pic(s["cards"].get(r["key"]))), None)
        if not cid:
            say("%s has no picture yet: nothing to describe." % name)
            continue
        if not ready:
            need_engine()
            ready = True
        say("  %s ... " % name, end="")
        card = b["cards"].get(cid, {})
        j = ask_model(bs.describe, {"image": picture(cid), "sketch": card.get("row") == "drawing" and not card.get("ontop")})
        text = j["text"]
        if not text:
            say("the model cannot tell what it shows." + (" Its text stays as it was." if old else ""))
            continue

        def fn(nb, sid=s["id"]):
            for x in nb["shots"]:
                if x["id"] == sid:
                    x["text"] = text
        change(fn)
        say("%.1f s" % j.get("seconds", 0))
        say('    now: "%s"' % text)
        if old:
            say('    was: "%s"' % old)


def cmd_versions(a):
    """The film's versions, and which one is open."""
    v = bs.versions_state()
    if not v:
        say('This film has one version. storyreel version new "NAME" makes another: a copy to change, while this one stays as it is.')
        return
    for e in v["list"]:
        holds = "%d shots, %d:%02d" % ((e["shots"],) + divmod(int(round(e["dur"])), 60)) if "shots" in e else "cannot be read"
        say("%s %-32s %s" % ("*" if e["id"] == v["open"] else " ", e["name"], holds))
    say("* is open: the commands work on it, and the board shows it.")


def cmd_version(a):
    """new NAME: another cut of the film, a copy of the open version with its own pictures; it opens. use NAME: another
    version opens. Both with the board's own code (versions in board_server.py)."""
    name = " ".join(a.name).strip()
    with bs.V2LOCK:
        bs.versions_mend()
        if a.what == "new":
            out = bs.version_new(name)
        else:
            if not name:
                die("Which version? storyreel versions shows them.")
            v = bs.versions_at(bs.board_dir())
            found = [e for e in v["list"] if name.lower() in (e["name"].lower(), e["id"].lower())] if v else []
            if not found:
                die('There is no version "%s". storyreel versions shows them.' % name)
            out = bs.version_use(found[0]["id"])
    if out.get("error"):
        die(out["error"])
    WROTE[0] = True
    cmd_versions(a)


def cmd_skill(a):
    """Puts the skill page (skills/storyreel/SKILL.md, in the open Agent Skills format) where AI helpers look for skills,
    with this app's folder filled in. Claude Code reads ~/.claude/skills; Codex, and other tools that follow the shared
    convention, read ~/.agents/skills."""
    src = os.path.join(APP, "skills", "storyreel", "SKILL.md")
    try:
        with open(src, encoding="utf-8") as f:
            page = f.read()
    except OSError:
        die("The skill page is missing: " + src)
    if os.name == "nt":
        cmd = os.path.join(APP, "storyreel.cmd")
        bash = "/" + cmd[0].lower() + cmd[2:].replace("\\", "/") if re.match(r"[A-Za-z]:\\", cmd) else cmd   # C:\x -> /c/x, as Git Bash writes it
        run = '- PowerShell: `& "%s" list`\n- cmd: `"%s" list`\n- Git Bash: `"%s" list`' % (cmd, cmd, bash)
    else:
        run = '- `python3 "%s" list` (colour and describe need Pillow)' % os.path.join(APP, "storyreel.py")
    page = page.replace("{{APP}}", APP).replace("{{RUN}}", run)
    home = os.path.expanduser("~")
    if a.to:
        places = [("Your folder", os.path.abspath(a.to))]
    else:
        places = [("Claude Code", os.path.join(home, ".claude", "skills"))] if os.path.isdir(os.path.join(home, ".claude")) else []
        places.append(("Codex and other AI tools", os.path.join(home, ".agents", "skills")))
    for who, folder in places:
        d = os.path.join(folder, "storyreel")
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, "SKILL.md"), "w", encoding="utf-8", newline="\n") as f:
            f.write(page)
        say("%s: %s" % (who, os.path.join(d, "SKILL.md")))
    say("A new session of these tools finds it. Run storyreel skill again after moving the app folder.")


COMMANDS = {"list": cmd_list, "look": cmd_look, "colour": cmd_colour, "color": cmd_colour, "describe": cmd_describe, "skill": cmd_skill,
            "versions": cmd_versions, "version": cmd_version}


def main(argv):
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    if not argv or argv[0] in ("help", "-h", "--help", "/?"):
        say(HELP)
        return
    cmd = argv[0]
    if cmd not in COMMANDS:
        die('There is no command "%s". storyreel help shows the commands.' % cmd)
    p = argparse.ArgumentParser(prog="storyreel " + cmd)
    if cmd == "skill":                       # about the app, not a film
        p.add_argument("--to", help="the skills folder of another AI tool (default: Claude Code's and the shared one)")
        cmd_skill(p.parse_args(argv[1:]))
        return
    p.add_argument("--film", help="the film's folder (default: the film last opened in the board)")
    if cmd in ("look", "colour", "color"):
        p.add_argument("--row", help="which colour row (default: the first one)")
    if cmd == "look":
        p.add_argument("text", nargs="*", help="a named look, or how the row is painted, in your own words")
    if cmd in ("colour", "color"):
        p.add_argument("shots", nargs="*", help="the shots to colour")
        p.add_argument("--rest", action="store_true", help="every shot that has a sketch but no colour frame yet")
        p.add_argument("--seed", type=int, default=1, help="another version of the picture (default 1)")
    if cmd == "version":
        p.add_argument("what", choices=["new", "use"], help="new: another cut of the film, a copy of the open version; use: open another version")
        p.add_argument("name", nargs="*", help="the version's name")
    if cmd == "describe":
        p.add_argument("shots", nargs="*", help="the shots to describe")
        p.add_argument("--replace", action="store_true", help="write over a text the shot already has")
    a = p.parse_args(argv[1:])
    say("Film: " + open_film(a.film))
    try:
        COMMANDS[cmd](a)
    finally:
        if WROTE[0]:
            board_hint()


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except KeyboardInterrupt:
        die("\nStopped. What was finished is saved.")
