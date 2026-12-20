// Small menus, and the three views: board, script, music.

/* ---------- small menus ---------- */
let popEl = null;
function popOut(e) { if (popEl && !popEl.contains(e.target) && !(e.target.closest && e.target.closest("#" + popEl.dataset.for))) closePop(); }   // a press on its own button is left to that button, which then closes it
function closePop() { if (popEl) { popEl.remove(); popEl = null; removeEventListener("pointerdown", popOut, true); } }
function pop(anchor, build) {
  const was = popEl && popEl.dataset.for === anchor.id; closePop(); if (was) return;
  const p = el("div", "pop"); p.dataset.for = anchor.id; build(p); document.body.append(p);
  const r = (anchor.closest("#mid > div") || anchor).getBoundingClientRect();   // under the button; for Live and the model, under their caption too
  p.style.left = clamp(r.left + scrollX, 8, scrollX + document.documentElement.clientWidth - p.offsetWidth - 8) + "px"; p.style.top = (r.bottom + scrollY + 6) + "px";   // the page's width without its scrollbar: a menu at the right edge is not squeezed
  popEl = p; setTimeout(() => addEventListener("pointerdown", popOut, true), 0);
}

/* ---------- the three views: the board, the script, the music ---------- */
let view = "board";
async function showView(v) {
  if (v === view || !board) return;
  await flushPad(); if (playing) pause(); pv.pause(); closePop(); if (zoom) await zoomOut();   // script and music are about the whole film
  if (view === "script") openRows.clear();
  if (view === "compare") cmpLeave();        // two versions side by side (js/filmversions.js): it takes the board's place, under the Board tab
  view = v; for (const b of $("tabs").children) b.classList.toggle("on", b.dataset.v === (v === "compare" ? "board" : v));
  $("panel").hidden = $("wall").hidden = v !== "board"; $("vscript").hidden = v !== "script"; $("vmusic").hidden = v !== "music"; $("vfiles").hidden = v !== "files"; $("vcmp").hidden = v !== "compare";
  if (v === "board") { layout(); wallDraw(); loadPad(); }
  else if (v === "script") scRender();
  else if (v === "files") filesRefresh();    // where the film's files are (js/files.js)
  else if (v === "compare") cmpDraw();
  else musicRefresh();
  scrollTo(0, 0);
}
for (const b of $("tabs").children) b.onclick = () => showView(b.dataset.v);   // from the comparison, Board leads back to the board
