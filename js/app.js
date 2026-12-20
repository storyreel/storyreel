// The bin, the board's colours, the keys, ComfyUI, projects, and the start.

/* ---------- the bin: a look inside, taking things back out, and cleaning up ---------- */
const mb = n => n < 1048576 ? Math.max(1, Math.round(n / 1024)) + " KB" : (n / 1048576).toFixed(n < 104857600 ? 1 : 0) + " MB";
function binPop(anchor) {
  pop(anchor, p => {
    p.classList.add("binpop");
    const ids = board.bin.filter(id => board.cards[id] && board.cards[id].row === phase && files[id]).reverse(), head = el("span", "lbl"); head.textContent = "In the bin"; p.append(head);
    if (ids.length) {
      const g = el("div", "bingrid");
      for (const id of ids) {
        const b = el("button"), im = el("img"); im.alt = ""; im.draggable = false; im.src = files[id].url; b.append(im);
        b.title = "Click to put it back on the wall, or drag it where it belongs"; b.setAttribute("aria-label", "Take out: " + ((board.cards[id].name || board.cards[id].text || "").slice(0, 40) || "sketch"));
        b.addEventListener("pointerdown", e => press(e, { kind: "binned", id })); b.addEventListener("click", e => { if (e.detail === 0) clicked({ kind: "binned", id }); });
        g.append(b);
      }
      p.append(g);
    }
    const info = el("span", "dimtxt"), cb = el("button", "txt"); info.textContent = ids.length ? "Everything here can be taken back out until you clean up." : "Nothing of this row is in the bin."; cb.textContent = "Clean up"; cb.hidden = true; cb.onclick = cleanUp; p.append(info, cb);
    post("/api/v2/clean", { dry: true }).then(j => {   // how much cleaning up would free: the bin of every row, and pictures no longer on the board
      if (j.error || !j.count) return;
      cb.hidden = false; cb.textContent = "Clean up · " + j.count + (j.count === 1 ? " picture, " : " pictures, ") + mb(j.bytes);
      cb.title = "Deletes what is in the bin, in every row, and every picture that is no longer on the board. This cannot be taken back.";
    }).catch(() => {});
  });
}
async function cleanUp() {               // the one place where pictures are really deleted
  closePop();
  if (busy || batch || inFlight) return say("Wait until the picture that is being made is done, then clean up.");
  if (!confirm("Clean up for good?\n\nEverything in the bin and every picture that is no longer on the board is deleted from the disk. Ctrl+Z cannot bring these back.")) return;
  await flushPad(); for (const id of board.bin) delete board.cards[id]; board.bin = []; bundo = []; lastEdit = "draw";
  clearTimeout(saveTimer); boardDirty = false; say("Cleaning up…", "busy");
  try {
    const a = await post("/api/v2/board", board); if (a.error) return say(a.error, "err");
    const j = await post("/api/v2/clean", {}); if (j.error) return say(j.error, "err");
    files = j.files; mark(); layout(); wallDraw(); say("Cleaned up: " + j.count + (j.count === 1 ? " picture" : " pictures") + " deleted, " + mb(j.bytes) + " freed.");
  } catch (e) { say("The board's server did not answer.", "err"); }
}

/* ---------- colours of the board: the built-in sets and your own, remembered in this browser ----------
   The choice is applied in the head (B2C), before anything is drawn. "Tune colours" opens a panel at the right that
   starts from the colours on screen; every change shows on the board at once, and "Save as new set" adds it to the
   menu beside the others (an own set can also be updated or deleted there). Nothing of this goes to the project. */
const COLOURS = [["", "Charcoal and copper", ["#232428", "#45474d", "#b58d78"]], ["paper", "Paper", ["#f3f1ec", "#d6d2c9", "#9c6b52"]]];
const TUNE = [["Panel and frames", [["panel", "Panel"], ["cell", "Empty frame"], ["line", "Dividers"], ["edge", "Edges and rings"]]],
  ["Ground and wall", [["bg", "Ground"], ["dots", "Wall dots"], ["void", "Window ground"]]],
  ["Text and accents", [["text", "Text"], ["dim", "Quiet text"], ["acc", "Accent"], ["live", "Live"], ["head", "Playhead"]]]];
let waveDue = 0, tuner = null;   // tuner: { start: the set the board had, c: the colours being tuned, mine: the own set being tuned, if any }
function repaint() { if (board && !waveDue) waveDue = setTimeout(() => { waveDue = 0; drawWave(); if (view === "music") mRepaint(); }, 60); }   // the music strip and the Music page's sound are painted, so they are painted again
function setColours(k) {
  const r = document.documentElement, o = B2C.own().find(s => s.key === k);
  B2C.clear(); if (k) r.dataset.colours = k; else delete r.dataset.colours;
  if (o) B2C.apply(o.c);
  localStorage.setItem("b2Colours", k); repaint();
}
const hex6 = v => /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : /^#[0-9a-f]{3}$/i.test(v) ? "#" + [...v.slice(1)].map(x => x + x).join("").toLowerCase() : "#808080";
function shownColours() { const cs = getComputedStyle(document.documentElement), c = {}; for (const k of B2C.KEYS) c[k] = hex6(cs.getPropertyValue("--" + k).trim()); return c; }
function setSwatch(c3) { const sw = el("span", "sw"); sw.style.background = "linear-gradient(90deg, " + c3[0] + " 50%, " + c3[1] + " 50% 72%, " + c3[2] + " 72%)"; return sw; }
$("colb").onclick = () => pop($("colb"), p => {
  const on = document.documentElement.dataset.colours || "";
  const choose = (b, k) => { b.dataset.k = k; b.setAttribute("aria-pressed", String(on === k)); b.onclick = () => { setColours(k); for (const n of p.querySelectorAll("[data-k]")) n.setAttribute("aria-pressed", String(n === b)); }; };
  for (const [k, name, c] of COLOURS) { const b = el("button", "txt"); b.append(setSwatch(c), name); choose(b, k); p.append(b); }
  const mine = B2C.own();
  if (mine.length) p.append(el("div", "rule"));
  for (const s of mine) {
    const row = el("div", "own"), b = el("button", "txt"), del = el("button", "del");
    b.append(setSwatch([s.c.panel, s.c.acc, s.c.live]), s.name); choose(b, s.key);
    del.textContent = "✕"; del.title = del.ariaLabel = "Delete " + s.name;
    del.onclick = () => {                  // the first press asks, the second deletes
      if (!del.classList.contains("sure")) { del.classList.add("sure"); del.textContent = "Delete"; return; }
      B2C.keep(B2C.own().filter(x => x.key !== s.key)); row.remove();
      if ((document.documentElement.dataset.colours || "") === s.key) setColours("");
    };
    row.append(b, del); p.append(row);
  }
  p.append(el("div", "rule"));
  const t = el("button", "txt"); t.textContent = "Tune colours…"; t.onclick = () => { closePop(); openTuner(); }; p.append(t);
  p.append(el("div", "rule"));
  const lines = document.documentElement.classList.contains("b7");
  for (const [k, name, d] of STYLES) {
    const b = el("button", "txt"); b.dataset.st = k; b.setAttribute("aria-pressed", String((k === "lines") === lines));
    b.innerHTML = '<svg class="lk" viewBox="0 0 30 14" fill="none" stroke="currentColor" aria-hidden="true">' + d + '</svg>'; b.append(name);
    b.onclick = () => { setStyle(k); for (const n of p.querySelectorAll("[data-st]")) n.setAttribute("aria-pressed", String(n === b)); };
    p.append(b);
  }
  if (!openAs) return;                     // only a board started on this computer has a start file that follows the choice
  p.append(el("div", "rule"));
  for (const [k, name, d] of OPENS) {
    const b = el("button", "txt"); b.dataset.op = k; b.setAttribute("aria-pressed", String(k === openAs)); b.title = "How the board opens at its next start";
    b.innerHTML = '<svg class="lk" viewBox="0 0 30 14" fill="none" stroke="currentColor" aria-hidden="true">' + d + '</svg>'; b.append(name);
    b.onclick = async () => { if (await setOpenAs(k)) for (const n of p.querySelectorAll("[data-op]")) n.setAttribute("aria-pressed", String(n === b)); };
    p.append(b);
  }
});
/* How the board opens at its next start, in the same menu: in a window of its own (Edge makes it) or as a tab in the
   usual browser. The server keeps the choice in board_settings.json, where start_board.bat reads it. */
const OPENS = [["window", "Own window", '<rect x="5" y="1" width="20" height="12" stroke-width="1.5"></rect><path d="M5 5h20" stroke-width="1.5"></path>'],
  ["tab", "Browser tab", '<path d="M1 13h5V2h12v11h11" stroke-width="1.5"></path>']];
let openAs = "";                           // "window" or "tab"; empty until the server says it, and for good on a board without a start file
async function setOpenAs(k) {
  let j; try { j = await post("/api/open_as", { open_as: k }); } catch (e) { j = { error: "The board's server did not answer." }; }
  if (!j.open_as) return say(j.error || "The board's server is an older one. Close the board and start it again.", "err"), false;
  openAs = j.open_as;
  say(openAs === "tab" ? "From its next start, the board opens as a tab in your usual browser." : "From its next start, the board opens in a window of its own.");
  return true;
}
/* The board's style, in the same menu: lines (html.b7, see "The lines look" in the style sheet) or round. The choice is
   kept in this browser as b2Look and applied in the head, before anything is drawn. */
const STYLES = [["lines", "Lines", '<path d="M1 2h28M1 12h28" stroke-width="2"></path><path d="M11 7h8" stroke-width="3"></path>'],
  ["round", "Round", '<rect x="1" y="1" width="28" height="12" rx="6" stroke-width="1.5"></rect>']];
function setStyle(k) { document.documentElement.classList.toggle("b7", k !== "round"); localStorage.setItem("b2Look", k); layout(); }
function openTuner() {
  if (tuner) return;
  const start = document.documentElement.dataset.colours || "", mine = B2C.own().find(s => s.key === start);
  tuner = { start, c: mine ? { ...mine.c } : shownColours(), mine };
  const t = el("div", "pop"); t.id = "tuner"; t.setAttribute("role", "dialog"); t.setAttribute("aria-label", "Tune colours");
  const head = el("div", "th"), x = el("button", "ic"), hint = el("div", "dimtxt");
  head.append(Object.assign(el("b"), { textContent: "Tune colours" }), Object.assign(el("span", "sp")));
  x.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>';
  x.ariaLabel = x.title = "Close without saving"; x.onclick = () => closeTuner(false); head.append(x);
  hint.textContent = "Starts from the colours you see. Every change shows on the board at once.";
  t.append(head, hint);
  for (const [group, keys] of TUNE) {
    t.append(Object.assign(el("div", "lbl"), { textContent: group }));
    for (const [k, name] of keys) {
      const row = el("label", "trow"), pick = el("input"), txt = el("input", "hex");
      pick.type = "color"; pick.value = tuner.c[k]; txt.type = "text"; txt.value = tuner.c[k]; txt.maxLength = 7; txt.spellcheck = false; txt.ariaLabel = name + " as hex";
      const set = v => { tuner.c[k] = v; B2C.apply(tuner.c); repaint(); };
      pick.oninput = () => { txt.value = pick.value; txt.classList.remove("bad"); set(pick.value); };
      txt.oninput = () => { const v = txt.value.trim().toLowerCase(), ok = /^#[0-9a-f]{6}$/.test(v); txt.classList.toggle("bad", !ok); if (ok) { pick.value = v; set(v); } };
      row.append(pick, Object.assign(el("span"), { textContent: name }), txt); t.append(row);
    }
  }
  const nm = el("label"), name = el("input"); name.type = "text"; name.maxLength = 32; name.value = mine ? mine.name : "My colours";
  nm.append(Object.assign(el("span"), { textContent: "Name" }), name);
  const acts = el("div", "acts"), save = el("button", "pri"), cancel = el("button");
  save.textContent = "Save as new set"; cancel.textContent = "Cancel";
  save.onclick = () => {
    const key = "my-" + Date.now().toString(36), all = B2C.own();
    all.push({ key, name: name.value.trim() || "My colours", c: { ...tuner.c } }); B2C.keep(all);
    closeTuner(true); setColours(key); say("Saved as a new set in the Colours menu");
  };
  acts.append(save);
  if (mine) {
    const upd = el("button"); upd.textContent = "Update this set";
    upd.onclick = () => {
      B2C.keep(B2C.own().map(s => s.key === mine.key ? { ...s, name: name.value.trim() || s.name, c: { ...tuner.c } } : s));
      closeTuner(true); setColours(mine.key); say("Set updated");
    };
    acts.append(upd);
  }
  cancel.onclick = () => closeTuner(false); acts.append(cancel);
  t.append(Object.assign(el("div", "lbl"), { textContent: "Save" }), nm, acts);
  document.body.append(t); B2C.apply(tuner.c); repaint(); t.querySelector("input").focus();
}
function closeTuner(kept) { const s = tuner.start; $("tuner").remove(); tuner = null; if (!kept) setColours(s); }   // without saving, the board goes back to the set it had

/* ---------- fullscreen ---------- */
const FULL_IN = "M8 4H6a2 2 0 0 0-2 2v2M20 8V6a2 2 0 0 0-2-2h-2M4 16v2a2 2 0 0 0 2 2h2M16 20h2a2 2 0 0 0 2-2v-2",   // four corners pointing out
      FULL_OUT = "M8 4v2a2 2 0 0 1-2 2H4M20 8h-2a2 2 0 0 1-2-2V4M4 16h2a2 2 0 0 1 2 2v2M16 20v-2a2 2 0 0 1 2-2h2";   // and pointing in
$("fullb").hidden = !document.fullscreenEnabled;
$("fullb").onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else document.documentElement.requestFullscreen().catch(() => say("The browser won't go fullscreen here.", "err"));
};
document.addEventListener("fullscreenchange", () => {
  const on = !!document.fullscreenElement, b = $("fullb"), k = navigator.keyboard;
  b.title = on ? "Leave fullscreen" : "Fullscreen"; b.setAttribute("aria-label", b.title); $("fullp").setAttribute("d", on ? FULL_OUT : FULL_IN);
  if (k && k.lock) { if (on) k.lock(["Escape"]).catch(() => {}); else k.unlock(); }   // in fullscreen Esc stays the board's key (out of a menu, out of a shot); holding it leaves fullscreen
});

/* ---------- the keys: a card behind the ? ring, and F1 ---------- */
const KEYS = [   // what to press, and what it does; a key in brackets is drawn as a key
  ["Film", [["[Space]", "plays"], ["[←] [→]", "previous, next shot"], ["[+] [−] [0]", "zoom in, out, all of it"], ["double-click a shot", "its frames"], ["[S]", "splits a frame on the beat"], ["[Esc]", "back to the whole film"], ["click a row's name", "opens it; once more closes it"], ["drag the line under a row", "taller or flatter"], ["drag sheets", "into the film"], ["drag the Film window's picture", "a new sheet of it"],
    ["[Ctrl+C] [Ctrl+V]", "a copy of a sheet or a frame on the wall"], ["[Del]", "the sheet into the bin"], ["[Ctrl+D]", "the shot or frame once more"], ["[Ctrl+Z]", "takes back"]]],
  ["Drawing", [["click a frame or a sheet", "draw on it"], ["[P]", "Pen"], ["[Shift]", "a straight line with the pen"], ["[L]", "Light pencil"], ["[T]", "Tone brush"], ["[E]", "Eraser"]]],
  ["Colour", [["click an empty frame", "the model colours its sketch"], ["[B]", "Colour brush"], ["[Alt] + click", "takes a colour from the picture"], ["[E]", "Eraser: takes your paint off again"], ["paint on a frame", "Live works your colours in"], ["drag the result", "into the row"]]]
];
function keyCap(s) {   // "[Alt] + click": the keys as keys, the rest as words
  const k = el("span", "k");
  for (const part of s.split(/(\[[^\]]+\])/)) if (part[0] === "[") k.append(Object.assign(el("kbd"), { textContent: part.slice(1, -1) })); else if (part.trim()) k.append(part.trim());
  return k;
}
function keyCard(p) {
  p.classList.add("keys"); p.setAttribute("role", "dialog"); p.setAttribute("aria-label", "Keys");
  const head = el("div", "khead"), x = el("button", "ic"), cols = el("div", "kcols"), left = el("div"), right = el("div");
  x.setAttribute("aria-label", "Close"); x.title = "Close (Esc)"; x.onclick = closePop;
  x.innerHTML = '<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M2 2l6 6M8 2 2 8"></path></svg>';
  head.append(Object.assign(el("span", "lbl"), { textContent: "Keys" }), keyCap("[F1]"), x);
  KEYS.forEach(([name, rows], i) => {
    const box = i ? right : left;   // the film on the left, drawing and colour on the right
    box.append(Object.assign(el("div", "lbl sub"), { textContent: name }));
    for (const [k, d] of rows) { const r = el("div", "krow"); r.append(keyCap(k), Object.assign(el("span", "d"), { textContent: d })); box.append(r); }
  });
  cols.append(left, right); p.append(head, cols, aboutFoot());
}
$("keysb").onclick = () => pop($("keysb"), keyCard);

/* ---------- about: which version this is, and the way to the project's page and to the source ----------
   A card behind the mark at the top, and the same as the last line of the keys card. Setup shows it on its page. */
const VER = typeof VERSION === "string" ? VERSION : "";   // js/version.js
const ABOUT = [["storyreel.ch", "https://storyreel.ch", "the project's page"], ["GitHub", "https://github.com/storyreel/storyreel", "source code, questions"]];
const aboutLink = (name, url) => Object.assign(el("a"), { textContent: name, href: url, target: "_blank", rel: "noopener" });   // in a window of its own: the film stays open
function aboutCard(p) {
  p.classList.add("about"); p.setAttribute("role", "dialog"); p.setAttribute("aria-label", "About Storyreel");
  const head = el("div", "ahead");
  head.append(Object.assign(el("span", "anm"), { textContent: "Storyreel" }), Object.assign(el("span", "dimtxt"), { textContent: VER }));
  p.append(head);
  for (const [name, url, what] of ABOUT) { const a = aboutLink(name, url); a.className = "txt"; a.append(Object.assign(el("span", "mst"), { textContent: what })); p.append(a); }
  p.append(Object.assign(el("div", "dimtxt afoot"), { textContent: "Open source · AGPL-3.0" }));
}
function aboutFoot() {
  const f = el("div", "kfoot"); f.append(("Storyreel " + VER).trim());
  for (const [name, url] of ABOUT) f.append(" · ", aboutLink(name, url));
  return f;
}
if ($("aboutb")) $("aboutb").onclick = () => pop($("aboutb"), aboutCard);

/* ---------- the thin lines between the parts can be dragged ---------- */
const cols = [1, 1.2, 1], zcols = [0.75, 2.1, 0.75];   // the widths of the three windows: in the film, and inside a shot, where the drawing is big
for (const [key, c] of [["b2Cols", cols], ["b2ColsShot", zcols]]) { try { const v = JSON.parse(localStorage.getItem(key)); if (Array.isArray(v) && v.length === 3 && v.every(n => n > 0)) c.splice(0, 3, ...v); } catch (e) {} }
const colsNow = () => zoom ? zcols : cols;
function applyCols() { const c = colsNow(), w = $("work").style; w.setProperty("--c1", c[0] + "fr"); w.setProperty("--c2", c[1] + "fr"); w.setProperty("--c3", c[2] + "fr"); }
applyCols();
function lineDrag(node, start, move, end) {
  node.addEventListener("pointerdown", e => {
    if (e.button !== 0 || e.target.closest("button")) return;
    e.preventDefault(); node.setPointerCapture(e.pointerId); const x0 = e.clientX, y0 = e.clientY, st = start();
    const mv = ev => move(st, ev.clientX - x0, ev.clientY - y0);
    const up = () => { node.removeEventListener("pointermove", mv); node.removeEventListener("pointerup", up); node.removeEventListener("pointercancel", up); end(); };
    node.addEventListener("pointermove", mv); node.addEventListener("pointerup", up); node.addEventListener("pointercancel", up);
  });
}
const widths = () => {                  // the three windows' widths; with two windows the Film window keeps its share of the room, for when it opens again
  const w = [$("wmovie"), $("wdraw"), $("wres")].map(s => s.getBoundingClientRect().width), c = colsNow();
  if (twoWin()) w[0] = c[0] * (w[1] + w[2]) / (c[1] + c[2]);
  return w;
};
function colLine(node, a, b) {           // the line between window a and window b
  lineDrag(node, widths, (w, dx) => { const c = colsNow(), d = clamp(dx, Math.min(0, 230 - w[a]), Math.max(0, w[b] - 230)); c.splice(0, 3, ...w); c[a] = w[a] + d; c[b] = w[b] - d; applyCols(); },
    () => localStorage.setItem(zoom ? "b2ColsShot" : "b2Cols", JSON.stringify(colsNow())));   // an opened shot keeps widths of its own
}
colLine($("vdiv1"), 0, 1); colLine($("mid"), 1, 2);
/* two windows or three: with two, the Film window is a tab on the Sketch window, so Sketch and Result get its room.
   On an iPad or a small screen it starts with two; the toggle's choice is kept in this browser as b2Windows.
   A phone has its own layout, with the Film window as it is. */
const twoWin = () => $("work").classList.contains("two") && !document.documentElement.classList.contains("phone");
function filmPlace() {                   // the film's picture and its time lie in the Film window, or under the Sketch window's Film tab
  const two = twoWin(), mv = $("mview"), lab = $("mlabel");
  if (two && mv.parentNode !== $("dmain")) { $("desc").after(mv); $("dnote").after(lab); }
  if (!two && mv.parentNode !== $("wmovie")) { $("wmovie").append(mv); $("wmovie").querySelector(".whead").append(lab); mv.hidden = false; }
  $("tfilm").hidden = !two; showTab(!$("desc").hidden, two && filmTab);
}
function windows(three, keep) {
  $("work").classList.toggle("two", !three); $("threeb").setAttribute("aria-pressed", String(three));
  if (keep) localStorage.setItem("b2Windows", three ? "3" : "2");
  filmPlace();
}
windows(localStorage.getItem("b2Windows") ? localStorage.getItem("b2Windows") === "3" : !matchMedia("(max-width: 1400px)").matches);
$("threeb").onclick = () => windows($("work").classList.contains("two"), true);
PHONE.addEventListener("change", filmPlace);
const rowH = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--rowh")) || 112;
if (+localStorage.getItem("b2RowH")) document.documentElement.style.setProperty("--rowh", clamp(+localStorage.getItem("b2RowH"), 64, 320) + "px");
lineDrag($("hdiv"), rowH, (h, dx, dy) => document.documentElement.style.setProperty("--rowh", clamp(h + dy, 64, 320) + "px"), () => localStorage.setItem("b2RowH", String(rowH())));
function rowLine(node, key) {            // the line under a row: the open row's height is the one the divider under the rows sets too; every other row keeps a height of its own
  const pics = () => { const row = node.parentNode; return Math.floor((row.querySelector(".cell") || row).getBoundingClientRect().height); };   // the height of the row's pictures: in the lines look the row is a little taller than they are (and a thin line can be a fraction of a pixel, hence whole pixels)
  lineDrag(node, () => key === tall ? rowH() : rowHs[key] || pics(), (h, dx, dy) => {
    if (key === tall) document.documentElement.style.setProperty("--rowh", clamp(h + dy, 64, 320) + "px");
    else { rowHs[key] = Math.round(clamp(h + dy, 22, 240)); node.parentNode.style.height = "calc(" + rowHs[key] + "px + var(--rowx, 0px))"; }
  }, () => { if (key === tall) localStorage.setItem("b2RowH", String(rowH())); else localStorage.setItem("b2RowHs", JSON.stringify(rowHs)); });
}

/* ---------- ComfyUI: is it running, how full is the graphics memory, start and stop ---------- */
const gb = n => (n / 2 ** 30).toFixed(1);
let engAsk = null, engKnown = false, engNo = 0, engFirst = true, cloudKey = "", cloudBuy = "";   // cloudKey: this board's key in the cloud; the drawing time sits on it, like on a gift card. cloudBuy: the cloud's page for buying time
function engStatus(fresh) {                // one question at a time: who asks meanwhile shares its answer. fresh: the cloud was just switched, so a question asked before that is not waited for
  if (fresh) { engNo++; engAsk = null; }
  if (!engAsk) { const q = engLook(engNo).finally(() => { if (engAsk === q) engAsk = null; }); engAsk = q; }
  return engAsk;
}
let engMem = 0;                            // how full the graphics memory is, 0 to 1
async function engLook(no) {
  let s; try { s = await (await fetch("/api/status?n=" + no, { cache: "no-store" })).json(); } catch (e) { return; }   // an address of its own after a switch: a browser holds a second question to the same address until the first is answered
  if (no !== engNo) return;                // asked before the switch: its answer is old
  if (engFirst) { engFirst = false; if (s.cloud && !live) return void useCloud(false); }   // the board opens with Live off, so a cloud left on from last time goes off
  engKnown = true; if (s.open_as) openAs = s.open_as;
  const was = engRun; engRun = !!s.running; cloud = !!s.cloud; canCloud = !!s.can_cloud; seeReady(!!s.sees);
  if (engRun && engWait > 0) { engWait = 0; if (!was) say("ComfyUI is running."); } if (!engRun && engWait < 0) engWait = 0;
  engMem = s.total ? s.used / s.total : 0; drawTime = s.time ? { ...s.time, at: Date.now() } : null; cloudKey = s.key || ""; cloudBuy = s.buy || "";
  engInfo = s.total ? "Graphics memory in use, by every program: " + gb(s.used) + " of " + gb(s.total) + " GB" : "";
  engShow();
  return s;
}
function engShow() {                       // the button at the top: ComfyUI on this computer with its graphics memory in the ring, or the cloud with the drawing time used. Its words are engName's, in live.js
  $("rnone").classList.toggle("off", !engRun);
  $("engarc").setAttribute("stroke-dasharray", (88 * (cloud ? timeShare() : engMem)).toFixed(1) + " 88");
  $("eng").title = cloud ? (warming ? "A card in the cloud is initializing" : drawTime ? timeWords() : "Pictures are made in the cloud") + " · click for more"
    : (engRun ? "ComfyUI is running" : "ComfyUI is not running") + (engInfo ? " · " + engInfo : "") + " · click for more";
  liveMark(); timeShow();
}
async function useCloud(on) {              // the cloud starts with Live on, so a card is started at once, and goes off with Live
  let j; try { j = await post("/api/cloud", { on }); } catch (e) { j = { error: "The board's server did not answer." }; }
  if (j.error) return say(j.error, "err");
  liveStop(); engWait = 0;
  cloud = warming = on; if (!on) engRun = false; engKnown = false; engShow();   // shown at once ("Cloud initializing…" until the card is awake); the answer below says the rest (with ComfyUI off it takes a moment)
  await engStatus(true);
  if (on) liveOn();
}
/* The ComfyUI menu has the same lines every time: Cloud with the drawing time beside it, ComfyUI Local with Free
   memory, then the graphics memory. A ✓ says which one makes the pictures, "initializing…" or "starting…" that it is
   on its way, and grey that a thing cannot be used now. A click on Cloud or ComfyUI Local switches it on or off. */
$("eng").onclick = async () => { if (!engKnown) await engStatus(); pop($("eng"), p => {
  const line = () => el("div", "cline"), onoff = (name, row) => { const b = el("button", "txt onoff"), m = el("i"); b.append(name, m); row.append(b); return [b, m]; };
  let c = null, cm = null, t = null, tw = null;
  if (canCloud) {                           // the cloud, and beside it the drawing time on this board's key (the key comes the first time the cloud is on)
    const row = line(); [c, cm] = onoff("Cloud", row);
    c.onclick = () => { closePop(); useCloud(!cloud); };
    if (cloudBuy) {                         // its window has the packs to buy, and the key
      const a = el("span"); t = el("button", "txt tline"); tw = el("span", "dimtxt"); a.textContent = "Drawing time"; t.append(a, tw);
      t.title = "The drawing time on this board's key: buy more, or copy the key"; t.onclick = () => { closePop(); openTime(); };
      row.append(t);
    }
    p.append(row);
  }
  const row = line(), [l, lm] = onoff("ComfyUI Local", row), f = el("button", "txt"), info = el("span", "dimtxt");
  l.onclick = async () => {
    closePop(); if (localWait()) return;    // starting or stopping: it says so beside its name
    const was = cloud;
    if (cloud) { await useCloud(false); if (cloud) return; }   // from the cloud: the cloud goes off first
    if (was || !engRun) { if (warming) return; liveOff(); return liveOn(); }   // starting ComfyUI switches Live on, as Live starts ComfyUI
    if (!confirm("Stop ComfyUI? A sketch that is being completed right now is lost. Drawing and timing keep working.")) return;
    liveOff(); const j = await post("/api/stop_comfy", {});
    if (j.error) say(j.error, "err"); else { engWait = -Date.now(); say("Stopping ComfyUI…"); }
    engStatus();
  };
  f.textContent = "Free memory"; f.title = "ComfyUI lets go of its loaded models. The next picture takes a few seconds longer.";
  f.onclick = async () => { closePop(); const j = await post("/api/free", {}); say(j.error || "ComfyUI let go of its models.", j.error ? "err" : ""); setTimeout(engStatus, 800); };
  row.append(f); p.append(row, info);
  const marks = () => {                     // what is on, and what is on its way; kept up to date while the menu is open
    const here = !cloud && engRun, w = localWait();
    if (c) {
      c.setAttribute("aria-pressed", String(cloud)); cm.textContent = cloud ? (warming ? "initializing…" : "✓") : "";
      c.title = cloud ? (warming ? "A card in the cloud is initializing. " : "The pictures are made in the cloud. ") + "Click to switch the cloud off." : "Make the pictures in the cloud";
    }
    if (t) { t.disabled = !cloudKey; tw.textContent = cloudKey ? timeUsed() : ""; }
    l.setAttribute("aria-pressed", String(here)); lm.textContent = w > 0 ? "starting…" : w < 0 ? "stopping…" : here ? "✓" : "";
    l.title = w > 0 ? "ComfyUI is starting" : w < 0 ? "ComfyUI is stopping" : here ? "ComfyUI runs on this computer. Click to stop it." : cloud ? "Make the pictures on this computer: the cloud goes off" : "Start ComfyUI on this computer";
    f.disabled = !here || w !== 0; info.textContent = engInfo; info.hidden = !engInfo;   // Free memory only while ComfyUI runs here, not while it starts or stops
  };
  marks(); menuMarks = () => { if (popEl === p) marks(); else menuMarks = null; };
}); };
let timeWin = null;                        // the open Drawing time window: { box, veil, frame, note, origin, wait }
function timeLeft() {                      // the drawing time left on the key, in minutes (as the menu counts it: bought less used)
  return drawTime ? Math.max(0, mins(drawTime.bought) - mins(timeSpent())) + " min left" : "";
}
function buyUrl(key) {                     // the cloud's buy page in the board's colours; the key after the #, so it stays in the page
  const cs = getComputedStyle(document.documentElement), q = new URLSearchParams({ in: "board" });
  for (const n of ["text", "mid", "dim", "acc", "well", "hover", "line", "err"]) { const v = cs.getPropertyValue("--" + n).trim(); if (/^#[0-9a-f]{3,8}$/i.test(v)) q.set(n, v.slice(1)); }
  if (cs.colorScheme.includes("light")) q.set("scheme", "light");
  return cloudBuy + "?" + q + "#" + key;
}
function openTime() {                      // the drawing time on this board's key: the packs to buy more with (the cloud's page, inside the window), and the key
  if (timeWin || !cloudKey || !cloudBuy) return;
  const veil = el("div"), box = el("div", "pop"); veil.id = "timeveil"; box.id = "timewin"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Drawing time");
  const head = el("div", "th"), hb = el("b"), left = el("span", "dimtxt"), x = el("button", "ic");
  hb.textContent = "Drawing time"; left.id = "timeleft"; x.textContent = "×"; x.setAttribute("aria-label", "Close"); x.title = "Close (Esc)"; x.onclick = closeTime;
  head.append(hb, left, el("span", "sp"), x);
  const frame = el("iframe"), note = el("span", "dimtxt");
  frame.title = "Drawing time to buy"; frame.allow = "payment; clipboard-write"; frame.referrerPolicy = "no-referrer"; note.hidden = true;
  const krow = el("div", "krow"), kl = el("span", "dimtxt"), code = el("code"), cp = el("button", "txt"), other = el("button", "txt");
  kl.textContent = "Key"; code.id = "timekey"; cp.textContent = "Copy"; other.textContent = "Use another key";
  cp.title = "Your drawing time is on this key. To draw with it on another computer, paste it there.";
  cp.onclick = async () => { const ok = await copyText(cloudKey); cp.textContent = ok ? "Copied" : "Mark the key and press Ctrl+C"; setTimeout(() => { cp.textContent = "Copy"; }, 1600); };
  krow.append(kl, code, el("span", "sp"), cp, other);
  const row = el("div", "krow use"), field = el("input"), use = el("button", "txt"), err = el("span", "dimtxt");
  row.hidden = true; err.hidden = true; err.style.color = "var(--err)";
  field.type = "text"; field.placeholder = "Paste the other key: your own from another computer, or a gift"; field.spellcheck = false; field.autocomplete = "off"; use.textContent = "Use";
  other.onclick = () => { row.hidden = !row.hidden; err.hidden = true; if (!row.hidden) field.focus(); };
  const go = async () => {
    const v = field.value.trim(); if (!v) return field.focus();
    use.disabled = true; let j;
    try { j = await post("/api/cloud", { key: v }); } catch (e) { j = { error: "The board's server did not answer." }; }
    use.disabled = false;
    if (j.error) { err.textContent = j.error; err.hidden = false; return; }
    cloudKey = j.key; if (j.time) drawTime = { ...j.time, at: Date.now() };
    field.value = ""; row.hidden = true; engShow(); timeShow(); if (!j.same) frame.src = buyUrl(cloudKey);
    say(j.same ? "This board already uses that key." : "This board uses that key now. " + (drawTime ? timeWords() + "." : ""));
  };
  use.onclick = go; field.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); go(); } }; field.oninput = () => { err.hidden = true; };
  row.append(field, use);
  const help = el("div", "dimtxt khelp"), mail = el("a");   // said where the time stands: the minutes are on the key, and the way back when bought minutes are missing (a browser that forgot its key, a new download)
  mail.href = "mailto:hello@storyreel.ch"; mail.textContent = "hello@storyreel.ch";
  help.append("Your minutes are on this key. Keep a copy of it. Minutes you bought are missing? Write to ", mail, " with your receipt.");
  box.append(head, frame, note, krow, row, err, help); veil.onclick = closeTime;
  document.body.append(veil, box);
  const W = timeWin = { box, veil, frame, note, origin: new URL(cloudBuy).origin };
  W.wait = setTimeout(() => {              // the cloud's page did not come: it can still open in a tab
    const a = el("a"); a.href = cloudBuy + "#" + cloudKey; a.target = "_blank"; a.rel = "noopener"; a.textContent = "Open it in a tab";
    note.textContent = "The cloud's page does not answer. "; note.append(a); note.hidden = false;
  }, 10000);
  frame.src = buyUrl(cloudKey);
  timeShow();
}
function timeShow() { if (!timeWin) return; $("timeleft").textContent = timeLeft(); $("timekey").textContent = cloudKey; }
function closeTime() { if (!timeWin) return; clearTimeout(timeWin.wait); timeWin.box.remove(); timeWin.veil.remove(); timeWin = null; }
addEventListener("message", e => {         // the cloud's page in the Drawing time window: how tall it is, and what was bought
  const W = timeWin, m = e.data;
  if (!W || e.source !== W.frame.contentWindow || e.origin !== W.origin || !m || m.storyreel !== 1) return;
  if (m.ready) { clearTimeout(W.wait); W.note.hidden = true; }
  if (m.height > 0) W.frame.style.height = Math.min(Math.round(m.height), 2000) + "px";
  if (m.bought > 0 && m.time && typeof m.time.bought === "number") {
    drawTime = { ...m.time, at: Date.now() }; engShow(); timeShow();
    const n = Math.round(m.bought * 60);   // the cloud's page says it in hours
    say("Done: " + n + (n === 1 ? " minute" : " minutes") + " more on your key.");
    post("/api/cloud", { key: cloudKey }).then(j => { if (j && j.time) { drawTime = { ...j.time, at: Date.now() }; engShow(); timeShow(); } }).catch(() => {});   // the board's server asks the cloud too, so it tells the new time from now on
  }
});

/* ---------- films: the app and the film are separate, and a film is a folder ----------
   The film's name at the top opens this window. It is short: the films opened before, and a name to make a new one,
   with the folder it will be made in. The folders of this computer show only when asked for: to pick where the new
   film goes, or to open a folder that is not in the list. With no film open the window stays until one is chosen.
   Before another film opens, everything of this film is written; then the page loads again, so nothing of the film
   that was open is left on it.
   A film needs no name to begin: the board's first start makes an "Untitled film" in Documents by itself (see start),
   and so does Create with the name left empty. "Save as…" gives the open film its name and its place later: the same
   fields as for a new film, and the film's folder moves there. */
const FOLDER = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.5V18a1.5 1.5 0 0 0 1.5 1.5h15A1.5 1.5 0 0 0 21 18V9a1.5 1.5 0 0 0-1.5-1.5H12l-2-2.5H4.5A1.5 1.5 0 0 0 3 6.5z"></path></svg>';
const UNTITLED = "Untitled film";          // what the board's server calls a film without a name (board_server.py); a second one is "Untitled film 2"
async function openProjects(must) {        // must: no film is open, so the window stays until one is chosen
  if ($("picker") || $("fwin")) return;
  let st; try { st = await (await fetch("/api/project")).json(); } catch (e) { return say("The board's server did not answer.", "err"); }
  if (typeof openFiles === "function" && "home" in st) {   // the window built like the computer's own file window (js/files.js). A server from before it cannot list a folder's films (it can still be running when the board's files were renewed): with such a one the window from before shows, below
    let first = null; try { first = await post("/api/films", { path: "" }); } catch (e) {}
    if (first && first.items) return openFiles(st, first, must);
  }
  closePop();
  const veil = el("div"), w = el("div", "pop"), head = el("div", "th"), err = el("div", "dimtxt err");
  veil.id = "veil"; w.id = "picker"; w.setAttribute("role", "dialog"); w.setAttribute("aria-modal", "true"); w.setAttribute("aria-label", "Films"); if (must) w.dataset.must = "1";
  head.append(Object.assign(el("b"), { textContent: "Films" }), el("span", "sp"));
  if (!must) {
    const x = el("button", "ic"); x.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>';
    x.ariaLabel = x.title = "Close"; x.onclick = veil.onclick = closeProjects; head.append(x);
  }
  const base = p => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;   // a folder's own name
  const join = (p, n) => p.replace(/[\\/]+$/, "") + (/\\|^[A-Za-z]:/.test(p) ? "\\" : "/") + n;

  // the films opened before: one line each, a click opens it
  const films = el("div", "rows");
  for (const r of st.recent) {
    const b = el("button", "frow"), here = r.path === st.project;
    b.append(Object.assign(el("i"), { textContent: here ? "✓" : "" }), Object.assign(el("span"), { textContent: r.name }),
             Object.assign(el("small"), { textContent: here ? "open" : r.there ? r.path.replace(/[\\/][^\\/]+$/, "") : "not found" }));   // the folder it lies in; the whole path is in the title
    b.title = r.path; b.disabled = here || !r.there; b.classList.toggle("on", here); b.onclick = () => useProject({ path: r.path }, err); films.append(b);
  }
  if (!st.recent.length) films.append(Object.assign(el("div", "dimtxt"), { textContent: "No film yet." }));

  // a new film: its name, and the folder that will be made for it. Without a name it is an "Untitled film".
  // The same fields save the open film under a name, or in another place ("Save as…"): then its folder moves there
  const lbl = el("div", "lbl"), fresh = el("div", "new"), name = el("input"), make = el("button", "pri"), where = el("div", "where"), at = el("code"), change = el("button", "lnk"), other = el("button", "lnk"), keep = el("button", "lnk");
  const beside = () => { const d = st.project.replace(/[\\/][^\\/]+$/, ""); return /^[A-Za-z]:$/.test(d) ? d + "\\" : d; };   // the folder the open film lies in
  const knows = "home" in st;              // the board's server knows films without a name and "Save as…". One from before that takes both for a plain open of that folder (it can still be running when the board's files were renewed): with such a one this window asks for a name and has no "Save as…", as before
  let saving = false, home = st.project ? beside() : st.home || "", noname = UNTITLED;   // a new film goes beside the open one; the first film into Documents, or the home folder
  const whereUI = () => { at.textContent = home ? join(home, name.value.trim() || (saving || !knows ? "…" : noname)) : "Choose where it goes"; make.disabled = !home; };
  const free = async () => {               // what a film without a name will be called in that folder: the first of "Untitled film", "Untitled film 2", … that is not there yet (the server decides it the same way)
    if (!knows) return;
    const at0 = home; let there = [];
    try { there = (await post("/api/dirs", { path: home })).dirs.map(d => d.name.toLowerCase()); } catch (e) {}
    if (home !== at0) return;
    for (let n = 1; n < 1000; n++) { noname = UNTITLED + (n > 1 ? " " + n : ""); if (!there.includes(noname.toLowerCase())) break; }
    whereUI();
  };
  const formUI = () => {
    lbl.textContent = saving ? "Save this film as" : "New film"; make.textContent = saving ? "Save" : "Create"; keep.setAttribute("aria-pressed", saving);
    name.setAttribute("aria-label", saving ? "Name to save this film under" : "Name of the new film");
    change.title = saving ? "Pick the folder the film goes to" : "Pick the folder the new film is made in";
  };
  name.type = "text"; name.maxLength = 60; name.placeholder = "Name"; name.oninput = () => { err.textContent = ""; whereUI(); };
  make.onclick = () => {
    const n = name.value.trim();
    if (!n && (saving || !knows)) { err.textContent = saving ? "Give the film a name." : "Give the new film a name."; name.focus(); return; }
    useProject(saving ? { path: home, name: n, move: true } : n ? { path: home, name: n, create: true } : { path: home, untitled: true }, err);
  };
  name.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); make.click(); } });
  change.textContent = "Change…"; change.onclick = () => browse("where");
  other.textContent = "Open a folder…"; other.title = "Open a film that is not in the list, or start one in a folder you already have"; other.onclick = () => browse("open");
  keep.textContent = "Save as…"; keep.title = "Give the open film a name, or another place. Its folder moves there."; keep.disabled = !st.project;
  keep.onclick = () => {                   // the fields below turn to the open film, and back with a second click
    saving = !saving; home = st.project ? beside() : st.home || ""; br.hidden = true; err.textContent = "";
    name.value = saving && !st.name.startsWith(UNTITLED) ? st.name : ""; formUI(); whereUI(); free(); name.focus(); name.select();
  };
  fresh.append(name, make); where.append(Object.assign(el("span"), { textContent: "Folder" }), at, change);

  // the folders of this computer, only when asked for. Its main button says what it does, and to which folder
  const br = el("div", "browse"), bl = el("div", "lbl"), row = el("div", "here"), up = el("button", "lnk"), cur = el("code"), dirs = el("div", "rows"), acts = el("div", "acts"), pick = el("button", "pri"), cancel = el("button", "lnk");
  let mode = "", folder = "", above = null, holds = false;
  const pickUI = () => {
    pick.disabled = !folder;
    pick.textContent = mode === "where" ? (folder ? "Put it in " + base(folder) : "Put it here") : !folder ? "Open" : holds ? "Open " + base(folder) : "Start a film in " + base(folder);
  };
  const go = async p => {
    let j; try { j = await post("/api/dirs", { path: p || "" }); } catch (e) { err.textContent = "The board's server did not answer."; return; }
    folder = j.path; above = j.parent; holds = j.board; cur.textContent = j.path || "This computer"; up.disabled = j.parent === null; pickUI();
    dirs.textContent = ""; dirs.scrollTop = 0;
    for (const d of j.dirs) {
      const b = el("button", "frow"); b.innerHTML = FOLDER; b.append(Object.assign(el("span"), { textContent: d.name }));
      if (d.board) b.append(Object.assign(el("small"), { className: "film", textContent: "film" }));
      b.onclick = () => go(d.path); dirs.append(b);
    }
    if (!j.dirs.length) dirs.append(Object.assign(el("div", "dimtxt"), { textContent: "No folders inside." }));
  };
  const browse = async m => {
    if (!br.hidden && mode === m) { br.hidden = true; return; }             // the same button again closes it
    mode = m; bl.textContent = m === "where" ? (saving ? "Where the film goes" : "Where the new film goes") : "Open a folder"; err.textContent = "";
    await go(home); br.hidden = false; br.scrollIntoView({ block: "nearest" });
  };
  up.textContent = "↑"; up.title = up.ariaLabel = "The folder above"; up.onclick = () => go(above || "");
  cancel.textContent = "Cancel"; cancel.onclick = () => { br.hidden = true; };
  pick.onclick = () => { if (mode === "where") { home = folder; br.hidden = true; whereUI(); free(); name.focus(); } else useProject({ path: folder }, err); };
  row.append(up, cur); acts.append(pick, cancel); br.append(bl, row, dirs, acts); br.hidden = true;

  w.append(head, films, ...(knows ? [keep] : []), lbl, fresh, where, other, br, err);
  document.body.append(veil, w); formUI(); whereUI(); free();
  if (must || !st.recent.length) name.focus();
}
function closeProjects() { const w = $("picker"); if (w) { w.remove(); $("veil").remove(); } }
async function useProject(body, err) {
  err.textContent = "";
  if (board) {                             // first everything of this film is written, and only then the other one opens
    if (rec) { err.textContent = "The video is still being recorded. Let it finish first."; return; }
    if (mbusy) { err.textContent = "Music is still being made for this film. Let it finish first."; return; }
    try {
      if (view !== "board") await showView("board"); else { if (playing) pause(); await flushPad(); }
      clearTimeout(saveTimer); boardDirty = false;
      const a = await post("/api/v2/board", board); mark();
      if (a.error && !a.other_project) { err.textContent = "This film could not be saved, so it stays open: " + a.error; return; }
    } catch (e) { err.textContent = "The board's server did not answer."; return; }
  }
  let j; try { j = await post("/api/project", body); } catch (e) { j = { error: "The board's server did not answer." }; }
  if (j.error) { err.textContent = j.error; return; }
  location.reload();                       // everything on the page belongs to the film that was open: start clean
}
$("proj").onclick = () => openProjects(false);

/* ---------- keys ---------- */
addEventListener("keydown", e => {
  if (e.key === "F1") { e.preventDefault(); if (!e.repeat && !$("picker") && !$("fwin")) pop($("keysb"), keyCard); return; }   // the keys card, in every view; the browser's own help stays shut
  if ($("fwin")) return;                   // the Open and Save as window has its own keys (js/files.js): the board's keys wait
  if ($("picker")) { if (e.key === "Escape" && !$("picker").dataset.must) closeProjects(); return; }   // the projects window: the board's keys wait
  if (timeWin) { if (e.key === "Escape") closeTime(); return; }   // the Drawing time window: the board's keys wait too
  if (e.key === "Escape" && placer && !popEl) { closePlacer(); return; }   // the window that asks where a figure goes
  if (e.key === "Escape" && tuner && !popEl) { closeTuner(false); return; }   // the colour tuner, without saving
  if (!board) return;
  if (view === "music" && e.code === "Space" && !e.ctrlKey && !e.metaKey && !e.altKey && !popEl) {   // the Music page: Space plays its music, unless a field or a button has the keys
    const a = document.activeElement; if (!a || !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(a.tagName) || a.type === "range") { e.preventDefault(); mPlay(); return; }
  }
  if (view === "music" && e.key === "Home" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !popEl) {   // and Home goes back to the start of the film, unless a field has the keys
    const a = document.activeElement; if (!a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.type === "range") { e.preventDefault(); mHome(); return; }
  }
  if (view !== "board") { if (e.key === "Escape") closePop(); return; }   // the keys below belong to the board
  const a = document.activeElement, typing = a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== "range", key = e.key.toLowerCase();
  if (e.key === "Escape") { if (popEl) closePop(); else if (typing) a.blur(); else if (zoom) zoomOut(); return; }   // out of a menu, out of a field, out of a shot
  if ((e.ctrlKey || e.metaKey) && key === "z" && !typing) { e.preventDefault(); if (lastEdit === "board" && bundo.length) boardUndo(); else padUndo(); return; }
  if ((e.ctrlKey || e.metaKey) && !typing && !getSelection().toString()) { if (key === "c") { copyCard(); return; } if (key === "v") { pasteCard(); return; } }
  if ((e.ctrlKey || e.metaKey) && key === "d" && !typing) { e.preventDefault(); const i = seq().findIndex(s => s.id === cur.shot); if (i >= 0) dupShot(i); else say("Click a shot first."); return; }   // the selected shot or frame once more
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === "Space") { e.preventDefault(); playing ? pause() : play(); }
  else if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); step(e.key === "ArrowRight" ? 1 : -1); }
  else if (e.key === "+" || e.key === "=") zoomTo(vspan() / 1.6); else if (e.key === "-") zoomTo(vspan() * 1.6); else if (e.key === "0") zoomTo(Infinity);
  else if (e.key === "Delete" || e.key === "Backspace") { if (cur.card && !cur.shot) { e.preventDefault(); remember(); binCard(cur.card); after("Into the bin: it stays there until you clean up"); } }
  else if (key === "s") { e.preventDefault(); if (!e.repeat && !popEl && !placer && !tuner) splitHere(playing ? t : target); }   // split the frame under the playhead on the beat (not while a menu or a window is open over the board)
  else if (colouring()) { if (key === "b") pick("brush"); else if (key === "e") pick("wipe"); }
  else if (key === "p") pick("pen"); else if (key === "l") pick("light"); else if (key === "t") pick("tone"); else if (key === "e") pick("eraser");
});
addEventListener("click", e => { const b = e.target.closest && e.target.closest("button"); if (b && e.detail > 0) b.blur(); });   // so Space plays instead of pressing the last button again
addEventListener("resize", () => { if (board) { drawWave(); wallDraw(); if (view === "music") { mTimeline(); for (const ta of $("mparts").querySelectorAll("textarea")) mFit(ta); } } });
addEventListener("beforeunload", () => { flushPad(); });

/* ---------- start ---------- */
(async () => {
  engStatus(); setInterval(engStatus, 3000);   // ComfyUI or the cloud, asked at once beside the film. ComfyUI off: no notice, a small line in the empty Result says so
  let j, first = false; try { j = await (await fetch("/api/v2/board")).json(); } catch (e) { j = { error: "The board's server did not answer." }; }
  if (!j.board && j.no_project) try {       // no film is open, and none that was opened before is still there: the board starts one by itself, an "Untitled film" in Documents. Its name and its place can wait (Films, "Save as…")
    const st = await (await fetch("/api/project")).json();
    if ("home" in st && !st.recent.some(r => r.there) && !(await post("/api/project", { untitled: true })).error) { j = await (await fetch("/api/v2/board")).json(); first = true; }   // "home": only a server that knows such films is asked (see openProjects)
  } catch (e) { j = { error: "The board's server did not answer." }; }
  if (!j.board) {
    $("projname").textContent = "No project";
    if (j.no_project) { say("No film is open yet."); openProjects(true); } else say(j.error || "Could not open the board.", "err");
    return;
  }
  board = j.board; root = j.root || ""; norm(); files = j.files; looks = j.looks || {}; tracks = j.tracks || []; $("projname").textContent = j.project; versions = j.versions || null; verUI();   // the film's versions, if it has more than one (js/filmversions.js)
  canRender = !!j.renders; rfolders = j.folders || []; setRenders(j.renders);
  setInterval(() => { if (!document.hidden && view === "board") lookRenders(); }, 4000);   // what the render rows show is saved by other programs: look again now and then, and when you come back to the board
  addEventListener("focus", () => lookRenders()); document.addEventListener("visibilitychange", () => { if (!document.hidden) lookRenders(); });
  { const on = board.rows.filter(rowOn), c = on.find(r => !isRender(r)); if (c) phase = c.key; tall = c ? c.key : on[0] ? on[0].key : null; }   // the sketch row is open at the start; if it is closed, the first row that shows
  const s0 = board.shots[0]; cur = s0.cards[phase] ? { card: s0.cards[phase], shot: s0.id } : { card: null, shot: null };   // an empty first shot is not picked: the first drawing then lands on the wall, not in the film
  blank(); phaseUI(); phoneView(); layout(); wallDraw(); loadPad(); showResult(); loadMusic(); requestAnimationFrame(tick);   // phoneView: a phone starts with eight seconds of the film across the track (js/phone.js)
  say(j.imported ? "Brought over from the first version of the board. The old files are not changed: this board keeps its own copies." : first ? "A new film. Click its name at the top to save it under a name." : "");
})();
