// A film's versions: other cuts of the same film, each with its own shots, lengths, rows and pictures. The server keeps
// them (see "versions" in board_server.py): the open one is the film's board.json, the others wait beside it. The page
// shows one version at a time; opening another starts the page again, as opening another film does. Two versions can
// be looked at side by side (the second half of this file).

let versions = null;                         // { open, list: [{ id, name, shots, dur }] }; null for a film with one version: nothing of versions shows then
const VEROLD = "Start the board again: its server is older than this page.";
const verClock = s => { s = Math.round(s || 0); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
const verMeta = e => e.shots == null ? "cannot be read" : e.shots + (e.shots === 1 ? " shot" : " shots") + " · " + verClock(e.dur);
const verNow = e => e.id === versions.open ? { shots: board.shots.length, dur: film() } : e;   // the open version's numbers are the page's own
function verUI() {                           // the open version's name beside the film's: only a film with more than one version has it. While two are compared, the left one's
  const e = cmp ? cmp.a : versions && versions.list.find(x => x.id === versions.open);
  $("ver").hidden = !e; $("vername").textContent = e ? e.name : "";
  $("ver").title = !e ? "" : cmp ? "“" + e.name + "” is on the left. Click for another version" : "“" + e.name + "” is open. Versions: other cuts of this film";
}
async function verSaved(tell) {              // everything of the open version is written before another one is made or opened -> false if it could not be
  if (rec) { tell("The video is still being recorded. Let it finish first."); return false; }
  if (mbusy) { tell("Music is still being made for this film. Let it finish first."); return false; }
  try {
    if (view !== "board") await showView("board"); else { if (playing) pause(); await flushPad(); }
    clearTimeout(saveTimer); boardDirty = false;
    const a = await post("/api/v2/board", board); mark();
    if (a.error) { tell("This film could not be saved, so it stays as it is: " + a.error); return false; }
  } catch (e) { tell("The board's server did not answer."); return false; }
  return true;
}
async function verAsk(body, tell) {          // one request about the versions -> the answer, or null after saying what went wrong
  let j; try { j = await post("/api/v2/version", body); } catch (e) { j = { error: "The board's server did not answer." }; }
  if (!j || j.error) { tell(!j || j.error === "not found" ? VEROLD : j.error); return null; }
  return j;
}
async function verOpen(body, tell) {         // a new version, or another one: it is saved first, then the page starts again with the other
  tell = tell || (t => say(t, "err"));
  if (!(await verSaved(tell))) return false;
  if (!(await verAsk(body, tell))) return false;
  location.reload(); return true;
}
function verMenu(p) {                        // the versions, with a tick at the open one; then what can be done with this one
  p.classList.add("smenu", "vmenu"); p.setAttribute("role", "menu");
  const head = el("span", "lbl"), open = versions.list.find(x => x.id === versions.open); head.textContent = "Versions"; p.append(head);
  for (const e of versions.list) {
    const on = e === open, b = el("button", "txt"), n = el("span", "vn"), m = el("span", "mst");
    n.textContent = e.name; m.textContent = verMeta(verNow(e)); b.append(n, m);
    b.setAttribute("role", "menuitemradio"); b.setAttribute("aria-checked", String(on)); b.setAttribute("aria-pressed", String(on));
    b.title = on ? "This version is open" : e.shots == null ? "This version's file cannot be read" : "Open this version";
    b.onclick = () => { closePop(); if (!on) verOpen({ use: e.id }); };
    p.append(b);
  }
  p.append(el("hr"));
  const item = (text, more, title, go) => {
    const b = el("button", "txt"), n = el("span", "vn"), m = el("span", "mst"); n.textContent = text; m.textContent = more; b.append(n, m);
    b.setAttribute("role", "menuitem"); b.title = title; b.onclick = () => go(b, n, m); p.append(b); return b;
  };
  item("New version", "a copy of this one", "A copy of this version to change, with its own pictures. This one stays as it is.", () => { closePop(); verOpen({ new: "" }); });
  item("Compare with…", "side by side", "This version beside another one: which shots differ, and both playing at once", () => {
    const others = versions.list.filter(e => e.id !== versions.open && e.shots != null);
    if (others.length === 1) { closePop(); cmpStart(others[0].id); } else if (others.length) verWith(p, others); else { closePop(); say("The other version's file cannot be read.", "err"); }
  });
  item("Rename", "", "Give this version another name", () => verName(p, open));
  item("Delete", "", "Delete this version. Its pictures stay in the bin until you clean up.", async (b, n, m) => {
    if (!b.classList.contains("sure")) { b.classList.add("sure"); n.textContent = "Delete “" + open.name + "”?"; m.textContent = "click again"; return; }   // asked once more, in the same line
    closePop();
    const j = await verAsk({ delete: open.id }, t => say(t, "err")); if (j) location.reload();   // another version is open now: the page starts again with it
  });
}
function verWith(p, others) {            // Compare with…: which of the other versions, picked in the menu
  p.textContent = "";
  const head = el("span", "lbl"); head.textContent = "Compare with"; p.append(head);
  for (const e of others) {
    const b = el("button", "txt"), n = el("span", "vn"), m = el("span", "mst"); n.textContent = e.name; m.textContent = verMeta(e); b.append(n, m);
    b.setAttribute("role", "menuitem"); b.title = "Side by side with this version"; b.onclick = () => { closePop(); cmpStart(e.id); }; p.append(b);
  }
}
function verName(p, e) {                     // Rename: the version's name, typed into the menu
  p.textContent = ""; p.classList.remove("smenu", "vmenu");
  const l = el("label"), sp = el("span"), inp = el("input"), b = el("button", "txt"), err = el("span", "dimtxt");
  sp.textContent = "Name"; inp.type = "text"; inp.maxLength = 60; inp.value = e.name; inp.spellcheck = false; l.append(sp, inp); b.textContent = "Rename the version"; err.hidden = true;
  const go = async () => {
    const name = inp.value.trim().replace(/\s+/g, " "); if (!name) return inp.focus();
    if (name === e.name) return closePop();
    const j = await verAsk({ rename: e.id, name }, t => { err.textContent = t; err.hidden = false; }); if (!j) return;
    versions = j.versions || null; verUI(); closePop();
  };
  inp.onkeydown = ev => { if (ev.key === "Enter") { ev.preventDefault(); go(); } }; b.onclick = go;
  p.append(l, b, err); setTimeout(() => { inp.focus(); inp.select(); }, 0);
}
$("ver").onclick = () => pop($("ver"), cmp ? p => cmpMenu(p, "a") : verMenu);   // while two versions are compared, the name is the left side's

/* ---------- two versions side by side ----------
   Two versions of the film on one time line: a strip of shots for each, strong where a shot differs from the other
   version and faint where it is the same, and under them the two films at the playhead. The versions are only read
   here: the open one stays the open one, and nothing is written. The music is the open version's. */
let cmp = null;                              // { a, b: a version { id, name, board, files, renders, cut, by, end, el }, marks, total, cuts, t, on, clock0, head, clock, playB }
const cmpWord = k => k.only ? "only in this version" : k.draw || k.pic ? "another " + (k.draw ? "drawing" : "picture") + (k.len ? " and length" : "") : k.len ? "another length" : "the same in both";
const cmpSame = k => !(k.only || k.draw || k.pic || k.len);
function cmpBest(V, f, p) {                  // what the film shows for a frame of a version, as bestOf does for the open one (js/shots.js) -> { key, url, kind, x } or null. key: the same for the same picture
  for (let k = V.board.rows.length - 1; k >= 0; k--) {
    const r = V.board.rows[k]; if (r.on === false) continue;
    if (r.type === "render") { const x = (V.renders[p.id] || {})[r.key]; if (x && x.url) return { key: "r:" + x.url, url: x.url, kind: x.kind, x }; continue; }
    const id = (f.cards || {})[r.key]; if (id && V.files[id]) return { key: "c:" + (cmp.marks[id] || id), url: V.files[id].url, kind: "image" };
  }
  return null;
}
function cmpCut(V) {                         // a version's shots on the time line, each with what is compared: its drawings, what the film shows for it, its lengths
  const key = V.board.rows[0] ? V.board.rows[0].key : "drawing"; let at = 0;
  V.cut = V.board.shots.map(s => {
    const fs = s.beats && s.beats.length > 1 ? s.beats : [s], x = { s, at, frames: [] };
    for (const f of fs) { x.frames.push({ f, at, d: +f.dur || 0 }); at += +f.dur || 0; }
    x.to = at; x.dur = at - x.at;
    x.draw = fs.map(f => cmp.marks[(f.cards || {})[key]] || "").join(",");
    x.pic = fs.map(f => { const b = cmpBest(V, f, s); return b ? b.key : ""; }).join(",");
    x.len = x.frames.map(q => q.d.toFixed(3)).join(",");
    return x;
  });
  V.end = at; V.by = new Map(V.cut.map(x => [x.s.id, x]));
}
function cmpKind(x, O) {                     // how a shot differs from the shot of the same id in the other version
  const o = O.by.get(x.s.id); if (!o) return { only: true };
  const draw = x.draw !== o.draw; return { draw, pic: !draw && x.pic !== o.pic, len: x.len !== o.len };
}
function cmpTimes() {                        // both versions on one time line, and the cuts of both
  const c = cmp; cmpCut(c.a); cmpCut(c.b); c.total = Math.max(c.a.end, c.b.end, 0.01);
  c.cuts = [...new Set([...c.a.cut, ...c.b.cut].map(x => +x.at.toFixed(3)))].sort((p, q) => p - q);
  c.t = clamp(c.t, 0, c.total);
}
async function cmpLoad(c, id, tell) {        // one version, read from the server -> { id, name, board, files, renders }; what its pictures hold goes to the marks
  const j = await verAsk({ board: id }, tell); if (!j) return null;
  Object.assign(c.marks, j.marks || {}); return { id, name: j.name, board: j.board, files: j.files || {}, renders: j.renders || {} };
}
async function cmpStart(bid) {               // the open version beside another one
  const tell = t => say(t, "err");
  if (!(await verSaved(tell))) return;       // what is compared is what is saved
  const c = { marks: {}, t: 0, on: false };
  const [a, b] = await Promise.all([cmpLoad(c, versions.open, tell), cmpLoad(c, bid, tell)]); if (!a || !b) return;
  c.a = a; c.b = b; cmp = c; cmpTimes(); await showView("compare");
}
async function cmpSet(side, id) {            // another version on one side; the other side's version swaps the two
  const o = side === "a" ? "b" : "a"; cmpPause();
  if (cmp[o].id === id) { const x = cmp.a; cmp.a = cmp.b; cmp.b = x; }
  else { const v = await cmpLoad(cmp, id, t => say(t, "err")); if (!v || !cmp) return; cmp[side] = v; }
  cmpTimes(); cmpDraw();
}
function cmpMenu(p, side) {                  // a side's name: the versions, to put another one there
  p.classList.add("smenu", "vmenu"); p.setAttribute("role", "menu");
  const head = el("span", "lbl"), other = cmp[side === "a" ? "b" : "a"]; head.textContent = "Versions"; p.append(head);
  for (const e of versions.list) {
    const on = e.id === cmp[side].id, b = el("button", "txt"), n = el("span", "vn"), m = el("span", "mst");
    n.textContent = e.name; m.textContent = verMeta(verNow(e)); b.append(n, m);
    b.setAttribute("role", "menuitemradio"); b.setAttribute("aria-checked", String(on)); b.setAttribute("aria-pressed", String(on));
    b.title = on ? "This version is on this side" : e.id === other.id ? "Swap the two sides" : e.shots == null ? "This version's file cannot be read" : "Put this version on this side";
    b.onclick = () => { closePop(); if (!on) cmpSet(side, e.id); };
    p.append(b);
  }
}
function cmpDraw() {                         // the comparison, built anew: the counts, the two strips, the two films
  const c = cmp, box = $("vcmp"); if (!c) return;
  for (const s of ["a", "b"]) if (c[s].el && !c[s].el.vid.paused) c[s].el.vid.pause();
  verUI(); $("cmpbar").hidden = false; $("cmpbname").textContent = c.b.name; $("cmpb").title = "“" + c.b.name + "” is on the right. Click for another version";
  box.textContent = "";
  const panel = el("div", "cpanel"), bar = el("div", "cbar"), tl = el("div", "ctl"), wins = el("div", "cwins");
  const g = el("span", "grp"), prev = el("button", "ring sm"), playB = el("button", "ring cplay"), next = el("button", "ring sm"), clock = el("span", "cclock"), tot = el("span", "ctotal");
  prev.innerHTML = $("prev").innerHTML; next.innerHTML = $("next").innerHTML; playB.innerHTML = PLAY;
  prev.title = "Previous cut (←)"; prev.setAttribute("aria-label", "Previous cut"); next.title = "Next cut (→)"; next.setAttribute("aria-label", "Next cut");
  playB.title = "Play both (Space)"; playB.setAttribute("aria-label", "Play both");
  prev.onclick = () => cmpStep(-1); next.onclick = () => cmpStep(1); playB.onclick = cmpPlay; g.append(prev, playB, next);
  tot.textContent = "/ " + c.total.toFixed(2) + " s";
  let onlyA = 0, onlyB = 0, nd = 0, np = 0, nl = 0, same = 0;   // the shots that differ, counted once each
  for (const x of c.a.cut) { const k = cmpKind(x, c.b); if (k.only) onlyA++; else if (k.draw) nd++; else if (k.pic) np++; else if (k.len) nl++; else same++; }
  for (const x of c.b.cut) if (!c.a.by.has(x.s.id)) onlyB++;
  const diff = onlyA + onlyB + nd + np + nl, parts = [];
  if (onlyA) parts.push(onlyA + " only in " + c.a.name); if (onlyB) parts.push(onlyB + " only in " + c.b.name);
  if (nd) parts.push(nd + " another drawing"); if (np) parts.push(np + " another picture"); if (nl) parts.push(nl + " another length");
  const ra = c.a.board.rows.map(r => r.name), rb = c.b.board.rows.map(r => r.name), ma = ra.filter(r => !rb.includes(r)).length, mb = rb.filter(r => !ra.includes(r)).length;
  const rows = k => k + (k === 1 ? " more row" : " more rows");
  const note = diff ? "" : ma && mb ? " · other rows" : mb ? " · " + c.b.name + " has " + rows(mb) : ma ? " · " + c.a.name + " has " + rows(ma) : " · the same rows too";
  const keyOf = (cls, text, more) => { const k = el("span", "ckey"), i = el("i", cls), n = el("span"), m = el("span", "dimtxt"); n.textContent = text; m.textContent = more; k.append(i, n, m); return k; };
  bar.append(g, clock, tot, el("span", "sp"), keyOf("d", diff + " different", parts.join(" · ")), keyOf("s", same + " the same", note));
  const ruler = el("div", "trk cruler"), step = [1, 2, 4, 5, 10, 20, 30, 60, 120, 300].find(s => c.total / s <= 12) || 600;
  for (let s = 0; s < c.total; s += step) { const k = el("span"); k.textContent = s + " s"; k.style.left = (s / c.total * 100).toFixed(3) + "%"; ruler.append(k); }
  tl.append(el("span"), ruler);
  const scrubs = [ruler];
  if (board.music) { const lb = el("span", "lbl"), row = el("div", "trk cmusic"), cv = el("canvas", "cwave"); lb.textContent = "Music"; row.append(cv); tl.append(lb, row); scrubs.push(row); }
  for (const r of scrubs) {                  // a click or a drag in the ruler or the music goes to that time
    const to = e => { const b = r.getBoundingClientRect(); cmpSeek((e.clientX - b.left) / b.width * c.total); };
    r.onpointerdown = e => { r.setPointerCapture(e.pointerId); to(e); r.onpointermove = to; }; r.onpointerup = r.onpointercancel = () => { r.onpointermove = null; };
  }
  for (const side of ["a", "b"]) {
    const V = c[side], O = c[side === "a" ? "b" : "a"], nm = el("span", "cvn"), strip = el("div", "trk cstrip");
    nm.textContent = nm.title = V.name;
    for (const x of V.cut) {
      const k = cmpKind(x, O), b = el("button", "cc " + (cmpSame(k) ? "same" : "diff")), w = x.dur / c.total;
      b.style.left = (x.at / c.total * 100).toFixed(3) + "%"; b.style.width = "calc(" + (w * 100).toFixed(3) + "% - 2px)";
      b.title = x.s.name + " · " + cmpWord(k); b.setAttribute("aria-label", x.s.name + ", " + cmpWord(k));
      const tg = el("span"); tg.textContent = x.s.name; b.append(tg);
      b.onclick = () => cmpSeek(x.at + x.dur / 2);
      strip.append(b);
    }
    tl.append(nm, strip);
    const w = el("section", "cwin"), h = el("div", "whead"), lb = el("span", "lbl"), shot = el("span", "cshot"), nt = el("span", "cnote"), view = el("div", "view"), img = el("img"), vid = el("video"), none = el("div", "none");
    lb.textContent = V.name; img.alt = ""; img.hidden = vid.hidden = true; vid.muted = true; vid.playsInline = true; vid.preload = "auto";
    h.append(lb, el("span", "sp"), shot, nt); view.append(img, vid, none); w.append(h, view); wins.append(w);
    V.el = { shot, nt, img, vid, none, key: "", seq: "" };
  }
  c.head = el("i", "chead"); tl.append(c.head); c.clock = clock; c.playB = playB;
  panel.append(bar, tl); box.append(panel, wins);
  cmpWave(); cmpShow();
}
function cmpWave() {                         // what follows the window's width: a shot's name shows where its cell has room for it, and the open version's music lies under both strips
  for (const b of $("vcmp").querySelectorAll(".cc")) b.firstChild.hidden = b.clientWidth < 44;
  const cv = $("vcmp").querySelector("canvas.cwave"), W = cv ? cv.clientWidth : 0, H = cv ? cv.clientHeight : 0; if (!W || !cmp) return;
  const d = devicePixelRatio || 1; cv.width = Math.round(W * d); cv.height = Math.round(H * d);
  const x = cv.getContext("2d"); x.setTransform(d, 0, 0, d, 0, 0); x.fillStyle = shade("--strip"); x.fillRect(0, 0, W, H);
  if (!peaks || !musicDur) return;
  x.fillStyle = shade("--soft"); const per = peaks.length / musicDur, pps = W / cmp.total;
  for (let px = 0; px < W; px++) {         // one solid wave, a column per pixel, as in the film's Music row
    const tm = px / pps; if (tm >= musicDur) break;
    const a = Math.floor(tm * per), b = Math.max(a + 1, Math.floor((tm + 1 / pps) * per)); let m = 0;
    for (let k = a; k < b && k < peaks.length; k++) if (peaks[k] > m) m = peaks[k];
    const h = Math.max(1, m * (H - 4)); x.fillRect(px, (H - h) / 2, 1, h);
  }
}
function cmpClip(v, url, at, run) {          // a clip in one of the two films: it starts with its shot and holds its last picture if it is shorter
  if (v.dataset.url !== url) { v.dataset.url = url; v.src = url; }
  const d = isFinite(v.duration) ? v.duration : 0, want = d ? Math.min(at, Math.max(0, d - 0.04)) : at;
  if (run && (!d || at < d - 0.04)) { if (Math.abs(v.currentTime - want) > 0.3) v.currentTime = want; if (v.paused) v.play().catch(() => {}); }
  else { if (!v.paused) v.pause(); if (Math.abs(v.currentTime - want) > 0.04) v.currentTime = want; }
}
function cmpShow() {                         // the playhead, the clock, and the two films at the playhead
  const c = cmp; if (!c || !c.head) return;
  const tt = Math.min(c.t, c.total - 1e-4);
  c.head.style.left = "calc(106px + (100% - 106px) * " + (c.t / c.total).toFixed(5) + ")"; c.clock.textContent = c.t.toFixed(2);
  for (const side of ["a", "b"]) {
    const V = c[side], E = V.el, x = V.cut.find(q => tt < q.to);
    if (!x) {                                // this version is over: the other one plays on
      if (E.key !== "over") { E.key = "over"; E.img.hidden = E.vid.hidden = true; if (!E.vid.paused) E.vid.pause(); E.none.hidden = false; E.none.className = "none over"; E.none.textContent = V.name + " ends at " + verClock(V.end); E.shot.textContent = E.nt.textContent = ""; }
      continue;
    }
    let fr = x.frames[0]; for (const q of x.frames) if (tt >= q.at - 1e-6) fr = q;
    const b = cmpBest(V, fr.f, x.s), key = x.s.id + "|" + x.frames.indexOf(fr) + "|" + (b ? b.key : ""), clip = !!b && b.kind === "video";
    if (key !== E.key) {
      const k = cmpKind(x, c[side === "a" ? "b" : "a"]); E.key = key; E.seq = "";
      E.shot.textContent = x.s.name + (x.frames.length > 1 ? " " + fr.f.name : ""); E.nt.textContent = cmpWord(k); E.nt.classList.toggle("diff", !cmpSame(k));
      E.img.hidden = !b || clip; E.vid.hidden = !clip; if (!clip && !E.vid.paused) E.vid.pause();
      E.none.hidden = !!b; E.none.className = "none"; E.none.textContent = "";
      if (b && b.kind === "image") E.img.src = b.url;
      if (!b) {                              // no picture: the frame's name and its words, as the Film window shows them
        const text = (fr.f.text || x.s.text || "").trim(); E.none.classList.toggle("words", !!text);
        if (text) { const who = el("span", "who"), what = el("span", "what"); who.textContent = E.shot.textContent; what.textContent = text; E.none.append(who, what); } else E.none.textContent = "nothing here yet";
      }
    }
    if (clip) cmpClip(E.vid, b.url, tt - x.at, c.on);
    else if (b && b.kind === "seq") { const u = seqUrl(b.x, seqAt(b.x, tt - x.at)); if (u !== E.seq) E.img.src = E.seq = u; }   // a sequence of pictures: the one of this moment
  }
}
function cmpPlay() {                         // both films play, with the music
  const c = cmp; if (!c) return; if (c.on) return cmpPause();
  if (c.t >= c.total - 0.02) c.t = 0;
  c.on = true; c.clock0 = performance.now() - c.t * 1000; c.playB.innerHTML = PAUSE; c.playB.setAttribute("aria-label", "Pause");
  if (board.music && c.t < musicDur) { audio.currentTime = c.t; audio.play().catch(() => {}); }
}
function cmpPause() {                        // it stops where the music is, or the clock where there is no music
  const c = cmp; if (!c || !c.on) return; c.on = false;
  c.t = clamp(!audio.paused && !audio.ended ? audio.currentTime : (performance.now() - c.clock0) / 1000, 0, c.total);
  audio.pause(); c.playB.innerHTML = PLAY; c.playB.setAttribute("aria-label", "Play both"); cmpShow();
}
function cmpSeek(time) { if (!cmp) return; cmpPause(); cmp.t = clamp(time, 0, cmp.total); cmpShow(); }
function cmpStep(d) {                        // to the cut before or after the playhead: the cuts of both versions count
  const c = cmp; if (!c) return;
  const n = d > 0 ? c.cuts.find(x => x > c.t + 0.001) : c.cuts.filter(x => x < c.t - 0.001).pop(); if (n != null) cmpSeek(n);
}
function cmpTick() {                         // while both play, the time follows the music where there is music
  const c = cmp;
  if (c && c.on) {
    if (!audio.paused && !audio.ended) c.clock0 = performance.now() - audio.currentTime * 1000;
    c.t = (performance.now() - c.clock0) / 1000;
    if (c.t >= c.total) { c.t = c.total; cmpPause(); } else cmpShow();
  }
  requestAnimationFrame(cmpTick);
}
requestAnimationFrame(cmpTick);
function cmpLeave() {                        // the comparison ends (showView): the top bar shows the open version again
  if (!cmp) return; cmpPause(); for (const s of ["a", "b"]) if (cmp[s].el && !cmp[s].el.vid.paused) cmp[s].el.vid.pause();
  cmp = null; $("vcmp").textContent = ""; $("cmpbar").hidden = true; verUI();
}
$("cmpb").onclick = () => { if (cmp) pop($("cmpb"), p => cmpMenu(p, "b")); };
$("cmpx").onclick = () => showView("board");
addEventListener("resize", () => { if (cmp && view === "compare") cmpWave(); });
addEventListener("keydown", e => {           // the comparison's keys: Space plays both, the arrows go from cut to cut, Esc ends it
  if (view !== "compare" || !cmp || popEl || $("fwin") || $("picker") || timeWin || tuner || e.ctrlKey || e.metaKey || e.altKey) return;
  const a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
  if (e.code === "Space") { e.preventDefault(); cmpPlay(); }
  else if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); cmpStep(e.key === "ArrowRight" ? 1 : -1); }
  else if (e.key === "Escape") showView("board");
});
