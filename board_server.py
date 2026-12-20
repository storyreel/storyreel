# -*- coding: utf-8 -*-
"""Storyboard board: a film as a strip of shots over its music, each shot a rough sketch that the image model completes.

    python board_server.py        then open http://127.0.0.1:8190

A tiny local server (this machine only). It serves the pages (board.html at / with board.css and the scripts in js/, sheet.html at
/sheet, setup.html at /setup), keeps the board of the open project, and passes drawings to the ComfyUI server on 127.0.0.1:8188 (Flux.2
Klein 4B edit, no custom nodes). The browser never talks to ComfyUI itself, so ComfyUI needs no CORS switch.

A project is any folder. What the board keeps in it:
    storyboard/board.json         the film: shots, rows, sheets on the wall, the bin, script and music settings
    storyboard/cards/<id>.png     one picture per sheet (a sketch, a completed drawing, a colour frame)
    storyboard/export/            the video, the After Effects script, the audio plan
    music/                           the film's track, and music/parts/ for music made in parts (a take removed on the
                                     Music page goes into music/parts/removed/)
    shots/<shot id>/<row>/           what a render row shows: pictures or videos another program made. The board makes
                                     these folders and reads them; it never writes, moves or deletes a file in them

A project made with the first version of the board (storyboard/board.json, storyboard/scribbles/ ...) is brought over the first time it is opened: its board.json is set aside as storyboard/board_first_version.json, its
pictures are copied into storyboard/cards/, and its other old files are read once and never changed. See v2_import.
A board made in between, in storyboard/v2/, is moved up into storyboard/ when it is first read (see move_v2_up).
"""
import base64
import hashlib
import json
import os
import re
import shutil
import socket
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
# The app and the film are separate. A project is any folder; the board keeps its data in two folders inside it:
# storyboard/ and music/. ROOT is the open project, None until one is chosen; use_project() switches it.
# Settings (ComfyUI folder, recent projects) stay next to the app.
ROOT = None
COMFY = "http://127.0.0.1:8188"
SETTINGS = os.path.join(HERE, "board_settings.json")  # {"comfy_dir": folder of the portable ComfyUI}, set on the /setup page
MODELS = (("diffusion_models", "flux-2-klein-4b-fp8.safetensors"), ("text_encoders", "qwen_3_4b.safetensors"),
          ("vae", "flux2-vae.safetensors"))
# the addresses ComfyUI's own template gave on 2026-11-30; used when no ComfyUI folder is set yet
MODEL_URLS = {
    "flux-2-klein-4b-fp8.safetensors": "https://huggingface.co/black-forest-labs/FLUX.2-klein-4b-fp8/resolve/main/flux-2-klein-4b-fp8.safetensors",
    "qwen_3_4b.safetensors": "https://huggingface.co/Comfy-Org/z_image_turbo/resolve/main/split_files/text_encoders/qwen_3_4b.safetensors",
    "flux2-vae.safetensors": "https://huggingface.co/Comfy-Org/flux2-dev/resolve/main/split_files/vae/flux2-vae.safetensors",
}
# Optional feature: describe a drawing in words (ComfyUI's built-in TextGenerate node with the official Qwen3-VL file,
# as in its template "llm_qwen3vl_text_gen"). Tested 2026-11-30: 4.5 s for the first picture.
VL = ("text_encoders", "qwen3vl_4b_fp8_scaled.safetensors")
MODEL_URLS[VL[1]] = "https://huggingface.co/Comfy-Org/Qwen3-VL/resolve/main/text_encoders/qwen3vl_4b_fp8_scaled.safetensors"
# Optional feature: music for the animatic (ACE-Step 1.5, as in ComfyUI's template "ACE-Step 1.5 Music Generation AIO").
SONG = ("checkpoints", "ace_step_1.5_turbo_aio.safetensors")
MODEL_URLS[SONG[1]] = "https://huggingface.co/Comfy-Org/ace_step_1.5_ComfyUI_files/resolve/main/checkpoints/ace_step_1.5_turbo_aio.safetensors"
# Optional feature: the same music with the larger model (ACE-Step 1.5 XL SFT, as in ComfyUI's template
# "audio_ace_step1_5_xl_sft"): 50 steps instead of 8, so every variation takes longer.
SONG_HQ = (("diffusion_models", "acestep_v1.5_xl_sft_bf16.safetensors"), ("text_encoders", "qwen_0.6b_ace15.safetensors"),
           ("text_encoders", "qwen_4b_ace15.safetensors"), ("vae", "ace_1.5_vae.safetensors"))
for _folder, _name in SONG_HQ:
    MODEL_URLS[_name] = "https://huggingface.co/Comfy-Org/ace_step_1.5_ComfyUI_files/resolve/main/split_files/%s/%s" % (_folder, _name)
FEATURES = (("Complete drawings", False, MODELS), ("Describe a drawing in words", True, (VL,)), ("Create music", True, (SONG,)),
            ("Create music, high quality", True, SONG_HQ))  # name, optional, files
# Setup's Install button fetches ComfyUI and the model files from their official places, and from nowhere else.
COMFY_7Z = "https://github.com/Comfy-Org/ComfyUI/releases/latest/download/ComfyUI_windows_portable_nvidia.7z"
COMFY_BYTES = (2049102226, 4600000000)       # the download, and about what it unpacks to (v0.48.0, 2026-12-11)
FETCH_FROM = ("https://huggingface.co/", "https://github.com/Comfy-Org/ComfyUI/")
# how large each model file was on 2026-12-11: for the sums Setup shows; a download counts what really comes
MODEL_BYTES = {
    "flux-2-klein-4b-fp8.safetensors": 4070624520, "qwen_3_4b.safetensors": 8044982048, "flux2-vae.safetensors": 336213556,
    "qwen3vl_4b_fp8_scaled.safetensors": 5242467968, "ace_step_1.5_turbo_aio.safetensors": 10025478736,
    "acestep_v1.5_xl_sft_bf16.safetensors": 9974719930, "qwen_0.6b_ace15.safetensors": 1191588248,
    "qwen_4b_ace15.safetensors": 8379154232, "ace_1.5_vae.safetensors": 337431732,
}
ASK = ("Describe this storyboard panel in one plain sentence for a film script: who or what is in it, what happens, "
       "and the setting. No preamble.")
# A rough sketch gets a question of its own. Tried on 2026-12-17 with 42 sketches: clear ones are read right, and where
# the model cannot tell it says so, instead of making something up.
ASK_SKETCH = ("This is a rough storyboard sketch. Its subject can be anything: people, animals, plants, buildings, vehicles, "
              "landscapes. Do not assume that an upright shape is a person. Say what is seen in one short plain sentence of at "
              "most 15 words that starts with the main subject. Describe the scene as if it were real, not as a drawing. If you "
              "cannot tell what it shows, answer only: unclear.")
# The form in which Qwen3-VL knows a question about a picture. ComfyUI's own form adds an empty "thinking" part that this
# model does not know, and then now and then no words came back (seen with ComfyUI 0.33.1).
CHAT = "<|im_start|>user\n<|vision_start|><|image_pad|><|vision_end|>%s<|im_end|>\n<|im_start|>assistant\n"
TEMPLATE = os.path.join("python_embeded", "Lib", "site-packages", "comfyui_workflow_templates_json", "templates",
                        "image_flux2_klein_image_edit_4b_distilled.json")
SAVE = BOARD = COLOUR = PARTS = ""


def use_project(path):
    """Points the board at a project folder. Nothing is created until the board is first opened there."""
    global ROOT, SAVE, BOARD, COLOUR, PARTS
    ROOT = os.path.normpath(path)
    PARTS = os.path.join(ROOT, "music", "parts")
    # where the first version of the board kept a film; only read, to bring such a project over (v2_import)
    SAVE = os.path.join(ROOT, "storyboard", "scribbles")
    BOARD = os.path.join(ROOT, "storyboard", "board_first_version.json")   # the first version's board.json, once set aside
    COLOUR = os.path.join(ROOT, "storyboard", "colour")


PORT = 8190
SERVED = ("storyboard", "music", "shots")  # the only project folders the page may read
TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
         ".mp4": "video/mp4", ".webm": "video/webm", ".wav": "audio/wav", ".mp3": "audio/mpeg"}
VIDEO = (".mp4", ".webm")
SHOWN = (".png", ".jpg", ".jpeg", ".webp") + VIDEO   # what a render row can show
ID = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
SIZES = {"fast": (512, 288), "normal": (768, 432), "fine": (1024, 576)}
LOOKS = {
    "pencil": "Turn this rough scribble into a finished storyboard panel: a loose black pencil line drawing on white paper, "
              "confident sketchy lines, a little hatching for shadow.",
    "ink": "Turn this rough scribble into a finished storyboard panel: a clean black ink line drawing on white paper, "
           "clear outlines of even weight, no shading.",
    "tone": "Turn this rough scribble into a finished storyboard panel: black pencil lines on white paper with flat grey "
            "marker tones for shadow and depth, three grey values.",
}
KEEP = (" Keep every line the artist drew where it is and build on it; draw out what is only hinted and add the rest of "
        "the scene. No colour, no text, no frame.")
# Drawing on top of a finished panel: without this the model treats the panel as done and wipes the new lines.
# The page draws the new strokes in blue so they can be told apart.
# Tested 2026-11-30: the model only keeps an addition that the text names (a blue circle alone is erased, "a sun"
# plus the blue circle is drawn at that spot). So the panel text has to mention what the new lines are.
ONTOP = ("Add to this black %s: %s. The blue lines mark where each new thing goes and how big it is: draw it there in "
         "black in the same style as the rest, replacing the blue lines. Leave the rest of the drawing unchanged. "
         "No blue, no text, no frame.")
MEDIUM = {"pencil": "pencil line drawing", "ink": "ink line drawing", "tone": "pencil drawing with grey marker tones"}
LOCK = threading.Lock()
WAIT = 180                                   # seconds a picture may take, its time in ComfyUI's queue included (storyreel.py waits longer)
# The open project is not switched while a request is still at work on it: what that request writes would land in the
# folder of the other film. Requests count themselves in and out (AtWork); open_project() waits until none is left.
GATE, AT_WORK = threading.Condition(), [0]


class AtWork:
    def __enter__(self):
        with GATE:
            AT_WORK[0] += 1

    def __exit__(self, *a):
        with GATE:
            AT_WORK[0] -= 1
            GATE.notify_all()


# a new project: one shot of two bars (120 bpm, 4/4, so a bar is 2 s)
DEFAULT = {"music": "", "bpm": 120, "beats_per_bar": 4, "shots": [{"id": "shot1", "name": "Shot 1", "dur": 4, "prompt": ""}]}
MUSIC_ROWS = 5                           # the most music rows on the Music page; they play together


# ---------- small things the board needs ----------
def parts_of(b):
    """The music parts of a board, checked: the film's music is made in pieces, each a clip on one of the Music page's
    rows. at: the shot its clip starts in; pick: the chosen take, a file in music/parts/; t and len: where its clip
    starts in the film and how long it is (s); row: its music row (0 is the first); off: where in its take the clip
    begins (s). A part from before the music rows has no t, len, row or off: the page lays it out from at."""
    parts = []
    for q in b.get("parts", []) if isinstance(b.get("parts"), list) else []:
        pid = str(q.get("id", ""))
        if ID.match(pid) and len(parts) < 12:
            pick = str(q.get("pick", ""))
            p = {"id": pid, "name": str(q.get("name", ""))[:40], "at": str(q.get("at", ""))[:60], "text": str(q.get("text", ""))[:1000],
                 "key": str(q.get("key", ""))[:20], "from": q.get("from") if q.get("from") in ("full", "end") else "start",
                 "vol": max(0.1, min(1.0, float(q.get("vol", 1)))),
                 "pick": pick if pick.startswith("music/parts/") and ".." not in pick else ""}
            for k in ("t", "len", "off"):
                v = q.get(k)
                if isinstance(v, (int, float)) and not isinstance(v, bool) and 0 <= v < 86400:
                    p[k] = round(float(v), 4)
            r = q.get("row")
            if isinstance(r, int) and not isinstance(r, bool) and 0 <= r < MUSIC_ROWS:
                p["row"] = r
            parts.append(p)
    return parts


def read_board():
    """The board file of a project made with the first version of the board, as it is. Only read, never written."""
    with open(BOARD, encoding="utf-8") as f:
        return json.load(f)


def link(path):
    rel = os.path.relpath(path, ROOT).replace("\\", "/")
    return {"url": "/file/" + urllib.parse.quote(rel) + "?v=%d" % os.stat(path).st_mtime_ns,
            "kind": "video" if path.lower().endswith(VIDEO) else "image"}


def music_list():
    d = os.path.join(ROOT, "music")
    return sorted("music/" + n for n in os.listdir(d) if n.lower().endswith((".wav", ".mp3"))) if os.path.isdir(d) else []


# ---------- drawing ----------
def workflow(image, prompt, seed, steps, w, h, figure=None):
    """figure: a second reference picture (a figure to draw into the first), handed to the model after the first."""
    wf = workflow_one(image, prompt, seed, steps, w, h)
    if figure:
        wf["40"] = {"class_type": "LoadImage", "inputs": {"image": figure}}
        wf["41"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["40", 0], "vae": ["3", 0]}}
        wf["42"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["10", 0], "latent": ["41", 0]}}
        wf["43"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["11", 0], "latent": ["41", 0]}}
        wf["16"]["inputs"]["positive"], wf["16"]["inputs"]["negative"] = ["42", 0], ["43", 0]
    return wf


def workflow_one(image, prompt, seed, steps, w, h):
    return {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "flux-2-klein-4b-fp8.safetensors", "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": "qwen_3_4b.safetensors", "type": "flux2", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": "flux2-vae.safetensors"}},
        "4": {"class_type": "LoadImage", "inputs": {"image": image}},
        "7": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": prompt}},
        "8": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["7", 0]}},
        "9": {"class_type": "VAEEncode", "inputs": {"pixels": ["4", 0], "vae": ["3", 0]}},
        "10": {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["7", 0], "latent": ["9", 0]}},
        "11": {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["8", 0], "latent": ["9", 0]}},
        "12": {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": w, "height": h, "batch_size": 1}},
        "13": {"class_type": "Flux2Scheduler", "inputs": {"steps": steps, "width": w, "height": h}},
        "14": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler"}},
        "15": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
        "16": {"class_type": "CFGGuider", "inputs": {"model": ["1", 0], "positive": ["10", 0], "negative": ["11", 0], "cfg": 1}},
        "17": {"class_type": "SamplerCustomAdvanced", "inputs": {"noise": ["15", 0], "guider": ["16", 0], "sampler": ["14", 0],
                                                                 "sigmas": ["13", 0], "latent_image": ["12", 0]}},
        "18": {"class_type": "VAEDecode", "inputs": {"samples": ["17", 0], "vae": ["3", 0]}},
        "19": {"class_type": "PreviewImage", "inputs": {"images": ["18", 0]}},
    }


def comfy(path, data=None, timeout=10):
    req = urllib.request.Request(COMFY + path, data=None if data is None else json.dumps(data).encode("utf-8"),
                                 headers={"Content-Type": "application/json"} if data is not None else {})
    return urllib.request.urlopen(req, timeout=timeout).read()


def upload(png, name="board_scribble.png"):
    """Hand the drawing to ComfyUI through its own upload door, so the board needs no path into ComfyUI."""
    b = "----board%d" % time.time_ns()
    body = (('--%s\r\nContent-Disposition: form-data; name="image"; filename="%s"\r\nContent-Type: image/png\r\n\r\n' % (b, name)).encode()
            + png + ('\r\n--%s\r\nContent-Disposition: form-data; name="overwrite"\r\n\r\ntrue\r\n--%s--\r\n' % (b, b)).encode())
    req = urllib.request.Request(COMFY + "/upload/image", data=body, headers={"Content-Type": "multipart/form-data; boundary=" + b})
    return json.loads(urllib.request.urlopen(req, timeout=20).read())["name"]


# ---------- setup ----------
def settings():
    s = {"comfy_dir": "", "project": "", "open_as": ""}
    recent = []
    try:
        with open(SETTINGS, encoding="utf-8") as f:
            raw = json.load(f)
        s.update({k: str(v) for k, v in raw.items() if k in s})
        if s["comfy_dir"] and not os.path.isabs(s["comfy_dir"]):   # saved as a path from the board's own folder: see write_settings
            s["comfy_dir"] = os.path.normpath(os.path.join(HERE, s["comfy_dir"]))
        recent = [str(v) for v in raw.get("recent", []) if isinstance(v, str)][:12]
    except (OSError, ValueError, AttributeError):
        pass
    if not s["comfy_dir"] and comfy_there(os.path.join(HERE, "ComfyUI_windows_portable")):
        s["comfy_dir"] = os.path.join(HERE, "ComfyUI_windows_portable")   # none saved, but one stands where Install puts it
    s["recent"] = recent                     # project folders opened before, newest first
    return s


def write_settings(s):
    # A ComfyUI folder inside the board's own folder (Install puts it there) is saved as its path from that folder,
    # not as a full path: the board's folder may be moved, renamed or copied, and a full path would lead nowhere then.
    s = dict(s)
    d = s.get("comfy_dir") or ""
    try:
        rel = os.path.relpath(d, HERE) if os.path.isabs(d) else ""
    except ValueError:                       # a folder on another drive
        rel = ""
    if rel and rel != ".." and not rel.startswith(".." + os.sep) and not os.path.isabs(rel):
        s["comfy_dir"] = rel
    with open(SETTINGS, "w", encoding="utf-8") as f:
        json.dump(s, f, indent=1)


def open_as(choice=None):
    """How start_board.bat opens the board: "window" (a window of its own, made by Edge) or "tab" (a tab in the usual
    browser). The board's Colours menu sets it (js/app.js); the start file reads it from board_settings.json."""
    s = settings()
    if choice is not None:
        s["open_as"] = "tab" if choice == "tab" else "window"
        write_settings(s)
    return "tab" if s["open_as"] == "tab" else "window"


def comfy_files(d):
    return os.path.join(d, "python_embeded", "python.exe"), os.path.join(d, "ComfyUI", "main.py")


CARD = {"asked": 0.0, "card": None}          # this computer's graphics card: it does not change while the board runs


def card():
    """The NVIDIA graphics card as its driver names it, {"name", "gb"}; None when the driver's own tool finds none."""
    if CARD["card"] is None and time.time() - CARD["asked"] > 60:   # none found: ask again in a minute, not every time Setup looks
        CARD["asked"] = time.time()
        try:
            name, mem = quiet(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"], 3).splitlines()[0].rsplit(",", 1)
            CARD["card"] = {"name": name.strip(), "gb": round(int(mem) / 1024)}
        except Exception:
            pass
    return CARD["card"]


def comfy_there(d):
    return bool(d) and all(os.path.isfile(p) for p in comfy_files(d))


def chosen_folder(v):
    """The ComfyUI folder as typed or picked in Setup. Someone who picks the folder they unpacked ComfyUI into means the
    ComfyUI_windows_portable inside it."""
    v = str(v).strip().strip('"')
    v = os.path.normpath(v) if v else ""
    inside = os.path.join(v, "ComfyUI_windows_portable") if v else ""
    return inside if not comfy_there(v) and comfy_there(inside) else v


def model_links(d, folder_ok):
    """Where each model file comes from: the addresses in ComfyUI's own template when ComfyUI is there, else the ones above."""
    links = dict(MODEL_URLS)
    if folder_ok:  # the official download addresses are written in ComfyUI's own template
        try:
            def walk(o):
                if isinstance(o, dict):
                    if "url" in o and "name" in o and "directory" in o:
                        links[o["name"]] = o["url"]
                    for v in o.values():
                        walk(v)
                elif isinstance(o, list):
                    for v in o:
                        walk(v)
            with open(os.path.join(d, TEMPLATE), encoding="utf-8") as f:
                walk(json.load(f))
        except (OSError, ValueError):
            pass
    return links


def setup_state():
    d = settings()["comfy_dir"]
    folder_ok = comfy_there(d)
    job, target = INSTALL, d if folder_ok else install_target(d)
    fetching = job["on"] and job["step"] == "get"
    out = {"comfy_dir": d, "folder_ok": folder_ok, "running": False, "gpu": "", "card": card(), "models": [],
           # for Install: where ComfyUI goes, the room on that disk, how much of ComfyUI is fetched, and what Install does now
           "target": target, "free": disk_free(target),
           "comfy": {"get": COMFY_BYTES[0], "size": COMFY_BYTES[1],
                     "part": 0 if folder_ok else job["done"] if fetching and job["now"] == "ComfyUI" else bytes_of(target + ".7z") or bytes_of(target + ".7z.part")},
           "install": dict({k: job[k] for k in ("on", "things", "now", "file", "step", "done", "total", "error")},
                           stopping=job["on"] and job["stop"].is_set())}
    try:
        if not comfy_listens():              # off: say so at once, a refused connection takes two seconds to give up on Windows
            raise OSError("ComfyUI is off")
        dev = json.loads(comfy("/system_stats", timeout=3)).get("devices", [{}])[0]
        out["running"] = True
        out["gpu"] = "%s, %.0f GB" % (str(dev.get("name", "")).split(" : ")[0].replace("cuda:0 ", ""), dev.get("vram_total", 0) / 2 ** 30)
    except Exception:
        pass
    links = model_links(d, folder_ok)
    for feature, optional, folder, name in ((f, o, a, b) for f, o, files in FEATURES for a, b in files):
        have = None  # None = cannot tell yet
        if out["running"]:
            try:
                have = name in json.loads(comfy("/models/" + folder, timeout=5))
            except Exception:
                pass
        if have is None and folder_ok:
            have = os.path.isfile(os.path.join(d, "ComfyUI", "models", folder, name))
        part = 0 if have or not folder_ok else job["done"] if fetching and job["file"] == name else \
            bytes_of(os.path.join(d, "ComfyUI", "models", folder, name) + ".part")
        out["models"].append({"feature": feature, "optional": optional, "folder": folder, "name": name, "have": have,
                              "url": links.get(name, ""), "size": MODEL_BYTES.get(name, 0), "part": part})
    return out


# ---------- install: Setup fetches ComfyUI and the model files ----------
# Everything is fetched under a name that ends in .part and gets its real name once all of it is there. So a file or a
# folder under its real name is whole, and a download that stopped goes on where it was: after Pause, after a
# connection that dropped, after the board was closed. Nothing here needs more than Python and the tar of Windows.
INSTALL = {"on": False, "things": [], "now": "", "file": "", "step": "", "done": 0, "total": 0, "error": "",
           "stop": threading.Event(), "lock": threading.Lock()}


class Paused(Exception):
    """Install was paused. What is there stays, and the next Install goes on from it."""


class Stopped(Exception):
    """Install cannot go on. Its text is the line Setup shows."""


def install_target(d):
    """Where Install puts ComfyUI for the folder chosen in Setup: the folder itself while it is empty or not there yet,
    else a new folder inside it. With no folder chosen: a folder inside the board's own."""
    d = d or os.path.join(HERE, "ComfyUI_windows_portable")
    try:
        if os.path.dirname(d) == d or (os.path.isdir(d) and os.listdir(d)):   # a whole drive, or a folder that holds other things
            return os.path.join(d, "ComfyUI_windows_portable")
    except OSError:
        pass
    return d


def disk_free(path):
    """The free bytes on the disk a folder is on, or will be on; None if that cannot be told."""
    import shutil
    p = os.path.abspath(path)
    while not os.path.isdir(p):
        up = os.path.dirname(p)
        if up == p:
            return None
        p = up
    try:
        return shutil.disk_usage(p).free
    except OSError:
        return None


def bytes_of(path):
    """The size of a file; 0 if it is not there."""
    try:
        return os.path.getsize(path)
    except OSError:
        return 0


def clear_folder(path):
    """Removes a half unpacked folder. Plain removing gives up on a read-only file, and on a path longer than the 260
    characters of Windows: ComfyUI's own files reach 160, and the path of its folder comes on top."""
    import shutil
    import stat

    def again(remove, p, _):                 # a read-only file: make it writable, then remove it
        try:
            os.chmod(p, stat.S_IWRITE)
            if remove in (os.unlink, os.rmdir):
                remove(p)
        except OSError:
            pass
    if os.name == "nt" and not path.startswith("\\\\"):
        path = "\\\\?\\" + os.path.abspath(path)   # under this prefix Windows takes long paths
    shutil.rmtree(path, **{"onexc" if sys.version_info >= (3, 12) else "onerror": again})


def fetch(url, dest, size=0):
    """Fetches one file for Install to dest + ".part"; it gets its real name once all of it is there."""
    import errno
    from http.client import HTTPException
    st, part, fails = INSTALL, dest + ".part", 0
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    while True:                              # a connection that drops is taken up again where it stopped
        have = start = bytes_of(part)
        why = "the connection dropped"
        st.update(done=have, total=max(size, have))
        try:
            head = {"User-Agent": "Storyreel"}
            if have:
                head["Range"] = "bytes=%d-" % have
            with urllib.request.urlopen(urllib.request.Request(url, headers=head), timeout=30) as r:
                if have and r.status != 206:  # the whole file comes again: start it over
                    have = 0
                total = have + int(r.headers.get("Content-Length") or 0)
                st.update(done=have, total=total)
                with open(part, "ab" if have else "wb") as f:
                    while True:
                        if st["stop"].is_set():
                            raise Paused()
                        piece = r.read(1 << 16)
                        if not piece:
                            break
                        f.write(piece)
                        have += len(piece)
                        st["done"] = have
            if have >= total:
                return os.replace(part, dest)
        except urllib.error.HTTPError as e:
            if e.code == 416 and have:       # nothing comes after what is there: the file was whole already
                return os.replace(part, dest)
            if e.code in (401, 403, 404, 410):
                raise Stopped("%s could not be fetched: its address answered %d. The list of files below has the links to get it by hand."
                              % (os.path.basename(dest), e.code))
            why = "the server answered %d" % e.code
        except (OSError, HTTPException) as e:  # no connection, a timeout, a full disk
            if getattr(e, "errno", None) == errno.ENOSPC:
                raise Stopped("The disk is full. Make room, then press Install to go on.")
            reason = getattr(e, "reason", e)
            why = "no connection to the internet" if isinstance(reason, socket.gaierror) else \
                "the connection stood still" if isinstance(reason, TimeoutError) else "the connection dropped"
        fails = 0 if have > start else fails + 1   # as long as something comes, it keeps trying
        if fails == 5:
            raise Stopped("The download stopped: %s. Press Install to go on where it stopped." % why)
        if st["stop"].wait(2 * (fails + 1)):
            raise Paused()


def unpack(arch, target):
    """Unpacks ComfyUI's portable build with the tar that Windows brings, without its top folder, into target + ".part";
    that folder gets the target's name once all of it is there."""
    import subprocess
    import tempfile
    st, part = INSTALL, target + ".part"
    tar = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "tar.exe")
    by_hand = "Unpack %s by hand with 7-Zip, then choose the unpacked folder above." % arch
    try:                                     # Windows 11 brings a tar that reads 7z archives; an older tar has no LZMA
        able = "liblzma" in quiet([tar, "--version"])
    except Exception:
        able = False
    if not able:
        raise Stopped("This Windows cannot unpack ComfyUI by itself. " + by_hand)
    clear_folder(part)                       # a half unpacked folder from before
    try:
        os.makedirs(part)
    except OSError:                          # still held, perhaps by an unpacking that a closed board left running
        raise Stopped("The folder %s is still in use. Press Install again in a few minutes." % part)
    with tempfile.TemporaryFile() as said:
        p = subprocess.Popen([tar, "-xf", arch, "-C", part, "--strip-components=1"], stdout=subprocess.DEVNULL, stderr=said,
                             stdin=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        while p.poll() is None:
            if st["stop"].wait(0.5):
                p.kill()
                p.wait()
                raise Paused()
        said.seek(0)
        words = said.read().decode("utf-8", "replace").strip().splitlines()
    if p.returncode != 0 or not comfy_there(part):
        clear_folder(part)
        all_said = " ".join(words)
        if "space left" in all_said:
            raise Stopped("The disk is full. Make room, then press Install to go on.")
        if any(w in all_said for w in ("Seek error", "Decompression failed", "Truncated", "Damaged", "CRC")):
            try:                             # the download itself is damaged: the next Install fetches it again
                os.remove(arch)
            except OSError:
                pass
            raise Stopped("The download of ComfyUI arrived damaged. Press Install to fetch it again.")
        raise Stopped("Windows could not unpack ComfyUI%s. %s" % (" (%s)" % words[0][:160] if words else "", by_hand))
    for attempt in range(10):                # a virus scanner may still hold a file for a moment
        try:
            if os.path.isdir(target):
                os.rmdir(target)             # empty: install_target() names another folder when this one holds things
            os.rename(part, target)
            break
        except OSError:
            if attempt == 9:
                raise Stopped("ComfyUI is unpacked in %s, but the folder could not get its name. Rename it to %s by hand, then choose it above."
                              % (part, os.path.basename(target)))
            time.sleep(1)
    try:
        os.remove(arch)
    except OSError:
        pass


def install_run(things, target, there):
    st = INSTALL
    try:
        if not there:                        # ComfyUI first: the model files go into its folder
            st.update(now="ComfyUI", file="", step="get")
            arch = target + ".7z"
            if not os.path.isfile(arch):
                fetch(COMFY_7Z, arch, COMFY_BYTES[0])
            st.update(step="unpack", done=0, total=0)
            unpack(arch, target)
            s = settings()
            s["comfy_dir"] = target
            write_settings(s)
        links = model_links(target, True)
        for feature, _, files in FEATURES:
            for folder, name in files if feature in things else ():
                dest = os.path.join(target, "ComfyUI", "models", folder, name)
                if not os.path.isfile(dest):
                    url = links.get(name, "")
                    st.update(now=feature, file=name, step="get", done=0, total=0)
                    fetch(url if url.startswith(FETCH_FROM) else MODEL_URLS[name], dest, MODEL_BYTES.get(name, 0))
    except Paused:
        pass
    except Stopped as e:
        st["error"] = str(e)
    except Exception as e:
        st["error"] = "Install stopped: %s: %s" % (type(e).__name__, e)
    finally:
        st.update(on=False, now="", file="", step="", done=0, total=0)


def install(body):
    """Setup's Install button: fetches what is ticked there, in a thread of its own, so Setup and the board stay free."""
    st = INSTALL
    with st["lock"]:
        if not st["on"]:
            s = settings()
            if "comfy_dir" in body:          # the folder as it stands in Setup's field, perhaps typed a moment ago
                s["comfy_dir"] = chosen_folder(body["comfy_dir"])
                write_settings(s)
            d = s["comfy_dir"]
            there = comfy_there(d)
            target = d if there else install_target(d)
            things = [f for f, _, _ in FEATURES if f in body.get("things", [])]
            need = 0 if there else max(0, COMFY_BYTES[0] - (bytes_of(target + ".7z") or bytes_of(target + ".7z.part"))) + COMFY_BYTES[1]
            for folder, name in ((a, b) for f, _, files in FEATURES if f in things for a, b in files):
                dest = os.path.join(target, "ComfyUI", "models", folder, name)
                need += 0 if os.path.isfile(dest) else max(0, MODEL_BYTES.get(name, 0) - bytes_of(dest + ".part"))
            free = disk_free(target)
            st["error"] = ""
            if free is not None and need > free:
                st["error"] = "Not enough room on this disk: %d GB needed, %d GB free." % (-(-need // 2 ** 30), free // 2 ** 30)
            elif things or not there:
                st.update(on=True, things=([] if there else ["ComfyUI"]) + things, now="", file="", step="", done=0, total=0)
                st["stop"].clear()
                threading.Thread(target=install_run, args=(things, target, there), daemon=True).start()
    return setup_state()


def install_stop():
    """Setup's Pause: what is fetched so far stays, and the next Install goes on from it."""
    st = INSTALL
    st["stop"].set()
    for _ in range(20):                      # it ends between two pieces of a download: wait for that a moment
        if not st["on"]:
            break
        time.sleep(0.1)
    return setup_state()


def comfy_listens():
    """A quick look whether anything listens where ComfyUI should: on Windows a refused connection takes two seconds to give up."""
    u = urllib.parse.urlsplit(COMFY)
    try:
        socket.create_connection((u.hostname, u.port), timeout=0.5).close()
        return True
    except OSError:
        return False


COMFY_PROC = [None]                          # the ComfyUI this server started


def start_comfy():
    d = settings()["comfy_dir"]
    py, main = comfy_files(d)
    if not (d and os.path.isfile(py) and os.path.isfile(main)):
        return {"error": "Set the ComfyUI folder first."}
    p = COMFY_PROC[0]
    if comfy_listens() or (p is not None and p.poll() is None):   # running, or still starting: a second one would only fail on the same port
        return {"started": True}
    import subprocess
    log = open(os.path.join(HERE, "comfy.log"), "ab")
    # the portable build's own start line; local only, no --listen
    try:
        COMFY_PROC[0] = subprocess.Popen([py, "-s", os.path.join("ComfyUI", "main.py"), "--windows-standalone-build", "--disable-auto-launch"],
                         cwd=d, stdout=log, stderr=log, stdin=subprocess.DEVNULL,
                         creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0))
    except OSError:                          # a python.exe that is broken or only half unpacked
        log.close()
        return {"error": "ComfyUI did not start: the python.exe in its folder could not be run."}
    return {"started": True}


def quiet(cmd, timeout=5):
    import subprocess
    return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, stdin=subprocess.DEVNULL,
                          creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout


def stop_comfy():
    """Ends the program that listens on 127.0.0.1:8188, and only if it answers as ComfyUI."""
    try:
        if "comfyui_version" not in json.loads(comfy("/system_stats", timeout=3)).get("system", {}):
            return {"error": "The program on port 8188 does not answer as ComfyUI; not touching it."}
    except Exception:
        return {"stopped": True}  # nothing is running
    pids = set()
    for line in quiet(["netstat", "-ano", "-p", "TCP"]).splitlines():
        p = line.split()
        if len(p) >= 5 and p[1].endswith(":8188") and p[3] == "LISTENING" and p[4].isdigit():
            pids.add(p[4])
    if not pids:
        return {"error": "Could not find the ComfyUI process."}
    for pid in pids:
        quiet(["taskkill", "/PID", pid, "/T", "/F"], timeout=10)
    return {"stopped": True}


def wake():
    """Live was pressed while the pictures are made in the cloud: returns once a card is ready. This board has no cloud
    yet, so there is nothing to wake."""
    return {"ready": True}


def keep():
    """While Live is on in the cloud and no picture is being made, the page asks for this every few seconds: a tiny job
    that keeps the card from stopping. This board has no cloud, so there is nothing to keep awake."""
    return {"ok": True}


def drawn(body):
    """While Live is on in the cloud the page hands over the drawing time every few seconds; cloud_door.py, where it is
    there, adds it up. This board has no cloud."""
    return {"time": None}


def cloud_switch(body):
    """The ComfyUI button switches between this computer and the cloud; cloud_door.py, where it is there, does that."""
    return {"error": "This board has no cloud."}


def board_status():
    out = {"running": False, "comfy": False, "used": None, "total": None, "held": None, "sees": True}   # sees: describe() works here
    try:
        if comfy_listens():
            dev = json.loads(comfy("/system_stats", timeout=3)).get("devices", [{}])[0]
            out["running"] = True
            out["total"], out["used"] = dev.get("vram_total"), dev.get("vram_total", 0) - dev.get("vram_free", 0)
    except Exception:
        pass
    try:  # the graphics driver's own count covers every program (Cinema 4D too); ComfyUI's count does not
        u, t = quiet(["nvidia-smi", "--query-gpu=memory.used,memory.total", "--format=csv,noheader,nounits"], 3).splitlines()[0].split(",")
        out["used"], out["total"] = int(u) * 2 ** 20, int(t) * 2 ** 20
    except Exception:
        pass
    out["comfy"] = out["running"]
    return out


def png_of(data_url):
    raw = base64.b64decode(data_url.split(",", 1)[1])
    if raw[:8] != b"\x89PNG\r\n\x1a\n" or len(raw) > 12_000_000:
        raise ValueError("not a PNG, or too large")
    return raw


def generate(body):
    w, h = SIZES.get(body.get("size"), SIZES["normal"])
    steps = max(2, min(8, int(body.get("steps", 4))))
    text = " ".join(str(body.get("prompt", "")).split())[:1500]
    prompt = LOOKS.get(body.get("look"), LOOKS["pencil"]) + (" The panel shows: " + text + "." if text else "") + KEEP
    if body.get("ontop"):
        prompt = ONTOP % (MEDIUM.get(body.get("look"), MEDIUM["pencil"]), text or "what the blue lines show")
    return render(body, prompt, steps, w, h)


def colour_prompt(look, tone, text, cols, painted=False):
    """The words for painting a line drawing in colour. painted: the artist already brushed some colour onto it."""
    return ("Paint this storyboard drawing in full colour as " + look.rstrip(". ") + "." + (" Mood and light: " + tone.rstrip(". ") + "." if tone else "")
            + (" The colours of the picture, from the most to the least: " + cols.rstrip(". ") + ". Use these colours and hardly any others." if cols else "")
            + (" The picture shows: " + text.rstrip(". ") + "." if text else "")
            + (" The artist has already brushed rough patches of colour onto the drawing: each patch says which colour belongs"
               " at that place, so paint that area in that colour." if painted else "")
            + " Keep the composition, shapes and positions exactly as drawn, and keep the shaded areas of the drawing as"
              " shadow and the empty areas as light. No text, no frame.")


def blend_prompt(look, note):
    """The words for working colour strokes, painted by hand on a colour frame, into the picture."""
    return ("The artist painted rough flat colour strokes over this picture to change its colours and light. Repaint the picture so these "
            "colours become part of it" + (", painted as " + look.rstrip(". ") if look else "") + ": each stroke becomes that colour at that "
            "place, with the shape it was painted in, worked in softly in the picture's own technique, no flat patches left."
            + (" What the strokes are: " + note.rstrip(". ") + "." if note else "")
            + " Keep the drawing, the composition and everything else unchanged. No text, no frame.")


# Describe looks at the sketch between two Live pictures. ComfyUI drops a model as soon as a job comes that does not name
# it, and reading the other one again made every picture after a look take 3 s instead of 1. So each of the two jobs also
# names the other one's models, in nodes that nothing is connected to: those never run, what they gave before just stays
# (the picture's words too, as the text model reads them). It takes about 5 GB more memory: only with more than 24 GB.
STAY = {"picture": {}, "look": {}, "room": None}


def room_for_both():
    if STAY["room"] is None:
        STAY["room"] = json.loads(comfy("/system_stats"))["system"].get("ram_total", 0) > 24 * 2 ** 30
    return STAY["room"]


def render(body, prompt, steps, w, h):
    with LOCK:  # one drawing at a time: the input file is shared
        t0 = time.time()
        name = upload(png_of(body["image"]))
        figure = upload(png_of(body["figure"]), "board_figure.png") if body.get("figure") else None
        wf = workflow(name, prompt, int(body.get("seed", 1)), steps, w, h, figure)
        STAY["picture"] = {"91": wf["1"], "92": wf["2"], "93": wf["3"],
                           "97": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["92", 0], "text": prompt}}}
        try:
            pid = json.loads(comfy("/prompt", {"prompt": dict(wf, **STAY["look"])}))["prompt_id"]
        except urllib.error.HTTPError as e:
            return {"error": "ComfyUI refused the job: " + e.read().decode("utf-8", "replace")[:600]}
        while True:
            hist = json.loads(comfy("/history/" + pid))
            if pid in hist:
                break
            if time.time() - t0 > WAIT:
                return {"error": "ComfyUI did not finish within %d minutes" % (WAIT // 60)}
            time.sleep(0.04)
        entry = hist[pid]
        if entry.get("status", {}).get("status_str") == "error":
            return {"error": "ComfyUI failed: " + json.dumps(entry["status"].get("messages", ""))[:600]}
        im = entry["outputs"]["19"]["images"][0]
        png = comfy("/view?" + urllib.parse.urlencode({"filename": im["filename"], "subfolder": im["subfolder"], "type": im["type"]}))
        return {"image": "data:image/png;base64," + base64.b64encode(png).decode("ascii"), "seconds": round(time.time() - t0, 2)}


STOPPED = []                                 # the looks the page called off, by name; the last few are enough


def describe_stop(body):
    """Describe, when the artist draws on: the look of that name is no longer wanted. look_at() sees it here and ends."""
    STOPPED[:] = STOPPED[-20:] + [shot_id(body["look"])]
    return {"stopped": True}


def describe(body):
    """A picture -> one sentence, with the optional picture-describing model in the local ComfyUI. With body["sketch"] it is
    a rough sketch, and "text" is empty when the model cannot tell what it shows. body["look"]: a name for this look, by
    which the page can call it off (describe_stop); the answer is then {"stopped"}."""
    if not body.get("sketch"):
        return look_at(body, ASK, 90)
    out = look_at(body, ASK_SKETCH, 60, (512, 288))     # a sketch is read better small than large
    if "text" in out:
        out["text"] = scene_of(out["text"])
    return out


PLAIN = (r"(?:single|lone|simple|perfect|plain|abstract|distinct|separate|parallel|slightly|gently|curved|curvy|wavy|straight|vertical|"
         r"horizontal|diagonal|angled|angular|sloping|slanted|short|long|thin|thick|small|large|tall|black|dark|open|empty|sketchy|"
         r"rough|tangled|random|unadorned|stick-figure-like|line)")


def scene_of(text):
    """The model's answer to ASK_SKETCH -> the scene alone; "" if it cannot tell, or sees no more than lines on paper."""
    t = " ".join(text.split()).strip(" \"'*")
    t = re.sub(r"^(?:the|this|an?)\s+(?:[\w-]+,?\s+){0,4}?(?:(?:sketch|drawing|illustration|scene|picture|image|panel)\s+(?:shows|depicts|"
               r"features)|(?:sketch|drawing|illustration)\s+of)\s+", "", t, flags=re.I)                  # "A simple sketch of a fish"
    t = re.sub(r",?\s+(?:(?:both|all|her|his|its|their)\s+(?:\w+\s+)?)?(?:captured|drawn|sketched|depicted|rendered|outlined)(?:\s+\w+)?\s+"
               r"(?:in|with|as)\s+(?:[\w-]+,?\s+){0,4}(?:ink|pencil|lines?|strokes?|sketch|drawing|style)(?:\s+style)?\W*$", "", t,
               flags=re.I)                                                                               # "..., drawn in black ink"
    t = re.sub(r"\s+in\s+an?\s+(?:[\w-]+,?\s+){0,4}(?:(?:sketch|drawing|illustration|line art)|(?:sketchy|drawn|sketched)\s+\w+)\W*$",
               "", t, flags=re.I).rstrip(" ,;.")                                                         # "... in a simple line drawing"
    if not t or re.match(r"unclear\b", t, re.I) or re.match(
            r"(?:an?|one|two|three|four|five|several|some|many)?\s*(?:" + PLAIN + r",?\s+){0,5}"
            r"(?:lines?|circles?|ovals?|strokes?|shapes?|arrows?|curves?|marks?)\b(?!\s+of\b)", t, re.I):
        return ""
    return t[0].upper() + t[1:] + "."


def look_at(body, ask, max_length, size=None):
    """The picture-describing model looks at body["image"] and answers `ask` in words: {"text", "seconds"} or {"error"}.
    size: it is shown the picture in this size."""
    look = body.get("look")                  # Describe: it comes between Live's pictures, and the page can call it off
    try:
        if VL[1] not in json.loads(comfy("/models/" + VL[0], timeout=5)):
            return {"error": "The model for describing drawings is not installed. See Setup."}
    except urllib.error.URLError:
        raise
    except Exception:
        pass
    with LOCK:
        if look in STOPPED:
            return {"stopped": True}
        t0 = time.time()
        name = upload(png_of(body["image"]), "board_describe.png")
        wf = {"1": {"class_type": "CLIPLoader", "inputs": {"clip_name": VL[1], "type": "ideogram4", "device": "default"}},
              "2": {"class_type": "LoadImage", "inputs": {"image": name}},
              "3": {"class_type": "TextGenerate", "inputs": {"clip": ["1", 0], "prompt": CHAT % ask, "max_length": max_length,
                                                             "sampling_mode": "off", "image": ["2", 0]}},
              "4": {"class_type": "PreviewAny", "inputs": {"source": ["3", 0]}}}
        if size:
            wf["5"] = {"class_type": "ImageScale", "inputs": {"image": ["2", 0], "upscale_method": "lanczos", "width": size[0],
                                                              "height": size[1], "crop": "disabled"}}
            wf["3"]["inputs"]["image"] = ["5", 0]
        if look and room_for_both():
            STAY["look"] = {"90": wf["1"]}
            wf.update(STAY["picture"])
        try:
            pid = json.loads(comfy("/prompt", {"prompt": wf}))["prompt_id"]
        except urllib.error.HTTPError as e:
            return {"error": "ComfyUI refused the job: " + e.read().decode("utf-8", "replace")[:600]}
        while True:
            hist = json.loads(comfy("/history/" + pid))
            if pid in hist:
                break
            if look in STOPPED:              # out of ComfyUI's queue if it still waits there; if it runs, it ends at the next word
                comfy("/queue", {"delete": [pid]})
                comfy("/interrupt", {"prompt_id": pid})
                return {"stopped": True}
            if time.time() - t0 > WAIT:
                return {"error": "ComfyUI did not finish within %d minutes" % (WAIT // 60)}
            time.sleep(0.04)
        try:
            text = hist[pid]["outputs"]["4"]["text"][0]
        except (KeyError, IndexError):
            return {"error": "ComfyUI failed: " + json.dumps(hist[pid].get("status", {}).get("messages", ""))[:600]}
        text = re.sub(r"^\s*assistant\s*", "", text).strip()
        return {"text": text, "seconds": round(time.time() - t0, 2)}


def shot_id(v):
    v = str(v)
    if not ID.match(v):
        raise ValueError("bad shot id")
    return v


# ---------- the board ----------
# The board keeps its state and its pictures in storyboard/ (board.json, cards/, export/). A board.json of the first
# version is set aside as board_first_version.json, and a board made in between (storyboard/v2/) moves up (v2_read).
# Its idea: a card is one picture (storyboard/cards/<id>.png). A shot holds at most one card per row (the drawing
# row, then colour rows); every other card lies loose on the wall or in the bin. A render row holds no cards: it shows
# what another program wrote into the shots' folders (see "render rows").
V2LOCK = threading.Lock()
# A film can be changed without the board too: the storyreel commands (storyreel.py) write board.json themselves. A page
# that still shows the film as it was must not write over that. So the server remembers what board.json held when it last
# read or wrote it, and does not write a page's board once the file holds something else (see changed_outside).
SEEN = {}                                    # board.json path -> hash of what it held when this server last read or wrote it
SRC = re.compile(r"^[A-Za-z0-9_-]{1,40}@\d{1,24}$")   # "<card id>@<state of its file>": what a colour frame was made from
FPS = (24, 25, 30)                           # the frame rates a storyboard can have
V2_LOOKS = {                                 # the looks a colour row can start from
    "Gouache": "a hand-painted gouache illustration on textured paper: opaque matte paint, visible soft brush strokes, "
               "simplified rounded shapes, soft edges, no outlines, fine paper grain",
    "Ink and watercolour": "a loose ink and watercolour sketch: thin scratchy brown-black pen lines, transparent watercolour "
                           "washes laid in loosely, small touches of white gouache, a flat toned paper ground",
}


def board_dir():
    return os.path.join(ROOT, "storyboard")


def file_hash(path):
    """What a file holds, as a hash, or None if it is not there."""
    try:
        with open(path, "rb") as f:
            return hashlib.sha1(f.read()).hexdigest()
    except OSError:
        return None


def changed_outside():
    """True if board.json was written by something else (a storyreel command) since this server last read or wrote it."""
    path = os.path.join(board_dir(), "board.json")
    return path in SEEN and SEEN[path] != file_hash(path)


def v2_looks():
    """Look name -> its sentence: the two above, and those a project defined, in its board or in the first version's board.json. Only read, never written."""
    out = dict(V2_LOOKS)
    for path in (BOARD, os.path.join(board_dir(), "board.json")):   # the board's own looks last: they win
        try:
            if os.path.exists(path):
                with open(path, encoding="utf-8") as f:
                    out.update({str(k)[:60]: str(v)[:600] for k, v in (json.load(f).get("looks") or {}).items()})
        except (OSError, ValueError, AttributeError):
            pass
    return out


def v2_fill(b):
    """What a board saved by an earlier version of the page does not have yet, taken from the project's first-version files."""
    looks = None
    for r in b.get("rows", []):
        if r.get("type") == "colour" and not r.get("style"):   # the row's look, written out: this is what the model is told
            looks = looks or v2_looks()
            r["style"] = looks.get(r.get("look", ""), "")
    if "lanes" not in b or "cast" not in b:       # the script's lanes, cast and looks, and the music parts, brought over once
        try:
            old = read_board() if os.path.exists(BOARD) else {}
        except (OSError, ValueError, AttributeError):
            old = {}
        b.setdefault("lanes", old.get("lanes", []))
        if "cast" not in b:
            b["cast"], b["looks"] = script_cast(old.get("script", "")), dict(old.get("looks") or {})
            b["parts"], b["music_base"] = parts_of(old), str(old.get("music_base", ""))
    return b


def script_cast(txt):
    """The NAME = description lines of a script's definition paragraphs (LOOK and LANES lines are not cast)."""
    cast = {}
    for para in re.split(r"\n[ \t]*\n", str(txt).replace("\r", "")):
        lines = [ln.strip() for ln in para.split("\n") if ln.strip()]
        if lines and all(re.match(r"(LOOK\s+[^=]+|[A-Z][A-Z0-9_]*)\s*=", ln) for ln in lines):
            for ln in lines:
                k, v = [x.strip() for x in ln.split("=", 1)]
                if re.match(r"^[A-Z][A-Z0-9_]*$", k) and k != "LANES":
                    cast[k[:60]] = v[:600]
    return cast


def v2_colour(body):
    """A line drawing, with or without colour brushed onto it by hand -> the picture in colour. Nothing is saved."""
    one = lambda k, n: " ".join(str(body.get(k, "")).split())[:n]
    look = one("look", 600)
    if not look:
        return {"error": "This row has no look yet. Write one with the look button next to Live."}
    return render(body, colour_prompt(look, one("tone", 400), one("text", 1500), one("colours", 200), bool(body.get("painted"))), 4, 1024, 576)


def v2_blend(body):
    """Colour painted by hand on a colour frame -> worked into the picture. Nothing is saved."""
    one = lambda k, n: " ".join(str(body.get(k, "")).split())[:n]
    return render(body, blend_prompt(one("look", 600), one("note", 400)), 4, 1024, 576)


# Beats: the moments of an action inside one shot. The picture-describing model plans them as short lines; the drawing
# model then draws each moment from the shot's own drawing, never from the moment before, so the place stays put.
PLAN = ("This is a storyboard drawing. In this shot the following happens: %s. Split this action into exactly %d moments in "
        "order. Line 1 says what the picture shows now, each following line moves the action one step further, and line %d "
        "shows its end. Write one line per moment, numbered 1 to %d: one short plain sentence that says who or what is seen, "
        "where it is and what it does at that moment. No preamble and nothing after the last line.")
PLAN_FREE = ("This is a storyboard drawing. Think of the one small action that most naturally happens next in this picture, and "
             "split it into exactly %d moments in order. Line 1 says what the picture shows now, each following line moves the "
             "action one step further, and line %d shows its end. Write one line per moment, numbered 1 to %d: one short plain "
             "sentence that says who or what is seen, where it is and what it does at that moment. No preamble and nothing after "
             "the last line.")
# Tried on 2026-12-03 with the 4-step model: it keeps the place very well, it can take a figure out and add a small one, but it
# rarely moves the main figure to another spot, however the sentence is put. Blue lines on the frame (ONTOP) do place things.
BEAT = ("This is a black %s for a storyboard. Draw the same picture again at a later moment of the same shot: %s. The figure is "
        "drawn only once, at its new place and in its new pose, and no longer where it is in this picture; it keeps its look.%s "
        "Keep the place, the framing, everything that does not move and the way the lines are drawn exactly as they are. "
        "No colour, no text, no frame.")


# Frames drawn by placing the figure (tests of 2026-12-03). Told only in words, the model keeps the figure where it is or
# swaps it for another one. What works: the figure is taken out of the sketch; the page finds where it was (the difference
# between the two pictures) and cuts it out; each frame is then drawn on the emptied sketch, with a blue ellipse where the
# figure goes and the cut-out figure as a second picture. A blue mark on the unchanged sketch does not work, and the
# describing model cannot say where a figure goes, so the page asks the person for the last place.
WHO = ("In this drawing the following happens: %s. Which one figure or thing moves? Answer with its name only, in a few "
       "words, like: the red car.")
REMOVE = ("This is a black %s for a storyboard. Remove %s from the drawing completely and draw what is behind it, so its place "
          "is empty, in the same lines. Keep everything else exactly as it is. No colour, no text, no frame.")
PLACE = ("Picture 1 is a black %s of a place with a blue ellipse in it. Picture 2 shows %s. Draw %s from picture 2 into "
         "picture 1, inside the blue ellipse and at the size of the ellipse, in the same black lines, replacing the blue "
         "lines%s. Leave the rest of picture 1 unchanged. No blue, no colour, no text, no frame.")


def v2_who(body):
    """An action in a shot -> the name of what moves in it, in a few words; empty if the model does not answer with a name."""
    action = " ".join(str(body.get("action", "")).split())[:400].rstrip(". ")
    if not action:
        return {"who": ""}
    out = look_at(body, WHO % action, 30)
    if "text" not in out:
        return out
    who = out["text"].strip().splitlines()[0].strip(" .\"'").lower() if out["text"].strip() else ""
    if not who or "?" in who or ":" in who or len(who.split()) > 6:    # a sentence, or the question handed back: no name
        return {"who": ""}
    return {"who": who if who.startswith(("the ", "a ", "an ")) else "the " + who}


def v2_remove(body):
    """A shot's drawing -> the same drawing without the figure that moves. Nothing is saved."""
    w, h = SIZES.get(body.get("size"), SIZES["normal"])
    who = " ".join(str(body.get("who", "")).split())[:120].rstrip(". ")
    if not who:
        return {"error": "Say who or what moves."}
    return render(body, REMOVE % (MEDIUM.get(body.get("look"), MEDIUM["pencil"]), who), max(2, min(8, int(body.get("steps", 4)))), w, h)


def v2_place(body):
    """The emptied drawing with a blue ellipse (image) and the cut-out figure (figure) -> the figure drawn at the ellipse.
    Nothing is saved; the page keeps only the figure's area of the answer."""
    w, h = SIZES.get(body.get("size"), SIZES["normal"])
    one = lambda k, n: " ".join(str(body.get(k, "")).split())[:n].rstrip(". ")
    who, moment = one("who", 120), one("text", 400)
    if not who or not body.get("figure"):
        return {"error": "The figure to place is missing."}
    prompt = PLACE % (MEDIUM.get(body.get("look"), MEDIUM["pencil"]), who, who, ": " + moment if moment else "")
    return render(body, prompt, max(2, min(8, int(body.get("steps", 4)))), w, h)


def v2_plan(body):
    """An action in a shot -> its moments as short lines, written by the model that looks at the shot's drawing."""
    n = max(2, min(12, int(body.get("n", 5))))
    action = " ".join(str(body.get("action", "")).split())[:400].rstrip(". ")
    out = look_at(body, PLAN % (action, n, n, n) if action else PLAN_FREE % (n, n, n), 60 + 45 * n)
    if "text" not in out:
        return out
    lines = [re.sub(r"^\s*(?:(?:line|moment)\s*)?\d+\s*[.):-]\s*|^\s*[-*•]\s*", "", ln, flags=re.I).strip() for ln in out["text"].splitlines()]
    return {"lines": [ln[:400] for ln in lines if ln][:n], "seconds": out["seconds"]}


def v2_beat(body):
    """A shot's drawing -> the same picture at one later moment of its action. Nothing is saved."""
    w, h = SIZES.get(body.get("size"), SIZES["normal"])
    steps = max(2, min(8, int(body.get("steps", 4))))
    one = lambda k, n: " ".join(str(body.get(k, "")).split())[:n]
    moment, scene = one("text", 400).rstrip(". "), one("scene", 1500).rstrip(". ")
    if not moment:
        return {"error": "Say what happens at this moment."}
    prompt = BEAT % (MEDIUM.get(body.get("look"), MEDIUM["pencil"]), moment, " The shot as a whole: " + scene + "." if scene else "")
    return render(body, prompt, steps, w, h)


def v2_files():
    out, d = {}, os.path.join(board_dir(), "cards")
    try:
        for n in os.listdir(d):
            if n.lower().endswith(".png") and ID.match(n[:-4]):
                out[n[:-4]] = link(os.path.join(d, n))
    except OSError:
        pass
    return out


# ---------- render rows ----------
# A render row shows what another program made: for each shot the newest picture or video in the project folder
# shots/<shot id>/<row key>/, for example a grey blockout from a 3D program and later the final render. Later rows count
# as more finished, so the film plays a render as soon as there is one. The board makes the folders, so there is a
# place to render into, and it reads them; it never writes, moves or deletes a file in them.
RESERVED = {"con", "prn", "aux", "nul"} | {"%s%d" % (a, n) for a in ("com", "lpt") for n in range(1, 10)}   # Windows allows no folder of these names


def render_dir(sid, key):
    return os.path.join(ROOT, "shots", sid, key)


NUMBERED = re.compile(r"^(.*?)(\d+)$")      # a file name that ends in a number: what stands before it, and the number


def runs_of(nums):
    """Numbers in order as runs with an even step, [first, last, step] each: 0 2 4 6 10 11 -> [0, 6, 2], [10, 11, 1]."""
    out, i = [], 0
    while i < len(nums):
        j, step = i, nums[i + 1] - nums[i] if i + 1 < len(nums) else 1
        while j + 1 < len(nums) and nums[j + 1] - nums[j] == step:
            j += 1
        out.append([nums[i], nums[j], step])
        i = j + 1
    return out


def sequence_of(name, pics):
    """A shot rendered picture by picture: name_0000.jpg, name_0001.jpg and so on. For one of these pictures and all the
    pictures of its folder ((name, time of its last change) each): the numbered pictures that belong together with it,
    or None. They share what stands before the number and the ending. Kept apart from pictures that only carry a number:
    a number of fewer than three digits counts only among eight pictures or more, a version (shot_v002.png) never does,
    and the numbers have to lie close together (two pictures named after their dates do not).
    -> {"head", "ext", "pad": digits of the number, "nums": the numbers in order, "runs": see runs_of, "v": the newest change}"""
    stem, ext = os.path.splitext(name)
    m = NUMBERED.match(stem)
    if not m or ext.lower() in VIDEO or re.search(r"(?:^|[^A-Za-z])[vV]$", m.group(1)):
        return None
    head, mine, found, ok, pad = m.group(1), m.group(2), {}, {}, 0
    for n, changed in pics:
        s2, e2 = os.path.splitext(n)
        m2 = NUMBERED.match(s2) if e2 == ext else None
        if m2 and m2.group(1) == head:
            found[m2.group(2)] = changed
    if mine not in found:
        return None
    for pad in (min(len(d) for d in found), len(mine)):   # 0999, 1000 and 10000 belong together, 1 and 01 do not
        ok = {d: changed for d, changed in found.items() if d == str(int(d)).zfill(pad)}
        if mine in ok:
            break
    nums = sorted(int(d) for d in ok)
    if len(nums) < (3 if len(mine) >= 3 else 8) or (nums[-1] - nums[0]) / (len(nums) - 1) > 20:
        return None
    runs = runs_of(nums)
    if len(runs) > 400:                      # numbers all over the place: no film
        return None
    return {"head": head, "ext": ext, "pad": pad, "nums": nums, "runs": runs, "v": max(ok.values())}


def newest_file(folder):
    """-> (path of the newest picture or video in a folder or None, how many such files, how many files of other kinds,
    the sequence of numbered pictures the newest one belongs to or None, see sequence_of). With a sequence, the path is
    the one of its first picture."""
    best, files, other, pics = None, 0, 0, []
    try:
        with os.scandir(folder) as found:
            for e in found:
                if not e.is_file() or e.name.startswith(".") or e.name.lower() in ("thumbs.db", "desktop.ini"):
                    continue
                ext = os.path.splitext(e.name)[1].lower()
                if ext not in SHOWN:
                    other += 1
                    continue
                st = e.stat()
                if not st.st_size:           # just created, nothing written yet
                    continue
                files += 1
                if ext not in VIDEO:
                    pics.append((e.name, st.st_mtime_ns))
                if best is None or (st.st_mtime_ns, e.name) > best[:2]:
                    best = (st.st_mtime_ns, e.name, e.path)
    except OSError:
        pass
    if not best:
        return None, files, other, None
    seq = sequence_of(best[1], pics)
    if seq:
        return os.path.join(folder, seq["head"] + str(seq["nums"][0]).zfill(seq["pad"]) + seq["ext"]), files, other, seq
    return best[2], files, other, None


def newest(folder):
    """What a render row shows for one shot: the link of the newest picture or video in the folder, with its name, the
    number of pictures and videos there ("files") and of files the board cannot show ("other"). None for an empty folder.
    If the newest file is one of a sequence of numbered pictures, the whole sequence is what shows: kind "seq", the link
    is the one of its first picture, and "seq" says where its pictures are and which numbers there are, so the page can
    play them like a clip: picture number n is at  at + head + n (pad digits) + ext ?v=v ."""
    path, files, other, seq = newest_file(folder)
    if not path:
        return {"files": 0, "other": other} if other else None
    try:
        out = link(path)
    except OSError:                          # gone again meanwhile
        return None
    out.update(name=os.path.basename(path), files=files, other=other)
    if seq:
        at = "/file/" + urllib.parse.quote(os.path.relpath(folder, ROOT).replace("\\", "/")) + "/"
        out.update(kind="seq", url=out["url"].split("?")[0] + "?v=%d" % seq["v"],
                   seq={"at": at, "head": seq["head"], "ext": seq["ext"], "pad": seq["pad"], "runs": seq["runs"], "n": len(seq["nums"]), "v": str(seq["v"])})
    return out


def v2_renders(b):
    """shot id -> row key -> what that render row shows for the shot (see newest). Only what is there."""
    keys = [r["key"] for r in b.get("rows", []) if r.get("type") == "render"]
    out = {}
    for s in b.get("shots", []) if keys else []:
        got = {k: v for k, v in ((k, newest(render_dir(s["id"], k))) for k in keys) if v}
        if got:
            out[s["id"]] = got
    return out


def render_folders():
    """The names of the folders that lie inside the shots' folders (shots/<shot>/<name>/), the most frequent first: a new
    render row can take one of them over."""
    count = {}
    try:
        with os.scandir(os.path.join(ROOT, "shots")) as shots:
            for n, s in enumerate(shots):
                if n >= 400 or not s.is_dir() or not ID.match(s.name):
                    continue
                try:
                    with os.scandir(s.path) as inner:
                        for e in inner:
                            if e.is_dir() and ID.match(e.name) and e.name.lower() not in RESERVED:
                                count[e.name] = count.get(e.name, 0) + 1
                except OSError:
                    pass
    except OSError:
        pass
    return sorted(count, key=lambda n: (-count[n], n.lower()))[:24]


def v2_look(body):
    """The page asks now and then what lies in the render folders of its shots, so a new render shows by itself.
    With "folders": also the folder names the shots already have."""
    ids = lambda v: [x for x in (v if isinstance(v, list) else []) if isinstance(x, str) and ID.match(x)]
    out = {"renders": v2_renders({"rows": [{"key": k, "type": "render"} for k in ids(body.get("rows"))[:12]],
                                  "shots": [{"id": s} for s in ids(body.get("shots"))[:200]]})}
    if body.get("folders"):
        out["folders"] = render_folders()
    return out


def show_folder(path):
    """The computer's own file manager, opened at a folder."""
    if os.name == "nt":
        os.startfile(path)
    else:
        import subprocess
        import sys
        subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", path], stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def v2_reveal(body):
    """Opens the folder a shot's render belongs in. Only a folder that a render row of the saved board shows."""
    sid, key = shot_id(body.get("shot")), shot_id(body.get("row"))
    try:
        with open(os.path.join(board_dir(), "board.json"), encoding="utf-8") as f:
            b = json.load(f)
    except (OSError, ValueError):
        return {"error": "The board has not been saved yet."}
    if not (any(r.get("key") == key and r.get("type") == "render" for r in b.get("rows", []))
            and any(s.get("id") == sid for s in b.get("shots", []))):
        return {"error": "The board does not know this folder yet. Try again in a moment."}
    path = render_dir(sid, key)
    os.makedirs(path, exist_ok=True)
    show_folder(path)
    return {"path": path}


def v2_check(b):
    rows, keys = [{"key": "drawing", "name": "Drawing", "type": "drawing", "on": True}], {"drawing"}
    held = {"drawing"}                        # the rows that hold cards: the drawing row and the colour rows
    for r in b.get("rows", []) if isinstance(b.get("rows"), list) else []:
        key = str(r.get("key", ""))
        if key == "drawing":
            rows[0]["on"] = r.get("on") is not False
        elif ID.match(key) and key not in keys and r.get("type") == "render" and len(rows) < 12:
            if key.lower() not in RESERVED:   # its key is the name of its folders: shots/<shot>/<key>/
                keys.add(key)
                rows.append({"key": key, "name": str(r.get("name", key))[:40], "type": "render", "on": r.get("on") is not False})
        elif ID.match(key) and key not in keys and r.get("type") == "colour" and len(rows) < 12:
            keys.add(key)
            held.add(key)
            rows.append({"key": key, "name": str(r.get("name", key))[:40], "type": "colour", "look": str(r.get("look", ""))[:60],
                         "style": " ".join(str(r.get("style", "")).split())[:600], "on": r.get("on") is not False})
    lane_defs = []                            # what every shot is asked about besides its picture; see check_board
    for a in b.get("lanes", []) if isinstance(b.get("lanes"), list) else []:
        key, name = str(a.get("key", "")).strip().lower()[:20], str(a.get("name", "")).strip()[:40]
        if key and name and key not in [x["key"] for x in lane_defs] and len(lane_defs) < 8:
            lane_defs.append({"key": key, "name": name})
    cards = {}
    for cid, c in list(b["cards"].items())[:3000] if isinstance(b.get("cards"), dict) else []:
        if not ID.match(str(cid)) or not isinstance(c, dict):
            continue
        row = str(c.get("row", "drawing"))
        d = {"row": row if row in held else "drawing", "text": str(c.get("text", ""))[:1500]}
        if c.get("name"):
            d["name"] = str(c["name"])[:60]
        if c.get("ontop"):                    # a finished drawing: new strokes on it are additions, drawn in blue
            d["ontop"] = True
        if isinstance(c.get("guess"), str) and c["guess"].strip():   # what the model sees in a sketch (Describe); never the person's own words, which are in text
            d["guess"] = c["guess"][:400]
        if isinstance(c.get("src"), str) and SRC.match(c["src"]):   # a colour frame: the drawing it was made from
            d["src"] = c["src"]
        for k in ("x", "y"):                  # where it lies on the wall
            if isinstance(c.get(k), (int, float)):
                d[k] = round(max(0.0, min(20000.0, float(c[k]))))
        cards[str(cid)] = d
    src = b.get("shots")
    if not isinstance(src, list) or not 1 <= len(src) <= 200:
        raise ValueError("a board needs 1 to 200 shots")
    shots, seen, used = [], set(), set()

    def blend(given, frame):                  # a blend into this frame: seconds over which the picture before fades into this one, centred on the cut
        try:
            v = float(given.get("blend", 0))
        except (TypeError, ValueError):
            v = 0.0
        if 0 < v <= 60:
            frame["blend"] = round(v, 3)

    def place(given, frame):                  # a frame's pictures: at most one card per row, and each card in one place only
        for k, cid in given.items() if isinstance(given, dict) else []:
            if k in held and isinstance(cid, str) and cid in cards and cid not in used:
                frame["cards"][k] = cid
                used.add(cid)
                cards[cid]["row"] = k
                cards[cid].pop("x", None)
                cards[cid].pop("y", None)

    for s in src:
        sid, dur = str(s.get("id", "")), float(s.get("dur", 0))
        if not ID.match(sid) or sid in seen or not 0.1 <= dur <= 600:
            raise ValueError("bad shot: %r" % (s,))
        seen.add(sid)
        d = {"id": sid, "name": str(s.get("name", sid))[:60], "dur": round(dur, 3), "text": str(s.get("text", ""))[:1500], "cards": {}}
        blend(s, d)
        for k, n in (("notes", 3000), ("tone", 400), ("colour", 200)):
            if s.get(k):
                d[k] = str(s[k])[:n]
        if isinstance(s.get("lanes"), dict):
            lanes = {str(k)[:20]: str(v)[:600] for k, v in list(s["lanes"].items())[:8]}
            if lanes:
                d["lanes"] = lanes
        if isinstance(s.get("cam"), dict):
            try:
                d["cam"] = {k: [max(0.0, min(1.0, float(v))) for v in s["cam"][k][:3]] for k in ("a", "b")}
            except (KeyError, TypeError, ValueError):
                pass
        # Beats: the moments of an action inside this shot, each a frame of its own with its own pictures. One level only.
        # A shot with beats keeps no pictures itself, and it is exactly as long as its beats together.
        beats = []
        for bt in s.get("beats", []) if isinstance(s.get("beats"), list) else []:
            bid = str(bt.get("id", "")) if isinstance(bt, dict) else ""
            if not ID.match(bid) or bid in seen or len(beats) >= 24:
                continue
            seen.add(bid)
            e = {"id": bid, "name": str(bt.get("name", ""))[:60], "dur": round(max(0.05, min(600.0, float(bt.get("dur", 1)))), 3),
                 "text": str(bt.get("text", ""))[:1500], "cards": {}}
            place(bt.get("cards"), e)
            if beats:                          # between two frames of the shot; the blend into its first frame is the shot's own
                blend(bt, e)
            beats.append(e)
        if len(beats) > 1:
            d["beats"] = beats
            d["dur"] = round(sum(e["dur"] for e in beats), 3)
        else:
            place(s.get("cards"), d)
            for k, cid in (beats[0]["cards"].items() if beats else []):   # a single beat is no beat: the shot takes its pictures back
                d["cards"].setdefault(k, cid)
        shots.append(d)
    wall = []
    for cid in b.get("wall", []) if isinstance(b.get("wall"), list) else []:
        if isinstance(cid, str) and cid in cards and cid not in used and cid not in wall:
            wall.append(cid)
    binned = []                               # thrown away, but kept until the bin is cleaned up
    for cid in b.get("bin", []) if isinstance(b.get("bin"), list) else []:
        if isinstance(cid, str) and cid in cards and cid not in used and cid not in wall and cid not in binned:
            binned.append(cid)
            cards[cid].pop("x", None)
            cards[cid].pop("y", None)
    wall += [cid for cid in cards if cid not in used and cid not in wall and cid not in binned]    # a card is always somewhere
    music = str(b.get("music", ""))
    if music and not (music.startswith("music/") and ".." not in music):
        music = ""
    base = str(b.get("music_base", ""))        # a finished track that ending parts are laid over
    # The script: the film is written as text and the shots follow it. Only what the shots themselves do not hold is kept
    # here: the cast (NAME -> what it stands for, put into a text when it goes to the model) and the looks it defines.
    cast = {str(k): str(v)[:600] for k, v in list(b["cast"].items())[:60] if re.match(r"^[A-Z][A-Z0-9_]{0,59}$", str(k))} if isinstance(b.get("cast"), dict) else {}
    named = {str(k)[:60]: " ".join(str(v).split())[:600] for k, v in list(b["looks"].items())[:40] if str(k).strip()} if isinstance(b.get("looks"), dict) else {}
    mrows = b.get("music_rows")              # how many music rows the Music page shows, empty ones too (0: as many as its parts use, and one more)
    mrows = max(1, min(MUSIC_ROWS, mrows)) if isinstance(mrows, int) and not isinstance(mrows, bool) and mrows > 0 else 0
    return {"v": 2, "music": music, "bpm": max(20.0, min(300.0, float(b.get("bpm", 120)))), "music_rows": mrows,
            "beats_per_bar": max(1, min(12, int(b.get("beats_per_bar", 4)))), "fps": b.get("fps") if b.get("fps") in FPS else 25,   # one frame rate for the whole storyboard
            "rows": rows, "lanes": lane_defs,
            "cast": cast, "looks": named, "parts": parts_of(b), "music_base": base if base.startswith("music/") and ".." not in base else "",
            "shots": shots, "cards": cards, "wall": wall, "bin": binned}


def v2_write(b):
    b = v2_check(b)
    path = os.path.join(board_dir(), "board.json")
    os.makedirs(board_dir(), exist_ok=True)
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(b, f, indent=1, ensure_ascii=False)
    os.replace(path + ".tmp", path)
    SEEN[path] = file_hash(path)
    for r in b["rows"]:                       # the folders a render row shows, so that every shot has a place to render into
        for s in b["shots"] if r["type"] == "render" else []:
            try:
                os.makedirs(render_dir(s["id"], r["key"]), exist_ok=True)
            except OSError:
                pass
    return b


def v2_import():
    """The first board of a project. A new project starts as one empty shot. A project made with the first version of
    the board (storyboard/board.json) has its shots, drawings, colour frames and wall cards copied into storyboard/ (board.json, cards/). The first version's board.json is set aside as
    board_first_version.json (see v2_read); its other old files stay as they are."""
    import shutil
    old = read_board() if os.path.exists(BOARD) else DEFAULT
    cdir = os.path.join(board_dir(), "cards")
    os.makedirs(cdir, exist_ok=True)
    cards, wall, shots, count, loose = {}, [], [], [0], {}

    def take(path, **meta):                   # one picture becomes a card; None if the file is not there
        if not os.path.isfile(path):
            return None
        count[0] += 1
        cid = "i%04d" % count[0]
        shutil.copyfile(path, os.path.join(cdir, cid + ".png"))
        cards[cid] = meta
        return cid

    def lay(row, path, **meta):               # a loose card: the next free place in its row's pile on the wall
        k = loose.get(row, 0)
        cid = take(path, row=row, x=240 + (k % 7) * 150, y=16 + (k // 7) * 150 + (k % 2) * 26, **meta)
        if cid:
            wall.append(cid)
            loose[row] = k + 1

    rows = [{"key": "drawing", "name": "Drawing", "type": "drawing", "on": True}]
    for r in old.get("rows", []):
        if r.get("type") == "colour":
            rows.append({"key": r["key"], "name": r.get("name", r["key"]), "type": "colour", "look": r.get("look", ""), "on": True})
    for s in old["shots"]:
        text = s.get("prompt") or s.get("text") or ""
        d = {"id": s["id"], "name": s.get("name", s["id"]), "dur": s["dur"], "text": text, "cards": {}}
        for k in ("notes", "tone", "colour", "lanes", "cam"):
            if s.get(k):
                d[k] = s[k]
        done, sketch = os.path.join(SAVE, s["id"] + ".png"), os.path.join(SAVE, s["id"] + "_scribble.png")
        cid = take(done, row="drawing", text="", ontop=True) or take(sketch, row="drawing", text="")
        if cid:
            d["cards"]["drawing"] = cid
        if os.path.isfile(done):              # your own lines under a completed drawing: a loose sketch on the wall
            lay("drawing", sketch, text=text, name=d["name"] + " · lines")
        for r in rows[1:]:
            col = os.path.join(COLOUR, r["key"], s["id"] + ".png")
            cid = take(col, row=r["key"], text="")
            if cid:
                d["cards"][r["key"]] = cid
            lay(r["key"], col[:-4] + "_prev.png", text=text, name=d["name"] + " · before")
        shots.append(d)
    for c in old.get("wall", []):
        if ID.match(str(c.get("id", ""))):
            lay("drawing", os.path.join(ROOT, "storyboard", "wall", str(c["id"]) + ".png"), text=str(c.get("text", "")))
    return v2_write({"music": old.get("music", ""), "bpm": old.get("bpm", 120), "beats_per_bar": old.get("beats_per_bar", 4),
                     "rows": rows, "lanes": old.get("lanes", []), "cast": script_cast(old.get("script", "")), "looks": old.get("looks") or {},
                     "parts": old.get("parts", []), "music_base": old.get("music_base", ""), "shots": shots, "cards": cards, "wall": wall})


def first_version_file(path):
    """True if a board.json is one of the first version: valid JSON without the "v": 2 of this version (v2_check).
    A file that is not JSON at all is left alone, as it always was."""
    try:
        with open(path, encoding="utf-8") as f:
            b = json.load(f)
    except ValueError:
        return False
    return not (isinstance(b, dict) and b.get("v") == 2)


def set_aside(path):
    """Moves a first-version board.json out of the way, to BOARD, where the import reads it. Never over a file already there."""
    if os.path.exists(BOARD):
        raise OSError("storyboard/board_first_version.json is there already: move one of the two files away first")
    os.replace(path, BOARD)


def move_v2_up():
    """A board made in between kept its files in storyboard/v2/: they move up into storyboard/ (moved, nothing deleted).
    The folder goes when it is empty."""
    old = os.path.join(ROOT, "storyboard", "v2")
    if not os.path.isfile(os.path.join(old, "board.json")):
        return
    path = os.path.join(board_dir(), "board.json")
    if os.path.isfile(path) and first_version_file(path):
        set_aside(path)
    for name in ("board.json", "cards", "export"):
        src_, dst = os.path.join(old, name), os.path.join(board_dir(), name)
        if os.path.exists(src_) and not os.path.exists(dst):
            os.replace(src_, dst)
    try:
        os.rmdir(old)
    except OSError:
        pass


def v2_read():
    """-> (board, True if it was just brought over from a project of the first version)"""
    path = os.path.join(board_dir(), "board.json")
    with V2LOCK:
        move_v2_up()
        versions_mend()
        if os.path.isfile(path) and first_version_file(path):
            set_aside(path)                   # read once, just below, by the import
        if not os.path.exists(path):
            old = os.path.exists(BOARD)
            return v2_fill(v2_import()), old
        with open(path, "rb") as f:
            raw = f.read()
        SEEN[path] = hashlib.sha1(raw).hexdigest()
        return v2_fill(json.loads(raw.decode("utf-8"))), False


def v2_card(body):
    """Writes one card's picture."""
    cid = shot_id(body.get("id"))
    d = os.path.join(board_dir(), "cards")
    os.makedirs(d, exist_ok=True)
    path = os.path.join(d, cid + ".png")
    with open(path + ".tmp", "wb") as f:
        f.write(png_of(body["image"]))
    os.replace(path + ".tmp", path)
    return {"id": cid, "file": link(path)}


def v2_frames(b):
    """The film as the frames it plays, in order: every shot, or the beats of a shot that has some. Each with its start and
    end in seconds and the picture the movie shows for it: the most finished row that is switched on. What a render row
    shows belongs to the whole shot: "video" says that it plays (a clip, or a sequence of numbered pictures: then "file"
    is its first picture and "seq" the step its numbers go up in, 0 if they are uneven), and "clip" when its shot starts."""
    rows = [r for r in b.get("rows", []) if r.get("on") is not False]
    cdir, out, t = os.path.join(board_dir(), "cards"), [], 0.0
    for s in b["shots"]:
        beats = s["beats"] if len(s.get("beats") or []) > 1 else [s]
        made = {r["key"]: newest_file(render_dir(s["id"], r["key"])) for r in rows if r["type"] == "render"}
        t0 = t
        for k, f in enumerate(beats):
            pic = seq = None
            for r in reversed(rows):
                cid = f.get("cards", {}).get(r["key"])
                pic, seq = (made[r["key"]][0], made[r["key"]][3]) if r["type"] == "render" else (os.path.join(cdir, cid + ".png") if cid else None, None)
                if pic and os.path.isfile(pic):
                    break
                pic = seq = None
            fade = min(float((s if k == 0 else f).get("blend") or 0), f["dur"], out[-1]["end"] - out[-1]["start"]) if out else 0.0   # never longer than either frame
            out.append({"shot": s, "frame": f, "first": k == 0, "name": s["name"] + (" " + f.get("name", "") if len(beats) > 1 else ""),
                        "start": t, "end": t + f["dur"], "file": pic, "video": bool(pic) and (seq is not None or pic.lower().endswith(VIDEO)),
                        "seq": None if seq is None else seq["runs"][0][2] if len(seq["runs"]) == 1 else 0, "clip": t0, "blend": fade})
            t += f["dur"]
    return out, t


def v2_export_ae(body):
    """The film as a script for After Effects, written into storyboard/export/: one layer per frame with the picture the
    movie shows, the music, the shots' notes and lanes as markers. The cuts sit on whole frames of the board's frame rate.
    A render that is a clip is imported as it is and becomes the layer of its shot, cut to the shot's length; a sequence
    of numbered pictures is imported as one piece of footage that runs at the board's frame rate."""
    b, _ = v2_read()
    fps = b.get("fps") if b.get("fps") in FPS else 25
    frame = lambda x: round(x * fps) / fps
    frames, total = v2_frames(b)
    shots = []
    for f in frames:
        s = f["shot"]
        laned = ["%s: %s" % (a["name"], s["lanes"][a["key"]]) for a in b.get("lanes", []) if s.get("lanes", {}).get(a["key"])] if f["first"] else []
        shots.append({"name": f["name"], "start": frame(f["start"]), "end": frame(f["end"]), "file": f["file"].replace("\\", "/") if f["file"] else None,
                      "notes": "\n".join(filter(None, [s.get("notes", "") if f["first"] else ""] + laned)),
                      "text": (f["frame"].get("text") or s.get("text", ""))[:400]})
        if f["video"]:                       # a clip starts with its shot, also when this is a later frame inside the shot
            shots[-1]["video"], shots[-1]["clip"] = True, frame(f["clip"])
        if f["seq"] is not None:             # numbered pictures; their numbers are frame numbers, so every second number means half the frame rate
            shots[-1]["seq"] = {"step": f["seq"]}
        if f["blend"] and f["file"] and len(shots) > 1 and shots[-2]["file"]:   # a blend: this layer fades in over the one before, which stays half a blend longer
            half = max(1, round(f["blend"] * fps / 2)) / fps
            shots[-1]["fade"], shots[-2]["tail"] = half, half
    music = os.path.realpath(os.path.join(ROOT, b.get("music") or "")) if b.get("music") else ""
    data = {"name": "Storyboard", "w": 1920, "h": 1080, "fps": fps, "dur": max(frame(total), 1.0), "shots": shots,
            "music": music.replace("\\", "/") if music and os.path.isfile(music) else ""}
    folder = os.path.join(board_dir(), "export")
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, "storyboard_%dfps.jsx" % fps)
    with open(path, "w", encoding="utf-8-sig") as f:   # with a byte order mark, so After Effects reads the names right
        f.write(AE_SCRIPT.replace("__DATA__", json.dumps(data, ensure_ascii=True, indent=1)))
    return {"path": path, "shots": sum(1 for d in shots if d["file"]), "empty": sum(1 for d in shots if not d["file"])}


def v2_video(raw, fps):
    """The film as the page recorded it (a WebM file), written into storyboard/export/."""
    if raw[:4] != b"\x1a\x45\xdf\xa3" or len(raw) > 1_500_000_000:
        raise ValueError("not a WebM video, or too large")
    folder = os.path.join(board_dir(), "export")
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, "animatic_%sfps.webm" % (fps if fps in [str(n) for n in FPS] else "25"))
    with open(path, "wb") as f:
        f.write(raw)
    return {"path": path, "bytes": len(raw)}


def v2_export_audio(body):
    """The film's music as a plan for a music tool (Suno, ElevenLabs Music, a composer), written into storyboard/export/
    as text. The parts made on the Music page give the tone; the tool makes the song. In it: the film's length and tempo,
    the music part by part with its times, the cuts, a prompt with the times in it, a style for Suno, and where the music
    that plays now lies, to upload as a reference. Every part is a clip on a music row with its own start and length; a
    part from before the rows runs from its shot until the next part that is not laid over the music, and an ending
    runs to the end of the film (as mLay in the page). In the prompt the song changes wherever the music that plays
    changes, where nothing plays the music before goes on, and the first music begins with the film."""
    b, _ = v2_read()
    fps = b.get("fps") if b.get("fps") in FPS else 25
    shots, starts, total = b.get("shots", []), {}, 0.0
    for s in shots:
        starts[s["id"]] = total
        total += float(s.get("dur") or 0)
    bpm, bpb = float(b.get("bpm") or 120), int(b.get("beats_per_bar") or 4)
    bar = 60.0 * bpb / bpm

    def num(x):                              # 4 -> "4", 2.5 -> "2.5", 1.333 -> "1.33"
        return ("%.2f" % x).rstrip("0").rstrip(".")

    def clock(x):                            # 64.5 -> "1:04.5"
        m, s = divmod(round(x, 2), 60)
        return "%d:%s%s" % (m, "0" if s < 10 else "", num(s))

    def words(p):                            # what a part sounds like, in one line without a closing full stop ("" for a part without words)
        return re.sub(r"\s+", " ", p.get("text") or "").strip().rstrip(".")

    def shot_at(x):                          # the shot a time falls in, and whether the time is its cut
        s = None
        for t in shots:
            if starts[t["id"]] <= x + 1e-6:
                s = t
        return (s.get("name") or "", abs(starts[s["id"]] - x) < 0.01) if s else ("", True)

    raw = [p for p in b.get("parts") or [] if isinstance(p, dict)]
    if raw and all(isinstance(p.get("t"), (int, float)) and isinstance(p.get("len"), (int, float)) for p in raw):
        parts = [{"p": p, "start": float(p["t"]), "end": min(total, float(p["t"]) + float(p["len"])), "over": p.get("from") == "end",
                  "row": int(p.get("row") or 0)} for p in raw]   # clips on the Music page's rows
    else:                                    # parts from before the rows
        parts = sorted(({"p": p, "start": starts.get(p.get("at"), 0.0), "over": p.get("from") == "end"} for p in raw), key=lambda q: q["start"])
        on = [q for q in parts if not q["over"]]
        for k, q in enumerate(on):
            q["end"], q["row"] = (on[k + 1]["start"] if k + 1 < len(on) else total), 0
        for q in parts:
            if q["over"]:
                q["end"], q["row"] = total, 1
    parts = sorted((q for q in parts if q["end"] - q["start"] > 0.05), key=lambda q: (q["start"], q["row"]))
    rowed = len({q["row"] for q in parts}) > 1     # a part's row is said only when the music lies in more than one
    secs = []                                # the song's sections: a new one wherever the music that plays changes
    marks = sorted({0.0, total} | {q["start"] for q in parts} | {q["end"] for q in parts})
    for a, z in zip(marks, marks[1:]):
        if z - a < 0.05:
            continue
        on = [q for q in parts if q["start"] < z - 0.05 and q["end"] > a + 0.05]
        if secs and (not on or [id(q) for q in on] == [id(q) for q in secs[-1]["parts"]]):
            secs[-1]["end"] = z              # the same music goes on; where nothing plays, the music before goes on
        elif on:
            secs.append({"start": a, "end": z, "parts": on})
    for x in secs:
        x["said"] = "; ".join(w for w in (words(q["p"]) for q in x["parts"]) if w)
        x["keys"] = " / ".join(dict.fromkeys(q["p"].get("key") for q in x["parts"] if q["p"].get("key")))
    if secs:
        secs[0]["start"] = 0.0

    out = ["AUDIO PLAN · " + os.path.basename(os.path.normpath(ROOT)),
           "From the board, %s. Times count from the start of the film." % time.strftime("%Y-%m-%d"), "",
           "THE FILM",
           "  Length   %s  (%s s, %d frames at %d fps)" % (clock(total), num(total), round(total * fps), fps),
           "  Tempo    %s bpm, %d beats in a bar: a bar is %s s, the film is %s bars" % (num(bpm), bpb, num(bar), num(total / bar)), "",
           "THE MUSIC, PART BY PART"]
    if b.get("music_base"):                  # a finished track lies under the parts: only the endings are laid over it
        out.append("  %-17s under it all: the finished track %s" % (clock(0) + " – " + clock(total), os.path.basename(b["music_base"])))
    if not parts:
        out.append("  No parts yet.")
    reach = 0.0                              # how far the music reaches so far: what lies after it and before the next part is silent
    for q in parts:
        if q["start"] - reach > 0.05:
            out.append("  %-17s no part" % (clock(reach) + " – " + clock(q["start"])))
        reach = max(reach, q["end"])
        p, (shot, cut) = q["p"], shot_at(q["start"])
        head = [p.get("name") or "Part", "music row %d" % (q["row"] + 1) if rowed else "", ("starts with " if cut else "starts in ") + (shot or "the first shot"),
                p.get("key") or "", "an ending, its last chord rings out" if q["over"] else ""]
        out.append("  %-17s %s" % (clock(q["start"]) + " – " + clock(q["end"]), " · ".join(h for h in head if h)))
        if words(p):
            out.append("  %-17s %s" % ("", words(p)))
    if parts and total - reach > 0.05:
        out.append("  %-17s no part" % (clock(reach) + " – " + clock(total)))
    out += ["", "CUTS: where each shot starts"]
    out += ["  %-9s %s" % (clock(starts[s["id"]]), s.get("name") or "") for s in shots]
    out += ["  %-9s the end" % clock(total), ""]

    prompt = ["An instrumental film score, exactly %s seconds long, at %s bpm in %d/4." % (num(total), num(bpm), bpb)]
    for x in secs:
        if x["said"] or x["keys"]:
            prompt.append("From %s to %s: %s." % (clock(x["start"]), clock(x["end"]),
                                                  "%s (%s)" % (x["said"], x["keys"]) if x["said"] and x["keys"] else x["said"] or "in " + x["keys"]))
    prompt.append("It ends exactly at %s%s." % (clock(total), ", ringing out" if secs and any(q["over"] for q in secs[-1]["parts"]) else ""))
    out += ["PROMPT, with the times: for ElevenLabs Music, or any tool that takes one text", " ".join(prompt), ""]

    style = "instrumental film score, %s BPM, %d/4, about %d seconds" % (num(bpm), bpb, round(total))
    said = [x["said"] for x in secs if x["said"]]
    if said:
        style += "; " + "; then ".join(said)
    if len(style) > 1000:                    # the most Suno takes as a style: cut where a phrase ends, or at least a word
        cut = style[:1001]
        i = max(cut.rfind(", "), cut.rfind("; "))
        style = cut[:i] if i > 500 else cut[:cut.rfind(" ")].rstrip(",;")
    out += ["SUNO: Custom mode with Instrumental on. This is its Style of Music:", style,
            "Suno does not keep these times: cut its song to %s afterwards." % clock(total)]

    heard = os.path.realpath(os.path.join(ROOT, b.get("music"))) if b.get("music") else ""
    if heard and os.path.isfile(heard):
        out += ["", "THE MUSIC AS IT SOUNDS NOW: to upload as a reference, for example for a Cover in Suno", "  " + heard]
    folder = os.path.join(board_dir(), "export")
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, "audio_plan.txt")
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")
    return {"path": path, "parts": len(parts)}


def v2_clean(body):
    """Cleaning up the bin. The page first takes the binned cards out of the board and saves it; then this deletes every
    picture in storyboard/cards that no card of the saved board refers to, and none of the film's other versions. dry:
    nothing is deleted, it only says how many pictures would go and how large they are (the bin's cards are counted
    too, since the page removes them first). Versions that were deleted go with their pictures (version_delete)."""
    dry, d = bool(body.get("dry")), os.path.join(board_dir(), "cards")
    with V2LOCK:
        try:
            with open(os.path.join(board_dir(), "board.json"), encoding="utf-8") as f:
                b = json.load(f)
        except (OSError, ValueError):
            return {"error": "The board has not been saved yet."}
        versions_mend()
        theirs, unread = other_cards()       # the other versions' pictures lie in the same folder
        if unread:
            return {"error": "The version “%s” cannot be read, so nothing was cleaned up: its pictures could not be told from the bin's." % unread[0]}
        keep = set(b.get("cards", {})) | theirs
        if dry:
            keep -= set(b.get("bin", []))
        count = size = 0
        for name in os.listdir(d) if os.path.isdir(d) else []:
            path = os.path.join(d, name)
            if name.lower().endswith(".png") and ID.match(name[:-4]) and name[:-4] not in keep and os.path.isfile(path):
                count += 1
                size += os.path.getsize(path)
                if not dry:
                    os.remove(path)
        if not dry:                          # the boards of deleted versions waited for this, like the bin's cards
            shutil.rmtree(os.path.join(board_dir(), "versions", "deleted"), ignore_errors=True)
    return {"count": count, "bytes": size, "files": v2_files()}


# ---------- versions ----------
# A film can have versions: other cuts of the same film, each with its own shots, lengths, rows and pictures.
# storyboard/board.json is always the version that is open: whatever reads a film reads its open version, and a film
# without versions is as it always was. The other versions wait in storyboard/versions/<id>.json; their names and their
# order are in storyboard/versions.json. A new version is a copy of the open one with copies of its pictures (under new
# ids, in the same storyboard/cards), so nothing done to one version changes another. What other programs render
# (shots/<shot>/<row>/) and the music's files are there once: two versions that show the same row of the same shot show
# the same file.
VNAME = 60                                   # the longest name of a version
VMOST = 40                                   # the most versions a film can have


def versions_file():
    return os.path.join(board_dir(), "versions.json")


def version_file(vid, sb=None):
    """Where a version that is not open waits."""
    if not ID.match(str(vid)):
        raise ValueError("bad version")
    return os.path.join(sb or board_dir(), "versions", str(vid) + ".json")


def free_version_id(ids):
    have = {os.path.normcase(i) for i in ids}
    return next("v%d" % n for n in range(1, 100000) if "v%d" % n not in have)


def free_version_name(names, first=1):
    """"Version N" with the first free number from `first` on: a new version counts on from how many there are, so the
    third one made is "Version 3" also when the first two have got names of their own."""
    have = {n.lower() for n in names}
    return next("Version %d" % n for n in range(first, 100000) if "version %d" % n not in have)


def versions_at(sb):
    """The versions of the film whose storyboard folder is sb -> {"open": id, "list": [{"id", "name"}, …]} in the order
    they were made, or None for a film that has none. A board file that lies in storyboard/versions/ without being in
    the list is a version too, under its file's name: nothing in that folder is out of sight. One that the list names
    but whose file is gone is left out."""
    index = None
    try:
        with open(os.path.join(sb, "versions.json"), encoding="utf-8") as f:
            index = json.load(f)
        if not (isinstance(index, dict) and isinstance(index.get("list"), list) and ID.match(str(index.get("open", "")))):
            index = None
    except (OSError, ValueError):
        index = None
    try:
        d = os.path.join(sb, "versions")
        found = sorted((n[:-5] for n in os.listdir(d) if n.lower().endswith(".json") and ID.match(n[:-5]) and os.path.isfile(os.path.join(d, n))), key=str.lower)
    except OSError:
        found = []
    if index is None and not found:
        return None
    same = lambda a, b: os.path.normcase(a) == os.path.normcase(b)   # a file is found under any capitals where folders are
    opened, out = str(index["open"]) if index else "", []
    for e in index["list"] if index else []:
        vid = str(e.get("id", "")) if isinstance(e, dict) else ""
        if ID.match(vid) and not any(same(vid, x["id"]) for x in out) and (same(vid, opened) or any(same(vid, n) for n in found)):
            out.append({"id": vid, "name": " ".join(str(e.get("name") or "").split())[:VNAME] or vid})
    for vid in found:                        # board files the list does not name
        if not any(same(vid, x["id"]) for x in out) and not same(vid, opened):
            out.append({"id": vid, "name": vid})
    mine = next((x for x in out if same(x["id"], opened)), None)
    if mine:
        opened = mine["id"]
    else:                                    # the open version is in no list (or there is no list): it comes first
        opened = opened or free_version_id([x["id"] for x in out])
        out.insert(0, {"id": opened, "name": free_version_name([x["name"] for x in out])})
    return {"open": opened, "list": out}


def versions_write(v):
    path = versions_file()
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(v, f, indent=1, ensure_ascii=False)
    os.replace(path + ".tmp", path)


def board_facts(path):
    """A board file in two numbers: its shots and its length. {} if it cannot be read."""
    try:
        with open(path, encoding="utf-8") as f:
            b = json.load(f)
        shots = b["shots"] if b.get("v") == 2 else None
        return {"shots": len(shots), "dur": round(sum(float(s.get("dur", 0)) for s in shots), 2)}
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return {}


def versions_state(sb=None):
    """For the page: the film's versions, each with its shots and its length -> {"open": id, "list": [{"id", "name",
    "shots", "dur"}, …]}. None for a film with one version only."""
    sb = sb or board_dir()
    v = versions_at(sb)
    if not v or len(v["list"]) < 2:
        return None
    for e in v["list"]:
        e.update(board_facts(os.path.join(sb, "board.json") if e["id"] == v["open"] else version_file(e["id"], sb)))
    return v


def version_open():
    """The version that is open, as a page is told it: its id, or "" for a film with one version."""
    v = versions_at(board_dir())
    return v["open"] if v and len(v["list"]) > 1 else ""


def other_versions():
    """The film's versions that are not open, each with its board as its file holds it (None for a file that cannot be
    read) -> [(its line of the list, its board), …]"""
    v, out = versions_at(board_dir()), []
    for e in v["list"] if v else []:
        if e["id"] == v["open"]:
            continue
        try:
            with open(version_file(e["id"]), encoding="utf-8") as f:
                b = json.load(f)
            b = b if isinstance(b, dict) and isinstance(b.get("cards"), dict) else None
        except (OSError, ValueError):
            b = None
        out.append((e, b))
    return out


def other_cards():
    """The cards of the versions that are not open: their pictures lie in the same folder as the open version's, and
    belong to them. -> (their ids, the names of versions whose file cannot be read)"""
    ids, unread = set(), []
    for e, b in other_versions():
        if b is None:
            unread.append(e["name"])
        else:
            ids |= {str(cid) for cid in b["cards"]}
    return ids, unread


def versions_mend():
    """Finishes a switch to another version that was cut short (version_switch). The switch writes down where it comes
    from ("from" in versions.json), then puts the chosen version's file in board.json's place, then takes the note out
    again: with the note still there, the last two steps are made now. Called with V2LOCK held."""
    try:
        with open(versions_file(), encoding="utf-8") as f:
            v = json.load(f)
        if not isinstance(v, dict) or "from" not in v:
            return
        vid, was = str(v["open"]), str(v["from"])
        waiting, kept = version_file(vid), version_file(was)
    except (OSError, ValueError, KeyError, TypeError):
        return
    board = os.path.join(board_dir(), "board.json")
    if os.path.isfile(waiting):
        if os.path.isfile(kept):             # the version that was open is safe among the others: the chosen one takes its place
            os.replace(waiting, board)
            SEEN[board] = file_hash(board)
        else:                                # it is not: board.json still is that version, and stays the open one
            v["open"] = was
    del v["from"]
    versions_write(v)


def version_switch(v, vid):
    """Puts another version in board.json's place (V2LOCK held; v: versions_at). In steps that lose nothing wherever they
    are cut: the open version is copied to its place among the others; versions.json says which one is open now, and
    where the switch came from; the chosen one's file becomes board.json; the note comes out again (versions_mend
    finishes a switch that stopped before that). -> None, or what went wrong"""
    board, was = os.path.join(board_dir(), "board.json"), v["open"]
    try:
        with open(version_file(vid), encoding="utf-8") as f:
            good = json.load(f).get("v") == 2
    except (OSError, ValueError, AttributeError):
        good = False
    if not good:
        return "That version's file cannot be read."
    os.makedirs(os.path.join(board_dir(), "versions"), exist_ok=True)
    kept = version_file(was)
    for _ in range(5):                       # a copy of board.json as it is now: once more if something wrote it meanwhile
        shutil.copyfile(board, kept + ".tmp")
        if file_hash(kept + ".tmp") == file_hash(board):
            break
    os.replace(kept + ".tmp", kept)
    versions_write({"open": vid, "from": was, "list": v["list"]})
    os.replace(version_file(vid), board)
    versions_write({"open": vid, "list": v["list"]})
    SEEN[board] = file_hash(board)
    return None


def new_card_id(taken):
    """A new card id, made as the page makes them (newId in js/base.js): the time, and a little chance."""
    digits = "0123456789abcdefghijklmnopqrstuvwxyz"
    b36 = lambda n: (b36(n // 36) if n >= 36 else "") + digits[n % 36]
    while True:
        cid = "c" + b36(int(time.time() * 1000)) + b36(int.from_bytes(os.urandom(2), "big") % 1296)
        if cid not in taken:
            taken.add(cid)
            return cid


def version_copy(b, taken):
    """A board once more, for a new version: every picture its frames show and every one on its wall gets a new id, and
    its file is copied (the bin stays behind). taken: the ids in use. -> the new board"""
    b = json.loads(json.dumps(b))
    frames = [f for s in b["shots"] for f in (s.get("beats") or [s])]
    new, d, made = {}, os.path.join(board_dir(), "cards"), []
    for cid in [c for f in frames for c in f["cards"].values()] + b["wall"]:
        new[cid] = new_card_id(taken)
    try:
        for old, cid in new.items():
            if os.path.isfile(os.path.join(d, old + ".png")):
                made.append(os.path.join(d, cid + ".png"))
                shutil.copy2(os.path.join(d, old + ".png"), made[-1])   # with its time: a colour frame knows its drawing by it ("src")
    except OSError:
        for path in made:                    # no half a version: the copies made so far go again
            try:
                os.remove(path)
            except OSError:
                pass
        raise
    cards = {}
    for old, cid in new.items():
        c = dict(b["cards"][old])
        was, _, state = str(c.get("src", "")).partition("@")
        if was in new:                       # made from a drawing that came along: from its copy now
            c["src"] = new[was] + "@" + state
        cards[cid] = c
    b["cards"] = cards
    for f in frames:
        f["cards"] = {k: new[c] for k, c in f["cards"].items()}
    b["wall"], b["bin"] = [new[c] for c in b["wall"]], []
    return b


def version_new(name):
    """A new version: a copy of the open one, with copies of its pictures. It is the open one from then on; the version
    that was open stays as it was, among the others. Without a name it is "Version N". A film that had no versions has
    two afterwards: what it was ("Version 1"), and the new one. V2LOCK held."""
    name = " ".join(name.split())[:VNAME]
    try:
        with open(os.path.join(board_dir(), "board.json"), encoding="utf-8") as f:
            b = v2_check(json.load(f))
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return {"error": "The board has not been saved yet."}
    v = versions_at(board_dir()) or {"open": "v1", "list": [{"id": "v1", "name": "Version 1"}]}
    names = [e["name"] for e in v["list"]]
    if name.lower() in [n.lower() for n in names]:
        return {"error": "Another version has that name."}
    if len(v["list"]) >= VMOST:
        return {"error": "A film can have %d versions." % VMOST}
    vid = free_version_id([e["id"] for e in v["list"]])
    try:
        nb = version_copy(b, set(b["cards"]) | other_cards()[0] | set(v2_files()))
        os.makedirs(os.path.join(board_dir(), "versions"), exist_ok=True)
        path = version_file(vid)
        with open(path + ".tmp", "w", encoding="utf-8") as f:
            json.dump(nb, f, indent=1, ensure_ascii=False)
        os.replace(path + ".tmp", path)
    except OSError as e:
        return {"error": "The new version could not be written: %s" % (e.strerror or e)}
    v["list"].append({"id": vid, "name": name or free_version_name(names, len(v["list"]) + 1)})
    versions_write({"open": v["open"], "list": v["list"]})
    err = version_switch(v, vid)
    return {"error": err} if err else {"opened": vid}


def version_use(vid):
    """Another version opens. V2LOCK held."""
    v = versions_at(board_dir())
    if not v or not any(e["id"] == vid for e in v["list"]):
        return {"error": "That version is not there any more."}
    err = version_switch(v, vid) if vid != v["open"] else None
    return {"error": err} if err else {"opened": vid}


def version_rename(vid, name):
    name = " ".join(name.split())[:VNAME]
    v = versions_at(board_dir())
    e = next((e for e in v["list"] if e["id"] == vid), None) if v else None
    if not e:
        return {"error": "That version is not there any more."}
    if not name:
        return {"error": "Give the version a name."}
    if any(o is not e and o["name"].lower() == name.lower() for o in v["list"]):
        return {"error": "Another version has that name."}
    e["name"] = name
    versions_write({"open": v["open"], "list": v["list"]})
    return {}


def version_delete(vid):
    """A version goes. Its board file moves to storyboard/versions/deleted/ and its pictures stay in storyboard/cards:
    both wait there until the bin is cleaned up (v2_clean), like a card that was thrown away. If it was the open one,
    the version before it opens. With one version left, the film is a film without versions again. V2LOCK held."""
    v = versions_at(board_dir())
    if not v or not any(e["id"] == vid for e in v["list"]):
        return {"error": "That version is not there any more."}
    if len(v["list"]) < 2:
        return {"error": "This is the film's only version."}
    opened = None
    if vid == v["open"]:
        i = [e["id"] for e in v["list"]].index(vid)
        opened = v["list"][i - 1 if i else 1]["id"]
        err = version_switch(v, opened)
        if err:
            return {"error": err}
        v["open"] = opened
    gone = os.path.join(board_dir(), "versions", "deleted")
    os.makedirs(gone, exist_ok=True)
    to = next(p for p in (os.path.join(gone, "%s%s.json" % (vid, "" if n == 1 else "_%d" % n)) for n in range(1, 10000)) if not os.path.exists(p))
    os.replace(version_file(vid), to)
    v["list"] = [e for e in v["list"] if e["id"] != vid]
    if len(v["list"]) > 1:
        versions_write({"open": v["open"], "list": v["list"]})
    else:
        try:
            os.remove(versions_file())
        except OSError:
            pass
    return {"opened": opened} if opened else {}


def version_board(vid):
    """A version's board, only read: to compare it with the open one. -> "board", its "name", "files" (all versions'
    pictures lie in one folder), what its render rows show, and "marks": for each card of this version and of the open
    one a mark of what its picture holds, so that two cards with the same picture can be told."""
    with V2LOCK:
        v = versions_at(board_dir())
        e = next((e for e in v["list"] if e["id"] == vid), None) if v else None
        if not e:
            return {"error": "That version is not there any more."}
        try:
            boards = []
            for path in dict.fromkeys((os.path.join(board_dir(), "board.json") if vid == v["open"] else version_file(vid), os.path.join(board_dir(), "board.json"))):
                with open(path, encoding="utf-8") as f:
                    boards.append(v2_check(json.load(f)))
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            return {"error": "That version's file cannot be read."}
        marks = {}
        for b in boards:
            for cid in b["cards"]:
                h = file_hash(os.path.join(board_dir(), "cards", cid + ".png"))
                if h:
                    marks[cid] = h[:16]
    return {"board": boards[0], "name": e["name"], "files": v2_files(), "renders": v2_renders(boards[0]), "marks": marks}


def v2_version(body):
    """The page's work on versions. One of: "new": a name, or "" -> a copy of the open version, which opens; "use": an
    id -> that version opens; "rename": an id, with "name"; "delete": an id; "board": an id -> that version's board,
    only read. All but the last answer with "versions": the list as it is now (None once the film has one version), and
    "opened": the version that is open now, if another one than before."""
    if "board" in body:
        return version_board(str(body["board"]))
    with V2LOCK:
        versions_mend()
        if "new" in body:
            out = version_new(str(body["new"] or ""))
        elif "use" in body:
            out = version_use(str(body["use"]))
        elif "rename" in body:
            out = version_rename(str(body["rename"]), str(body.get("name", "")))
        elif "delete" in body:
            out = version_delete(str(body["delete"]))
        else:
            return {"error": "Nothing was asked."}
        return out if out.get("error") else dict(out, versions=versions_state())


# ---------- what the film holds (the Files view) ----------
# The Files view says where everything of the open film lies: for each row of the board how many pictures it has, how
# large they are and in which folder; then the music; then whatever else lies in the film's folder. Nothing here writes.
# Who made a picture is written down nowhere, so the view says only what the kind of a row tells: drawn, made by the
# image model, or put there by another program.
HOLDS_MOST = 20000                           # the files looked at for one answer; a folder with more is not counted to its end
HOLDS_LINES = 60                             # the lines an opened folder shows


def own_folder(parent, name):
    """Is this entry of a film's folder one of the board's own folders (storyboard, music, shots)? Where a folder is found
    under any capitals (Windows, most Macs), "Storyboard" is the board's folder too."""
    if name in SERVED:
        return True
    if name.lower() not in SERVED:
        return False
    try:
        return os.path.samefile(os.path.join(parent, name), os.path.join(parent, name.lower()))
    except OSError:
        return False


def folder_facts(folder, left, skip=(), prune=()):
    """Everything a folder holds, with what lies deeper -> {"n": files, "bytes": their size, "changed": when the newest
    one changed (s), "parts": the same three for each of the folder's own entries, by name, with "dir" for a folder}.
    left: a list of one number, the files that may still be looked at; when it runs out, counting stops and "more" says
    so. skip: files counted elsewhere; prune: folders counted elsewhere (both as os.path.normcase writes them)."""
    out = {"n": 0, "bytes": 0, "changed": 0, "parts": {}}
    base = len(folder.rstrip("\\/")) + 1
    for root, dirs, names in os.walk(folder):
        dirs[:] = sorted(d for d in dirs if os.path.normcase(os.path.join(root, d)) not in prune)
        for name in sorted(names):
            path = os.path.join(root, name)
            if os.path.normcase(path) in skip or name.lower() in ("thumbs.db", "desktop.ini"):
                continue
            if left[0] <= 0:
                out["more"] = True
                return out
            left[0] -= 1
            try:
                st = os.stat(path)
            except OSError:
                continue
            first = path[base:].split(os.sep, 1)
            part = out["parts"].setdefault(first[0], {"n": 0, "bytes": 0, "changed": 0, "dir": len(first) > 1})
            for d in (out, part):
                d["n"] += 1
                d["bytes"] += st.st_size
                d["changed"] = max(d["changed"], int(st.st_mtime))
    return out


def v2_holds(body):
    """What the open film holds on the disk. -> "path": the film's folder; "tool": what the computer's file manager is
    called; then three lists of rows, "pictures" (the board's rows, the wall, the bin), "music" and "other" (what else
    lies in the folder). A row: "name", "kind", "n" things of "of" places ("unit" says what a thing is), "bytes",
    "changed", "where" (the folders down to it, inside the film) and "show" (the folder its button opens), and "items":
    its lines when it is opened. "more": the folder is so large that not everything was counted."""
    try:
        with open(os.path.join(board_dir(), "board.json"), encoding="utf-8") as f:
            b = v2_check(json.load(f))
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        b = None                             # not saved yet
    left, counted = [HOLDS_MOST], set()
    total = lambda items: {"bytes": sum(i["bytes"] for i in items), "changed": max([i["changed"] for i in items] or [0])}

    def direct(folder, want=None):           # the files that lie in a folder itself: name -> size and date
        got = {}
        try:
            with os.scandir(folder) as found:
                for e in found:
                    if e.is_file() and e.name.lower() not in ("thumbs.db", "desktop.ini") and (want is None or want(e.name)):
                        st = e.stat()
                        got[e.name] = {"bytes": st.st_size, "changed": int(st.st_mtime)}
                        counted.add(os.path.normcase(e.path))
        except OSError:
            pass
        return got

    def rest(folder, name, prune=()):        # what a folder of the board holds besides what was counted: a row, or nothing
        f = folder_facts(os.path.join(ROOT, folder), left, counted, {os.path.normcase(os.path.join(ROOT, *p.split("/"))) for p in prune})
        return [dict(lines(f), key="rest-" + folder, name=name, kind="folder", tip="Files in this folder that the board does not use", n=f["n"], unit="file",
                     bytes=f["bytes"], changed=f["changed"], where=[folder], show=folder)] if f["n"] else []

    def lines(f):                            # an opened folder: its own entries, folders first
        parts = sorted(f["parts"].items(), key=lambda kv: (not kv[1]["dir"], kv[0].lower()))
        out = {"items": [{"name": k, "dir": v["dir"], "n": v["n"], "bytes": v["bytes"], "changed": v["changed"]} for k, v in parts[:HOLDS_LINES]]}
        if len(parts) > HOLDS_LINES:
            out["cut"] = len(parts) - HOLDS_LINES
        return out

    pics = {n[:-4]: v for n, v in direct(os.path.join(board_dir(), "cards"), lambda n: n.lower().endswith(".png") and bool(ID.match(n[:-4]))).items()}
    shots = b["shots"] if b else []
    wide = max(2, len(str(len(shots))))
    places = []                              # every place a picture can be in: a shot, or each frame of a shot that has frames
    for i, s in enumerate(shots):
        label = "%s %s" % (str(i + 1).zfill(wide), s["name"])
        beats = s["beats"] if len(s.get("beats") or []) > 1 else None
        for k, f in enumerate(beats or [s]):
            places.append((label + (" · frame %d" % (k + 1) if beats else ""), f["cards"]))
    cards_at = ["storyboard", "cards"]
    pictures = []
    for r in b["rows"] if b else []:
        row = {"key": "row-" + r["key"], "name": r["name"], "kind": r["type"], "on": r.get("on") is not False}
        if r["type"] == "render":            # what another program put into shots/<shot>/<row key>/: per shot the file the row shows
            items, kinds = [], set()
            for i, s in enumerate(shots):
                folder = render_dir(s["id"], r["key"])
                path, files, other, seq = newest_file(folder)
                if not path:
                    continue
                inside = direct(folder)
                items.append(dict(total(list(inside.values())), name="%s %s" % (str(i + 1).zfill(wide), s["name"]), file=os.path.basename(path),
                                  more=len(inside) - 1, where=["shots", s["id"], r["key"]], show="shots/%s/%s" % (s["id"], r["key"])))
                kinds.add("clip" if seq or path.lower().endswith(VIDEO) else "picture")
            row.update(total(items), n=len(items), of=len(shots), unit=kinds.pop() if len(kinds) == 1 else "file" if kinds else "clip",
                       where=["shots", "each shot", r["key"]], show="shots", items=items)
        else:
            items, src = [], 0
            for label, cards in places:
                cid = cards.get(r["key"])
                if cid in pics:
                    items.append(dict(pics[cid], name=label, file=cid + ".png", where=cards_at))
                    src += 1 if b["cards"][cid].get("src") else 0
            row.update(total(items), n=len(items), of=len(places), unit="drawing" if r["type"] == "drawing" else "picture",
                       where=cards_at, show="storyboard/cards", items=items)
            if r["type"] == "colour":
                row["src"] = src             # how many of them say which drawing they were made from
        pictures.append(row)
    if b:
        held = {r["key"]: r["type"] for r in b["rows"]}
        sheet = lambda cid, i: b["cards"][cid].get("name") or " ".join(b["cards"][cid].get("text", "").split())[:60] or "Sheet %d" % (i + 1)
        items = [dict(pics[cid], name=sheet(cid, i), file=cid + ".png", where=cards_at) for i, cid in enumerate(b["wall"]) if cid in pics]
        if items:
            pictures.append(dict(total(items), key="wall", name="On the wall", kind="wall", n=len(items), unit="sheet", where=cards_at, show="storyboard/cards", items=items,
                                 made=sorted({held.get(b["cards"][cid]["row"], "drawing") for cid in b["wall"] if cid in pics}, reverse=True)))
        used = {cid for _, cards in places for cid in cards.values()} | set(b["wall"])
        theirs = []                          # the film's other versions keep their pictures in the same folder
        for e, ob in other_versions():
            ids = set((ob or {}).get("cards", {}))
            mine = [pics[cid] for cid in sorted(ids) if cid in pics and cid not in used]
            used |= ids
            if mine:
                theirs.append(dict(total(mine), name=e["name"], says="%d picture%s" % (len(mine), "" if len(mine) == 1 else "s"), n=len(mine), where=cards_at))
        if theirs:
            pictures.append(dict(total(theirs), key="versions", name="Other versions", kind="versions", n=sum(i["n"] for i in theirs), unit="picture",
                                 tip="The pictures of this film's other versions. All versions keep their pictures in one folder.",
                                 where=cards_at, show="storyboard/cards", items=theirs))
        items = [dict(pics[cid], name=sheet(cid, i) if cid in b["cards"] else "No longer on the board", file=cid + ".png", where=cards_at)
                 for i, cid in enumerate(c for c in sorted(pics) if c not in used)]
        if items:
            pictures.append(dict(total(items), key="bin", name="In the bin", kind="bin", note="until you clean up", n=len(items), unit="picture",
                                 tip="What was thrown away, and pictures that are no longer on the board. Clean up, in the bin, deletes them.",
                                 where=cards_at, show="storyboard/cards", items=items))

    music = []
    sound = lambda n: n.lower().endswith((".mp3", ".wav"))
    found = direct(os.path.join(ROOT, "music"), sound)
    if found:
        plays = {b["music"]: "plays under the film", b["music_base"]: "the track the parts are laid over"} if b else {}
        items = [dict(v, name=n, note=plays.get("music/" + n, "")) for n, v in sorted(found.items(), key=lambda kv: kv[0].lower())]
        music.append(dict(total(items), key="tracks", name="Tracks", kind="tracks", n=len(items), unit="track", where=["music"], show="music", items=items))
    found = direct(PARTS, sound)
    if found:
        takes = {}                           # part id -> its takes
        for n in found:
            m = re.match(r"(.+)_(\d+)(hq)?\.mp3$", n)
            takes.setdefault(m.group(1) if m else "", []).append(n)
        items = []
        for k, q in enumerate(b["parts"] if b else []):
            mine = takes.pop(q["id"], [])
            if mine:
                pick = os.path.basename(q["pick"]) if os.path.basename(q["pick"]) in mine else max(mine, key=lambda n: found[n]["changed"])
                items.append(dict(total([found[n] for n in mine]), name=q["name"] or "Part %d" % (k + 1), file=pick, more=len(mine) - 1,
                                  note="in the film" if os.path.basename(q["pick"]) in mine else ""))
        loose = [n for mine in takes.values() for n in mine]
        if loose:
            items.append(dict(total([found[n] for n in loose]), name="Of parts that are gone", file=sorted(loose)[0], more=len(loose) - 1))
        music.append(dict(total(list(found.values())), key="parts", name="Parts", kind="parts", n=len(found), unit="take", where=["music", "parts"], show="music/parts", items=items))

    other = []
    path = os.path.join(board_dir(), "board.json")
    if os.path.isfile(path):
        st = os.stat(path)
        counted.add(os.path.normcase(path))
        other.append({"key": "board", "name": "The board", "kind": "board", "note": "shots, words, timing", "tip": "The film itself: its shots, their words and their timing, and which picture belongs where", "n": 1, "unit": "small file",
                      "bytes": st.st_size, "changed": int(st.st_mtime), "where": ["storyboard"], "show": "storyboard"})
    vfiles = direct(os.path.join(board_dir(), "versions"), lambda n: n.lower().endswith(".json"))   # the other versions, one small file each
    lies = os.path.isdir(os.path.join(board_dir(), "versions"))
    if os.path.isfile(versions_file()):      # and the list of their names
        st = os.stat(versions_file())
        counted.add(os.path.normcase(versions_file()))
        vfiles["versions.json"] = {"bytes": st.st_size, "changed": int(st.st_mtime)}
    if vfiles:
        other.append(dict(total(list(vfiles.values())), key="vfiles", name="Versions", kind="board", note="the film's other cuts",
                          tip="The film's other versions, one small file each with its shots, words and timing, and the list of their names",
                          n=len(vfiles), unit="small file", where=["storyboard", "versions"] if lies else ["storyboard"], show="storyboard/versions" if lies else "storyboard"))
    f = folder_facts(os.path.join(board_dir(), "export"), left)
    if f["n"]:
        other.append(dict(lines(f), key="export", name="Exports", kind="folder", n=f["n"], unit="file", bytes=f["bytes"], changed=f["changed"],
                          where=["storyboard", "export"], show="storyboard/export"))
    other += rest("storyboard", "More in storyboard", ["storyboard/export"]) + rest("music", "More in music") + rest("shots", "More in shots")
    single = {}
    try:
        with os.scandir(ROOT) as found:
            entries = sorted(found, key=lambda e: e.name.lower())
    except OSError:
        entries = []
    for e in entries:
        if own_folder(ROOT, e.name) or e.name.startswith(".") or e.name.lower() in ("thumbs.db", "desktop.ini"):
            continue
        try:
            if e.is_dir():
                f = folder_facts(e.path, left)
                other.append(dict(lines(f), key="dir-" + e.name, name=e.name, kind="film" if has_board(e.path) else "folder", n=f["n"], unit="file",
                                  bytes=f["bytes"], changed=f["changed"], where=[e.name], show=e.name))
            else:
                st = e.stat()
                single[e.name] = {"name": e.name, "dir": False, "n": 1, "bytes": st.st_size, "changed": int(st.st_mtime)}
        except OSError:
            pass
    if single:
        items = list(single.values())
        other.append(dict(total(items), key="single", name="Single files", kind="folder", n=len(items), unit="file", where=[], show="",
                          items=items[:HOLDS_LINES], cut=max(0, len(items) - HOLDS_LINES)))
    named = {e.name.lower(): e.name for e in entries if own_folder(ROOT, e.name)}   # the board's own folders as they are written on the disk
    written = lambda where: [named.get(where[0], where[0])] + where[1:] if where else where
    for r in pictures + music + other:
        r["where"] = written(r["where"])
        for it in r.get("items", []):
            if "where" in it:
                it["where"] = written(it["where"])
    return {"path": ROOT, "sep": os.sep, "tool": "Explorer" if os.name == "nt" else "Finder" if sys.platform == "darwin" else "the file manager",
            "saved": b is not None, "pictures": pictures, "music": music, "other": other, "more": left[0] <= 0}


def v2_show(body):
    """The computer's own file manager, opened at a folder of the open film. "path": the folder's place inside the film,
    as the Files view names it ("storyboard/cards"); nothing: the film's folder itself. Only a folder that is there, and
    none outside the film."""
    names = [p for p in str(body.get("path", "")).replace("\\", "/").split("/") if p]
    path = os.path.join(ROOT, *names) if names else ROOT
    root, real = os.path.normcase(os.path.realpath(ROOT)), os.path.normcase(os.path.realpath(path))
    if ".." in names or not (real == root or real.startswith(root.rstrip("\\/") + os.sep)):
        return {"error": "That folder is not part of this film."}
    if not os.path.isdir(path):
        return {"error": "That folder is not there yet."}
    show_folder(path)
    return {"path": path}


# ---------- projects ----------
def project_state():
    st = settings()
    return {"project": ROOT or "", "name": os.path.basename(ROOT) if ROOT else "", "home": films_home(),
            "recent": [{"path": r, "name": os.path.basename(r), "there": os.path.isdir(r)} for r in st["recent"]]}


UNTITLED = "Untitled film"                   # the name of a film that has none yet; a second one is "Untitled film 2"


def films_home():
    """Where a film goes when nobody chose a place: the Documents folder, or the home folder."""
    if os.name == "nt":
        try:                                 # Windows says where Documents is: it is not always in the home folder (OneDrive moves it)
            import ctypes
            buf = ctypes.create_unicode_buffer(260)
            if ctypes.windll.shell32.SHGetFolderPathW(None, 5, None, 0, buf) == 0 and os.path.isdir(buf.value):
                return os.path.normpath(buf.value)
        except Exception:
            pass
    home = os.path.expanduser("~")
    docs = os.path.join(home, "Documents")
    return docs if os.path.isdir(docs) else home


def move_folder(old, new):
    """Moves a film's folder. Returns "" when it is in the new place, or what went wrong: then it is where it was."""
    other_drive = os.path.splitdrive(os.path.abspath(old))[0].lower() != os.path.splitdrive(os.path.abspath(new))[0].lower()
    for go in range(10):                     # on the same drive: at once, and as a whole or not at all
        try:
            os.rename(old, new)
            return ""
        except OSError as e:
            if other_drive:
                break
            if go == 9 or not isinstance(e, PermissionError):
                return ("The film's folder could not be moved (%s). A program may have one of its files open: "
                        "close it and try again." % (e.strerror or e))
            time.sleep(0.3)                  # a virus scanner or Windows' search may look into a new file for a moment
    try:                                     # another drive: all of it is copied first, and only then the old folder goes
        shutil.copytree(old, new)
    except OSError as e:
        shutil.rmtree(new, ignore_errors=True)
        return "The film could not be copied to that place (%s)." % (e.strerror or e)
    shutil.rmtree(old, ignore_errors=True)   # a file that cannot be removed stays behind; the film itself is in the new place
    return ""


OPENING = threading.Lock()                   # one change of the open film at a time


def open_project(body):
    """Open a folder as the project. With "create", "path" is the parent and "name" the new folder to make in it.
    With "untitled", a film is made without a name: "Untitled film", in "path" or else in Documents, so the board can
    start at once. With "move", the open film's folder becomes "path"/"name": the film is saved under a name, or in
    another place."""
    with OPENING:
        return open_project_now(body)


def open_project_now(body):
    path = os.path.normpath(str(body.get("path", "")).strip().strip('"'))
    create, untitled, move = bool(body.get("create")), bool(body.get("untitled")), bool(body.get("move"))
    if move and ROOT is None:
        return {"error": "No film is open."}
    if untitled:
        chosen = bool(str(body.get("path", "")).strip())
        if ROOT is not None and not chosen:  # the board's start asks for one when no film is open: a second page that asks gets the first one's
            return project_state()
        home = path if chosen else films_home()
        if not os.path.isabs(home) or not os.path.isdir(home):
            return {"error": "The folder to create it in does not exist." if chosen else "No place for a first film was found."}
        path = next((p for p in (os.path.join(home, UNTITLED + (" %d" % n if n > 1 else "")) for n in range(1, 1000))
                     if not os.path.exists(p)), "")
        if not path:
            return {"error": "Give the new film a name."}
    elif create or move:
        name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", str(body.get("name", ""))).strip(" .")[:60]
        if not name:
            return {"error": "Give the film a name." if move else "Give the new project a name."}
        if not os.path.isdir(path):
            return {"error": "The folder to put it in does not exist." if move else "The folder to create it in does not exist."}
        path = os.path.join(path, name)
        same = move and os.path.normcase(path) == os.path.normcase(ROOT)   # the folder it is in, perhaps written with other capitals
        if same and path == ROOT:
            return {"error": "The film is in that folder under that name already."}
        if move and not same and os.path.normcase(path).startswith(os.path.normcase(ROOT) + os.sep):
            return {"error": "A film cannot go into its own folder."}
        if os.path.exists(path) and not same:
            return {"error": "A folder with that name is already there. " + ("Choose another name." if move else "Open it instead.")}
    elif not os.path.isabs(path) or not os.path.isdir(path):
        return {"error": "That folder does not exist."}
    old = ROOT
    with GATE:                               # see AtWork: wait until nothing is at work on the project that is open now
        if not GATE.wait_for(lambda: not AT_WORK[0], timeout=20):
            return {"error": "The board is still at work on the open film (a picture or music is being made). Try again when it is done."}
        if move:
            wrong = move_folder(ROOT, path)
            if wrong:
                return {"error": wrong}
            for k in [k for k in SEEN if os.path.normcase(k).startswith(os.path.normcase(old) + os.sep)]:
                SEEN.pop(k, None)            # what was read there says nothing about a film that is made in that place later
        elif create or untitled:
            os.makedirs(path)
        use_project(path)
    st = settings()
    st["project"] = ROOT
    before = [r for r in st["recent"] if not (move and os.path.normcase(r) == os.path.normcase(old))]   # a moved film is no longer where it was
    st["recent"] = [ROOT] + [r for r in before if os.path.normcase(r) != os.path.normcase(ROOT)][:11]
    write_settings(st)
    return project_state()


def list_dirs(path):
    """The folders inside a folder, for the project picker. Names only, never file contents."""
    path = os.path.normpath(path) if path else ""
    if not path or not os.path.isdir(path):  # the top: the drives, and the home folder as a start
        drives = ["%s:\\" % c for c in "ABCDEFGHIJKLMNOPQRSTUVWXYZ" if os.path.isdir("%s:\\" % c)] if os.name == "nt" else ["/"]
        return {"path": "", "parent": None, "dirs": [{"name": d, "path": d} for d in drives + [os.path.expanduser("~")]], "board": False}
    names = []
    try:
        for e in os.scandir(path):
            if e.is_dir() and not e.name.startswith((".", "$")) and e.name not in ("__pycache__", "System Volume Information"):
                # Windows keeps hidden and system folders in every home folder ("Application Data", "Cookies"): not places for a film
                if getattr(e.stat(follow_symlinks=False), "st_file_attributes", 0) & 6:
                    continue
                names.append(e.name)
    except OSError:
        pass
    parent = os.path.dirname(path)
    return {"path": path, "parent": "" if parent == path else parent,
            "dirs": [{"name": n, "path": os.path.join(path, n), "board": has_board(os.path.join(path, n))} for n in sorted(names, key=str.lower)],
            "board": has_board(path)}


def has_board(folder):
    """True if the folder holds a storyboard: the board's own file, one made in between (storyboard/v2/), or the first version's."""
    return any(os.path.isfile(os.path.join(folder, "storyboard", *p)) for p in (("board.json",), ("v2", "board.json"), ("board_first_version.json",)))


# ---------- open and save as ----------
# The window that opens a film, or saves it under a name, is built like the computer's own file window (js/files.js):
# places at the left, what a folder holds in a list, and at the top a path to copy or to paste. A film is a folder, and
# it shows as one line with its first picture: nobody has to look into it to open it.
def shell_folder(csidl):
    """One of Windows' own folders by its number (0x10: the Desktop), or "" where Windows cannot say."""
    try:
        import ctypes
        buf = ctypes.create_unicode_buffer(260)
        if ctypes.windll.shell32.SHGetFolderPathW(None, csidl, None, 0, buf) == 0 and os.path.isdir(buf.value):
            return os.path.normpath(buf.value)
    except Exception:
        pass
    return ""


def downloads_folder():
    """Where downloads go: Windows keeps a Downloads folder that was moved in its registry; else it is in the home folder."""
    if os.name == "nt":
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders") as k:
                path = os.path.normpath(os.path.expandvars(winreg.QueryValueEx(k, "{374DE290-123F-4565-9164-39C4925E467B}")[0]))
            if os.path.isabs(path) and os.path.isdir(path):
                return path
        except Exception:
            pass
    return os.path.join(os.path.expanduser("~"), "Downloads")


def drives():
    """The computer's drives, named the way its own file window names them: [(path, name)]."""
    if os.name != "nt":
        return [("/", "Computer")]
    out = []
    try:
        import ctypes
        k = ctypes.windll.kernel32
        bits = k.GetLogicalDrives()
        for n in range(26):
            root = "%s:\\" % chr(65 + n)
            kind = k.GetDriveTypeW(root) if bits >> n & 1 else 0   # 2: a stick or a card, 3: a disk, 4: a network drive
            if kind not in (2, 3, 4):
                continue
            label = ctypes.create_unicode_buffer(261)
            if kind == 3:                    # only a disk is asked for its name: a card reader without a card can make Windows wait
                k.GetVolumeInformationW(root, label, 261, None, None, None, None, 0)
            out.append((root, "%s (%s)" % (label.value or {2: "USB Drive", 3: "Local Disk", 4: "Network Drive"}[kind], root[:2])))
    except Exception:
        out = [(d, "Local Disk (%s)" % d[:2]) for d in ("%s:\\" % c for c in "CDEFGHIJKLMNOPQRSTUVWXYZ") if os.path.isdir(d)]
    return out


def places():
    """The places at the left of the window: the Desktop, Documents and Downloads, then the drives."""
    home, docs = os.path.expanduser("~"), films_home()
    known = (("Desktop", "desktop", (shell_folder(0x10) if os.name == "nt" else "") or os.path.join(home, "Desktop")),
             ("Home" if os.path.normcase(docs) == os.path.normcase(home) else "Documents", "documents", docs),
             ("Downloads", "downloads", downloads_folder()))
    return ([{"name": n, "kind": k, "path": os.path.normpath(p)} for n, k, p in known if p and os.path.isdir(p)]
            + [{"name": n, "kind": "drive", "path": p} for p, n in drives()])


def film_facts(folder):
    """What the window says about a film in its one line: when it was last changed, how many shots it has, how long it is,
    and the card that is its first picture. Read from the film's own file; {} where there is none to read."""
    out = {}
    try:
        path = os.path.join(folder, "storyboard", "board.json")
        st = os.stat(path)
        out["changed"] = int(st.st_mtime)
        if st.st_size > 8 << 20:
            return out
        with open(path, encoding="utf-8") as f:
            b = json.load(f)
        shots = b.get("shots") if isinstance(b, dict) and b.get("v") == 2 else None
        if not isinstance(shots, list):       # a board of the first version: it is brought over when it is opened
            return out
        out["shots"], out["dur"] = len(shots), round(sum(float(s.get("dur", 0)) for s in shots), 2)
        v = versions_at(os.path.join(folder, "storyboard"))
        if v and len(v["list"]) > 1:
            out["versions"] = len(v["list"])
        rows = [r.get("key") for r in b.get("rows", []) if r.get("type") in ("drawing", "colour")]   # the sketch first, then the colours
        for s in shots[:24]:                 # the first shot that has a picture
            frames = s["beats"] if s.get("beats") else [s]
            cid = next((fr["cards"][k] for fr in frames for k in rows if k in (fr.get("cards") or {})), None)
            if cid and ID.match(str(cid)) and os.path.isfile(os.path.join(folder, "storyboard", "cards", cid + ".png")):
                out["thumb"] = cid
                break
    except (OSError, ValueError, TypeError, AttributeError, KeyError):
        pass
    return out


def film_picture(folder, cid):
    """The file of a film's card, for the small picture in the window's list. Only ever a card of a folder that holds a
    storyboard: the page names the folder and the card, and nothing else can be asked for this way."""
    if not ID.match(cid or "") or not os.path.isabs(folder) or not has_board(folder):
        return None
    path = os.path.join(folder, "storyboard", "cards", cid + ".png")
    return path if os.path.isfile(path) else None


def films_inside(folder):
    """How many films lie in a film's own folder: variants that were made there as folders of their own."""
    n = 0
    try:
        with os.scandir(folder) as inner:
            for k, e in enumerate(inner):
                if k >= 200:
                    break
                if not own_folder(folder, e.name) and not e.name.startswith(".") and e.is_dir() and has_board(e.path):
                    n += 1
    except OSError:
        pass
    return n


def as_written(path):
    """A path with its folders' names as they are really written. Windows finds a folder under any capitals, so a path
    typed by hand may have others: the window shows, and copies, the real ones. Any other path comes back as it is."""
    drive, rest = os.path.splitdrive(path)
    if os.name != "nt" or not re.match(r"^[A-Za-z]:$", drive):
        return path
    out = drive.upper() + os.sep
    for part in [p for p in rest.split(os.sep) if p]:
        try:
            names = os.listdir(out)
        except OSError:
            return path
        out = os.path.join(out, next((n for n in names if n.lower() == part.lower()), part))
    return out


def films_in(body):
    """What the Open and Save as window lists. "path": a folder -> the folders and the films in it; no path -> the films
    opened before. A film is one line. A path that leads to a film itself (typed or pasted, say) shows the folder the film
    lies in, and "pick" says which line it is; with "inside" it shows the film's own folder, for the films that lie in it."""
    path = str(body.get("path", "")).strip().strip('"')
    out = {"places": places(), "sep": os.sep}
    mine = os.path.normcase(ROOT) if ROOT else None
    if not path:
        items = []
        for r in settings()["recent"]:
            it = {"name": os.path.basename(r), "path": r, "film": True, "there": os.path.isdir(r), "where": os.path.dirname(r)}
            if it["there"]:
                it.update(film_facts(r))
            if os.path.normcase(r) == mine:
                it["open"] = True
            items.append(it)
        return dict(out, path="", name="Recent", parent=None, items=items, pick="")
    path = os.path.normpath(path)
    if not os.path.isabs(path) or not os.path.isdir(path):
        return {"error": "That folder does not exist.", "missing": True}
    if body.get("typed"):
        path = as_written(path)
    pick, inside = "", bool(body.get("inside")) and has_board(path)
    if has_board(path) and not inside and os.path.dirname(path) != path:
        pick, path = path, os.path.dirname(path)
    folders, films = [], []
    try:
        with os.scandir(path) as there:
            for e in there:
                try:
                    if not e.is_dir() or e.name.startswith((".", "$")) or e.name in ("__pycache__", "System Volume Information"):
                        continue
                    st = e.stat(follow_symlinks=False)
                    if getattr(st, "st_file_attributes", 0) & 6:   # hidden, or Windows' own (see list_dirs)
                        continue
                except OSError:
                    continue
                if inside and own_folder(path, e.name):   # a film's own folders are not places for another film
                    continue
                d = {"name": e.name, "path": e.path, "film": has_board(e.path), "changed": int(st.st_mtime)}
                (films if d["film"] else folders).append(d)
    except OSError as e:
        return {"error": "This folder cannot be opened (%s)." % (e.strerror or e)}
    folders.sort(key=lambda d: d["name"].lower())
    films.sort(key=lambda d: d["name"].lower())
    for n, d in enumerate(films):
        if n < 60:                           # each film's own file is read for its line: enough for any folder of films
            d.update(film_facts(d["path"]))
            d["inside"] = films_inside(d["path"])
        if os.path.normcase(d["path"]) == mine:
            d["open"] = True
    parent = os.path.dirname(path)
    return dict(out, path=path, name=os.path.basename(path) or path, parent=None if parent == path else parent,
                items=folders + films, pick=pick, inside=inside)


def new_folder(body):
    """Makes a folder ("New folder" in the Save as window). -> its path."""
    path = os.path.normpath(str(body.get("path", "")).strip().strip('"'))
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", str(body.get("name", ""))).strip(" .")[:60]
    if not name:
        return {"error": "Give the folder a name."}
    if name.split(".")[0].lower() in RESERVED:   # con, aux, nul …: Windows keeps these names for itself, and what gets one is hard to open or to remove
        return {"error": "Windows keeps the name “%s” for itself. Choose another name." % name}
    if not os.path.isabs(path) or not os.path.isdir(path):
        return {"error": "That folder does not exist."}
    new = os.path.join(path, name)
    if os.path.exists(new):
        return {"error": "A folder with that name is already there."}
    try:
        os.mkdir(new)
    except OSError as e:
        return {"error": "The folder could not be made here (%s)." % (e.strerror or e)}
    return {"path": new}


# ---------- music ----------
KEYS = [n + " " + m for m in ("major", "minor") for n in ("C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B")]


def make_music(body):
    """One variation of a music part: a description, tempo, bar and key -> music/parts/<part>_<seed>.mp3.
    quality "high" uses the larger model (SONG_HQ) and writes <part>_<seed>hq.mp3."""
    pid = shot_id(body.get("id"))
    text = " ".join(str(body.get("text", "")).split())[:1000]
    if not text:
        return {"error": "Describe the music first."}
    bpm, sig = max(20, min(300, int(round(float(body.get("bpm", 120)))))), str(body.get("sig", "4"))
    key, seconds, seed = str(body.get("key", "")), max(10.0, min(240.0, float(body.get("seconds", 30)))), int(body.get("seed", 1))
    tags = "instrumental, no vocals, " + text + ", %d bpm" % bpm
    # an ending: ask for nothing but the close of a piece, so its last notes can be laid over the end of the film
    lyrics = "[Outro - the final flourish, the last chord rings out and dies away]\n[Instrumental]" if body.get("ending") else "[Instrumental]"
    enc = {"clip": ["1", 1], "tags": tags, "lyrics": lyrics, "seed": seed, "bpm": bpm, "duration": seconds,
           "timesignature": sig if sig in ("2", "3", "4", "6") else "4", "language": "en", "keyscale": key if key in KEYS else "C major",
           "generate_audio_codes": True, "cfg_scale": 2.0, "temperature": 0.85, "top_p": 0.9, "top_k": 0, "min_p": 0.0}
    hq = body.get("quality") == "high"  # the larger model: its files are loaded one by one, not from one checkpoint
    if hq:
        try:
            for folder, name in SONG_HQ:
                if name not in json.loads(comfy("/models/" + folder, timeout=5)):
                    return {"error": "The high quality music model is not installed (%s is missing). See Setup." % name}
        except urllib.error.URLError:
            raise
        except Exception:
            pass
        enc["clip"] = ["11", 0]
        model, vae, steps, cfg = ["10", 0], ["12", 0], 50, 7
    else:
        model, vae, steps, cfg = ["1", 0], ["1", 2], 8, 1
    flow = {
        "2": {"class_type": "TextEncodeAceStepAudio1.5", "inputs": enc},
        "3": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["2", 0]}},
        "4": {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": model, "shift": 3}},
        "5": {"class_type": "EmptyAceStep1.5LatentAudio", "inputs": {"seconds": seconds, "batch_size": 1}},
        "6": {"class_type": "KSampler", "inputs": {"model": ["4", 0], "positive": ["2", 0], "negative": ["3", 0], "latent_image": ["5", 0],
                                                   "seed": seed, "steps": steps, "cfg": cfg, "sampler_name": "euler", "scheduler": "simple", "denoise": 1}},
        "7": {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["6", 0], "vae": vae}},
        "8": {"class_type": "SaveAudioMP3", "inputs": {"audio": ["7", 0], "filename_prefix": "audio/board/%s_%d" % (pid, seed), "quality": "V0"}},
    }
    if hq:
        flow["10"] = {"class_type": "UNETLoader", "inputs": {"unet_name": SONG_HQ[0][1], "weight_dtype": "default"}}
        flow["11"] = {"class_type": "DualCLIPLoader", "inputs": {"clip_name1": SONG_HQ[1][1], "clip_name2": SONG_HQ[2][1], "type": "ace", "device": "default"}}
        flow["12"] = {"class_type": "VAELoader", "inputs": {"vae_name": SONG_HQ[3][1]}}
    else:
        flow["1"] = {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": SONG[1]}}
    t0, limit = time.time(), 900 if hq else 300
    try:
        job = json.loads(comfy("/prompt", {"prompt": flow}))["prompt_id"]
    except urllib.error.HTTPError as e:
        return {"error": "ComfyUI refused the job (is the music model installed? see Setup): " + e.read().decode("utf-8", "replace")[:400]}
    while True:
        hist = json.loads(comfy("/history/" + job))
        if job in hist:
            break
        if time.time() - t0 > limit:
            return {"error": "ComfyUI did not finish within %d minutes" % (limit // 60)}
        time.sleep(0.2)
    entry = hist[job]
    if entry.get("status", {}).get("status_str") == "error":
        return {"error": "ComfyUI failed: " + json.dumps(entry["status"].get("messages", ""))[:600]}
    a = entry["outputs"]["8"]["audio"][0]
    data = comfy("/view?" + urllib.parse.urlencode({"filename": a["filename"], "subfolder": a["subfolder"], "type": a["type"]}), timeout=60)
    os.makedirs(PARTS, exist_ok=True)
    name = "%s_%d%s.mp3" % (pid, seed, "hq" if hq else "")  # "hq" marks what the larger model made
    with open(os.path.join(PARTS, name), "wb") as f:
        f.write(data)
    return {"file": "music/parts/" + name, "seconds": round(time.time() - t0, 1)}


def music_parts():
    """part id -> its variations, newest first"""
    out = {}
    try:
        names = sorted(os.listdir(PARTS), key=lambda n: -os.path.getmtime(os.path.join(PARTS, n)))
    except OSError:
        return out
    for n in names:
        m = re.match(r"(.+)_(\d+)(hq)?\.mp3$", n)
        if m:
            out.setdefault(m.group(1), []).append("music/parts/" + n)
    return out


# The picture-describing model writes how a part's music sounds. It sees the pictures of the part's shots, laid side by
# side into one picture by the page, and reads what their text says happens.
MUSIC_WORDS = ("These storyboard pictures show one stretch of a film, in order, left to right and top to bottom.%s "
               "Describe the music for this stretch, for a music generator: the instruments, the mood, the pace and the "
               "texture, as one line of short phrases separated by commas, like: warm summer evening, gentle acoustic "
               "guitar, soft brushed drums, slow, hopeful.%s Instrumental, no singing, no names. No preamble.")


def v2_music_words(body):
    """The pictures of a part's shots (one picture, side by side) and their story -> how its music sounds, for the music model."""
    story = body.get("story") if isinstance(body.get("story"), list) else []
    lines = [" ".join(str(x).split())[:240].rstrip(". ") for x in story[:8] if str(x).strip()]
    told = (" What happens: " + "; ".join(lines) + ".") if lines else ""
    end = " This stretch ends the film." if body.get("ending") else ""
    out = look_at(body, MUSIC_WORDS % (told, end), 140)
    if "text" not in out:
        return out
    text = re.sub(r"^(music|description)\s*:\s*", "", " ".join(out["text"].split()).strip(" \"'"), flags=re.I).rstrip(".")
    return {"text": text[:1000], "seconds": out["seconds"]}


def v2_take_remove(body):
    """A take taken off the Music page: its file moves into music/parts/removed/, from where it can be put back by hand.
    Not a take that a part of the saved board plays in the film (the page saves the board first)."""
    f = str(body.get("file", ""))
    m = re.fullmatch(r"music/parts/([A-Za-z0-9_-]+_\d+(?:hq)?\.mp3)", f)
    if not m or not os.path.isfile(os.path.join(PARTS, m.group(1))):
        return {"error": "That take is not there any more."}
    with V2LOCK:
        try:
            with open(os.path.join(board_dir(), "board.json"), encoding="utf-8") as fh:
                b = json.load(fh)
        except (OSError, ValueError):
            return {"error": "The board has not been saved yet."}
        if any(isinstance(q, dict) and q.get("pick") == f for q in b.get("parts") or []):
            return {"error": "That take is in use in the film."}
        if any(isinstance(q, dict) and q.get("pick") == f for _e, ob in other_versions() for q in ((ob or {}).get("parts") or [])):
            return {"error": "That take is in use in another version of the film."}
        gone = os.path.join(PARTS, "removed")
        os.makedirs(gone, exist_ok=True)
        try:
            os.replace(os.path.join(PARTS, m.group(1)), os.path.join(gone, m.group(1)))
        except OSError:                      # being read right now, to be played
            return {"error": "The take's file is in use. Try again in a moment."}
    return {"removed": f}


def music_file(raw, name):
    """A music file the page was handed (an mp3 or a wav) -> the film's music folder, under a plain name."""
    stem, ext = os.path.splitext(os.path.basename(urllib.parse.unquote(name).replace("\\", "/")))
    ext = ext.lower()
    if ext not in (".mp3", ".wav") or not raw or len(raw) > 200_000_000:
        return {"error": "Choose an mp3 or a wav file, 200 MB at most."}
    if ext == ".wav" and (raw[:4] != b"RIFF" or raw[8:12] != b"WAVE"):
        return {"error": "This is not a wav file."}
    stem = re.sub(r"[^A-Za-z0-9_-]+", "_", stem).strip("_")[:60] or "music"
    if stem == "board2_song":                # the name the page joins the film's music under
        stem += "_file"
    os.makedirs(os.path.join(ROOT, "music"), exist_ok=True)
    path = os.path.join(ROOT, "music", stem + ext)
    with open(path + ".tmp", "wb") as f:
        f.write(raw)
    os.replace(path + ".tmp", path)
    return {"file": "music/" + stem + ext, "music": music_list()}


def save_song(body):
    """The joined track, made in the page from the chosen variations: a 16-bit WAV into the music folder."""
    raw = base64.b64decode(str(body.get("wav", "")).split(",", 1)[-1])
    if raw[:4] != b"RIFF" or raw[8:12] != b"WAVE" or len(raw) > 80_000_000:
        raise ValueError("not a WAV file, or too large")
    name = re.sub(r"[^A-Za-z0-9_-]", "_", str(body.get("name", "board_song")))[:40] or "board_song"
    os.makedirs(os.path.join(ROOT, "music"), exist_ok=True)
    with open(os.path.join(ROOT, "music", name + ".wav"), "wb") as f:
        f.write(raw)
    return {"file": "music/" + name + ".wav", "music": music_list()}


# ---------- export for After Effects ----------
# A script After Effects runs once (File > Scripts > Run Script File): it imports the pictures and the music and builds
# one composition with a layer per shot. Plain old JavaScript (ExtendScript), the board's data is written into it.
AE_SCRIPT = r"""// Storyboard -> After Effects. Run with File > Scripts > Run Script File...
(function () {
  var D = __DATA__;
  app.beginUndoGroup("Storyboard import");
  var folder = app.project.items.addFolder(D.name + " files");
  var comp = app.project.items.addComp(D.name, D.w, D.h, 1, D.dur, D.fps);
  var missing = [], refused = [], seen = {}, bad = {};
  function imp(path, seq) {                  // one footage item per file, also when several shots use it. seq: the file is the first of a sequence of numbered pictures
    if (seen[path]) return seen[path];
    if (bad[path]) return null;
    var f = new File(path), item;
    if (!f.exists) { bad[path] = 1; missing.push(path); return null; }
    var io = new ImportOptions(f);
    if (seq) {                               // all its pictures as one piece of footage. Numbers that go up evenly in steps of 2 or more (every second
      try { io.sequence = true; io.forceAlphabetical = seq.step !== 1; } catch (err) {}   // frame was rendered), or unevenly: the pictures one after the other, no gaps
    }
    try { item = app.project.importFile(io); } catch (err) { bad[path] = 1; refused.push(path); return null; }   // a render in a format After Effects does not read, a webm clip say
    if (seq) { try { item.mainSource.conformFrameRate = D.fps / (seq.step > 1 ? seq.step : 1); } catch (err) {} }   // the numbers are frames of the board's frame rate
    item.parentFolder = folder; seen[path] = item; return item;
  }
  function ease(prop, n) {                   // soft start and stop, like the board's monitor; n: 3 for scale, 1 for a position
    for (var i = 1; i <= prop.numKeys; i++) {
      try { var a = [], b = []; for (var k = 0; k < n; k++) { a.push(new KeyframeEase(0, 33)); b.push(new KeyframeEase(0, 33)); } prop.setTemporalEaseAtKey(i, a, b); } catch (err) {}
    }
  }
  function hold(L, a, b) {                   // a clip that does not reach from a to b: its first or its last picture is held there (time remapping)
    try {
      if (a >= L.startTime - 0.0005 && b <= L.startTime + L.source.duration + 0.0005) return;
      L.timeRemapEnabled = true;
      var tr = L.property("ADBE Time Remapping");
      tr.addKey(tr.keyTime(tr.numKeys) - comp.frameDuration);   // the last key lies one frame behind the last picture; this one lies on it
      tr.removeKey(tr.numKeys);
      L.inPoint = a; L.outPoint = b;
    } catch (err) {}
  }
  for (var i = 0; i < D.shots.length; i++) {
    var s = D.shots[i]; if (!s.file) continue;
    var item = imp(s.file, s.seq); if (!item) continue;
    var L = comp.layers.add(item); L.name = s.name;
    var fade = s.fade || 0, tail = s.tail || 0;   // a blend: half of it before the cut and half after; this layer lies over the one before
    var a = s.start - fade, b = s.end + tail;     // a clip (a render) starts with its shot, s.clip; the layer shows the part of it that belongs here
    try { L.startTime = s.video ? s.clip : a; L.inPoint = s.video ? Math.max(a, s.clip) : a; L.outPoint = b; } catch (err) {}
    if (s.video) { try { L.audioEnabled = false; } catch (err) {} hold(L, a, b); }   // the film's music is the sound; the clip's own is off
    if (fade) { try { var op = L.property("Opacity"); op.setValueAtTime(s.start - fade, 0); op.setValueAtTime(s.start + fade, 100); } catch (err) {} }
    var fit = 100 * Math.max(D.w / item.width, D.h / item.height);   // fill the frame
    var sc = L.property("Scale"), an = L.property("Anchor Point");
    if (s.cam) {                             // camera start and end frame: [left, top, width] as parts of the picture
      var ends = [[s.start, s.cam.a], [s.end - 1 / D.fps, s.cam.b]];
      for (var k = 0; k < 2; k++) {
        var t = ends[k][0], c = ends[k][1];
        an.setValueAtTime(t, [(c[0] + c[2] / 2) * item.width, (c[1] + c[2] / 2) * item.height]);
        sc.setValueAtTime(t, [fit / c[2], fit / c[2]]);
      }
      ease(an, 1); ease(sc, 3);
    } else sc.setValue([fit, fit]);
    if (s.notes) { try { L.property("Marker").setValueAtTime(s.start, new MarkerValue(s.notes)); } catch (err) {} }
    if (s.text) L.comment = s.text;
  }
  if (D.music) { var m = imp(D.music); if (m) { var ML = comp.layers.add(m); ML.name = "Music"; ML.moveToEnd(); } }
  for (var j = 0; j < D.shots.length; j++) {  // the cuts as composition markers, also for shots without a picture
    try { comp.markerProperty.setValueAtTime(D.shots[j].start, new MarkerValue(D.shots[j].name)); } catch (err) {}
  }
  comp.openInViewer();
  app.endUndoGroup();
  if (missing.length) alert("These files were not found and were left out:\n" + missing.join("\n"));
  if (refused.length) alert("After Effects could not read these files, so they were left out:\n" + refused.join("\n"));
})();
"""


# ---------- http ----------
# What the server is answering right now: a browser opens only a few connections to one server (six), and a request that
# never ends (a sound or a clip the browser stopped reading) keeps one of them. /api/inflight lists them, with their age.
INFLIGHT = {}


def inflight():
    now = time.time()
    return sorted(({"method": m, "path": p.split("?")[0][:160], "seconds": round(now - t, 1)} for m, p, t in list(INFLIGHT.values())
                   if not p.startswith("/api/inflight")), key=lambda r: -r["seconds"])


PAGES = {"open": set(), "seen": False, "closed": 0.0}   # the pages that are open in a browser now, as they said themselves


def page_says(body):
    """A page says that it opened or that it is closing (js/alive.js)."""
    pid = str(body.get("id", ""))[:40]
    if body.get("open"):
        PAGES["open"].add(pid)
        PAGES["seen"] = True
    else:
        PAGES["open"].discard(pid)
        PAGES["closed"] = time.time()
    return {"pages": len(PAGES["open"])}


def stop_with_board(grace=8):
    """Ends this server once the last page is closed, and the ComfyUI it started with it: start_board.bat starts the
    server without a window, so closing the board is the way to stop it. Only a page that says it is closing counts: a
    page that sleeps in the background, or a computer that sleeps, says nothing. F5 and a move to another page (Setup)
    close one page and open the next, so the server waits a few seconds, and it never ends in the middle of a request."""
    while True:
        time.sleep(1)
        if PAGES["seen"] and not PAGES["open"] and time.time() - PAGES["closed"] > grace and not INFLIGHT:
            p = COMFY_PROC[0]
            if p is not None and p.poll() is None:
                try:
                    quiet(["taskkill", "/PID", str(p.pid), "/T", "/F"], timeout=10)
                except Exception:
                    pass
            os._exit(0)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def handle(self):                        # a browser drops a connection it no longer needs, in the middle of a clip say: no error
        try:
            super().handle()
        except (ConnectionError, TimeoutError):
            self.close_connection = True

    def reply(self, code, body, ctype="application/json", extra=()):
        data = body if isinstance(body, bytes) else json.dumps(body).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        for k, v in extra:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def local(self):  # only answer when addressed as this machine
        return self.headers.get("Host", "") in ("127.0.0.1:%d" % PORT, "localhost:%d" % PORT)

    def own(self):  # a browser names the page that asks: only the board's own pages may change anything, no other website
        return self.headers.get("Origin") in (None, "http://127.0.0.1:%d" % PORT, "http://localhost:%d" % PORT)

    def page(self, name, ctype="text/html; charset=utf-8"):
        with open(os.path.join(HERE, name), "rb") as f:
            self.reply(200, f.read(), ctype)

    def send_file(self, rel):
        rel = urllib.parse.unquote(rel)
        path = os.path.realpath(os.path.join(ROOT, rel))
        ext = os.path.splitext(path)[1].lower()
        ok = rel.split("/")[0] in SERVED and path.startswith(os.path.realpath(ROOT) + os.sep) and ext in TYPES and os.path.isfile(path)
        if not ok:
            return self.reply(404, {"error": "not found"})
        size = os.path.getsize(path)
        start, end, code = 0, size - 1, 200
        m = re.match(r"bytes=(\d*)-(\d*)$", self.headers.get("Range", ""))
        if m and (m.group(1) or m.group(2)):  # audio and video seek with range requests
            if m.group(1):
                start, end = int(m.group(1)), min(int(m.group(2)) if m.group(2) else size - 1, size - 1)
            else:
                start = max(0, size - int(m.group(2)))
            if start > end:
                return self.reply(416, {"error": "bad range"}, extra=[("Content-Range", "bytes */%d" % size)])
            code = 206
        left = end - start + 1
        self.send_response(code)
        for k, v in [("Content-Type", TYPES[ext]), ("Content-Length", str(left)), ("Cache-Control", "no-store"), ("Accept-Ranges", "bytes")] \
                + ([("Content-Range", "bytes %d-%d/%d" % (start, end, size))] if code == 206 else []):
            self.send_header(k, v)
        self.end_headers()
        # In pieces: a render can be a large video. The file is open only while a piece is read, not while the browser
        # takes its time with it (a player that pauses stops taking): Windows moves or renames no folder while one of
        # its files is open, and a film's folder has to be able to move (open_project, "move").
        while left > 0:
            try:
                with open(path, "rb") as f:
                    f.seek(start)
                    piece = f.read(min(left, 1 << 20))
            except OSError:
                piece = b""
            if not piece:
                break
            self.wfile.write(piece)
            start += len(piece)
            left -= len(piece)
        if left:                             # the file got shorter or went away while it was sent: this answer cannot be completed
            self.close_connection = True

    def do_GET(self):
        INFLIGHT[id(self)] = ("GET", self.path, time.time())
        try:
            return self.get()
        finally:
            INFLIGHT.pop(id(self), None)

    def do_POST(self):
        INFLIGHT[id(self)] = ("POST", self.path, time.time())
        try:
            return self.post()
        finally:
            INFLIGHT.pop(id(self), None)

    def get(self):
        if not self.local():
            return self.reply(403, {"error": "local only"})
        path = self.path.split("?", 1)[0]
        try:
            if path == "/":
                return self.page("board.html")
            if path == "/sheet":
                return self.page("sheet.html")
            if path == "/setup":
                return self.page("setup.html")
            if path == "/board.css":
                return self.page("board.css", "text/css; charset=utf-8")
            if re.fullmatch(r"/js/[a-z]+\.js", path) and os.path.isfile(os.path.join(HERE, path[1:])):   # the board's own scripts, by plain names only
                return self.page(path[1:], "text/javascript; charset=utf-8")
            if path in ("/v2", "/v2/sheet"):  # where these two pages were while the board was being rebuilt
                return self.reply(302, b"", "text/plain", [("Location", "/" + path[4:])])
            if path == "/api/setup":
                return self.reply(200, setup_state())
            if path == "/api/project":
                return self.reply(200, project_state())
            if path == "/api/thumb":         # a film's first picture, for its line in the Open window
                q = urllib.parse.parse_qs(self.path.partition("?")[2])
                pic = film_picture(q.get("path", [""])[0], q.get("card", [""])[0])
                if not pic:
                    return self.reply(404, {"error": "not found"})
                with open(pic, "rb") as f:
                    return self.reply(200, f.read(), "image/png")
            if path == "/api/status":
                return self.reply(200, dict(board_status(), open_as=open_as()))
            if path == "/api/inflight":
                return self.reply(200, {"open": inflight()})
            if ROOT is None:                 # everything below needs an open project
                return self.reply(200 if path.startswith("/api/") else 404, {"error": "No project is open.", "no_project": True})
            if path.startswith("/file/"):
                return self.send_file(path[len("/file/"):])
            if path == "/api/music_parts":
                return self.reply(200, {"parts": music_parts(), "keys": KEYS})
            if path == "/api/v2/board":
                with AtWork():               # the first open of a project writes its board, so the project stays the open one meanwhile
                    b, fresh = v2_read()     # root: the page sends it back with all it writes, see do_POST
                    return self.reply(200, {"board": b, "files": v2_files(), "project": os.path.basename(ROOT), "root": ROOT, "imported": fresh,
                                            "looks": v2_looks(), "tracks": music_list(), "renders": v2_renders(b), "folders": render_folders(),
                                            "versions": versions_state()})
            self.reply(404, {"error": "not found"})
        except (ConnectionError, BrokenPipeError):
            pass
        except Exception as e:
            self.reply(500, {"error": "%s: %s" % (type(e).__name__, e)})

    def post(self):
        if not self.local() or not self.own():
            return self.reply(403, {"error": "local only"})
        try:
            raw = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            if self.path == "/api/page":
                return self.reply(200, page_says(json.loads(raw)))
            if self.path == "/api/project":
                return self.reply(200, open_project(json.loads(raw)))
            if self.path == "/api/dirs":
                return self.reply(200, list_dirs(str(json.loads(raw).get("path", ""))))
            if self.path == "/api/films":
                return self.reply(200, films_in(json.loads(raw)))
            if self.path == "/api/newfolder":
                return self.reply(200, new_folder(json.loads(raw)))
            if self.path == "/api/setup":
                body, s = json.loads(raw), settings()
                if "comfy_dir" in body and not INSTALL["on"]:   # while Install runs, the folder it fills stays the folder
                    s["comfy_dir"] = chosen_folder(body["comfy_dir"])
                    INSTALL["error"] = ""
                    write_settings(s)
                return self.reply(200, setup_state())
            if self.path == "/api/open_as":
                return self.reply(200, {"open_as": open_as(str(json.loads(raw).get("open_as", "")))})
            if self.path == "/api/install":
                return self.reply(200, install(json.loads(raw)))
            if self.path == "/api/install_stop":
                return self.reply(200, install_stop())
            if self.path == "/api/cloud":
                return self.reply(200, cloud_switch(json.loads(raw)))
            if self.path == "/api/keep":
                return self.reply(200, keep())
            if self.path == "/api/drawn":
                return self.reply(200, drawn(json.loads(raw)))
            if self.path == "/api/wake":
                return self.reply(200, wake())
            if self.path == "/api/start_comfy":
                return self.reply(200, start_comfy())
            if self.path == "/api/stop_comfy":
                return self.reply(200, stop_comfy())
            if self.path == "/api/free":
                comfy("/free", {"unload_models": True, "free_memory": True})
                return self.reply(200, {"freed": True})
            with AtWork():                   # everything else is about the open project, which stays the open one meanwhile
                if ROOT is None:
                    return self.reply(200, {"error": "No project is open.", "no_project": True})
                # A page says which project it shows. If another one has been opened since (in another tab, say), nothing
                # of that page may be written: its film would land in the folder of the other one.
                shown = self.headers.get("X-Project")
                if shown is not None and os.path.normcase(urllib.parse.unquote(shown)) != os.path.normcase(ROOT):
                    return self.reply(200, {"error": "Another project is open now. Load this page again to go on.", "other_project": True})
                out = self.film(raw)
                return self.reply(200, out) if out is not None else self.reply(404, {"error": "not found"})
        except urllib.error.URLError:
            self.reply(200, {"error": "ComfyUI is not running on 127.0.0.1:8188"})
        except Exception as e:
            self.reply(200, {"error": "%s: %s" % (type(e).__name__, e)})

    def film(self, raw):
        """What a page asks about the open project -> the answer, or None if nothing is known by that name."""
        if self.path == "/api/v2/export_video":      # the one request that is not JSON: the recorded film itself
            return v2_video(raw, self.headers.get("X-Fps", ""))
        if self.path == "/api/music_file":           # and a music file from the computer
            return music_file(raw, self.headers.get("X-Name", ""))
        body = json.loads(raw)
        if self.path == "/api/v2/board":
            with V2LOCK:                     # checked and written in one step, so a save of the page itself never counts as a change from outside
                if changed_outside():        # a storyreel command changed the film after this page had loaded it
                    return {"error": "This film was changed outside the board, by a storyreel command. Press F5 to load it "
                                     "again; the last change made here is not saved.", "changed_outside": True}
                versions_mend()
                if version_open() != urllib.parse.unquote(self.headers.get("X-Version", "")):   # a page says which version it shows: its board must not land in another one
                    return {"error": "Another version of this film is open now. Press F5 to see it; the last change made here is not saved.", "other_version": True}
                b = v2_write(body)
            return {"board": b, "files": v2_files(), "renders": v2_renders(b)}
        work = {"/api/gen": generate, "/api/describe": describe, "/api/describe_stop": describe_stop,
                "/api/music": make_music, "/api/music_save": save_song,
                "/api/v2/card": v2_card, "/api/v2/colour": v2_colour, "/api/v2/blend": v2_blend, "/api/v2/clean": v2_clean,
                "/api/v2/export_ae": v2_export_ae, "/api/v2/export_audio": v2_export_audio, "/api/v2/plan": v2_plan, "/api/v2/beat": v2_beat, "/api/v2/who": v2_who,
                "/api/v2/remove": v2_remove, "/api/v2/place": v2_place, "/api/v2/renders": v2_look, "/api/v2/reveal": v2_reveal,
                "/api/v2/music_words": v2_music_words, "/api/v2/take_remove": v2_take_remove,
                "/api/v2/holds": v2_holds, "/api/v2/show": v2_show, "/api/v2/version": v2_version}.get(self.path)
        return work(body) if work else None


if __name__ == "__main__":
    last = settings()["project"]             # reopen the project of last time, if it is still there
    if last and os.path.isdir(last):
        use_project(last)
    if os.path.isfile(os.path.join(HERE, "cloud_door.py")):   # the way to the cloud: without that file the board has none
        sys.path.insert(0, HERE)             # ComfyUI's own Python does not look beside the script
        import cloud_door
        cloud_door.plug(sys.modules[__name__])
    if "--stop-with-board" in sys.argv:      # start_board.bat: no window to close, so the server ends with the board's last page
        threading.Thread(target=stop_with_board, daemon=True).start()
    print("Storyreel on http://127.0.0.1:%d" % PORT, flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
