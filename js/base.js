// What everything else uses: small helpers, the board's state, time, the status line and the calls to the server.

const $ = id => document.getElementById(id);
const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmt = v => String(+v.toFixed(2));
const MIN = 0.25, LBL = 106, CARD = 200;   // shortest shot (s); label column + gap (px; a phone's is --lbl in board.css); width of a sketch on the wall (px)
const PLAY = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"></path></svg>';
const PAUSE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"></path></svg>';
const PLUS = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>';
const BALL = '<svg width="60" height="57" viewBox="0 0 1690 1600" aria-hidden="true"><g fill="none" style="stroke: var(--paper, var(--text))" stroke-width="44" stroke-linejoin="miter" stroke-miterlimit="8"><path d="M577 738 45 740l673 318"></path><path d="M838 640 647 607l-82 183 104 176"></path><path d="M727 782 1075 388l165 392-160 82"></path><path d="M1153 527 1518 60l-75 882"></path><path d="M1300 900l348 137-360 538-143-310"></path><path d="M622 1155 940 1422l362-297"></path><path d="M510 970 350 1192l330 283 140-123"></path></g></svg>';   // the bin: a crumpled sheet, drawn in broken lines like a sketch
let board = null, files = {}, looks = {}, phase = "drawing", tall = "drawing";   // looks: name -> sentence, what a new colour row can start from. phase: the sketch or colour row that is drawn in. tall: the row that is open, or null (see "rows open and close")
let renders = {}, rfolders = [], peek = null;   // renders: shot id -> row key -> what a render row shows there, a file of the shot's folder. rfolders: folder names the shots already have. peek: the render frame that was clicked, { id: its shot, key: its row }
let canRender = true;                    // false while the board's server is one from before render rows: it would drop such a row when it saves
let cur = { card: null, shot: null };    // what the drawing board shows: a card, and the frame it sits in (or an empty frame)
let zoom = null;                         // the id of the shot the movie is zoomed into; its beats are then the frames in view
let snapOwn = localStorage.getItem("b2SnapOwn") || (/^(beat|off)$/.test(localStorage.getItem("b2Snap") || "") ? localStorage.getItem("b2Snap") : null);   // the Snap chosen with its button, if any. A board from before kept "bar" by itself at every start, so of its choices only "beat" and "off" count
let t = 0, target = 0, playing = false, clock0 = 0, snapMode = snapOwn || "bar";
let peaks = null, musicDur = 0, fixedTotal = 0, drag = null, pend = null, redraw = false, scrub = false;
const audio = new Audio(); audio.preload = "auto";

/* ---------- time, and the frames in view ----------
   The movie shows one row of frames: the film's shots, or, zoomed into a shot, that shot's beats (the moments of an
   action, each a frame of its own). Everything below works on the frames in view, so inside a shot it all works the
   same, one level down. Times count from the start of what is in view. A shot with beats shows its first beat's
   pictures as its own (see norm). */
const zoomed = () => zoom ? board.shots.find(s => s.id === zoom) || null : null;
const seq = () => { const z = zoomed(); return z && z.beats ? z.beats : board.shots; };
const zoomAt = () => { let a = 0; if (zoom) for (const s of board.shots) { if (s.id === zoom) return a; a += s.dur; } return 0; };   // where the frames in view start in the film
const letter = k => String.fromCharCode(97 + k % 26);   // beats are called a, b, c …
const starts = () => { let a = 0; return seq().map(s => { const x = a; a += s.dur; return x; }); };
const total = () => seq().reduce((a, s) => a + s.dur, 0);
const film = () => board.shots.reduce((a, s) => a + s.dur, 0);
let loopOn = localStorage.getItem("b2Loop") !== "0", beatOn = null;   // loopOn: inside a shot, Play goes round from a bar before it to a bar after it. beatOn: the beat lit in the count under the music
const LEAD0 = [0, 0];
function leads() {                       // inside a shot, with the loop on: how much film before and after it the track shows and the loop plays, a bar of each as far as the film goes
  const z = loopOn && zoomed(); if (!z) return LEAD0;
  const o = zoomAt(), b = barLen(); return [Math.min(b, Math.round(o * 1e4) / 1e4), clamp(Math.round((film() - o - z.dur) * 1e4) / 1e4, 0, b)];
}
const scale = () => { const l = leads(); return (fixedTotal || total()) + l[0] + l[1]; };   // the seconds the track shows; held still while a cut is dragged
const trackFrom = () => -leads()[0];     // where the track starts: at 0, and inside a shot with the loop a bar before it
const beat = () => 60 / board.bpm, barLen = () => beat() * board.beats_per_bar;
function shotAt(time) { const st = starts(); let i = 0; for (let k = 0; k < st.length; k++) if (time >= st[k] - 1e-6) i = k; return i; }
function snapT(time, free) {             // inside a shot the grid is the beat, and it is still the film's grid
  const g = free || snapMode === "off" ? 0 : snapMode === "bar" && !zoom ? barLen() : beat(), o = zoomAt(), at = g ? Math.round((o + time) / g) * g : o + time;
  return Math.round(at * board.fps) / board.fps - o;   // and a cut always lands on a whole frame of the storyboard's frame rate
}
function beatT(time) {                   // the beat nearest to a time, out in the film too (where Snap means the bar); with Snap off the time itself
  const g = snapMode === "off" ? 0 : beat(), o = zoomAt(), at = g ? Math.round((o + time) / g) * g : o + time;
  return Math.round(at * board.fps) / board.fps - o;
}
const beatNo = time => Math.floor((time + 0.49 / board.fps) / beat());   // the beat a film time is in, counted from 0 (a cut on a beat sits on the nearest whole frame, up to half a frame off)
const barBeat = time => { const q = beatNo(time), n = board.beats_per_bar; return (Math.floor(q / n) + 1) + "." + (q % n + 1); };   // a film time as bar.beat: 10.3 is the third beat of bar 10
/* zoom: the track can show a part of the film, from view0, viewLen seconds long (0: all of it) */
let view0 = 0, viewLen = 0, seen = -1;
const MINV = 1;                          // the closest view: one second across the track
const vspan = () => { const s = scale(); return viewLen && viewLen < s ? viewLen : s; };
const vstart = () => { const a = trackFrom(); return clamp(view0, a, a + scale() - vspan()); };
const onTrack = time => (time - vstart()) / vspan();   // where a time sits on the track: 0 at the left edge, 1 at the right
const xToTime = x => { const r = $("ruler").getBoundingClientRect(); return vstart() + (x - r.left) / r.width * vspan(); };
const tc = v => { v = Math.round(v * 100) / 100; if (v < 60) return fmt(v) + " s"; const m = Math.floor(v / 60), r = v - m * 60; return (m >= 60 ? Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0") : m) + ":" + (r < 10 ? "0" : "") + fmt(r); };

/* ---------- status: one line beside ComfyUI for progress, errors and what can be taken back ---------- */
let sayTimer = null, fadeTimer = null, boardDirty = false, padDirty = false, inFlight = 0;
function say(text, kind) {
  clearTimeout(sayTimer); clearTimeout(fadeTimer);
  const m = $("msg"), s = $("say"), err = kind === "err" && !!text;
  m.textContent = text || ""; m.title = err ? text + " · Click to close" : text || "";   // with nothing to say the line stays empty: the keys are behind the ? ring (F1)
  s.classList.remove("fade"); $("status").classList.toggle("err", err); $("spin").hidden = kind !== "busy";
  if (text && kind !== "busy") { const ms = err ? 15000 : 7000; fadeTimer = setTimeout(() => s.classList.add("fade"), ms - 900); sayTimer = setTimeout(() => say(""), ms); }   // it fades, then goes
}
$("say").onclick = () => { if ($("status").classList.contains("err")) say(""); };   // an error also goes with a click
function mark() { $("saved").textContent = boardDirty || padDirty || inFlight ? "saving…" : "saved"; }   // beside the film's name, in all three tabs

/* ---------- server ---------- */
let root = "";   // the folder of the film on this page. It goes along with all the page writes: if another project has been opened since, the server takes nothing more from this page
const sent = () => root ? { "X-Project": encodeURIComponent(root), ...(typeof versions !== "undefined" && versions ? { "X-Version": versions.open } : {}) } : {};   // and which version of the film: the server takes no board from a page that shows another one than the open one
async function post(path, body) { return (await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", ...sent() }, body: JSON.stringify(body) })).json(); }
let saveTimer = null;
function saveBoard(now) {
  boardDirty = true; mark(); clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    boardDirty = false; inFlight++;
    try {
      const j = await post("/api/v2/board", board); if (j.error) say(j.error, "err"); else if (j.renders) { lookRev++; setRenders(j.renders); }   // with the board saved, the folders of a new render row or a new shot are there
      if (j.board && board.parts.some(p => typeof p.t === "number") && !(j.board.parts || []).some(p => typeof p.t === "number"))   // a server from before the music rows drops where the clips lie
        (view === "music" ? mstat : say)("Start the board again: its server is older than the music rows, so where the clips lie is not saved.", "err");
    }
    catch (e) { say("The board's server did not answer.", "err"); }
    inFlight--; mark();
  }, now ? 0 : 500);
}
const newId = p => p + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
