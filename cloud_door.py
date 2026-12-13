"""The board's way to the Storyreel cloud.

The cloud is a server that keeps this board's key and the drawing time on it, and passes the pictures on to a graphics
card it rents. The card's own key never leaves that server. A key works like a gift card: the drawing time sits on it,
and whoever has it draws with it, on any computer.

board_server.py loads this file if it is there. cloud.json beside it, made the first time the cloud is switched on,
holds
  key       this board's key: the server makes one, with a few free minutes, the first time the cloud is switched on,
  on        whether the cloud is on (the ComfyUI button at the top of the board switches it),
  old_keys  keys this board used before: Use a Key puts another one in place, and the old one keeps its time,
  server    another cloud server's address, in place of the Storyreel cloud (SERVER below). Not needed otherwise.
Never publish cloud.json: whoever has the key draws with its time.
The server counts the drawing time (the time Live is on in the cloud); the page tells it when Live goes off and, while
Live is on, every ten seconds.
"""
import json
import os
import threading
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG = os.path.join(HERE, "cloud.json")
SERVER = "https://cloud.storyreel.ch"          # the Storyreel cloud. cloud.json may name another server ("server")
WRITE, ASKING = threading.Lock(), threading.Lock()
KNOWN = {"key": "", "time": None, "at": 0.0}  # the drawing time on this board's key, as the server last told it
FRESH = 20                                     # seconds before the board asks the server again (the page asks the board every 3 s)


def config():
    try:
        with open(CONFIG, encoding="utf-8-sig") as f:
            c = json.load(f)
    except (OSError, ValueError):
        c = {}
    if not isinstance(c, dict):
        c = {}
    old = c.get("old_keys") if isinstance(c.get("old_keys"), list) else []
    return {"server": (str(c.get("server") or "").strip() or SERVER).rstrip("/"), "key": str(c.get("key", "")).strip(), "on": bool(c.get("on")),
            "old_keys": [str(k) for k in old if isinstance(k, str)][-20:]}


def save(c):
    if c.get("server") == SERVER:              # the Storyreel cloud is not written down: a later version may move it
        c = {k: v for k, v in c.items() if k != "server"}
    with WRITE:
        tmp = CONFIG + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(c, f, indent=1)
        os.replace(tmp, CONFIG)


def ask(c, path, data=None, key=None, timeout=60):
    """The cloud server's answer, or {"error"} when it cannot be reached. key: a key to ask about instead of the board's own."""
    k = c["key"] if key is None else key
    headers = {"Content-Type": "application/json", "User-Agent": "storyreel-board"}
    if k:
        headers["Authorization"] = "Bearer " + k
    req = urllib.request.Request(c["server"] + path, data=None if data is None else json.dumps(data).encode("utf-8"),
                                 headers=headers, method="GET" if data is None else "POST")
    try:
        j = json.loads(urllib.request.urlopen(req, timeout=timeout).read())
    except urllib.error.HTTPError as e:      # the server says what is wrong in its answer
        try:
            j = json.loads(e.read())
        except ValueError:
            j = {"error": "The cloud answered HTTP %d." % e.code}
    except (urllib.error.URLError, OSError, ValueError):
        return {"error": "Could not reach the cloud right now.", "why": "down"}
    if not isinstance(j, dict):
        return {"error": "The cloud gave an answer the board does not understand."}
    if key is None and k and isinstance(j.get("time"), dict):
        KNOWN.update(key=k, time=j["time"], at=time.time())
    return j


def known_time(c):
    """The drawing time on this board's key, without waiting: an answer older than FRESH is asked for again meanwhile."""
    if not (c["server"] and c["key"]):
        return None
    if KNOWN["key"] != c["key"]:
        KNOWN.update(key=c["key"], time=None, at=0.0)
    if time.time() - KNOWN["at"] > FRESH and ASKING.acquire(blocking=False):
        KNOWN["at"] = time.time()               # also when the server does not answer: not again before FRESH

        def refresh():
            try:
                ask(c, "/time", timeout=10)
            finally:
                ASKING.release()
        threading.Thread(target=refresh, daemon=True).start()
    return KNOWN["time"]


def plug(b):
    """From here on the board draws in the cloud whenever the cloud is switched on, and on this computer otherwise."""
    here_status, here_render = b.board_status, b.render

    def on(c):
        return c["on"] and bool(c["server"]) and bool(c["key"])

    def status():
        c = config()
        buy = c["server"] + "/buy" if c["server"] else ""        # the cloud's page for buying drawing time (in the Drawing time window)
        if on(c):
            here = here_status()                 # this computer's graphics memory: the ComfyUI menu shows it in the cloud too
            return {"running": True, "comfy": True, "cloud": True, "can_cloud": True, "used": here["used"], "total": here["total"], "held": None,
                    "time": known_time(c), "key": c["key"], "buy": buy}
        return dict(here_status(), can_cloud=bool(c["server"]), time=known_time(c), key=c["key"] if c["server"] else "", buy=buy)

    def render(body, prompt, steps, w, h):
        c = config()
        if not on(c):
            return here_render(body, prompt, steps, w, h)
        pictures = [body["image"]] + ([body["figure"]] if body.get("figure") else [])
        for p in pictures:
            b.png_of(p)                          # a PNG, as on this computer
        send = {"pictures": [p.split(",", 1)[1] for p in pictures], "prompt": prompt, "seed": int(body.get("seed", 1)),
                "steps": steps, "w": w, "h": h}
        with b.LOCK:                             # one picture at a time, as on this computer
            t0 = time.time()
            j = ask(c, "/draw", send, timeout=b.WAIT + 60)
        if "error" in j:
            return {"error": j["error"], "why": j.get("why", "")}
        return {"image": j["image"], "seconds": round(time.time() - t0, 2)}

    def wake():
        c = config()
        if not on(c):
            return {"ready": True}
        j = ask(c, "/wake", {}, timeout=b.WAIT + 60)
        return {"error": j["error"], "why": j.get("why", "")} if "error" in j else {"ready": True}

    def keep():
        c = config()
        return {"ok": bool(ask(c, "/keep", {}).get("ok"))} if on(c) else {"ok": True}

    def switch(body):
        c = config()
        if not c["server"]:
            return {"error": "This board has no cloud server in cloud.json."}
        if "key" in body:                        # Use a Key: another key goes in place, someone's gift say
            j = ask(c, "/time", key=str(body.get("key", "")).strip()[:80], timeout=15)
            if "error" in j:
                return {"error": j["error"]}
            if j.get("key") == c["key"]:         # the same key: its time as it is now (after buying, say)
                if isinstance(j.get("time"), dict):
                    KNOWN.update(key=c["key"], time=j["time"], at=time.time())
                return {"on": c["on"], "key": c["key"], "time": j.get("time"), "same": True}
            if on(c):
                ask(c, "/stop", {}, timeout=10)  # the old key's Live time ends here
            if c["key"]:
                c["old_keys"] = (c["old_keys"] + [c["key"]])[-20:]
            c["key"] = j["key"]
            save(c)
            KNOWN.update(key=c["key"], time=j.get("time"), at=time.time())
            return {"on": c["on"], "key": c["key"], "time": j.get("time")}
        want = bool(body.get("on"))
        if want and not c["key"]:                # the first time: the server makes this board's key, with a few free minutes
            j = ask(c, "/key", {}, timeout=15)
            if "error" in j:
                return {"error": j["error"]}
            c["key"] = j["key"]
            save(c)
            KNOWN.update(key=c["key"], time=j["time"], at=time.time())
            if j["time"]["used"] >= j["time"]["bought"]:
                return {"error": j.get("note") or "This key has no drawing time on it."}
        if not want and on(c):
            ask(c, "/stop", {}, timeout=10)      # Live is off: the server stops counting
        c["on"] = want
        save(c)
        return {"on": want}

    def add_drawn(body):
        """While Live is on in the cloud the page says so every ten seconds; the server counts the time itself."""
        c = config()
        if on(c):
            return {"time": ask(c, "/tick", {}, timeout=10).get("time")}
        return {"time": known_time(c)}

    b.board_status, b.render, b.wake, b.keep, b.cloud_switch, b.drawn = status, render, wake, keep, switch, add_drawn
