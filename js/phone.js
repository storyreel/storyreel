// The phone: on a narrow screen the board shows one window at a time, and a bar at the bottom goes between them.

/* ---------- one window at a time ----------
   html.phone is on while the page is narrow (PHONE in look.js, which sets it before anything is drawn, and only on the
   board: board.html names the first tab in its html tag, data-tab). The bar at the bottom picks what shows: Film and
   Sketch are parts of the board, Script is the Script view. The wall is a computer's: what is drawn on a phone goes
   into the film. How each of them looks is in board.css, under html.phone. On a wide screen none of this shows, and
   the board is as it always was. */
let ptab = "film";                       // the part of the board a phone shows: film or sketch
function phoneMark() {                   // the page shows the part that is picked, and the bar says where you are
  const here = view === "script" ? "script" : ptab;
  document.documentElement.dataset.tab = ptab;
  for (const b of $("pbar").children) { const on = b.dataset.p === here; b.classList.toggle("on", on); if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }
  phoneTop();
}
function phoneFit() {                    // a part that was out of sight is laid out again: the film's track and the wall measure their own width
  if (!board || view !== "board") return;
  layout(); drawWave(); wallDraw();
}
async function phoneTab(p) {
  if (p === "script") return showView("script");
  ptab = p; phoneMark();
  if (view !== "board") await showView("board"); else closePop();
  phoneFit(); scrollTo(0, 0);
}
for (const b of $("pbar").children) b.onclick = () => phoneTab(b.dataset.p);
{ const show0 = showView; showView = async function (v) { await show0(v); phoneMark(); }; }   // whatever changes the view, the bar follows

/* ---------- the film on a phone ----------
   All of a film across a phone's track makes slivers of its frames. So a film of more than twelve seconds starts with
   eight seconds across: "View" shows all of it, and - and + are as ever. A slide over the rows moves along the film,
   as the bar under them does. It carries no frame away, and board.css leaves the cuts alone: a phone has no Ctrl+Z
   that takes a wrong drop back. Nothing at all is dragged on a phone: a finger that slides moves the page. */
let pview = false, pan = null;           // the eight seconds were set here, not by you; a slide over the rows: where it began
function phoneView() {
  if (!PHONE.matches || !board || zoom || viewLen || scale() <= 12) return;
  viewLen = 8; view0 = (playing ? t : target) - 2; pview = true;
}
{ const ui0 = zoomUI; zoomUI = function () { ui0(); phoneView(); }; }   // out of a shot again, the film is back at eight seconds
{ const start0 = dragStart; dragStart = function (src) { return PHONE.matches ? false : start0(src); }; }   // a frame stays where it is, and so do the Film window's picture and the Result's
$("rows").addEventListener("pointerdown", e => { if (PHONE.matches && board && viewLen && e.button === 0) pan = { id: e.pointerId, x: e.clientX, v: vstart(), on: false }; });
addEventListener("pointermove", e => {
  if (!pan || e.pointerId !== pan.id) return;
  const dx = e.clientX - pan.x; if (!pan.on && Math.abs(dx) < 8) return;
  pan.on = true; view0 = pan.v - dx / $("ruler").clientWidth * vspan(); reframe();
});
for (const n of ["pointerup", "pointercancel"]) addEventListener(n, e => { if (pan && e.pointerId === pan.id) pan = null; });

/* ---------- the film as a strip ----------
   On Sketch the film's rows are out of sight. So the frames of the row that is drawn in stand in a strip at the top,
   all the same size: a tap picks the frame to draw on, as a click on it in the film does, and the strip brings it to
   its middle. A frame with no picture in this row yet shows its sketch, pale.
   One frame is always picked there: with none, the one the film stands at. So what is drawn goes into that frame, and
   never onto the wall, which a phone does not show. */
let pstripAt = "", pframing = false;     // the frame the strip last brought to its middle; a frame is being picked for the drawing board
const phoneShot = () => curShot() || seq()[shotAt(clamp(t, 0, total() - 1e-4))] || null;   // the frame to draw on: the picked one, else the one the film stands at
function phoneStrip() {
  const box = $("pstrip"); if (!PHONE.matches || !board || view !== "board" || drag) return;
  if (!box.clientWidth) { pstripAt = ""; return; }   // out of sight: it is filled, and finds its place, when it shows
  box.textContent = ""; let on = null; const at = curShot();
  seq().forEach((s, i) => {
    const id = s.cards[phase], has = id && files[id], d = !has && s.cards.drawing && files[s.cards.drawing], b = el("button", "pf" + (has ? "" : d ? " pale" : " empty"));
    if (has || d) b.style.backgroundImage = 'url("' + files[has ? id : s.cards.drawing].url + '")';
    b.setAttribute("aria-label", (zoom ? "Frame " : "") + s.name);
    if (at === s) { b.classList.add("sel"); b.setAttribute("aria-current", "true"); on = b; }
    b.onclick = () => phonePick(i); box.append(b);
  });
  const key = on ? (zoom || "") + "/" + at.id : "";
  if (on && key !== pstripAt) box.scrollTo({ left: on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2, behavior: pstripAt ? "smooth" : "auto" });
  pstripAt = key;
}
async function phonePick(i) {
  const s = seq()[i]; if (!s) return;
  if (peek) { peek = null; monKey = ""; renderMarks(); }   // as with a click on a frame: the Film window shows the most finished row again
  await select({ card: s.cards[phase] || null, shot: s.id }, true);
}
async function phoneFrame() {            // on Sketch with no frame picked (a film just opened, the tab just shown): the one the film stands at
  if (pframing || !PHONE.matches || !board || view !== "board" || ptab !== "sketch" || curShot()) return;
  const s = phoneShot(); if (!s) return;
  pframing = true;
  try { await select({ card: s.cards[phase] || null, shot: s.id }, false, true); } finally { pframing = false; }   // picked for you, not by a tap: Live does not colour it for that
}
{ const lay0 = layout; layout = function () { lay0(); phoneStrip(); phoneKeep(); phoneTop(); phoneFrame(); }; }   // whatever changes the film changes the strip, and the Result's button and the top bar name the frame
{ const th0 = thumbs; thumbs = function (id) { th0(id); phoneStrip(); }; }   // and a stroke that was saved shows on it

/* ---------- the Result on a phone ----------
   On a computer the Result's picture is dragged into the film or onto the wall. A phone has a button in the Result's
   head that puts it into the frame the strip marks, as a drop on that frame does: the frame's picture till then goes
   onto the wall, where a computer shows it. The frame stays picked, with the Result's picture in it. */
function phoneKeep() {                   // the button names the frame the picture goes into; board.css cuts a long name short
  const b = $("rkeep"), s = PHONE.matches && board ? curShot() : null;
  b.hidden = !result || !s; if (!s) return;
  const label = "Into " + (zoom && s.name ? "frame " : "") + (s.name || (zoom ? "this frame" : "this shot"));
  if (b.textContent !== label) { const t = el("span"); t.textContent = label; b.replaceChildren(t); }
}
{ const show0 = showResult; showResult = function () { show0(); phoneKeep(); if (PHONE.matches && result) $("rnote").textContent = "not kept"; }; }
$("rkeep").onclick = async () => {
  const b = $("rkeep"), r = result, s = curShot(); if (!r || !board || !s || b.disabled) return;
  b.disabled = true; await flushPad(); remember(); let id = null;
  try { id = await keepResult(r); } catch (e) { say("The board's server did not answer.", "err"); }
  b.disabled = false;
  if (!id) { bundo.pop(); return; }
  const i = seq().indexOf(s);
  if (i < 0) { const p = freeSpot(); toWall(id, p.x, p.y); return after("Kept on the wall"); }   // the frame went meanwhile: the picture is kept all the same
  pframing = true;                       // the same frame is picked again below, not the one the film stands at
  try { putInShot(id, i); after("Put into " + (zoom ? "frame " : "") + s.name); await select({ card: id, shot: s.id }, false, true); } finally { pframing = false; }
};

/* ---------- the top bar ----------
   On Sketch it names the frame you draw on and its time in the film, where the film's name stands on the other tabs.
   The buttons a phone has no room for stand behind ⋯: Take back (Ctrl+Z on a computer, which a phone has not got),
   Export, the colours and style, and Setup where the board has one. */
function phoneTop() {
  const top = $("top"), box = $("pshot"), s = PHONE.matches && board && view === "board" && ptab === "sketch" ? curShot() : null;
  if (!s) { delete top.dataset.shot; return; }
  const z = zoomed(), a = zoomAt() + (starts()[seq().indexOf(s)] || 0);
  const name = z ? z.name : s.name, more = (z ? "frame " + s.name + " · " : "") + a.toFixed(2) + " – " + (a + s.dur).toFixed(2) + " s";   // in the film's seconds, as the clock counts them
  if (box.dataset.key !== name + "\n" + more) {
    box.dataset.key = name + "\n" + more; const n = el("span", "pn"), m = el("span", "pt");
    n.textContent = name; m.textContent = more; box.replaceChildren(n, " ", m);
  }
  top.dataset.shot = "";
}
$("pmore").onclick = () => pop($("pmore"), p => {
  p.classList.add("pmenu"); p.setAttribute("role", "menu");
  const line = (text, go, off) => { const b = el("button", "txt"); b.setAttribute("role", "menuitem"); b.textContent = text; b.disabled = !!off; b.onclick = () => { closePop(); go(); }; p.append(b); };
  const step = lastEdit === "board" && bundo.length > 0;   // as Ctrl+Z: the board's last change, else the sketch's last stroke. The Script's steps are taken back on Film or Sketch, as on a computer
  line("Take back", () => lastEdit === "board" && bundo.length ? boardUndo() : padUndo(), view !== "board" || (!step && !undo.length));
  p.append(el("hr"));
  line("Export…", () => $("expb").click());
  line("Colours and style…", () => $("colb").click());
  if (!document.documentElement.classList.contains("web")) {   // the browser version has no Setup
    const a = el("a", "txt"); a.href = "/setup"; a.setAttribute("role", "menuitem"); a.textContent = "Setup"; p.append(a);
  }
});

/* ---------- menus and messages ----------
   A menu opens under its button. One that would end under the bar at the bottom opens upward instead: the brush's, at
   the foot of the Sketch tab. One with room neither under nor over its button ends just above the bar, and scrolls if
   the screen is too short for it: a shot's Add in the Script. One whose button stands behind ⋯ opens under ⋯, and ⋯
   closes it. And what the board says leaves out "Ctrl+Z takes it back": a phone has no such key. */
{ const pop0 = pop; pop = function (anchor, build) {
  pop0(anchor, build); if (!PHONE.matches || !popEl) return;
  const hid = !anchor.getClientRects().length, r = (hid ? $("pmore") : anchor.closest("#mid > div") || anchor).getBoundingClientRect();
  if (hid) {                               // its button is out of sight: Export, the colours and style
    popEl.dataset.for = "pmore"; popEl.style.top = (r.bottom + scrollY + 6) + "px";
    popEl.style.left = clamp(r.right + scrollX - popEl.offsetWidth, 8, scrollX + document.documentElement.clientWidth - popEl.offsetWidth - 8) + "px";
  }
  const h = popEl.offsetHeight, bar = $("pbar").getBoundingClientRect().top;
  if (r.bottom + 6 + h <= bar - 6) return;
  if (r.top - 6 - h >= 6) { popEl.style.top = (r.top + scrollY - h - 6) + "px"; return; }
  const room = bar - 12; if (h > room) { popEl.classList.add("pscroll"); popEl.style.maxHeight = room + "px"; }
  popEl.style.top = (scrollY + bar - 6 - Math.min(h, room)) + "px";
}; }
{ const say0 = say; say = function (text, kind) { say0(PHONE.matches && text ? String(text).replace(" · Ctrl+Z takes it back", "") : text, kind); }; }

/* ---------- the Script tab ----------
   The story, the cast and the looks one at a time: three tabs in the head of the one that shows. A shot is a line, its
   picture at the left; a tap on the picture opens the shot on Sketch. The shot, name or look you last wrote in keeps its
   Add or its × in sight: on a phone a field is left before a button is tapped, and the button would go with it. Before
   you write in any, the shot picked on the board shows its Add. */
let pstab = "story";
function phoneScript(s) {
  if (s) pstab = s;
  const h = (pstab === "story" ? $("story") : $(pstab === "cast" ? "castlist" : "looklist").closest(".sbox")).querySelector(".shead2"), tabs = $("pstabs");
  $("vscript").dataset.stab = pstab; if (tabs.parentNode !== h) h.prepend(tabs);
  for (const b of tabs.children) { const on = b.dataset.s === pstab; b.classList.toggle("on", on); if (on) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); }
  if (board) for (const ta of $("vscript").querySelectorAll("textarea.edit")) if (ta.offsetParent) scFit(ta);   // a field is as tall as its text, measured while it shows: out of sight it measured nothing
}
for (const b of $("pstabs").children) b.onclick = () => { phoneScript(b.dataset.s); scrollTo(0, 0); };
$("vscript").addEventListener("focusin", e => {
  const r = PHONE.matches && e.target.closest(".sshot, .crow, .lrow"); if (!r) return;
  for (const o of $("vscript").querySelectorAll(".pon")) if (o !== r) o.classList.remove("pon");
  r.classList.add("pon");
});
{ const list0 = scList; scList = function (focus) {
  list0(focus); if (!PHONE.matches || $("slist").querySelector(".pon")) return;
  const a = cur.shot && $("slist").querySelector('article[data-id="' + cur.shot + '"]'); if (a) a.classList.add("pon");
}; }
{ const open0 = scOpen; scOpen = async function (s) {   // on a phone a shot opens on Sketch, at the top of the page
  if (PHONE.matches) { ptab = "sketch"; phoneMark(); }
  await open0(s); if (PHONE.matches) scrollTo(0, 0);
}; }
phoneScript();

PHONE.addEventListener("change", () => {  // the window became narrow, or wide again
  document.documentElement.classList.toggle("phone", PHONE.matches); if (board) { guessShow(); seeSoon(); }   // Describe is for the wide board
  if (PHONE.matches) phoneView(); else if (pview) { pview = false; if (viewLen === 8) viewLen = 0; }   // the eight seconds come and go with the phone's layout
  showResult(); pstripAt = ""; phoneTop();   // the Result's line says how its picture is kept: by a button here, by dragging on a computer. The strip finds its place anew, and the top bar names the film or the frame
  if (PHONE.matches && (view === "music" || view === "files" || view === "compare")) showView("board"); else phoneFit();   // the Music view, the Files view and two versions side by side are not on a phone
});
phoneMark();
