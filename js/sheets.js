// Selecting, pressing and dragging sheets; the wall; duplicating, splitting, copy and paste.

/* ---------- selecting: the drawing board shows whatever was clicked ---------- */
async function select(sel, jump, quiet) {   // quiet: Live does not colour an empty frame by itself
  await flushPad(); cur = sel;
  if (jump && sel.shot) { const i = seq().findIndex(s => s.id === sel.shot); if (i >= 0) seek(starts()[i], true); }
  loadPad(!quiet); layout(); wallDraw();
}

/* ---------- pressing, clicking and dragging cards ----------
   A press on a frame, a sketch, the result or the Film window's picture may become a drag once the pointer has moved a little. While dragging, a
   small copy follows the pointer and the place it would land in is marked: a frame (it is replaced, and the old one
   falls onto the wall), a cut between two frames (a new shot), the wall, or the bin. */
function press(e, src) {
  if (e.button !== 0 || !board) return;
  const a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) a.blur();
  closePop(); pend = { src, x: e.clientX, y: e.clientY, moved: false }; e.preventDefault();
}
addEventListener("pointermove", e => {
  if (!pend) return;
  if (!pend.moved) { if (Math.hypot(e.clientX - pend.x, e.clientY - pend.y) < 5) return; if (!dragStart(pend.src)) { pend = null; return; } pend.moved = true; }
  dragMove(e);
});
addEventListener("pointerup", e => { if (!pend) return; const p = pend; pend = null; if (p.moved) dragEnd(e); else clicked(p.src); });
addEventListener("pointercancel", () => { if (pend && pend.moved) dragOver(); pend = null; });
function dragStart(src) {
  if (src.kind === "cell" && (src.row !== tall || zoom && isRender(rowOf(src.row)))) return false;   // shots are moved by the frames of the open row; inside a shot a render's one frame is no frame of its own
  if (src.kind === "row" && src.key === "drawing") return false;   // the drawing row stays
  let url = "";
  if (src.kind === "wall" || src.kind === "binned") url = files[src.id] ? files[src.id].url : "";
  else if (src.kind === "cell") { const f = seq()[src.i], x = isRender(rowOf(src.row)) ? renderOf(f, src.row) : null, id = f.cards[src.row]; url = x ? thumbOf(x) : id && files[id] ? files[id].url : ""; }
  else if (src.kind === "result") { src.r = result; url = result ? result.image : ""; }   // the picture shown when the drag began, even if a newer one comes meanwhile
  else if (src.kind === "film") { url = src.image = filmGrab(); if (!url) return false; src.text = filmText(); }   // the picture as it shows at this moment
  const g = $("ghost"), r = src.kind === "row" ? board.rows.find(x => x.key === src.key) : null;   // a row's name is dragged as its word
  g.classList.toggle("word", !!r); g.textContent = r ? rowName(r) : ""; g.style.backgroundImage = url ? 'url("' + url + '")' : "none"; g.hidden = false;
  drag = { src }; document.body.classList.add("dragging");
  return true;
}
function nearestCut(tm) { const st = starts(); let best = 0, d = 1e9; for (let k = 0; k <= st.length; k++) { const b = k < st.length ? st[k] : total(), v = Math.abs(b - tm); if (v < d) { d = v; best = k; } } return best; }
function hit(e) {                        // where a drop at the pointer would land
  const x = e.clientX, y = e.clientY, b = $("bin").getBoundingClientRect();
  if (x >= b.left - 12 && x <= b.right + 12 && y >= b.top - 12 && y <= b.bottom + 12) return { kind: "bin" };
  if (drag.src.kind === "row") return null;   // a row's name can only go into the bin
  const row = document.querySelector('#rows .row[data-row="' + phase + '"]'), r = row.getBoundingClientRect(), tl = $("tl").getBoundingClientRect();
  const tm = clamp(vstart() + (x - r.left) / r.width * vspan(), 0, total());
  if (drag.src.kind === "cell") {         // a shot that is moved always goes between two shots, wherever over the movie it is dropped
    if (y >= tl.top - 6 && y <= tl.bottom + 6) return { kind: "insert", at: nearestCut(tm) };
  } else if (rowOn(rowOf(phase)) && y >= r.top - 6 && y <= r.bottom + 6 && x >= r.left - 12 && x <= r.right + 12) {   // a closed row takes no sheet
    const i = shotAt(Math.min(tm, total() - 1e-4)), a = starts()[i], dur = seq()[i].dur, end = a + dur, edge = Math.min(16 / r.width * vspan(), dur * 0.25);
    if (tm - a < edge) return { kind: "insert", at: i };
    if (end - tm < edge) return { kind: "insert", at: i + 1 };
    return { kind: "replace", i };
  }
  const p = $("panel").getBoundingClientRect();
  if (y > p.bottom) { const w = $("cards").getBoundingClientRect(); return { kind: "wall", x: x - w.left - CARD / 2, y: y - w.top - 56 }; }
  const dw = $("wdraw").getBoundingClientRect();
  if ((drag.src.kind === "wall" || drag.src.kind === "binned") && x >= dw.left && x <= dw.right && y >= dw.top && y <= dw.bottom) return { kind: "draw" };
  return null;
}
function clearMarks() { $("bin").classList.remove("hot"); for (const c of document.querySelectorAll(".cell.over")) c.classList.remove("over"); const ins = $("ins"); if (ins) ins.hidden = true; }
let dragAt = null, edgeRaf = 0;
function edgeScroll() {                  // near the top or bottom edge the page moves along, so one drag reaches the whole wall and the bin
  edgeRaf = 0; if (!drag || !dragAt) return;
  const d = dragAt.clientY > innerHeight - 44 ? 1 : dragAt.clientY < 44 ? -1 : 0, y0 = scrollY;
  if (d) { scrollBy(0, d * 16); if (scrollY !== y0) dragMove(dragAt); }
}
function dragMove(e) {
  dragAt = { clientX: e.clientX, clientY: e.clientY }; if (!edgeRaf) edgeRaf = requestAnimationFrame(edgeScroll);
  const g = $("ghost"); g.style.left = e.clientX + "px"; g.style.top = e.clientY + "px";
  const h = hit(e); clearMarks(); if (!h) return;
  if (h.kind === "bin") $("bin").classList.add("hot");
  else if (h.kind === "replace") { const c = document.querySelector('#rows .row[data-row="' + phase + '"] .cell[data-i="' + h.i + '"]'); if (c) c.classList.add("over"); }
  else if (h.kind === "insert") { const ins = $("ins"); if (ins) { ins.hidden = false; ins.style.left = (onTrack(h.at < seq().length ? starts()[h.at] : total()) * 100) + "%"; } }
}
function dragOver() { drag = null; dragAt = null; $("ghost").hidden = true; document.body.classList.remove("dragging"); clearMarks(); if (redraw) { redraw = false; layout(); wallDraw(); } }
async function dragEnd(e) {
  const src = drag.src, h = hit(e); dragOver();
  if (!h) return;
  let msg = "";
  if (src.kind === "row") {
    const r = board.rows.find(x => x.key === src.key); if (!r) return;
    await flushPad(); remember(); removeRow(src.key); return after("Row " + rowName(r) + " removed; " + (isRender(r) ? "its files stay in the shots' folders" : "its pictures stay on disk"));
  }
  if (src.kind === "cell") {
    const s = seq()[src.i], id = src.row === phase ? s.cards[phase] : null, nm = (zoom ? "Frame " : "") + s.name;   // a render's frame has no sheet to take out
    if (h.kind === "bin") { if (!zoom && board.shots.length < 2) return say("The film needs at least one shot.", "err"); remember(); removeShot(src.i); msg = nm + " removed; its pictures are in the bin"; }
    else if (h.kind === "insert") { if (h.at === src.i || h.at === src.i + 1) return; remember(); moveShot(src.i, h.at); msg = nm + " moved"; }
    else if (h.kind === "wall") { if (!id) return; remember(); toWall(id, h.x, h.y); msg = "Taken out of " + nm.toLowerCase().replace(/^frame/, "frame"); }
    else return;
  } else {
    let id = src.id;
    if (src.kind === "result") {
      if (h.kind === "bin") { dropVariant(src.r); return say("Result thrown away."); }
      remember(); id = await keepResult(src.r); if (!id) { bundo.pop(); return; }
    } else if (src.kind === "film") {
      if (h.kind === "bin") return;         // nothing was taken out of the film: there is nothing to throw away
      remember(); id = await keepFilm(src); if (!id) { bundo.pop(); return; }
    } else if (src.kind === "binned" && h.kind === "bin") return;   // dropped back where it was
    else if (src.kind === "wall" && h.kind === "draw") return select({ card: id, shot: null });
    else remember();
    if (h.kind === "bin") { binCard(id); msg = "Into the bin: it stays there until you clean up"; }
    else if (h.kind === "replace") { putInShot(id, h.i); msg = "Put into " + (zoom ? "frame " : "") + seq()[h.i].name; }
    else if (h.kind === "insert") { insertShot(id, h.at); msg = zoom ? "A new frame in this shot" : "A new shot"; }
    else { const p = h.kind === "wall" ? h : freeSpot(); toWall(id, p.x, p.y); msg = src.kind === "result" ? "Kept on the wall" : src.kind === "binned" ? "Back on the wall" : src.kind === "film" ? "A new sheet from the Film window" : ""; }
    if (src.kind === "binned" && h.kind === "draw") { after(msg); return select({ card: id, shot: null }); }   // out of the bin and straight onto the drawing board
  }
  after(msg);
}
let lastCell = null;
async function clicked(src) {
  if (src.kind === "film") return;        // a plain click in the Film window changes nothing: a render that was clicked stays in it
  if (src.kind === "cell") {              // a double click on a frame, in any row, opens the shot: the frames of its action
    const now = performance.now(), twice = lastCell && lastCell.i === src.i && lastCell.row === src.row && now - lastCell.t < 420; lastCell = { i: src.i, row: src.row, t: now };
    if (twice && !zoom) { if (peek) { peek = null; monKey = ""; renderMarks(); } return openShot(src.i); }
    if (isRender(rowOf(src.row))) return renderClick(src);
  }
  if (peek) { peek = null; monKey = ""; renderMarks(); }   // the Film window shows the most finished row again
  if (src.kind === "wall") { board.wall = board.wall.filter(k => k !== src.id); board.wall.push(src.id); saveBoard(); select({ card: src.id, shot: null }); }
  else if (src.kind === "cell") {
    const s = seq()[src.i];                // a frame only picks its shot: the row that is open stays open. Live colours an empty frame only when that frame itself was clicked
    select({ card: s.cards[phase] || null, shot: s.id }, true, src.row !== phase);
  }
  else if (src.kind === "binned") { remember(); const p = freeSpot(); toWall(src.id, p.x, p.y); after("Back on the wall"); select({ card: src.id, shot: null }); }
  else if (src.kind === "row") {           // a click on a row's name opens the row; on the open row's name it closes it (see "rows open and close")
    const r = rowOf(src.key); if (!r) return;
    await flushPad();
    if (!rowOn(r)) { remember(); r.on = true; await openTall(r.key); after(rowName(r) + " is open again and plays in the film"); }
    else if (tall !== r.key) { await openTall(r.key); layout(); wallDraw(); }
    else { remember(); r.on = false; await closeTall(); after(rowName(r) + " is closed: it is left out of the film"); }
  }
}

/* ---------- the wall ---------- */
function hash(s) { let h = 7; for (let k = 0; k < s.length; k++) h = (h * 31 + s.charCodeAt(k)) % 100003; return h; }
function wallDraw() {
  if (!board) return;
  if (drag) { redraw = true; return; }
  const box = $("cards"); box.textContent = ""; const W = box.clientWidth || 1200; let maxY = 240;
  const nb = el("button", "note blank"); nb.style.left = "0px"; nb.style.top = "14px"; nb.title = "A new blank sheet"; nb.setAttribute("aria-label", "New blank sheet"); nb.innerHTML = PLUS;
  nb.onclick = () => { const p = freeSpot(); newSheet(p.x, p.y); }; box.append(nb);
  const inBin = board.bin.filter(id => board.cards[id] && board.cards[id].row === phase).length, bn = el("button"); bn.id = "bin";   // the bin lies under the "+"
  bn.innerHTML = BALL + (inBin ? '<span class="cnt">' + inBin + "</span>" : ""); bn.setAttribute("aria-label", "Bin, " + inBin + " inside");
  bn.title = "The bin: drop a sheet, a shot or a row's name here. Click to look inside, take things back out, or clean up."; bn.onclick = () => binPop(bn); box.append(bn);
  for (const id of board.wall) {
    const c = board.cards[id]; if (!c || c.row !== phase) continue;
    const n = el("button", "note" + (cur.card === id ? " sel" : "")), x = clamp(c.x || 0, 0, Math.max(0, W - CARD)), y = Math.max(0, c.y || 0);
    n.style.left = x + "px"; n.style.top = y + "px"; n.style.transform = "rotate(" + ((hash(id) % 41) / 10 - 2).toFixed(1) + "deg)";
    const im = el("img"); im.alt = ""; im.draggable = false; if (files[id]) im.src = files[id].url; n.append(im);
    const nm = el("span", "nm"); nm.textContent = c.name || (c.text || "").slice(0, 44) || "sketch"; n.append(nm); n.setAttribute("aria-label", nm.textContent);
    n.addEventListener("pointerdown", e => press(e, { kind: "wall", id }));
    n.addEventListener("click", e => { if (e.detail === 0) clicked({ kind: "wall", id }); });   // Enter or Space on a focused sketch
    box.append(n); maxY = Math.max(maxY, y + 150);
  }
  box.style.height = maxY + 30 + "px";
}
async function newSheet(x, y) {          // a white sheet on the wall, ready to draw on
  await flushPad(); remember();
  const id = newId("c"); board.cards[id] = { row: phase, text: "", x: Math.round(Math.max(0, x)), y: Math.round(Math.max(0, y)) }; board.wall.push(id);
  cur = { card: id, shot: null }; loadPad(); padFor = id; padDirty = true; await flushPad();
  layout(); wallDraw(); saveBoard(true); say("A new sheet. Draw on it.");
}
$("wall").addEventListener("dblclick", e => { if (!board || e.target.closest(".note, #bin")) return; const r = $("cards").getBoundingClientRect(); newSheet(e.clientX - r.left - CARD / 2, e.clientY - r.top - 56); });
$("wall").addEventListener("dragover", e => e.preventDefault());
$("wall").addEventListener("drop", async e => {   // pictures dropped in from the computer become sketches
  e.preventDefault(); if (!board) return;
  const r = $("cards").getBoundingClientRect(); let k = 0;
  for (const f of e.dataTransfer.files) {
    if (!/^image\//.test(f.type)) continue;
    const im = new Image(); im.src = URL.createObjectURL(f); try { await im.decode(); } catch (er) { continue; }
    const c = el("canvas"); c.width = 1024; c.height = 576; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 1024, 576);
    const s = Math.min(1024 / im.naturalWidth, 576 / im.naturalHeight), w = im.naturalWidth * s, h = im.naturalHeight * s; x.drawImage(im, (1024 - w) / 2, (576 - h) / 2, w, h); URL.revokeObjectURL(im.src);
    const id = newId("c") + k, j = await post("/api/v2/card", { id, image: c.toDataURL("image/png") }); if (j.error) { say(j.error, "err"); continue; }
    if (!k) remember();
    files[id] = j.file; board.cards[id] = { row: phase, text: "", name: f.name.replace(/\.[^.]+$/, "").slice(0, 60), x: Math.round(Math.max(0, e.clientX - r.left - CARD / 2 + k * 26)), y: Math.round(Math.max(0, e.clientY - r.top - 56 + k * 26)) };
    board.wall.push(id); k++;
  }
  if (k) after(k + (k === 1 ? " picture" : " pictures") + " on the wall");
});

/* ---------- duplicate: a shot, or a frame inside a shot, once more right after itself ----------
   The copy gets pictures of its own (copies of the files), so drawing on one leaves the other as it is. */
const DUP = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"></rect><path d="M5 15V6a2 2 0 0 1 2-2h9"></path></svg>';
let cardSeq = 0;                         // keeps the ids of copied pictures apart, also when several are made in one millisecond
async function copyCards(f) {            // a frame's pictures, each copied under a new id; a colour frame stays tied to its own (copied) sketch
  const out = {}, own = srcOf(f);
  for (const k of Object.keys(f.cards).sort((a, b) => (b === "drawing") - (a === "drawing"))) {
    const id = f.cards[k], c = board.cards[id]; if (!c || !files[id]) continue;
    const nid = newId("c") + (cardSeq++).toString(36), j = await post("/api/v2/card", { id: nid, image: await dataOf(id) }); if (j.error) throw new Error(j.error);
    files[nid] = j.file; const d = { row: c.row, text: c.text || "" }; if (c.ontop) d.ontop = true; if (c.src) d.src = c.src === own && out.drawing ? srcOf({ cards: out }) : c.src;
    board.cards[nid] = d; out[k] = nid;
  }
  return out;
}
async function dupShot(i) {
  await flushPad(); const s = seq()[i], b0 = board; if (!s || batch) return;
  if (!zoom && board.shots.length >= 200) return say("A film holds 200 shots at most.", "err");
  if ((zoom ? seq().length : (s.beats || []).length) >= 24) return say("A shot holds 24 frames at most.", "err");
  say("Duplicating " + (zoom ? "frame " : "") + s.name + "…", "busy"); remember();
  const twin = copyCards;
  const copy = JSON.parse(JSON.stringify(s)); copy.id = newId(zoom ? "b" : "s");
  try {
    if (s.beats) { for (let k = 0; k < s.beats.length; k++) { copy.beats[k].id = newId("b") + k; copy.beats[k].cards = await twin(s.beats[k]); } copy.cards = copy.beats[0].cards; }
    else copy.cards = await twin(s);
  } catch (e) { if (board === b0) bundo.pop(); return say(e.message || "The board's server did not answer.", "err"); }
  if (board !== b0) return say("");       // taken back while the pictures were copied
  if (!zoom) copy.name = (s.name + " copy").slice(0, 60); delete copy.blend;   // a plain cut between the two
  seq().splice(i + 1, 0, copy); cur = { card: null, shot: copy.id }; held = { id: copy.id, off: 0 };
  after((zoom ? "Frame " : "") + s.name + " duplicated" + (zoom ? ": the shot keeps its length, so its frames got shorter" : ""));
}

/* ---------- split on the beat: S, or + on a beat inside a shot ----------
   The frame under that time is cut in two on the beat nearest to it (with Snap off, right there). The second part is a
   new frame, a copy of the first: its pictures are copied, every row of them, to draw what changes from this beat on. In
   the film a plain shot gets its first two frames this way, and keeps its length and place. Inside a shot a double click
   on a cut joins two frames again: the first keeps its pictures, the other's wait in the bin. */
let splitQ = Promise.resolve();
function splitHere(time) {               // one split at a time: quick taps while it plays wait their turn, each on the beat it was made on
  const z = zoom, abs = zoomAt() + time;
  return splitQ = splitQ.then(() => zoom === z ? splitOne(abs - zoomAt()) : null).catch(e => say(e.message || String(e), "err"));
}
async function splitOne(time) {
  if (!board) return; if (batch) return say("Something is being drawn right now. Stop it first.");
  await flushPad();
  const z = zoomed(), o = zoomAt(), at = beatT(time), st = starts(), i = shotAt(clamp(at, 0, total() - 1e-4)), s = seq()[i];
  if (z && (at < -1e-6 || at > total() + 1e-6)) return say((at < 0 ? "That is the shot before" : "That is the shot after") + ": S splits the frames of " + z.name + ".");   // the loop's bar around the shot
  const list = z ? z.beats : s.beats || null;   // the frames the cut goes between: inside a shot those in view; in the film the shot's own (none yet: it gets two)
  let j = z ? i : 0, a = st[i];                 // the frame that is cut, and where it starts
  if (!z && list) { let x = st[i]; list.forEach((f, k) => { if (at >= x - 1e-6) { j = k; a = x; } x += f.dur; }); }
  const f = list ? list[j] : s, cut = at - a, rest = f.dur - cut, when = barBeat(o + at);
  if (cut < 1e-3 || rest < 1e-3) return say("There is a cut on " + when + " already.");
  if (cut < MIN || rest < MIN) return say("Too close to a cut: a frame is " + fmt(MIN) + " s at least.");
  if (list && list.length >= 24) return say("A shot holds 24 frames at most.", "err");
  const b0 = board; say("Splitting " + (z ? "frame " + f.name : s.name) + " on " + when + "…", "busy"); remember();
  let cards; try { cards = await copyCards(f); } catch (e) { if (board === b0) bundo.pop(); return say(e.message || "The board's server did not answer.", "err"); }
  if (board !== b0) return say("");            // taken back while the pictures were copied
  const nf = { id: newId("b"), name: "", dur: rest, text: "", cards };
  if (list) { f.dur = cut; list.splice(j + 1, 0, nf); }
  else { s.beats = [{ id: newId("b") + "a", name: "a", dur: cut, text: "", cards: s.cards }, nf]; s.cards = s.beats[0].cards; }
  if (z) cur = { card: null, shot: nf.id };
  held = playing ? null : z ? { id: nf.id, off: 0 } : { id: s.id, off: at - st[i] };
  const nm = letter(j + 1);
  after(z ? "Frame " + nm + " starts on " + when + ": a copy of frame " + letter(j) + " to draw on"
    : s.name + (list ? ": frame " + nm + " starts on " + when : " has two frames now, b starts on " + when + ". Double-click the shot to open it"));
}
async function joinFrames(i) {           // inside a shot: the two frames on either side of cut i are one again
  const z = zoomed(); if (!z || !z.beats || batch) return;
  await flushPad(); if (zoomed() !== z) return;
  const fs = z.beats, a = fs[i], b = fs[i + 1]; if (!a || !b) return;
  remember(); let gone = 0;
  for (const id of Object.values(b.cards)) { binCard(id); gone++; }
  a.dur += b.dur; fs.splice(i + 1, 1);
  if (cur.shot === b.id) cur = { card: null, shot: a.id };
  const bin = gone ? "; frame " + b.name + "'s pictures are in the bin" : "";
  after(fs.length < 2 ? z.name + " is one shot again" + bin : "Frames " + a.name + " and " + b.name + " are one" + bin);
}

/* ---------- copy and paste a sketch ---------- */
let clip = null;
function copyCard() { if (!cur.card || !files[cur.card]) return say("Click a sheet or a frame first."); clip = cur.card; say("Copied. Ctrl+V puts a copy on the wall."); }
async function pasteCard() {
  if (!clip || !board.cards[clip] || !files[clip]) return;
  await flushPad();
  const blob = await (await fetch(files[clip].url)).blob(), data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
  const id = newId("c"), j = await post("/api/v2/card", { id, image: data }); if (j.error) return say(j.error, "err");
  const src = board.cards[clip], w = whereIs(clip), p = src.x != null ? { x: src.x + 30, y: src.y + 30 } : freeSpot();
  remember(); files[id] = j.file;
  board.cards[id] = { row: src.row, text: src.text || (w ? w.f.text || w.p.text : "") || "", x: p.x, y: p.y }; if (src.ontop) board.cards[id].ontop = true; if (src.src) board.cards[id].src = src.src;
  board.wall.push(id); after("A copy is on the wall");
}
