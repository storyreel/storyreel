// The drawing pad and the description beside it.

/* ---------- drawing ---------- */
const pad = $("pad"), ctx = pad.getContext("2d", { willReadFrequently: true });
const layer = el("canvas"); layer.width = pad.width; layer.height = pad.height; const lx = layer.getContext("2d");
const porig = el("canvas"); porig.width = pad.width; porig.height = pad.height; const ox = porig.getContext("2d");   // the sheet as it was put on the board: what the colour eraser brings back
let tool = "pen", drawing = false, last = null, origin = null, base = null, undo = [], strokes = 0, penType = "mouse", padFor = null, padReady = true, padTimer = null;
let fresh = 0, padBase = "blank", padToken = 0, showLines = false;   // fresh: strokes since the sheet was put on. padBase: "card", "drawing" (an empty colour frame shows its shot's drawing) or "blank"
const brush = { w: 4, a: 100, dark: true }, cbrush = { w: 30, a: 70 };   // the pen, and the colour brush
try { Object.assign(brush, JSON.parse(localStorage.getItem("b2Brush") || "{}")); Object.assign(cbrush, JSON.parse(localStorage.getItem("b2CBrush") || "{}")); } catch (e) {}
let pcolor = /^#[0-9a-f]{6}$/i.test(localStorage.getItem("b2Colour") || "") ? localStorage.getItem("b2Colour") : "#f08c28";   // the colour to paint with
function blank() { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, pad.width, pad.height); }
function pos(e) { const r = pad.getBoundingClientRect(); return { x: (e.clientX - r.left) * pad.width / r.width, y: (e.clientY - r.top) * pad.height / r.height, p: e.pressure || 0.5 }; }
function snapshot() { undo.push(ctx.getImageData(0, 0, pad.width, pad.height)); if (undo.length > 40) undo.shift(); }
function darkness(p) {                   // 0 = invisible, 1 = full ink
  let k = brush.a / 100;
  if (tool === "light") k *= 0.4;
  if (tool === "tone") return k * 0.3;
  if (brush.dark && penType === "pen") k *= 0.25 + 0.75 * p;   // a mouse has no pressure: always full
  return k;
}
/* A stroke is drawn on its own layer and laid over the drawing like pencil on paper (multiply), so a pale line stays
   even along its length. On a finished drawing new lines are blue: the model is told to turn them into drawing. */
function segL(a, b) {
  const w = brush.w, c = curCard(), top = !!(c && c.ontop), erase = tool === "eraser", k = erase ? 1 : darkness(b.p || 0.5);
  const ink = erase ? [255, 255, 255] : top ? [20, 99, 255] : [17, 17, 17];
  lx.strokeStyle = "rgb(" + ink.map(v => Math.round(255 + (v - 255) * k)).join() + ")";
  lx.lineWidth = erase ? w * 5 : tool === "tone" ? w * 9 : w * (0.5 + (b.p || 0.5)) * (tool === "light" ? 0.6 : 1); lx.lineCap = "round"; lx.lineJoin = "round";
  lx.filter = tool === "tone" ? "blur(" + Math.max(3, w * 1.5) + "px)" : "none";
  lx.globalCompositeOperation = erase ? "source-over" : "darken";   // where pieces overlap the darker one wins, no dark dots
  lx.beginPath(); lx.moveTo(a.x, a.y); lx.lineTo(b.x, b.y); lx.stroke();
}
function segC(a, b) {                    // colour: flat on its own layer, which is laid on with the brush's opacity; the eraser paints the sheet as it was
  lx.globalCompositeOperation = "source-over"; lx.filter = "none"; lx.lineCap = "round"; lx.lineJoin = "round";
  lx.strokeStyle = tool === "wipe" ? lx.createPattern(porig, "no-repeat") : pcolor;
  lx.lineWidth = cbrush.w * (penType === "pen" ? 0.5 + (b.p || 0.5) : 1);
  lx.beginPath(); lx.moveTo(a.x, a.y); lx.lineTo(b.x, b.y); lx.stroke();
}
const seg = (a, b) => colouring() ? segC(a, b) : segL(a, b);
function compose() {
  ctx.putImageData(base, 0, 0);
  if (colouring()) { ctx.globalAlpha = tool === "wipe" ? 1 : cbrush.a / 100; ctx.drawImage(layer, 0, 0); ctx.globalAlpha = 1; return; }
  ctx.globalCompositeOperation = tool === "eraser" ? "source-over" : "multiply"; ctx.drawImage(layer, 0, 0); ctx.globalCompositeOperation = "source-over";
}
pad.addEventListener("pointerdown", e => {
  if (!board || e.button !== 0 || !padReady) return;
  if (colouring() && e.altKey) {          // Alt+click: paint with the colour under the pointer
    const p = pos(e), d = ctx.getImageData(clamp(Math.round(p.x), 0, pad.width - 1), clamp(Math.round(p.y), 0, pad.height - 1), 1, 1).data;
    setColour(hexOf([d[0], d[1], d[2]])); pick("brush"); return;
  }
  pad.setPointerCapture(e.pointerId); snapshot(); base = undo[undo.length - 1]; penType = e.pointerType; lx.clearRect(0, 0, pad.width, pad.height);
  drawing = true; last = origin = pos(e); seg(last, last); compose(); seeStop();
});
pad.addEventListener("pointermove", e => {
  if (!drawing) return;
  if (e.shiftKey) { lx.clearRect(0, 0, pad.width, pad.height); last = pos(e); seg(origin, { x: last.x, y: last.y, p: origin.p }); }   // Shift: one straight line
  else { const all = e.getCoalescedEvents ? e.getCoalescedEvents() : []; for (const ev of all.length ? all : [e]) { const p = pos(ev); seg(last, p); last = p; } }   // every point the pointer passed, not only the last
  compose();
});
for (const n of ["pointerup", "pointercancel"]) pad.addEventListener(n, () => { if (drawing) { drawing = false; base = null; strokes++; fresh++; lastEdit = "draw"; changed(); } });
function changed() {                     // the sheet changed: save it soon, and let the model follow
  if (!cur.card) {                        // drawing on nothing makes a new sketch: in the selected empty frame, or on the wall
    const id = newId("c"), s = curShot(); board.cards[id] = { row: phase, text: "" };
    if (colouring() && padBase === "drawing" && srcOf(s)) board.cards[id].src = srcOf(s);   // painted on top of the shot's drawing
    if (s) s.cards[phase] = id; else { const p = freeSpot(); board.cards[id].x = p.x; board.cards[id].y = p.y; board.wall.push(id); }
    cur = { card: id, shot: s ? s.id : null }; padFor = id; saveBoard(); descLoad();   // now there is something to describe: its field opens
  }
  padDirty = true; mark(); clearTimeout(padTimer); padTimer = setTimeout(flushPad, 1200);
  if (live) { clearTimeout(runTimer); runTimer = setTimeout(run, colouring() ? 700 : seeOn() && isSketch() ? 0 : 250); }   // Describe looks at once: the next stroke stops it
  sheetChanged();
}
async function flushPad() {              // write the drawing board's picture into its card
  clearTimeout(padTimer);
  if (!padDirty || !padFor) return;
  padDirty = false; inFlight++; const id = padFor, first = !files[id];
  try {
    const j = await post("/api/v2/card", { id, image: pad.toDataURL("image/png") });
    if (j.error) say(j.error, "err"); else { files[id] = j.file; monKey = ""; if (first) { layout(); wallDraw(); guessShow(); } else thumbs(id); }
  } catch (e) { say("The board's server did not answer.", "err"); }
  inFlight--; mark();
}
function thumbs(id) {                    // show a card's new picture wherever it is, without rebuilding anything
  const w = whereIs(id), url = files[id].url;
  if (w) { const c = document.querySelector('#rows .row[data-row="' + w.row + '"] .cell[data-i="' + w.i + '"]'); if (c) { c.style.backgroundImage = 'url("' + url + '")'; c.classList.remove("empty"); } }
  else for (const n of document.querySelectorAll("#cards .note.sel > img")) n.src = url;
  staleMarks();
}
function staleMarks() {                  // which colour frames no longer match the drawing above them
  for (const c of document.querySelectorAll("#rows .row:not([data-row=drawing]) .cell")) { const s = seq()[+c.dataset.i], id = s && s.cards[c.parentNode.dataset.row]; c.classList.toggle("stale", !!(id && files[id] && isStale(s, id))); }
  place(); restMark();
}
function padNote() {                     // one line next to the tabs about the sheet on the board
  const c = curCard(), s = curShot();
  if (!colouring()) return c && c.ontop ? "new lines are blue: name them in the description" : "";
  if (c && s && isStale(s, cur.card)) return "the sketch changed after this was coloured";
  if (!c && s) return s.cards.drawing && files[s.cards.drawing] ? "no colour yet: paint on the sketch, or let the model colour it" : "this shot has no sketch yet";
  return "";
}
function loadPad(auto) {                 // the selected card onto the board; for an empty colour frame, its shot's drawing as the ground to paint on
  undo = []; strokes = 0; fresh = 0; padDirty = false; clearTimeout(padTimer); blank(); ox.drawImage(pad, 0, 0); padFor = cur.card; padReady = true; padBase = "blank";
  const id = cur.card, s = curShot(), under = !id && colouring() && s && s.cards.drawing && files[s.cards.drawing] ? s.cards.drawing : null;
  const show = id && files[id] ? id : under, token = ++padToken;
  clearTimeout(seeTimer); sheetNo++; seenNo = curCard() && curCard().guess ? sheetNo : -1; dunno = false;   // a sheet with the model's words has been looked at
  if (show) {                             // no stroke until the picture is there, or a save would lose it
    padReady = false; const im = new Image();
    im.onload = () => {
      if (token !== padToken) return;
      ctx.drawImage(im, 0, 0, pad.width, pad.height); ox.drawImage(pad, 0, 0); strokes = 1; padBase = show === id ? "card" : "drawing"; padReady = true;
      if (auto && padBase === "drawing" && live) run();   // Live: an empty colour frame you click is coloured from its drawing
      seeSoon();
    };
    im.onerror = () => { if (token === padToken) padReady = true; };
    im.src = files[show].url;
  }
  descLoad(); onionDraw(); linesDraw(); swDraw(); mark();
}
function padUndo() { if (undo.length) { ctx.putImageData(undo.pop(), 0, 0); fresh = Math.max(0, fresh - 1); changed(); } }
$("undob").onclick = padUndo;
const TOOLS = { pen: "tpen", light: "tlight", tone: "ttone", eraser: "teraser", brush: "tbrush", wipe: "twipe" };   // the last two belong to colouring
function pick(x) { tool = x; for (const k in TOOLS) $(TOOLS[k]).classList.toggle("on", k === x); swDraw(); brushDot(); }
for (const k in TOOLS) $(TOOLS[k]).onclick = () => pick(k);
function brushDot() {                    // the round mark on the brush button: its size, its opacity and, when colouring, its colour
  const col = !!board && colouring(), w = col ? cbrush.w / 4 : brush.w, a = col ? cbrush.a : brush.a, n = $("brushdot"), d = clamp(4 + w * 0.7, 5, 20);
  n.style.width = n.style.height = d + "px"; n.style.opacity = clamp(a / 100, 0.25, 1); n.style.background = col ? pcolor : "var(--text)";
  localStorage.setItem("b2Brush", JSON.stringify(brush)); localStorage.setItem("b2CBrush", JSON.stringify(cbrush));
}
$("brushb").onclick = () => pop($("brushb"), p => {
  const col = colouring(), set = col ? cbrush : brush;
  const range = (label, key, min, max) => { const l = el("label"), s = el("span"), i = el("input"); s.textContent = label; i.type = "range"; i.min = min; i.max = max; i.value = set[key]; i.oninput = () => { set[key] = +i.value; brushDot(); }; l.append(s, i); p.append(l); };
  range("Size", "w", col ? 6 : 1, col ? 140 : 24); range("Opacity", "a", 10, 100);
  if (col) return;
  const b = el("button", "txt"); const show = () => { b.textContent = "Pressure = darker: " + (brush.dark ? "on" : "off"); }; show(); b.title = "With a pen tablet: press lightly for a pale line, hard for a dark one";
  b.onclick = () => { brush.dark = !brush.dark; show(); brushDot(); }; p.append(b);
});
/* The palette to paint with: the shot's own colour plan, or six colours to start from. "+" picks a new one, which also
   joins the shot's plan, so painting a shot builds the film's colour concept. */
const SW = ["#2b5fb8", "#8fb7e8", "#f08c28", "#f6e3a1", "#1c2233", "#ffffff"];
const hexOf = c => "#" + c.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");
const pin = el("input"); pin.type = "color"; pin.tabIndex = -1; pin.setAttribute("aria-hidden", "true"); pin.style.cssText = "position:fixed;opacity:0;width:24px;height:18px;pointer-events:none;border:0;padding:0"; document.body.append(pin);
function palette() { const s = meta(), plan = s ? planOf(s).map(hexOf) : []; return plan.length ? plan.slice(0, 7) : SW; }
function swDraw() {
  const box = $("sw"); box.textContent = ""; if (!board || !colouring()) return;
  for (const c of palette()) {
    const b = el("button"); b.style.background = c; b.title = nameOf(swatch(c)) + " · " + c; b.setAttribute("aria-label", "Paint with " + nameOf(swatch(c))); b.classList.toggle("on", c === pcolor && tool === "brush");
    b.onclick = () => { setColour(c); pick("brush"); }; box.append(b);
  }
  const add = el("button", "add"); add.textContent = "+"; add.title = meta() ? "Pick a colour: it also joins this shot's colours" : "Pick a colour"; add.setAttribute("aria-label", add.title);
  add.onclick = () => { const r = add.getBoundingClientRect(); pin.style.left = r.left + "px"; pin.style.top = r.top + "px"; pin.value = pcolor; pin.onchange = () => addColour(pin.value); pin.click(); };
  box.append(add);
}
function setColour(c) { pcolor = c; localStorage.setItem("b2Colour", c); swDraw(); brushDot(); }
function addColour(c) {                  // a picked colour: paint with it, and it joins the shot's colour plan
  const s = meta();
  if (s && !planOf(s).map(hexOf).includes(c)) { s.colour = ((s.colour ? s.colour + ", " : "") + c).slice(0, 200); saveBoard(); drawWave(); descLoad(); }
  setColour(c); pick("brush");
}
function linesDraw() {                   // colouring: the shot's drawing in place of the colours, to check against
  const s = curShot(), d = s && s.cards.drawing, on = !!(showLines && board && colouring() && d && files[d]);
  $("lines").hidden = !on; if (on) $("lines").src = files[d].url; $("linesb").classList.toggle("on", on);
}
$("linesb").onclick = () => { showLines = !showLines; linesDraw(); if (showLines && $("lines").hidden) { showLines = false; say("This frame has no sketch in the row above."); } };
$("guideb").onclick = () => { $("guides").hidden = !$("guides").hidden; $("guideb").classList.toggle("on", !$("guides").hidden); };
let onion = false;
function onionDraw() {                   // the shot before, faintly under the drawing
  let src = "";
  if (onion && board && cur.shot) { const i = seq().findIndex(s => s.id === cur.shot), p = i > 0 ? seq()[i - 1].cards[phase] : null; if (p && files[p]) src = files[p].url; }
  $("onion").hidden = !src; if (src) $("onion").src = src; $("onionb").classList.toggle("on", onion);
}
$("onionb").onclick = () => { onion = !onion; onionDraw(); if (onion && $("onion").hidden) say(cur.shot ? "The shot before has no sketch to show." : "Onion skin shows the shot before: click a frame in the film."); };
$("moreb").onclick = () => pop($("moreb"), p => {
  const b = el("button", "txt"); b.textContent = colouring() ? "Take off all the paint" : "Clear the sheet"; if (colouring()) b.title = "Back to the picture as it was when you clicked it";
  b.onclick = () => {
    closePop(); if (!padReady) return;
    if (!colouring()) { snapshot(); blank(); strokes++; fresh++; lastEdit = "draw"; dropGuess(); return changed(); }
    if (!cur.card || !fresh) return; snapshot(); ctx.drawImage(porig, 0, 0); fresh = 0; lastEdit = "draw"; padDirty = true; mark(); flushPad();   // no run: there is nothing new to work in
  };
  p.append(b);
  const n = el("span", "dimtxt"); n.textContent = "Reference picture and camera move come later."; p.append(n);
});
let filmTab = false;                     // the Film tab is shown: only with two windows, where the film's picture lies in the Sketch window (filmPlace in app.js)
function showTab(desc, film) {
  filmTab = !!film && !$("tfilm").hidden; if (filmTab) desc = false;
  $("padwrap").hidden = desc || filmTab; $("desc").hidden = !desc; $("tdraw").classList.toggle("on", !desc && !filmTab); $("tdesc").classList.toggle("on", desc);
  $("tfilm").classList.toggle("on", filmTab); $("work").classList.toggle("ftab", filmTab);
  if ($("mview").parentNode === $("dmain")) $("mview").hidden = !filmTab;
}
$("tdraw").onclick = () => showTab(false); $("tdesc").onclick = () => { showTab(true); if (!$("text").disabled) $("text").focus(); };
$("tfilm").onclick = () => showTab(false, true);
$("tools").addEventListener("click", () => { if (filmTab) showTab(false); });   // a tool is picked: back to the sketch

/* ---------- description: of the shot while a card is in the movie, of the sketch itself while it lies on the wall ---------- */
const curText = () => { const s = curShot(), c = curCard(); return s ? s.text || "" : c ? c.text || "" : ""; };
function descLoad() {
  const s = curShot(), c = curCard(), z = zoomed(), shot = s && !z;   // inside a shot only the frame's own sentence is shown; the shot's fields are edited from the film
  $("namewrap").hidden = !shot; $("shotf").hidden = !shot; $("sname").value = shot ? s.name : ""; $("text").disabled = !s && !c; for (const f of [$("text"), $("dwords")]) f.classList.remove("mine");
  $("textlbl").textContent = z && s ? "What happens in frame " + s.name : "What it shows";
  if (shot) { $("stone").value = s.tone || ""; $("scol").value = s.colour || ""; $("snotes").value = s.notes || ""; chips(s); laneFields(s); }
  $("deschint").textContent = z && s ? "One moment of the shot " + z.name + ". Its sentence goes to the model with the picture; mood, colours and notes are the shot's."
    : s ? "This is the shot in the film. Its text goes to the model together with the picture; mood and colours go along when it is coloured." : c ? "A sheet on the wall. Its text goes to the model together with the picture." : "Nothing is selected. Draw, and a new sheet appears on the wall.";
  guessShow();
}
function chips(s) { const box = $("chips"); box.textContent = ""; for (const c of planOf(s).slice(0, 8)) { const i = el("i"); i.style.background = css(c); i.title = nameOf(c); box.append(i); } }   // the colour plan, shown
function laneFields(s) {                 // one line per lane of the board (an XR flow's "User Input", "3D Sound" …); none of it goes to the model
  const box = $("lanef"); box.textContent = "";
  for (const a of board.lanes || []) {
    const l = el("label"), sp = el("span", "lbl"), inp = el("input"); sp.textContent = a.name; inp.type = "text"; inp.maxLength = 600; inp.value = s.lanes && s.lanes[a.key] || "";
    inp.oninput = () => { s.lanes = s.lanes || {}; if (inp.value.trim()) s.lanes[a.key] = inp.value; else delete s.lanes[a.key]; if (!Object.keys(s.lanes).length) delete s.lanes; saveBoard(); };
    l.append(sp, inp); box.append(l);
  }
}
for (const [id, key] of [["stone", "tone"], ["scol", "colour"], ["snotes", "notes"]]) $(id).oninput = () => {
  const s = curShot(); if (!s || zoom) return;
  if ($(id).value.trim()) s[key] = $(id).value; else delete s[key];
  saveBoard(); if (key === "colour") { chips(s); drawWave(); swDraw(); }
};
$("descb").onclick = async () => {       // the model looks at the picture and writes the sentence
  const id = cur.card, c = curCard(); if (!id || !files[id]) return;
  if (curText().trim() && !confirm("Replace the text with what the model sees in the picture?")) return;
  say("Looking at the picture…", "busy");
  try {
    const j = await post("/api/describe", { image: await picture(id), sketch: c.row === "drawing" && !c.ontop });
    if (j.error) return say(j.error, "err"); if (cur.card !== id) return say("");
    if (!j.text) return say("The model cannot tell what this shows." + (curText().trim() ? " Your text stays as it was." : ""));
    $("text").value = j.text; $("text").oninput(); say("Described in " + j.seconds.toFixed(1) + " s");
  } catch (e) { say("The board's server did not answer.", "err"); }
};
function typed(f) {                      // your own words, written in the Description or in the line over the sketch
  const s = curShot(), c = curCard(); if (s) s.text = f.value; else if (c) c.text = f.value; else return;
  f.classList.remove("guess"); f.classList.toggle("mine", document.activeElement === f); dunno = false; guessShow(); seeStop();   // from the first letter on it is your text
  saveBoard(); usedAt = Date.now(); if (live) { again = false; clearTimeout(runTimer); runTimer = setTimeout(run, 900); }
}
for (const f of [$("text"), $("dwords")]) { f.oninput = () => typed(f); f.onblur = () => { f.classList.remove("mine"); guessShow(); seeSoon(); }; }   // left empty: the model's words stand there again
$("text").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (curGuess()) typed($("text")); if (needLive()) return say(NEEDLIVE()); run(); } });
$("dwords").onfocus = () => seeStop();
$("dwords").addEventListener("keydown", e => {   // Enter: done. The model's words are kept, yours go into a picture at once
  if (e.key !== "Enter" || e.shiftKey) return; e.preventDefault();
  if ($("dwords").classList.contains("guess")) guessKeep(); $("dwords").blur(); if (live && runTimer) run();
});
$("sname").oninput = () => { const s = curShot(); if (!s || zoom) return; s.name = $("sname").value.slice(0, 60) || "Shot"; saveBoard(); const c = document.querySelector('#rows .cell[data-i="' + board.shots.indexOf(s) + '"] > .nm'); if (c) c.textContent = s.name; };
