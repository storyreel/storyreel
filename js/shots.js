// Shots and their frames: where a sheet is, the frames inside a shot, the rows and undo.

/* ---------- cards: where one is, and moving it ---------- */
function whereIs(id) {                   // the frame a card sits in: f is that shot or beat, p its shot, i its place among the frames in view (-1: not in view)
  for (const p of board.shots) for (const f of p.beats || [p]) for (const k in f.cards) if (f.cards[k] === id)
    return { f, p, row: k, i: zoom ? seq().indexOf(f) : board.shots.indexOf(p.beats && f !== p.beats[0] ? null : p) };
  return null;
}
function norm() {                        // after loading and after taking back: a shot with beats shows its first beat's pictures as its own
  board.fps = [24, 25, 30].includes(board.fps) ? board.fps : 25;   // one frame rate for the whole storyboard
  board.bin = board.bin || []; board.lanes = board.lanes || []; board.cast = board.cast || {}; board.looks = board.looks || {}; board.parts = board.parts || []; board.music_base = board.music_base || "";
  for (const s of board.shots) { if (s.beats && s.beats.length > 1) s.cards = s.beats[0].cards; else delete s.beats; }
  let nth = 0; for (const r of board.rows) if (r.type === "colour") { nth++; if (r.look && r.name === r.look) r.name = nth > 1 ? "Colour " + nth : "Colour"; }   // a row once named after its look gets a short name; the look stays
  if (zoom && !(zoomed() && zoomed().beats)) zoom = null;
}
const isRender = r => !!r && r.type === "render";   // a row that holds no cards: it shows what lies in the shots' folders
const rowOf = key => board.rows.find(r => r.key === key);
const renderOf = (p, key) => { const x = (renders[p.id] || {})[key]; return x && x.url ? x : null; };   // what a render row shows for a shot, once a picture or a clip lies in its folder
const shownAs = (r, x) => ({ row: r, url: x.url, kind: x.kind, x });
/* A sequence: a shot that another program rendered picture by picture (name_0000.jpg, name_0001.jpg ...). The board plays
   it like a clip. The numbers are frame numbers at the film's frame rate: where a number is missing, the picture before
   it stays, so a sequence rendered on every second frame runs at the right speed. */
const SEQI = {};                         // sequence url -> its numbers in order, laid out once
function seqOf(x) {
  let q = SEQI[x.url]; if (q) return q;
  const nums = []; for (const [a, b, st] of x.seq.runs) for (let n = a; n <= b; n += Math.max(1, st)) nums.push(n);
  return SEQI[x.url] = { nums, first: nums[0], frames: nums[nums.length - 1] - nums[0] + Math.max(1, x.seq.runs[x.seq.runs.length - 1][2]) };   // frames: how many frames of the film it fills
}
const seqName = (x, k) => x.seq.head + String(seqOf(x).nums[k]).padStart(x.seq.pad, "0") + x.seq.ext;   // the file name of its k-th picture
const seqUrl = (x, k) => x.seq.at + encodeURIComponent(seqName(x, k)) + "?v=" + x.seq.v;
function seqAt(x, sec) {                 // -> which of its pictures shows sec seconds after its shot started: the last one at or before that frame
  const q = seqOf(x), n = q.first + Math.floor(Math.max(0, sec) * board.fps + 1e-6); let lo = 0, hi = q.nums.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (q.nums[m] <= n) lo = m; else hi = m - 1; }
  return lo;
}
const playLen = x => x.kind === "seq" ? seqOf(x).frames / board.fps : x.kind === "video" ? VDUR[x.url] || 0 : 0;   // how long a clip or a sequence plays, in seconds; 0 for a picture, and for a clip whose length is not known yet
const thumbOf = x => x.kind === "video" ? stillOf(x.url) : x.kind === "seq" ? seqUrl(x, seqOf(x).nums.length >> 1) : x.url;   // one picture of it for a small frame: from the middle of a clip or a sequence
function bestOf(s, p) {                  // what the film shows for a frame: the most finished row that is switched on -> { row, url, kind: "image", "video" or "seq" }. p: its shot, if s is a frame inside one: a render belongs to the whole shot
  for (let k = board.rows.length - 1; k >= 0; k--) {
    const r = board.rows[k]; if (r.on === false) continue;
    if (r.type === "render") { const x = renderOf(p || s, r.key); if (x) return shownAs(r, x); continue; }
    const id = s.cards[r.key]; if (id && files[id]) return { id, row: r, url: files[id].url, kind: "image" };
  }
  return null;
}
function colourOf(s) { for (let k = board.rows.length - 1; k > 0; k--) { const id = s.cards[board.rows[k].key]; if (id && files[id]) return id; } return null; }
const curShot = () => cur.shot ? seq().find(s => s.id === cur.shot) : null;   // the selected frame: a shot, or inside a shot a beat
const meta = () => zoomed() || curShot();   // whose mood, colours, notes and lanes count: the shot's, also for its beats
const curCard = () => cur.card ? board.cards[cur.card] : null;
function freeSpot() { const n = board.wall.length; return { x: 240 + (n % 6) * 34, y: 14 + (n % 6) * 26 }; }
function toWall(id, x, y) {              // a card leaves the movie, or moves on the wall; it takes its frame's text along
  const w = whereIs(id), c = board.cards[id];
  if (w) { const tx = w.f.text || w.p.text; if (!c.text && tx) c.text = tx; c.row = w.row; delete w.f.cards[w.row]; }
  board.bin = board.bin.filter(k => k !== id); board.wall = board.wall.filter(k => k !== id); board.wall.push(id); c.x = Math.round(Math.max(0, x)); c.y = Math.round(Math.max(0, y));
}
function putInShot(id, i) {              // into a frame; the card that was there falls back onto the wall
  const s = seq()[i], old = s.cards[phase], c = board.cards[id], from = c.x != null ? { x: c.x, y: c.y } : freeSpot();
  board.bin = board.bin.filter(k => k !== id); board.wall = board.wall.filter(k => k !== id); delete c.x; delete c.y; c.row = phase; s.cards[phase] = id;
  if (!s.text && c.text) s.text = c.text;
  if (old && old !== id && board.cards[old]) { if (!board.cards[old].text && s.text) board.cards[old].text = s.text; toWall(old, from.x, from.y); }
}
function insertShot(id, at) {            // between two frames: the card becomes a new shot, one bar long; inside a shot, a new beat
  const c = board.cards[id]; board.bin = board.bin.filter(k => k !== id); board.wall = board.wall.filter(k => k !== id); delete c.x; delete c.y; c.row = phase;
  seq().splice(at, 0, zoom ? { id: newId("b"), name: "", dur: total() / seq().length, text: c.text || "", cards: { [phase]: id } }
    : { id: newId("s"), name: "New shot", dur: barLen(), text: c.text || "", cards: { [phase]: id } });
}
function moveShot(i, at) { const [s] = seq().splice(i, 1); seq().splice(at > i ? at - 1 : at, 0, s); }
function binCard(id) {                   // thrown away: off the wall or out of its frame and into the bin, where it stays until the bin is cleaned up
  const w = whereIs(id), c = board.cards[id]; if (!c) return;
  if (w) { const tx = w.f.text || w.p.text; if (!c.text && tx) c.text = tx; c.row = w.row; delete w.f.cards[w.row]; }
  board.wall = board.wall.filter(k => k !== id); delete c.x; delete c.y; if (!board.bin.includes(id)) board.bin.push(id);
}
function removeShot(i) {                 // the frame goes; its pictures (a shot's beats included) wait in the bin
  const s = seq()[i]; for (const f of s.beats || [s]) for (const id of Object.values(f.cards)) binCard(id);
  seq().splice(i, 1);
}
function fixCur() {                      // after cards moved: the selection follows its card
  if (cur.card && (!board.cards[cur.card] || board.bin.includes(cur.card))) cur = { card: null, shot: null };
  if (cur.card) { const w = whereIs(cur.card); if (w && w.i < 0) cur = { card: null, shot: null }; else cur.shot = w ? seq()[w.i].id : null; }
  else if (cur.shot) { const s = curShot(); if (!s) cur.shot = null; else if (s.cards[phase]) cur.card = s.cards[phase]; }
}
function tidy() {                        // beats after a change: one beat alone is no beat; they are lettered in order; together they are as long as their shot
  for (const s of board.shots) {
    if (!s.beats) continue;
    if (s.beats.length < 2) {              // the last one left: the shot is a plain shot again, and the movie shows the film
      const b = s.beats[0];
      if (zoom === s.id) { const o = zoomAt(); if (b && cur.shot === b.id) cur.shot = s.id; zoom = null; t = target = o + Math.min(t, s.dur); zoomUI(); }
      s.cards = b ? b.cards : {}; if (b && b.text && !s.text) s.text = b.text; delete s.beats; continue;
    }
    const sum = s.beats.reduce((a, b) => a + b.dur, 0), k = sum > 0 ? s.dur / sum : 1;
    s.beats.forEach((b, n) => { b.name = letter(n); b.dur = Math.max(0.05, +(b.dur * k).toFixed(4)); }); s.cards = s.beats[0].cards;
  }
}
function after(msg) {                    // every change to the board ends here
  const before = cur.card; tidy(); fixCur(); monKey = ""; peek = null;
  const k = held ? seq().findIndex(s => s.id === held.id) : -1;      // the playhead stays in the frame it was in
  t = target = k >= 0 ? starts()[k] + Math.min(held.off, seq()[k].dur - 0.001) : Math.min(t, total()); held = null;
  layout(); wallDraw(); if (cur.card !== before) loadPad(); else { descLoad(); onionDraw(); $("dnote").textContent = padNote(); }
  saveBoard(true); if (msg) say(msg + " · Ctrl+Z takes it back");
}

/* ---------- into a shot and back out: its beats are the moments of an action, each a frame of its own ---------- */
function zoomUI() {                      // inside a shot it is quieter: the drawing big, the music big with its beats counted, the other rows flat, and the loop
  viewLen = 0; view0 = 0; const z = zoomed(); $("zoomb").hidden = $("unsplitb").hidden = $("drawfb").hidden = $("loopb").hidden = !z; $("tl").classList.toggle("inshot", !!z); applyCols();
  if (!z && placer) closePlacer(); if (z) $("zoomb").textContent = "‹ Film · " + z.name;
  $("clock").title = z ? "Bar and beat" : "";
}
function loopUI() {
  const b = $("loopb"); b.setAttribute("aria-pressed", String(loopOn));
  b.title = loopOn ? "Loop: Play goes from a bar before the shot to a bar after it, again and again. Click to stop at the end of the shot." : "Loop off: Play stops at the end of the shot. Click to loop it, with a bar before and after it.";
}
loopUI();
$("loopb").onclick = () => {
  loopOn = !loopOn; localStorage.setItem("b2Loop", loopOn ? "1" : "0"); loopUI();
  if (playing && (t < 0 || t > total())) pause();   // it was in the bar before or after the shot
  viewLen = 0; layout(); say(loopOn ? "Loop: from a bar before the shot to a bar after it" : "Loop off: Play stops at the end of the shot");
};
$("zoomb").onclick = () => zoomOut();
$("unsplitb").onclick = () => unsplit();
$("drawfb").onclick = () => { if (batch) return say("Something is being drawn right now. Stop it first."); openPlacer(zoomed(), "", false); };
async function unsplit() {               // the open shot is one plain shot again: it keeps its first frame's pictures, the other frames' pictures wait in the bin
  let s = zoomed(); if (!s || !s.beats) return;
  await flushPad(); if (playing) pause();
  s = zoomed(); if (!s || !s.beats) return;
  remember(); held = null;
  const a = s.beats[0], o = zoomAt(); let gone = 0;
  for (const f of s.beats.slice(1)) for (const id of Object.values(f.cards)) { binCard(id); gone++; }
  s.cards = a.cards; if (a.text && !s.text) s.text = a.text; delete s.beats;
  zoom = null; t = target = o + Math.min(t, s.dur - 0.001); cur = { card: s.cards[phase] || null, shot: s.id };
  tidy(); monKey = ""; zoomUI(); layout(); wallDraw(); loadPad(); saveBoard(true);
  say(s.name + " is one shot again" + (gone ? "; the other frames' pictures are in the bin" : "") + " · Ctrl+Z takes it back");
}
async function zoomIn(i) {
  const s = board.shots[i]; if (zoom || !s || !s.beats) return;
  await flushPad(); if (playing) pause();
  const o = starts()[i]; zoom = s.id; t = target = clamp(t - o, 0, s.dur - 0.001); const f = s.beats[shotAt(t)];
  cur = { card: f.cards[phase] || null, shot: f.id }; monKey = ""; zoomUI(); layout(); wallDraw(); loadPad();
  say("Inside " + s.name + ": " + s.beats.length + " frames. S, or + on a beat, splits a frame there; a double click on a cut joins two. Esc goes back to the film.");
}
async function zoomOut() {
  const s = zoomed(); if (!s) return;
  await flushPad(); if (playing) pause();
  const o = zoomAt(); zoom = null; t = target = o + Math.min(t, s.dur - 0.001);
  cur = { card: s.cards[phase] || null, shot: s.id }; monKey = ""; zoomUI(); layout(); wallDraw(); loadPad(); say("");
}

/* ---------- phases: the sketch row, then one row per colour look. The phase is the sketch or colour row that was opened last. ----------
   Rows have short, general names: "Sketch" (the server keeps calling the first row "drawing" inside), "Colour", "Colour 2"
   or a name of your own. How a row is painted is its look, shown on hover and under the model button, never its name. */
const rowName = r => r.type === "drawing" ? "Sketch" : r.name;
function colourName() { const n = board.rows.filter(r => r.type === "colour").length + 1, used = new Set(board.rows.map(r => r.name)); let k = n, nm = k > 1 ? "Colour " + k : "Colour"; while (used.has(nm)) nm = "Colour " + ++k; return nm; }
const phaseRow = () => board.rows.find(r => r.key === phase) || board.rows[0];
const colouring = () => phase !== "drawing";
const ver = id => files[id] ? (files[id].url.match(/[?&]v=(\d+)/) || [])[1] || "" : "";   // the state of a card's picture file
const srcOf = s => s && s.cards.drawing && files[s.cards.drawing] ? s.cards.drawing + "@" + ver(s.cards.drawing) : "";   // "this shot's drawing as it is now"
function isStale(s, id) { const c = board.cards[id], d = s.cards.drawing; return !!(c && c.src && d && files[d] && c.src !== d + "@" + ver(d)); }   // a colour frame made from another drawing, or from an earlier state of this one
function setPhase(key) { if (key === phase) return; phase = key; result = null; showResult(); phaseUI(); }
/* ---------- rows open and close ----------
   A click on a row's name opens it: the row stands tall, the shots' tools sit on it (cuts, blends, duplicate, the + on a
   beat), and a sketch or colour row is then the row that is drawn in. A click on a frame only picks its shot. A click
   on the name of the open row closes it: a line with no pictures, left out of the film (r.on === false), and the row
   that was open before it is open again. A closed row opens with a click on its name. A render row can be open too: it
   is looked at, and drawing goes on in the sketch or colour row that was open last. The line under a row sets its
   height: one height for whichever row is open, and for every other row a height of its own. */
let tallWas = [];                        // the rows that were open before, the last one at the end
const rowOn = r => !!r && r.on !== false;   // it shows its frames and plays in the film; a closed row does neither
const rowHs = (() => { try { const o = JSON.parse(localStorage.getItem("b2RowHs") || "{}"); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; } })();   // row key -> the height it was given with the line under it, in px; kept in this browser
async function drawIn(key) {             // another row is drawn in: its tools, its wall, and its picture of the picked shot (or of the shot under the playhead)
  if (phase === key) return;
  await flushPad(); const s = curShot() || seq()[shotAt(clamp(t, 0, total() - 1e-4))];
  cur = { card: s ? s.cards[key] || null : null, shot: s ? s.id : null }; setPhase(key); loadPad();
}
async function openTall(key) {           // only the view changes, nothing in the film
  const r = rowOf(key); if (!r || tall === key) return;
  if (tall) tallWas = tallWas.filter(k => k !== tall && k !== key).concat(tall).slice(-8);
  tall = key; if (!isRender(r)) await drawIn(key);
}
async function closeTall() {             // the open row was closed: the row that was open before it is open again, else the nearest one that still shows, the one above first
  const near = i => board.rows.slice(0, i).reverse().concat(board.rows.slice(i + 1)), i = board.rows.findIndex(r => r.key === tall); tall = null;
  const next = tallWas.map(rowOf).filter(rowOn).pop() || near(i).find(rowOn);
  if (next) { tallWas = tallWas.filter(k => k !== next.key); await openTall(next.key); }
  if (!rowOn(rowOf(phase))) {              // drawing goes on in a row that shows: the nearest sketch or colour row
    const c = near(board.rows.findIndex(r => r.key === phase)).find(r => rowOn(r) && !isRender(r)); if (c) await drawIn(c.key);
  }
}
const cellOf = i => document.querySelector('#rows .row.tall .cell[data-i="' + i + '"]') || document.querySelector('#rows .row[data-row="' + phase + '"] .cell[data-i="' + i + '"]') || document.querySelector('#rows .cell[data-i="' + i + '"]');   // a shot's frame on the track: in the open row, if one is open
function phaseLabels() {                 // the words that name the phase and its row
  const col = colouring(), r = phaseRow();
  $("tdraw").textContent = rowName(r); $("wdraw").setAttribute("aria-label", rowName(r));
  $("rnone").textContent = col ? "Click an empty frame, or paint: the coloured picture appears here." : "Draw, and the completed sketch appears here.";
  $("wlbl").textContent = "Wall · " + rowName(r);
  $("live").title = col ? "Live: the model colours an empty frame as soon as you click it, and works your paint in after every stroke. Off: run once with the result's refresh."
    : "Live: the result follows every stroke. Off: run once with the result's refresh, or with Enter in the description.";
  modelCap();
}
function phaseUI() {                     // everything that differs between drawing and colouring
  const col = colouring();
  for (const n of document.querySelectorAll("#tools .dt")) n.hidden = col;
  for (const n of document.querySelectorAll("#tools .ct")) n.hidden = !col;
  $("linesb").hidden = !col; if (!col) showLines = false;
  phaseLabels(); pick(col ? "brush" : "pen"); say("");
}
function removeRow(key) {                // a colour row and every picture in it, or a render row (its files stay in the shots' folders); the drawing row stays
  for (const s of board.shots) for (const f of s.beats || [s]) delete f.cards[key];
  for (const id in board.cards) if (board.cards[id].row === key) delete board.cards[id];
  board.wall = board.wall.filter(id => board.cards[id]); board.bin = board.bin.filter(id => board.cards[id]); board.rows = board.rows.filter(r => r.key !== key);
  if (phase === key) { const c = board.rows.find(r => rowOn(r) && !isRender(r)); cur = { card: null, shot: cur.shot }; setPhase(c ? c.key : "drawing"); }   // drawing goes on in the first sketch or colour row that shows
  tallWas = tallWas.filter(k => k !== key); if (tall === key) tall = rowOn(rowOf(phase)) ? phase : (board.rows.find(rowOn) || { key: null }).key;   // the open row is gone: the row that is drawn in is open, else the first that shows
}
function addRow(name, look, style) {
  style = style.trim().replace(/\s+/g, " "); name = name.trim().slice(0, 40) || colourName();
  if (!style) return say("Write how this row is painted, or pick a look.", "err");
  let key = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30) || "row"; while (board.rows.some(r => r.key === key)) key += "2";
  closePop(); remember(); board.rows.push({ key, name, type: "colour", look: (look || name).slice(0, 60), style: style.slice(0, 600), on: true });
  if (tall) tallWas = tallWas.filter(k => k !== tall).concat(tall).slice(-8); tall = key;   // a new row is open at once
  cur = { card: null, shot: cur.shot }; setPhase(key); after("Row " + name + " added: click one of its frames, or use Colour the rest"); loadPad();
}
/* A render row shows what another program made: for every shot the newest picture or clip in the film's folder
   shots/<shot>/<the row's folder>/, a grey blockout from a 3D program, say, and later the final render. The row's key is
   the name of that folder. Such a row holds no cards and is never the phase: its frames cannot be drawn on. */
const folderName = v => v.trim().replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30);
const NOFOLDER = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;   // names Windows allows no folder to have
function renderName() { const n = board.rows.filter(isRender).length, used = new Set(board.rows.map(r => r.name)); let nm = ["Blockout", "Final"][n] || "Render " + (n + 1); for (let k = n + 1; used.has(nm); k++) nm = k > 1 ? "Render " + k : "Render"; return nm; }   // the first is a blockout, the second the final render; both can be renamed
function addRender(name, folder) {
  name = name.trim().slice(0, 40) || renderName(); const key = folderName(folder);
  if (!key) return say("Give the row's folder a name: letters, digits, - and _.", "err");
  if (NOFOLDER.test(key)) return say("Windows allows no folder called " + key + ". Choose another folder name.", "err");
  if (board.rows.some(r => r.key.toLowerCase() === key.toLowerCase())) return say("Another row already goes by " + key + " inside the board. Choose another folder name.", "err");
  closePop(); remember(); board.rows.push({ key, name, type: "render", on: true });
  after("Row " + name + " added: save a picture or a clip into a shot's folder, shots/<shot>/" + key + ", and it shows here");
}
function rowPop(anchor) {                // "+ Row": a colour row (a name, and how the row is painted) or a render row (a name, and the folder it shows)
  pop(anchor, p => {
    p.style.width = "330px"; const kinds = el("div", "kinds"), form = el("div", "form");
    const kind = (label, title, build) => { const b = el("button", "tab"); b.textContent = label; b.title = title; b.onclick = () => { for (const x of kinds.children) x.classList.toggle("on", x === b); form.textContent = ""; build(); }; kinds.append(b); return b; };
    const colour = kind("Colour", "A row the model paints: every shot's sketch in one look", () => {
      const all = Object.assign({}, looks, board.looks), names = Object.keys(all);    // the looks to start from, and those the script defines
      const l1 = el("label"), s1 = el("span"), name = el("input"); s1.textContent = "Name"; name.type = "text"; name.maxLength = 40; name.value = colourName(); l1.append(s1, name);
      const l2 = el("label"), s2 = el("span"), sel = el("select"); s2.textContent = "Look"; for (const n of names) { const o = el("option"); o.value = o.textContent = n; sel.append(o); }
      const own = el("option"); own.value = ""; own.textContent = "my own…"; sel.append(own); l2.append(s2, sel);
      const ta = el("textarea"); ta.rows = 5; ta.maxLength = 600; ta.placeholder = "How the film is painted, in one sentence: a loose ink and watercolour sketch, thin pen lines, transparent washes…"; ta.value = all[sel.value] || ""; ta.setAttribute("aria-label", "How this row is painted");
      sel.onchange = () => { if (!sel.value) return ta.focus(); ta.value = all[sel.value]; };
      const b = el("button", "txt"); b.textContent = "Add the row"; b.onclick = () => addRow(name.value, sel.value, ta.value);
      form.append(l1, l2, ta, b);
    });
    kind("Render", "A row that shows what another program made: a blockout or the final render of each shot, as a picture or a clip", () => {
      if (!canRender) { const n = el("span", "dimtxt"); n.textContent = "A row that shows renders needs the board started again: it is still running as it was before this was added. Close the board's minimised window, start the board once more and load this page again."; form.append(n); return; }
      const l1 = el("label"), s1 = el("span"), name = el("input"); s1.textContent = "Name"; name.type = "text"; name.maxLength = 40; name.value = renderName(); l1.append(s1, name);
      const l2 = el("label"), s2 = el("span"), folder = el("input"); s2.textContent = "Folder"; folder.type = "text"; folder.maxLength = 30; folder.spellcheck = false; folder.value = folderName(name.value).toLowerCase(); l2.append(s2, folder);
      folder.title = "The name of this row's folder inside every shot's folder. It stays as it is when you rename the row later.";
      const picks = el("div", "picks"), note = el("span", "dimtxt"), b = el("button", "txt"); let own = false;   // the folder follows the name until you type or pick one
      const tell = () => { note.textContent = "Each shot gets a folder in the film's folder: shots/<shot>/" + (folderName(folder.value) || "…") + ". Save a picture (png, jpg, webp) or a clip (mp4, webm) there and it shows in this row; the newest file counts, and numbered pictures (name_0001.jpg, name_0002.jpg and so on) play as a clip. The lowest row that has something for a shot is what the film plays."; };
      const offer = () => {                 // folders the shots already have and no row shows yet
        const free = rfolders.filter(f => !board.rows.some(r => r.key.toLowerCase() === f.toLowerCase())); picks.textContent = ""; picks.hidden = !free.length; if (!free.length) return;
        picks.append("Already in this film:"); for (const f of free.slice(0, 8)) { const x = el("button", "txt"); x.textContent = f; x.title = "Show the folders shots/<shot>/" + f + " in this row"; x.onclick = () => { folder.value = f; own = true; tell(); }; picks.append(x); }
      };
      name.oninput = () => { if (!own) folder.value = folderName(name.value).toLowerCase(); tell(); }; folder.oninput = () => { own = true; tell(); };
      for (const n of [name, folder]) n.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); b.click(); } });
      b.textContent = "Add the row"; b.onclick = () => addRender(name.value, folder.value);
      tell(); offer(); lookRenders(true).then(() => { if (form.contains(picks)) offer(); });
      form.append(l1, l2, picks, note, b);
    });
    p.append(kinds, form); colour.click();
  });
}
function renderCell(c, p, r) {           // a frame of a render row: the picture in the shot's folder, or a still from the middle of the clip there
  const x = (renders[p.id] || {})[r.key], has = !!(x && x.url), pic = has ? thumbOf(x) : ""; let mark = "";
  if (has && x.kind !== "image") mark = x.kind === "video" && STILL[x.url] === null ? "cannot be played" : "▶" + (playLen(x) ? " " + fmt(playLen(x)) + " s" : "");   // a clip, or a sequence of numbered pictures
  else if (!has && x && x.other) mark = x.other + (x.other === 1 ? " file" : " files") + ", none to show";
  c.classList.toggle("empty", !has); c.classList.toggle("peek", !!peek && peek.id === p.id && peek.key === r.key);
  c.style.backgroundImage = pic ? 'url("' + pic + '")' : "";
  let m = c.querySelector(".clipb"); if (!mark) { if (m) m.remove(); return; }
  if (!m) { m = el("span", "clipb"); c.append(m); } m.textContent = mark;
}
function renderTitle(p, key) {
  const r = rowOf(key), x = (renders[p.id] || {})[key]; if (!r) return "";
  return rowName(r) + " · " + p.name + ": " + (x && x.url ? x.name + (x.kind === "video" ? ", a clip" : x.kind === "seq" ? ", the first of " + x.seq.n + " numbered pictures that play as a clip" : "") + " · click to see it in the Film window, and for its folder" : (x && x.other ? "nothing the board can show in its folder" : "nothing in its folder yet") + " · click for the folder");
}
function renderMarks() {                 // the render rows once more, in place: after a look into the folders, when a clip's still is ready, when another frame is shown in the Film window
  if (!board) return; const z = zoomed(), frames = seq();
  for (const row of document.querySelectorAll("#rows .row.render")) {
    const r = rowOf(row.dataset.row); if (!r) continue;
    for (const c of row.querySelectorAll(".cell")) { const p = c.dataset.all ? z : frames[+c.dataset.i]; if (p) { renderCell(c, p, r); c.title = renderTitle(p, r.key); } }
  }
}
let rsig = "{}", lookRev = 0, lookBusy = false;
function setRenders(m) {                 // what the render folders hold now. If that changed, the rows show it, and so does the Film window by itself
  const now = JSON.stringify(m || {}); if (now === rsig) return; rsig = now; renders = m || {};
  const live = new Set(); for (const s of Object.values(renders)) for (const x of Object.values(s)) if (x.url) live.add(x.url);
  for (const u of Object.keys(STILL)) if (!live.has(u)) { delete STILL[u]; delete VDUR[u]; }   // a file that was replaced: its still goes
  for (const u of Object.keys(SEQI)) if (!live.has(u)) delete SEQI[u];
  if (peek && !renderOf({ id: peek.id }, peek.key)) peek = null;
  renderMarks();
}
async function lookRenders(folders) {    // a look into the render folders, now and then and when you come back to the board: a render that was just saved shows by itself
  const rows = board ? board.rows.filter(isRender).map(r => r.key) : []; if (!board || lookBusy || !rows.length && !folders) return;
  lookBusy = true; const rev = ++lookRev;
  try {
    const j = await post("/api/v2/renders", { shots: board.shots.map(s => s.id), rows, folders: !!folders });
    if (!j.error) { if (j.folders) rfolders = j.folders; if (rev === lookRev) setRenders(j.renders); }   // not if the board was saved meanwhile: that answer is newer
  } catch (e) {}
  lookBusy = false;
}
const folderOf = (p, r) => [root.replace(/[\\/]+$/, ""), "shots", p.id, r.key].join(root.includes("\\") ? "\\" : "/");   // where a render of this shot belongs
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
  const ta = el("textarea"); ta.value = text; ta.style.cssText = "position: fixed; left: -999px"; document.body.append(ta); ta.select(); let ok = false; try { ok = document.execCommand("copy"); } catch (e) {} ta.remove(); return ok;
}
async function openFolder(p, r) {        // in the computer's own file manager; the server only opens a folder of a row it knows, so the board is saved first
  try {
    if (boardDirty) { clearTimeout(saveTimer); boardDirty = false; const a = await post("/api/v2/board", board); mark(); if (a.error) return say(a.error, "err"); }
    const j = await post("/api/v2/reveal", { shot: p.id, row: r.key }); say(j.error || "Opened " + j.path, j.error ? "err" : "");
  } catch (e) { say("The board's server did not answer.", "err"); }
}
function renderNote(anchor, p, r) {      // at a render frame: the file it shows, and the folder a render of this shot belongs in
  pop(anchor, n => {
    n.style.width = "380px";
    const x = (renders[p.id] || {})[r.key], has = !!(x && x.url), path = folderOf(p, r), dur = has ? playLen(x) : 0, sq = has && x.kind === "seq";
    const head = el("span", "lbl"), what = el("span"), code = el("code", "rpath"), acts = el("div", "racts"), note = el("span", "dimtxt"), cp = el("button", "txt"), op = el("button", "txt");
    const l1 = el("label"), s1 = el("span"), name = el("input"); s1.textContent = "Row"; name.type = "text"; name.maxLength = 40; name.value = r.name; l1.append(s1, name);   // the row's name is changed here, as a colour row's is in its look
    name.title = "This row's name. Its folders keep their name, " + r.key + ".";
    name.oninput = () => { r.name = name.value.trim().slice(0, 40) || "Render"; saveBoard(); const row = document.querySelector('#rows .row[data-row="' + r.key + '"]'); if (row && row.previousElementSibling) row.previousElementSibling.textContent = rowName(r); renderMarks(); };
    head.textContent = p.name; n.append(l1);
    let w = !has ? x && x.other ? "Nothing to show yet." : "Nothing in the folder yet."
      : sq ? x.name + " to " + seqName(x, x.seq.n - 1) + " · " + x.seq.n + " numbered pictures"   // a sequence: all its pictures play, one after the other
      : x.name + (x.files > 1 ? " · the newest of " + x.files + " in the folder" : "");
    if (has && x.kind !== "image") w += x.kind === "video" && STILL[x.url] === null ? ". This browser cannot play it: save the clip as mp4 (H.264) or webm."
      : !dur ? " · a clip" : (sq ? ", played as a clip of " : " · a clip of ") + fmt(dur) + " s" + (sq ? " at " + board.fps + " frames per second" : "")
        + (dur < p.dur - 0.05 ? ". The shot is " + fmt(p.dur) + " s: the last picture is held for the rest." : dur > p.dur + 0.05 ? ". The shot is " + fmt(p.dur) + " s: the clip is cut there." : "");
    what.textContent = w; n.append(head, what);
    if (x && x.other) {
      const o = el("span", "dimtxt"), files = x.other === 1 ? " file" : " files";
      o.textContent = has ? x.other + " other" + files + " in the folder cannot be shown: the board shows png, jpg, webp, mp4 and webm." : "The folder holds " + x.other + files + " the board cannot show: it shows png, jpg, webp, mp4 and webm.";
      n.append(o);
    }
    code.textContent = path; code.title = "The folder for this shot's render";
    cp.textContent = "Copy path"; cp.title = "Copy the folder's path, to paste it where your 3D program saves its render";
    cp.onclick = async () => { const ok = await copyText(path); cp.textContent = ok ? "Copied" : "Could not copy: mark the path and press Ctrl+C"; if (ok) setTimeout(() => { cp.textContent = "Copy path"; }, 1600); };
    op.textContent = "Open folder"; op.title = "Open this folder on your computer"; op.onclick = () => openFolder(p, r);
    acts.append(cp, op);
    note.textContent = has ? "A newer picture or clip saved into this folder takes its place by itself." : "Save a picture (png, jpg, webp) or a clip (mp4, webm) of this shot into this folder: it shows here by itself. Numbered pictures (name_0001.jpg, name_0002.jpg and so on) play as a clip.";
    n.append(code, acts, note);
  });
}
async function renderClick(src) {        // a click on a frame of a render row. It cannot be drawn on: its shot is picked and the playhead goes to it, the Film window shows this render, and a note names the file and its folder
  const r = rowOf(src.row), p = zoomed() || seq()[src.i]; if (!r || !p) return;
  if (!zoom) {
    if (cur.shot !== p.id) { await flushPad(); cur = { card: p.cards[phase] || null, shot: p.id }; loadPad(); wallDraw(); }
    const bl = blendOf(src.i); seek(starts()[src.i] + (bl ? bl / 2 + 0.001 : 0), true); layout();   // behind a blend into this shot, where the render shows alone
  }
  peek = renderOf(p, r.key) ? { id: p.id, key: r.key } : null; monKey = ""; renderMarks();
  const c = $("rc-" + r.key + "-" + src.i); if (c) renderNote(c, p, r);
}

/* ---------- undo for the board: the state is remembered before each change; pictures are never deleted ---------- */
let bundo = [], lastEdit = "draw", held = null;
function remember() {
  bundo.push({ b: JSON.stringify(board), cur: { card: cur.card, shot: cur.shot }, phase, tall, zoom }); if (bundo.length > 40) bundo.shift(); lastEdit = "board";
  const i = shotAt(Math.min(t, total() - 1e-4)); held = { id: seq()[i].id, off: t - starts()[i] };
}
async function boardUndo() {
  const u = bundo.pop(); if (!u) return say("Nothing to take back.");
  await flushPad(); if (playing) pause(); const at = zoomAt() + t;   // the playhead's place in the film
  board = JSON.parse(u.b); zoom = u.zoom || null; norm(); cur = u.cur; if (!bundo.length) lastEdit = "draw";
  const ph = board.rows.some(r => r.key === u.phase) ? u.phase : "drawing";   // back in the phase, and in or out of the shot, the change was made in
  if (ph !== phase) { phase = ph; result = null; showResult(); phaseUI(); } else phaseLabels();
  tall = rowOn(rowOf(u.tall)) ? u.tall : null;   // and the row that was open then
  t = target = clamp(at - zoomAt(), 0, total()); monKey = ""; zoomUI(); layout(); wallDraw(); loadPad(); saveBoard(true); say("Taken back.");
}
