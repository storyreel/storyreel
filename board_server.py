# -*- coding: utf-8 -*-
"""Storyboard board: a film as a strip of shots over its music, each shot a rough sketch that the image model completes.

    python board_server.py        then open http://127.0.0.1:8190

A tiny local server (this machine only). It serves the pages (board.html at /, sheet.html at /sheet, setup.html at
/setup), keeps the board of the open project, and passes drawings to the ComfyUI server on 127.0.0.1:8188 (Flux.2
Klein 4B edit, no custom nodes). The browser never talks to ComfyUI itself, so ComfyUI needs no CORS switch.

A project is any folder. What the board keeps in it:
    storyboard/v2/board.json         the film: shots, rows, sheets on the wall, the bin, script and music settings
    storyboard/v2/cards/<id>.png     one picture per sheet (a sketch, a completed drawing, a colour frame)
    storyboard/v2/export/            the video, the After Effects script
    music/                           the film's track, and music/parts/ for music made in parts

A project made with the first version of the board (storyboard/board.json, storyboard/scribbles/ ...) is copied into
storyboard/v2/ the first time it is opened; its old files are read once and never changed. See v2_import.
"""
import base64
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
# The app and the film are separate. A project is any folder; the board keeps its data in two folders inside it:
# storyboard/ and music/. ROOT is the open project, None until one is chosen; use_project() switches it.
# Settings (ComfyUI folder, engine, recent projects) stay next to the app.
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
ASK = ("Describe this storyboard panel in one plain sentence for a film script: who or what is in it, what happens, "
       "and the setting. No preamble.")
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
    BOARD = os.path.join(ROOT, "storyboard", "board.json")
    COLOUR = os.path.join(ROOT, "storyboard", "colour")


PORT = 8190
SERVED = ("storyboard", "music")  # the only project folders the page may read
TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
         ".mp4": "video/mp4", ".webm": "video/webm", ".wav": "audio/wav", ".mp3": "audio/mpeg"}
VIDEO = (".mp4", ".webm")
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


# ---------- small things the board needs ----------
def parts_of(b):
    """The music parts of a board, checked: the film's music is made in pieces that are cut together on bar lines.
    at: the shot a part starts with; pick: the chosen variation, a file in music/parts/."""
    parts = []
    for q in b.get("parts", []) if isinstance(b.get("parts"), list) else []:
        pid = str(q.get("id", ""))
        if ID.match(pid) and len(parts) < 12:
            pick = str(q.get("pick", ""))
            parts.append({"id": pid, "name": str(q.get("name", ""))[:40], "at": str(q.get("at", ""))[:60], "text": str(q.get("text", ""))[:1000],
                          "key": str(q.get("key", ""))[:20], "from": q.get("from") if q.get("from") in ("full", "end") else "start",
                          "vol": max(0.1, min(1.0, float(q.get("vol", 1)))),
                          "pick": pick if pick.startswith("music/parts/") and ".." not in pick else ""})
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
    """engine: "comfy" (local ComfyUI) or "fal" (hosted API, needs fal_key). The key never leaves this file and this server."""
    s = {"comfy_dir": "", "engine": "comfy", "fal_key": "", "project": ""}
    recent = []
    try:
        with open(SETTINGS, encoding="utf-8") as f:
            raw = json.load(f)
        s.update({k: str(v) for k, v in raw.items() if k in s})
        recent = [str(v) for v in raw.get("recent", []) if isinstance(v, str)][:12]
    except (OSError, ValueError, AttributeError):
        pass
    s["recent"] = recent                     # project folders opened before, newest first
    if s["engine"] not in ("comfy", "fal"):
        s["engine"] = "comfy"
    return s


def write_settings(s):
    with open(SETTINGS, "w", encoding="utf-8") as f:
        json.dump(s, f, indent=1)


# Hosted engine: the same model (FLUX.2 klein 4B edit) at fal.ai. Written from fal's API page and llms.txt as read on
# 2026-11-30 and NOT yet run with a real key: POST, "Authorization: Key ...", image_urls takes a data URI,
# num_inference_steps 4 to 8, sync_mode returns the picture as a data URI and stores nothing at fal.
FAL = "https://fal.run/fal-ai/flux-2/klein/4b/edit"


def fal(png, prompt, seed, steps, w, h, key):
    body = {"prompt": prompt, "image_urls": ["data:image/png;base64," + base64.b64encode(png).decode("ascii")],
            "image_size": {"width": w, "height": h}, "num_inference_steps": max(4, min(8, steps)), "seed": seed,
            "num_images": 1, "output_format": "png", "sync_mode": True}
    req = urllib.request.Request(FAL, data=json.dumps(body).encode("utf-8"),
                                 headers={"Authorization": "Key " + key, "Content-Type": "application/json"})
    try:
        out = json.loads(urllib.request.urlopen(req, timeout=120).read())
        url = out["images"][0]["url"]
        if url.startswith("data:"):
            return base64.b64decode(url.split(",", 1)[1]), None
        return urllib.request.urlopen(url, timeout=60).read(), None
    except urllib.error.HTTPError as e:
        hint = "the API key was not accepted" if e.code in (401, 403) else "the service answered with an error"
        return None, "fal.ai: %s (HTTP %d). %s" % (hint, e.code, e.read().decode("utf-8", "replace")[:300])
    except urllib.error.URLError as e:
        return None, "Could not reach fal.ai: %s" % e.reason
    except (KeyError, IndexError, ValueError) as e:
        return None, "fal.ai answered in an unexpected form (%s)." % type(e).__name__


def comfy_files(d):
    return os.path.join(d, "python_embeded", "python.exe"), os.path.join(d, "ComfyUI", "main.py")


def setup_state():
    d = settings()["comfy_dir"]
    folder_ok = bool(d) and all(os.path.isfile(p) for p in comfy_files(d))
    st = settings()
    out = {"comfy_dir": d, "folder_ok": folder_ok, "running": False, "gpu": "", "models": [],
           "engine": st["engine"], "has_key": bool(st["fal_key"])}  # the key itself is never sent to the page
    try:
        dev = json.loads(comfy("/system_stats", timeout=3)).get("devices", [{}])[0]
        out["running"] = True
        out["gpu"] = "%s, %.0f GB" % (str(dev.get("name", "")).split(" : ")[0].replace("cuda:0 ", ""), dev.get("vram_total", 0) / 2 ** 30)
    except Exception:
        pass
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
    for feature, optional, folder, name in ((f, o, a, b) for f, o, files in FEATURES for a, b in files):
        have = None  # None = cannot tell yet
        if out["running"]:
            try:
                have = name in json.loads(comfy("/models/" + folder, timeout=5))
            except Exception:
                pass
        if have is None and folder_ok:
            have = os.path.isfile(os.path.join(d, "ComfyUI", "models", folder, name))
        out["models"].append({"feature": feature, "optional": optional, "folder": folder, "name": name, "have": have,
                              "url": links.get(name, "")})
    return out


def start_comfy():
    d = settings()["comfy_dir"]
    py, main = comfy_files(d)
    if not (d and os.path.isfile(py) and os.path.isfile(main)):
        return {"error": "Set the ComfyUI folder first."}
    import subprocess
    log = open(os.path.join(HERE, "comfy.log"), "ab")
    # the portable build's own start line; local only, no --listen
    subprocess.Popen([py, "-s", os.path.join("ComfyUI", "main.py"), "--windows-standalone-build", "--disable-auto-launch"],
                     cwd=d, stdout=log, stderr=log, stdin=subprocess.DEVNULL,
                     creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0))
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


def board_status():
    st = settings()
    out = {"engine": st["engine"], "running": False, "comfy": False, "used": None, "total": None, "held": None}
    try:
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
    out["comfy"] = bool(st["fal_key"]) if st["engine"] == "fal" else out["running"]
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


def render(body, prompt, steps, w, h):
    st = settings()
    if st["engine"] == "fal":
        if not st["fal_key"]:
            return {"error": "No API key set. Open Setup."}
        if body.get("figure"):
            return {"error": "Drawing a figure at a marked place needs the local ComfyUI engine."}
        t0 = time.time()
        png, err = fal(png_of(body["image"]), prompt, int(body.get("seed", 1)), steps, w, h, st["fal_key"])
        if err:
            return {"error": err}
        return {"image": "data:image/png;base64," + base64.b64encode(png).decode("ascii"), "seconds": round(time.time() - t0, 2)}
    with LOCK:  # one drawing at a time: the input file is shared
        t0 = time.time()
        name = upload(png_of(body["image"]))
        figure = upload(png_of(body["figure"]), "board_figure.png") if body.get("figure") else None
        try:
            pid = json.loads(comfy("/prompt", {"prompt": workflow(name, prompt, int(body.get("seed", 1)), steps, w, h, figure)}))["prompt_id"]
        except urllib.error.HTTPError as e:
            return {"error": "ComfyUI refused the job: " + e.read().decode("utf-8", "replace")[:600]}
        while True:
            hist = json.loads(comfy("/history/" + pid))
            if pid in hist:
                break
            if time.time() - t0 > 180:
                return {"error": "ComfyUI did not finish within 3 minutes"}
            time.sleep(0.04)
        entry = hist[pid]
        if entry.get("status", {}).get("status_str") == "error":
            return {"error": "ComfyUI failed: " + json.dumps(entry["status"].get("messages", ""))[:600]}
        im = entry["outputs"]["19"]["images"][0]
        png = comfy("/view?" + urllib.parse.urlencode({"filename": im["filename"], "subfolder": im["subfolder"], "type": im["type"]}))
        return {"image": "data:image/png;base64," + base64.b64encode(png).decode("ascii"), "seconds": round(time.time() - t0, 2)}


def describe(body):
    """A drawing -> one sentence, with the optional picture-describing model in the local ComfyUI."""
    return look_at(body, ASK, 90)


def look_at(body, ask, max_length):
    """The picture-describing model looks at body["image"] and answers `ask` in words: {"text", "seconds"} or {"error"}."""
    if settings()["engine"] != "comfy":
        return {"error": "Describing a drawing needs the local ComfyUI engine."}
    try:
        if VL[1] not in json.loads(comfy("/models/" + VL[0], timeout=5)):
            return {"error": "The model for describing drawings is not installed. See Setup."}
    except urllib.error.URLError:
        raise
    except Exception:
        pass
    with LOCK:
        t0 = time.time()
        name = upload(png_of(body["image"]), "board_describe.png")
        wf = {"1": {"class_type": "CLIPLoader", "inputs": {"clip_name": VL[1], "type": "ideogram4", "device": "default"}},
              "2": {"class_type": "LoadImage", "inputs": {"image": name}},
              "3": {"class_type": "TextGenerate", "inputs": {"clip": ["1", 0], "prompt": ask, "max_length": max_length,
                                                             "sampling_mode": "off", "image": ["2", 0]}},
              "4": {"class_type": "PreviewAny", "inputs": {"source": ["3", 0]}}}
        try:
            pid = json.loads(comfy("/prompt", {"prompt": wf}))["prompt_id"]
        except urllib.error.HTTPError as e:
            return {"error": "ComfyUI refused the job: " + e.read().decode("utf-8", "replace")[:600]}
        while True:
            hist = json.loads(comfy("/history/" + pid))
            if pid in hist:
                break
            if time.time() - t0 > 180:
                return {"error": "ComfyUI did not finish within 3 minutes"}
            time.sleep(0.1)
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
# The board keeps its state and its pictures in storyboard/v2/ ("v2": the second form of the board's files; the first
# form, storyboard/board.json with its picture folders, is only read, see v2_import).
# Its idea: a card is one picture (storyboard/v2/cards/<id>.png). A shot holds at most one card per row (the drawing
# row, then colour rows); every other card lies loose on the wall or in the bin.
V2LOCK = threading.Lock()
SRC = re.compile(r"^[A-Za-z0-9_-]{1,40}@\d{1,24}$")   # "<card id>@<state of its file>": what a colour frame was made from
FPS = (24, 25, 30)                           # the frame rates a storyboard can have
V2_LOOKS = {                                 # the looks a colour row can start from
    "Gouache": "a hand-painted gouache illustration on textured paper: opaque matte paint, visible soft brush strokes, "
               "simplified rounded shapes, soft edges, no outlines, fine paper grain",
    "Ink and watercolour": "a loose ink and watercolour sketch: thin scratchy brown-black pen lines, transparent watercolour "
                           "washes laid in loosely, small touches of white gouache, a flat toned paper ground",
}


def v2_dir():
    return os.path.join(ROOT, "storyboard", "v2")


def v2_looks():
    """Look name -> its sentence: the two above, and those a project of the first version defined. Only read, never written."""
    out = dict(V2_LOOKS)
    try:
        if os.path.exists(BOARD):
            out.update({str(k)[:60]: str(v)[:600] for k, v in (read_board().get("looks") or {}).items()})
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
    out, d = {}, os.path.join(v2_dir(), "cards")
    try:
        for n in os.listdir(d):
            if n.lower().endswith(".png") and ID.match(n[:-4]):
                out[n[:-4]] = link(os.path.join(d, n))
    except OSError:
        pass
    return out


def v2_check(b):
    rows, keys = [{"key": "drawing", "name": "Drawing", "type": "drawing", "on": True}], {"drawing"}
    for r in b.get("rows", []) if isinstance(b.get("rows"), list) else []:
        key = str(r.get("key", ""))
        if key == "drawing":
            rows[0]["on"] = r.get("on") is not False
        elif ID.match(key) and key not in keys and r.get("type") == "colour" and len(rows) < 12:
            keys.add(key)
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
        d = {"row": row if row in keys else "drawing", "text": str(c.get("text", ""))[:1500]}
        if c.get("name"):
            d["name"] = str(c["name"])[:60]
        if c.get("ontop"):                    # a finished drawing: new strokes on it are additions, drawn in blue
            d["ontop"] = True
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
            if k in keys and isinstance(cid, str) and cid in cards and cid not in used:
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
    return {"v": 2, "music": music, "bpm": max(20.0, min(300.0, float(b.get("bpm", 120)))),
            "beats_per_bar": max(1, min(12, int(b.get("beats_per_bar", 4)))), "fps": b.get("fps") if b.get("fps") in FPS else 25,   # one frame rate for the whole storyboard
            "rows": rows, "lanes": lane_defs,
            "cast": cast, "looks": named, "parts": parts_of(b), "music_base": base if base.startswith("music/") and ".." not in base else "",
            "shots": shots, "cards": cards, "wall": wall, "bin": binned}


def v2_write(b):
    b = v2_check(b)
    path = os.path.join(v2_dir(), "board.json")
    os.makedirs(v2_dir(), exist_ok=True)
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(b, f, indent=1, ensure_ascii=False)
    os.replace(path + ".tmp", path)
    return b


def v2_import():
    """The first board of a project. A new project starts as one empty shot. A project made with the first version of
    the board (storyboard/board.json) has its shots, drawings, colour frames and wall cards copied into storyboard/v2/;
    its old files stay as they are."""
    import shutil
    old = read_board() if os.path.exists(BOARD) else DEFAULT
    cdir = os.path.join(v2_dir(), "cards")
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


def v2_read():
    """-> (board, True if it was just brought over from a project of the first version)"""
    path = os.path.join(v2_dir(), "board.json")
    with V2LOCK:
        if not os.path.exists(path):
            old = os.path.exists(BOARD)
            return v2_fill(v2_import()), old
        with open(path, encoding="utf-8") as f:
            return v2_fill(json.load(f)), False


def v2_card(body):
    """Writes one card's picture."""
    cid = shot_id(body.get("id"))
    d = os.path.join(v2_dir(), "cards")
    os.makedirs(d, exist_ok=True)
    path = os.path.join(d, cid + ".png")
    with open(path + ".tmp", "wb") as f:
        f.write(png_of(body["image"]))
    os.replace(path + ".tmp", path)
    return {"id": cid, "file": link(path)}


def v2_frames(b):
    """The film as the frames it plays, in order: every shot, or the beats of a shot that has some. Each with its start and
    end in seconds and the picture the movie shows for it: the most finished row that is switched on."""
    rows = [r["key"] for r in b.get("rows", []) if r.get("on") is not False]
    cdir, out, t = os.path.join(v2_dir(), "cards"), [], 0.0
    for s in b["shots"]:
        beats = s["beats"] if len(s.get("beats") or []) > 1 else [s]
        for k, f in enumerate(beats):
            ids = [f.get("cards", {}).get(r) for r in reversed(rows)]
            pic = next((p for p in (os.path.join(cdir, i + ".png") for i in ids if i) if os.path.isfile(p)), None)
            fade = min(float((s if k == 0 else f).get("blend") or 0), f["dur"], out[-1]["end"] - out[-1]["start"]) if out else 0.0   # never longer than either frame
            out.append({"shot": s, "frame": f, "first": k == 0, "name": s["name"] + (" " + f.get("name", "") if len(beats) > 1 else ""),
                        "start": t, "end": t + f["dur"], "file": pic, "blend": fade})
            t += f["dur"]
    return out, t


def v2_export_ae(body):
    """The film as a script for After Effects, written into storyboard/v2/export/: one layer per frame with the picture the
    movie shows, the music, the shots' notes and lanes as markers. The cuts sit on whole frames of the board's frame rate."""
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
        if f["blend"] and f["file"] and len(shots) > 1 and shots[-2]["file"]:   # a blend: this layer fades in over the one before, which stays half a blend longer
            half = max(1, round(f["blend"] * fps / 2)) / fps
            shots[-1]["fade"], shots[-2]["tail"] = half, half
    music = os.path.realpath(os.path.join(ROOT, b.get("music") or "")) if b.get("music") else ""
    data = {"name": "Storyboard", "w": 1920, "h": 1080, "fps": fps, "dur": max(frame(total), 1.0), "shots": shots,
            "music": music.replace("\\", "/") if music and os.path.isfile(music) else ""}
    folder = os.path.join(v2_dir(), "export")
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, "storyboard_%dfps.jsx" % fps)
    with open(path, "w", encoding="utf-8-sig") as f:   # with a byte order mark, so After Effects reads the names right
        f.write(AE_SCRIPT.replace("__DATA__", json.dumps(data, ensure_ascii=True, indent=1)))
    return {"path": path, "shots": sum(1 for d in shots if d["file"]), "empty": sum(1 for d in shots if not d["file"])}


def v2_video(raw, fps):
    """The film as the page recorded it (a WebM file), written into storyboard/v2/export/."""
    if raw[:4] != b"\x1a\x45\xdf\xa3" or len(raw) > 1_500_000_000:
        raise ValueError("not a WebM video, or too large")
    folder = os.path.join(v2_dir(), "export")
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, "animatic_%sfps.webm" % (fps if fps in [str(n) for n in FPS] else "25"))
    with open(path, "wb") as f:
        f.write(raw)
    return {"path": path, "bytes": len(raw)}


def v2_clean(body):
    """Cleaning up the bin. The page first takes the binned cards out of the board and saves it; then this deletes every
    picture in storyboard/v2/cards that no card of the saved board refers to. dry: nothing is deleted, it only says how
    many pictures would go and how large they are (the bin's cards are counted too, since the page removes them first)."""
    dry, d = bool(body.get("dry")), os.path.join(v2_dir(), "cards")
    with V2LOCK:
        try:
            with open(os.path.join(v2_dir(), "board.json"), encoding="utf-8") as f:
                b = json.load(f)
        except (OSError, ValueError):
            return {"error": "The board has not been saved yet."}
        keep = set(b.get("cards", {}))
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
    return {"count": count, "bytes": size, "files": v2_files()}


# ---------- projects ----------
def project_state():
    st = settings()
    return {"project": ROOT or "", "name": os.path.basename(ROOT) if ROOT else "",
            "recent": [{"path": r, "name": os.path.basename(r), "there": os.path.isdir(r)} for r in st["recent"]]}


def open_project(body):
    """Open a folder as the project. With "create", "path" is the parent and "name" the new folder to make in it."""
    path, create = os.path.normpath(str(body.get("path", "")).strip().strip('"')), bool(body.get("create"))
    if create:
        name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", str(body.get("name", ""))).strip(" .")[:60]
        if not name:
            return {"error": "Give the new project a name."}
        if not os.path.isdir(path):
            return {"error": "The folder to create it in does not exist."}
        path = os.path.join(path, name)
        if os.path.exists(path):
            return {"error": "A folder with that name is already there. Open it instead."}
    elif not os.path.isabs(path) or not os.path.isdir(path):
        return {"error": "That folder does not exist."}
    with GATE:                               # see AtWork: wait until nothing is at work on the project that is open now
        if not GATE.wait_for(lambda: not AT_WORK[0], timeout=20):
            return {"error": "The board is still at work on the open film (a picture or music is being made). Try again when it is done."}
        if create:
            os.makedirs(path)
        use_project(path)
    st = settings()
    st["project"] = ROOT
    st["recent"] = [ROOT] + [r for r in st["recent"] if os.path.normcase(r) != os.path.normcase(ROOT)][:11]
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
                names.append(e.name)
    except OSError:
        pass
    parent = os.path.dirname(path)
    return {"path": path, "parent": "" if parent == path else parent,
            "dirs": [{"name": n, "path": os.path.join(path, n), "board": has_board(os.path.join(path, n))} for n in sorted(names, key=str.lower)],
            "board": has_board(path)}


def has_board(folder):
    """True if the folder holds a storyboard, in the board's own form or in that of its first version."""
    return any(os.path.isfile(os.path.join(folder, "storyboard", *p)) for p in (("v2", "board.json"), ("board.json",)))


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
  var missing = [], seen = {};
  function imp(path) {                       // one footage item per file, also when several shots use it
    if (seen[path]) return seen[path];
    var f = new File(path);
    if (!f.exists) { missing.push(path); return null; }
    var item = app.project.importFile(new ImportOptions(f));
    item.parentFolder = folder; seen[path] = item; return item;
  }
  function ease(prop, n) {                   // soft start and stop, like the board's monitor; n: 3 for scale, 1 for a position
    for (var i = 1; i <= prop.numKeys; i++) {
      try { var a = [], b = []; for (var k = 0; k < n; k++) { a.push(new KeyframeEase(0, 33)); b.push(new KeyframeEase(0, 33)); } prop.setTemporalEaseAtKey(i, a, b); } catch (err) {}
    }
  }
  for (var i = 0; i < D.shots.length; i++) {
    var s = D.shots[i]; if (!s.file) continue;
    var item = imp(s.file); if (!item) continue;
    var L = comp.layers.add(item); L.name = s.name;
    var fade = s.fade || 0, tail = s.tail || 0;   // a blend: half of it before the cut and half after; this layer lies over the one before
    try { L.startTime = s.start - fade; L.inPoint = s.start - fade; L.outPoint = s.end + tail; } catch (err) {}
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
})();
"""


# ---------- http ----------
class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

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

    def page(self, name):
        with open(os.path.join(HERE, name), "rb") as f:
            self.reply(200, f.read(), "text/html; charset=utf-8")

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
        with open(path, "rb") as f:
            f.seek(start)
            data = f.read(end - start + 1)
        extra = [("Accept-Ranges", "bytes")] + ([("Content-Range", "bytes %d-%d/%d" % (start, end, size))] if code == 206 else [])
        self.reply(code, data, TYPES[ext], extra)

    def do_GET(self):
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
            if path in ("/v2", "/v2/sheet"):  # where these two pages were while the board was being rebuilt
                return self.reply(302, b"", "text/plain", [("Location", "/" + path[4:])])
            if path == "/api/setup":
                return self.reply(200, setup_state())
            if path == "/api/project":
                return self.reply(200, project_state())
            if path == "/api/status":
                return self.reply(200, board_status())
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
                                            "looks": v2_looks(), "tracks": music_list()})
            self.reply(404, {"error": "not found"})
        except (ConnectionError, BrokenPipeError):
            pass
        except Exception as e:
            self.reply(500, {"error": "%s: %s" % (type(e).__name__, e)})

    def do_POST(self):
        if not self.local():
            return self.reply(403, {"error": "local only"})
        try:
            raw = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            if self.path == "/api/project":
                return self.reply(200, open_project(json.loads(raw)))
            if self.path == "/api/dirs":
                return self.reply(200, list_dirs(str(json.loads(raw).get("path", ""))))
            if self.path == "/api/setup":
                body, s = json.loads(raw), settings()
                if "comfy_dir" in body:
                    v = str(body["comfy_dir"]).strip().strip('"')
                    s["comfy_dir"] = os.path.normpath(v) if v else ""
                if body.get("engine") in ("comfy", "fal"):
                    s["engine"] = body["engine"]
                if body.get("fal_key"):
                    s["fal_key"] = str(body["fal_key"]).strip()[:300]
                if body.get("forget_key"):
                    s["fal_key"] = ""
                write_settings(s)
                return self.reply(200, setup_state())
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
        body = json.loads(raw)
        if self.path == "/api/v2/board":
            b = v2_write(body)
            return {"board": b, "files": v2_files()}
        work = {"/api/gen": generate, "/api/describe": describe, "/api/music": make_music, "/api/music_save": save_song,
                "/api/v2/card": v2_card, "/api/v2/colour": v2_colour, "/api/v2/blend": v2_blend, "/api/v2/clean": v2_clean,
                "/api/v2/export_ae": v2_export_ae, "/api/v2/plan": v2_plan, "/api/v2/beat": v2_beat, "/api/v2/who": v2_who,
                "/api/v2/remove": v2_remove, "/api/v2/place": v2_place}.get(self.path)
        return work(body) if work else None


if __name__ == "__main__":
    last = settings()["project"]             # reopen the project of last time, if it is still there
    if last and os.path.isdir(last):
        use_project(last)
    print("storyboard board on http://127.0.0.1:%d" % PORT, flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
