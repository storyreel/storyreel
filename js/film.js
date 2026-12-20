// The film: its ruler, the music strip and one row of frames per row of the board.

/* ---------- the movie: ruler, music, one row of frames per phase ---------- */
function layout() {
  if (!board) return;
  if (drag) { redraw = true; return; }
  const frames = seq(); rule();
  const box = $("rows"); box.textContent = "";
  const top = board.rows.find(rowOn);    // the shots' names stand on the first row that shows its frames
  const nameTag = (c, s) => { const l = el("span", "nm"); l.textContent = s.name; c.append(l); };
  const count = (c, s) => { const n = el("span", "beats"); n.textContent = s.beats.length; c.append(n); };   // how many frames a shot has inside
  const dupBtn = (c, s, i) => {            // on a frame of the open row, when the pointer is over it: the same once more, right after it
    const d = el("button", "dup"); d.innerHTML = DUP; d.title = "Duplicate: " + (zoom ? "this frame" : "this shot") + " once more, right after it (Ctrl+D)"; d.setAttribute("aria-label", "Duplicate " + (zoom ? "frame " : "") + s.name);
    d.addEventListener("pointerdown", e => e.stopPropagation()); d.onclick = e => { e.stopPropagation(); dupShot(i); }; c.append(d);
  };
  for (const r of board.rows) {
    const off = !rowOn(r), open = !off && r.key === tall;   // closed: a line, left out of the film. open: tall, with the shots' tools on it
    const nm = el("button", "rname" + (off ? " off" : "") + (open ? " cur" : "")); nm.textContent = rowName(r); nm.setAttribute("aria-pressed", String(!off));
    nm.title = (r.type === "colour" && r.look ? "Look: " + r.look + ". " : "") + (isRender(r) ? "Shows the newest picture or clip in each shot's folder, shots/<shot>/" + r.key + ". " : "")
      + (off ? "Closed: this row is left out of the film. Click the name to open it again." : open ? "This row is open. Click the name to close it: it is then left out of the film." : "Click the name to open this row.")
      + (r.key === "drawing" ? "" : " Drag the name onto the bin to remove the row.");
    nm.addEventListener("pointerdown", e => press(e, { kind: "row", key: r.key }));
    nm.addEventListener("click", e => { if (e.detail === 0) clicked({ kind: "row", key: r.key }); });   // Enter or Space on the focused name
    const row = el("div", "trk row" + (open ? " tall" : "") + (off ? " closed" : "") + (isRender(r) ? " render" : "")); row.dataset.row = r.key;
    if (off) { box.append(nm, row); continue; }
    if (!open && !zoom && rowHs[r.key]) row.style.height = "calc(" + rowHs[r.key] + "px + var(--rowx, 0px))";   // a height of its own, set with the line under it; --rowx: what the lines look adds around the pictures
    if (isRender(r)) (zoom ? [zoomed()] : frames).forEach((p, i) => {   // a render belongs to a whole shot: one frame per shot, and inside a shot one frame across it
      const c = el("div", "cell" + (open && !zoom && cur.shot === p.id ? " sel" : "")); c.dataset.i = i; c.id = "rc-" + r.key + "-" + i; if (zoom) c.dataset.all = "1";
      renderCell(c, p, r);
      if (!zoom) { if (r === top) nameTag(c, p); if (open) { if (p.beats) count(c, p); dupBtn(c, p, i); } }
      c.addEventListener("pointerdown", e => press(e, { kind: "cell", i, row: r.key })); row.append(c);
    });
    else frames.forEach((s, i) => {
      const id = s.cards[r.key], has = id && files[id], c = el("div", "cell" + (has ? "" : " empty") + (cur.shot === s.id && (open || r.key === phase) ? " sel" : "") + (has && r.key !== "drawing" && isStale(s, id) ? " stale" : "")); c.dataset.i = i;
      if (has) c.style.backgroundImage = 'url("' + files[id].url + '")';
      if (s.beats) {                         // a shot with frames inside: fine lines where they change, and how many there are
        let a = 0; for (const b of s.beats.slice(0, -1)) { a += b.dur; const tk = el("i", "tick"); tk.style.left = (a / s.dur * 100) + "%"; c.append(tk); }
        if (open) count(c, s);
      }
      if (r === top) nameTag(c, s);
      if (open) dupBtn(c, s, i);
      c.addEventListener("pointerdown", e => press(e, { kind: "cell", i, row: r.key }));
      row.append(c);
    });
    if (open) {
      frames.forEach((s, i) => {
        if (zoom && i === frames.length - 1) return;   // a shot's own length is set in the film, not from inside
        const h = el("div", "cut"); h.dataset.i = i; h.title = i < frames.length - 1 ? "Drag: one gets longer, the next shorter" + (zoom ? " · double-click: the two frames become one" : "") : "Drag: the end of the film";
        h.addEventListener("pointerdown", e => cutDown(e, i)); if (zoom) h.addEventListener("dblclick", e => { if (e.target.closest(".bl")) return; e.stopPropagation(); joinFrames(i); }); row.append(h);   // not on its blend button
        if (i < frames.length - 1) {         // a cut between two frames can be a blend: the pictures fade into each other, half before the cut and half after
          const nx = frames[i + 1], b = el("button", "bl" + (nx.blend ? " on" : "")); b.innerHTML = BLEND; b.setAttribute("aria-label", "Blend from " + s.name + " to " + nx.name);
          b.title = nx.blend ? "Blend of " + fmt(nx.blend) + " s. Click to change it or to make it a cut again." : "Blend: let the two pictures fade into each other here";
          b.addEventListener("pointerdown", e => e.stopPropagation()); b.onclick = e => { e.stopPropagation(); blendPop(b, i); }; h.append(b);
          if (nx.blend) { const band = el("div", "blendband"); band.dataset.i = i; row.append(band); }
        }
      });
      if (zoom && loopOn) {                  // with the loop: the shot before and the shot after, a bar of each, faint
        const i0 = board.shots.findIndex(s => s.id === zoom), l = leads();
        for (const [p, side, d] of [[board.shots[i0 - 1], "in", l[0]], [board.shots[i0 + 1], "out", l[1]]]) {
          if (!p || d <= 0) continue;
          const f = p.beats ? p.beats[side === "in" ? p.beats.length - 1 : 0] : p, x = isRender(r) ? renderOf(p, r.key) : null, id = f.cards[r.key], pic = x ? thumbOf(x) : id && files[id] ? files[id].url : "", n = el("div", "nbr" + (pic ? "" : " empty")); n.dataset.side = side;
          if (pic) n.style.backgroundImage = 'url("' + pic + '")';
          const nmk = el("span", "nm"); nmk.textContent = p.name; n.append(nmk); row.append(n);
        }
      }
      if (zoom) {                            // inside a shot: a + on each beat that is no cut yet splits the frame there
        const z = zoomed(), o = zoomAt(), g = beat(), cuts = starts().slice(1);
        for (let k = Math.ceil(o / g + 1e-6); k * g < o + z.dur - 1e-6; k++) {
          const at = Math.round(k * g * board.fps) / board.fps - o;
          if (at < MIN || at > z.dur - MIN || cuts.some(c => Math.abs(c - at) < MIN - 1e-6)) continue;
          const pl = el("button", "plus"); pl.dataset.t = at; pl.textContent = "+"; pl.title = "Split here: a new frame from " + barBeat(o + at) + ". S splits on the beat under the playhead.";
          pl.setAttribute("aria-label", "Split the frame on " + barBeat(o + at));
          pl.addEventListener("pointerdown", e => e.stopPropagation()); pl.onclick = e => { e.stopPropagation(); splitHere(at); }; row.append(pl);
        }
      }
      const ins = el("div"); ins.id = "ins"; ins.hidden = true; row.append(ins);
    }
    const line = el("div", "rdiv"); line.title = "Drag to make this row taller or flatter"; rowLine(line, r.key); row.append(line);
    box.append(nm, row);
  }
  if (board.rows.length < 12) { const add = el("button", "rname add"); add.id = "rowadd"; add.textContent = "+ Row"; add.title = "Add a row: another colour look for the film, or a row that shows renders"; add.onclick = () => rowPop(add); box.append(add, el("span")); }
  place(); drawWave(); placeHead(); restMark(); vbarUI();
  clockUI();
}
function rule() {                        // the seconds over the track; inside a shot it still counts the film's seconds
  const ru = $("ruler"), sp = vspan(), v = vstart(), off = zoomAt(); ru.textContent = "";
  const most = PHONE.matches ? Math.max(2, Math.floor(ru.clientWidth / 48)) : 14;   // how many marks: a phone's track is short, and its marks would run into each other
  const step = [0.04, 0.1, 0.2, 0.5, 1, 2, 4, 5, 10, 20, 30, 60, 120, 300, 600, 1200].find(s => sp / s <= most) || 1800;
  for (let s = Math.ceil(v / step - 1e-6) * step; s < v + sp - 1e-6; s += step) { const n = el("span"); n.style.left = (onTrack(s) * 100) + "%"; n.textContent = tc(off + s); ru.append(n); }
  const bc = $("bcount"); bc.textContent = ""; bc.hidden = $("bcountl").hidden = !zoom; beatOn = null; if (!zoom) return;   // inside a shot: the beats counted under the music, 1 2 3 4
  const g = beat(), n = board.beats_per_bar, px = g / sp * ru.clientWidth, every = px >= 14 ? 1 : n * px >= 18 ? n : 0; if (!every) return;   // too close together: only the ones, or none
  for (let k = Math.ceil((off + v) / g - 1e-6); k * g < off + v + sp - 1e-6; k++) { if (k % every) continue; const b = el("span", k % n ? "" : "b1"); b.dataset.k = k; b.style.left = (onTrack(k * g - off) * 100) + "%"; b.textContent = k % n + 1; bc.append(b); }
}
function reframe() {                     // the view moved or zoomed: everything placed by time again, nothing rebuilt
  if (!board) return; view0 = vstart(); seen = playing ? t : target; rule(); place(); drawWave(); placeHead(); vbarUI();
}
function vbarUI() {
  const near = !!viewLen && viewLen < scale(), b = $("vbar"); $("tl").classList.toggle("near", near); b.hidden = $("vbarl").hidden = !near;
  $("zfit").textContent = "View · " + (near ? tc(vspan()) : "all");
  if (near) { b.firstChild.style.left = ((vstart() - trackFrom()) / scale() * 100) + "%"; b.firstChild.style.width = (vspan() / scale() * 100) + "%"; }
}
function zoomTo(len, at, frac) {         // show len seconds; the time at stays where it is (frac of the width), else the playhead, else the middle
  if (!board) return; const s = scale(), v = vstart(), sp = vspan(); len = clamp(len, Math.min(MINV, s), s);
  if (at == null) { at = t >= v && t <= v + sp ? t : v + sp / 2; frac = (at - v) / sp; }
  viewLen = len >= s - 1e-6 ? 0 : len; view0 = at - frac * len; reframe();
}
$("zin").onclick = () => zoomTo(vspan() / 1.6); $("zout").onclick = () => zoomTo(vspan() * 1.6); $("zfit").onclick = () => zoomTo(Infinity);
$("tl").addEventListener("wheel", e => {   // Ctrl+wheel (or a pinch) zooms where the pointer is; Shift+wheel or a sideways swipe moves along
  if (!board) return; const r = $("ruler").getBoundingClientRect();
  if (e.ctrlKey || e.metaKey) { e.preventDefault(); const f = clamp((e.clientX - r.left) / r.width, 0, 1); zoomTo(vspan() * Math.exp(clamp(e.deltaY, -200, 200) * 0.0025), vstart() + f * vspan(), f); }
  else if (viewLen && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) { e.preventDefault(); view0 = vstart() + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / r.width * vspan(); reframe(); }
}, { passive: false });
$("vbar").addEventListener("pointerdown", e => {   // drag the bar under the rows to move along the film
  if (e.button !== 0 || !board || !viewLen) return; e.preventDefault();
  const b = $("vbar"), r = b.getBoundingClientRect(), th = b.firstChild.getBoundingClientRect(), grab = e.clientX >= th.left && e.clientX <= th.right ? e.clientX - th.left : th.width / 2;
  const move = ev => { view0 = trackFrom() + (ev.clientX - grab - r.left) / r.width * scale(); reframe(); };
  const up = () => { b.classList.remove("drag"); b.removeEventListener("pointermove", move); b.removeEventListener("pointerup", up); b.removeEventListener("pointercancel", up); };
  b.setPointerCapture(e.pointerId); b.classList.add("drag"); move(e);
  b.addEventListener("pointermove", move); b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up);
});
function place() {                       // where the frames and the cuts sit; also called while a cut is dragged
  const sp = vspan(), st = starts(), frames = seq(), off = zoomAt(), z = zoomed();
  for (const row of document.querySelectorAll("#rows .row")) {
    for (const c of row.querySelectorAll(".cell")) {
      const i = +c.dataset.i, s = frames[i], all = !!c.dataset.all;   // all: inside a shot, the one frame of a render row lies across all its frames
      c.style.left = "calc(" + (onTrack(all ? 0 : st[i]) * 100) + "% + 2px)"; c.style.width = "calc(" + ((all ? total() : s.dur) / sp * 100) + "% - 4px)";
      if (row.classList.contains("render")) { c.title = renderTitle(all ? z : s, row.dataset.row); continue; }
      c.title = (z ? z.name + " · frame " + s.name + (s.text ? ": " + s.text : "") : s.name) + " · " + fmt(off + st[i]) + " – " + fmt(off + st[i] + s.dur) + " s (" + Math.round(s.dur * board.fps) + " frames)"
        + (s.beats ? " · " + s.beats.length + " frames inside: double-click to open" : z ? "" : " · double-click for the frames of an action")
        + (c.classList.contains("stale") ? " · the sketch changed after this was coloured" : "");
    }
    for (const h of row.querySelectorAll(".cut")) { const i = +h.dataset.i; h.style.left = (onTrack(st[i] + frames[i].dur) * 100) + "%"; }
    const pls = row.querySelectorAll(".plus");   // the + on the beats, only where the beats are far enough apart to aim at
    if (pls.length) { const dense = beat() / sp * row.clientWidth < 24; for (const b of pls) { b.hidden = dense; b.style.left = (onTrack(+b.dataset.t) * 100) + "%"; } }
    for (const h of row.querySelectorAll(".blendband")) { const i = +h.dataset.i, b = blendOf(i + 1); h.hidden = !b; h.style.left = (onTrack(st[i] + frames[i].dur - b / 2) * 100) + "%"; h.style.width = (b / sp * 100) + "%"; }
    for (const n of row.querySelectorAll(".nbr")) { const l = leads(), into = n.dataset.side === "in"; n.style.left = "calc(" + (onTrack(into ? -l[0] : total()) * 100) + "% + 2px)"; n.style.width = "calc(" + ((into ? l[0] : l[1]) / sp * 100) + "% - 4px)"; }
  }
}
function placeHead() {
  const p = playing ? t : target;        // zoomed in, the view follows the playhead: page by page while playing, to it when it jumps
  if (viewLen && !scrub && p !== seen) { seen = p; const v = vstart(), sp = vspan(); if (p < v - 1e-6 || p > v + sp + 1e-6) { view0 = playing ? p : p - sp / 2; reframe(); return; } }
  const f = onTrack(t), hd = $("head"); hd.hidden = f < -0.002 || f > 1.002; if (hd.hidden) return;
  $("head").style.left = "calc(var(--lbl, " + LBL + "px) + (100% - var(--lbl, " + LBL + "px)) * " + f + ")";   // --lbl: a phone's names column is narrower (board.css)
}
function cutDown(e, i) {                 // drag a cut: this shot gets longer and the next shorter; the last cut is the end of the film
  if (e.button !== 0) return;
  e.preventDefault(); e.stopPropagation(); fixedTotal = total();
  const h = e.currentTarget, x0 = e.clientX; let moved = false; h.classList.add("drag"); h.setPointerCapture(e.pointerId);
  const move = ev => {
    if (!moved) { if (Math.abs(ev.clientX - x0) < 3) return; moved = true; remember(); }   // a click alone changes nothing (inside a shot a double click joins two frames)
    const st = starts(), a = st[i], fs = seq(); let tm = snapT(xToTime(ev.clientX), ev.altKey);
    if (i < fs.length - 1) { const end = st[i + 1] + fs[i + 1].dur; tm = clamp(tm, a + MIN, end - MIN); fs[i].dur = tm - a; fs[i + 1].dur = end - tm; }
    else fs[i].dur = Math.max(MIN, tm - a);
    place(); say((zoom ? "Frame " : "") + fs[i].name + ": " + fmt(fs[i].dur) + " s");
  };
  const up = () => {
    h.removeEventListener("pointermove", move); h.removeEventListener("pointerup", up); h.removeEventListener("pointercancel", up);
    fixedTotal = 0; if (!moved) { h.classList.remove("drag"); return; }
    const f = seq()[i]; after((zoom ? "Frame " : "") + f.name + " is now " + fmt(f.dur) + " s");
  };
  h.addEventListener("pointermove", move); h.addEventListener("pointerup", up); h.addEventListener("pointercancel", up);
}
for (const id of ["ruler", "mrow"]) {    // drag on the ruler or the music: move the playhead
  const n = $(id);
  n.addEventListener("pointerdown", e => { if (!board || e.button !== 0) return; scrub = true; n.setPointerCapture(e.pointerId); seek(xToTime(e.clientX), true); });
  n.addEventListener("pointermove", e => { if (scrub) seek(xToTime(e.clientX), true); });
  for (const ev of ["pointerup", "pointercancel"]) n.addEventListener(ev, () => { scrub = false; });
}
function setSnap(m, own) { snapMode = m; if (own) { snapOwn = m; localStorage.setItem("b2SnapOwn", m); } $("snap").textContent = "Snap · " + m; }   // own: chosen with the button, so it stays for every film
$("snap").onclick = () => setSnap(snapMode === "bar" ? "beat" : snapMode === "beat" ? "off" : "bar", true);
setSnap(snapMode);
const snapAuto = () => { if (!snapOwn) setSnap(board && board.music ? "bar" : "off"); };   // until Snap is chosen with its button: a film with music snaps to its bars, one without music has free timing

/* ---------- music strip: the colour concept behind the waveform ----------
   On top the colours planned in the script (a shot's "colour:" line), under them the colours the painted frame really
   has: the frame squeezed flat, so its colours run left to right as they do in the picture. */
const cprobe = el("canvas").getContext("2d");
const CNAMES = { cream: "#f3e6c4", ochre: "#c98b2b", rust: "#a4492a", amber: "#f0a030", sand: "#d9c49a", moss: "#5d7a3a", fir: "#1f4a37", ice: "#cfe6f2", night: "#101a33", ember: "#e2572b", bone: "#e8e2d0", ink: "#15171c", slate: "#56616f", snow: "#f4f7fa" };
function swatch(piece) {                 // "deep blue" -> [r, g, b], or null
  let n = 0, c = [0, 0, 0], light = 0, grey = 0, warm = 0;
  for (const w of piece.toLowerCase().match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b|[a-z]+/g) || []) {
    if (/^(dark|deep|dim|shadowy)$/.test(w)) light -= 0.4; else if (/^(pale|light|soft|faint|bright)$/.test(w)) light += 0.4;
    else if (/^(muted|dull|greyish|grayish|dusty|misty)$/.test(w)) grey += 0.5; else if (w === "warm") warm += 0.2; else if (/^(cold|cool|icy)$/.test(w)) warm -= 0.2;
    else if (w !== "near" && w !== "almost") { cprobe.fillStyle = "#010203"; cprobe.fillStyle = CNAMES[w] || w; const h = cprobe.fillStyle; if (h !== "#010203" && /^#[0-9a-f]{6}$/.test(h)) { n++; for (let k = 0; k < 3; k++) c[k] += parseInt(h.slice(1 + 2 * k, 3 + 2 * k), 16); } }
  }
  if (!n) return null;
  c = c.map(v => v / n); const mix = (to, k) => c = c.map((v, i) => v + (to[i] - v) * k), m = (c[0] + c[1] + c[2]) / 3;
  if (grey) mix([m, m, m], Math.min(grey, 0.8)); if (warm) mix(warm > 0 ? [240, 150, 60] : [70, 120, 200], Math.abs(warm));
  if (light) mix(light > 0 ? [255, 255, 255] : [0, 0, 0], Math.min(Math.abs(light), 0.75));
  return c;
}
const planOf = s => (s.colour || "").split(/[,;]/).map(swatch).filter(Boolean);
function nameOf(c) {                     // a colour in words, for the model: it does not read #hex
  const [r, g, b] = c.map(v => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn, sat = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  if (l < 0.07) return "black"; if (l > 0.94) return "white";
  if (sat < 0.12) return l < 0.3 ? "dark grey" : l > 0.7 ? "light grey" : "grey";
  let h = (mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60; if (h < 0) h += 360;
  let n = h < 15 || h >= 340 ? "red" : h < 45 ? "orange" : h < 70 ? "yellow" : h < 160 ? "green" : h < 200 ? "blue-green" : h < 255 ? "blue" : h < 295 ? "violet" : "pink";
  if ((n === "orange" || n === "red") && l < 0.4 && sat < 0.75) n = "brown"; else if (n === "yellow" && l < 0.4) n = "olive";
  return (l < 0.2 ? "very dark " : l < 0.38 ? "dark " : l > 0.78 ? "pale " : "") + (sat < 0.35 ? "muted " : "") + n;
}
const planWords = s => (s && s.colour || "").replace(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi, h => nameOf(swatch(h)));   // the colour plan as the model is told it
const css = c => "rgb(" + c.map(Math.round).join() + ")";
const shade = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();   // a colour of the chosen set (see "colours of the board"), for what is painted on a canvas
const READ = {};
function columns(url) {                  // one colour per column of a picture; colourful pixels count more than white paper
  if (READ[url]) return READ[url] === 1 ? null : READ[url];
  READ[url] = 1; const im = new Image();
  im.onload = () => {
    const N = 32, H = 18, c = el("canvas"); c.width = N; c.height = H; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(im, 0, 0, N, H);
    const d = x.getImageData(0, 0, N, H).data, out = [];
    for (let k = 0; k < N; k++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = 0; y < H; y++) { const i = (y * N + k) * 4, w = 0.12 + (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2])) / 255; r += d[i] * w; g += d[i + 1] * w; b += d[i + 2] * w; n += w; }
      out.push([r / n, g / n, b / n]);
    }
    READ[url] = out; if (board) drawWave();
  };
  im.src = url; return null;
}
function band(x, cols, x0, w, y, h) {
  if (cols.length === 1) x.fillStyle = css(cols[0]);
  else { const g = x.createLinearGradient(x0, 0, x0 + w, 0); cols.forEach((c, k) => g.addColorStop((k + 0.5) / cols.length, css(c))); x.fillStyle = g; }
  x.fillRect(x0, y, w, h);
}
function drawWave() {
  const cv = $("wave"), W = cv.clientWidth, H = cv.clientHeight; if (!W || !board) return;
  const d = devicePixelRatio || 1; cv.width = Math.round(W * d); cv.height = Math.round(H * d);
  const x = cv.getContext("2d"); x.setTransform(d, 0, 0, d, 0, 0); x.fillStyle = shade("--strip"); x.fillRect(0, 0, W, H);
  const st = starts(), v = vstart(), pps = W / vspan(), off = zoomAt(), z = zoomed(); let story = false;
  x.globalAlpha = 0.62;
  seq().forEach((s, i) => {                // inside a shot every frame carries the shot's colour plan
    const x0 = (st[i] - v) * pps + 2, w = Math.max(1, s.dur * pps - 4); if (x0 > W || x0 + w < 0) return;
    const plan = planOf(z || s), cid = colourOf(s), read = cid ? columns(files[cid].url) : null;
    if (plan.length && read) { band(x, plan, x0, w, 0, 15); band(x, read, x0, w, 16, H - 16); story = true; }
    else if (plan.length || read) { band(x, plan.length ? plan : read, x0, w, 0, H); story = true; }
  });
  const bl = barLen(), g = beat() * pps >= 9 ? beat() : bl * pps >= 6 ? bl : 0;   // bar lines, and the beats when there is room for them
  x.fillStyle = shade("--text");
  if (g) for (let k = Math.ceil((off + v) / g - 1e-6); ; k++) {
    const px = Math.round((k * g - off - v) * pps); if (px > W) break; const r = k * g / bl;
    x.globalAlpha = Math.abs(r - Math.round(r)) < 1e-6 ? 0.34 : 0.13; x.fillRect(px, 0, 1, H);
  }
  x.globalAlpha = 1;
  const dim = () => { const l = leads(); if (!l[0] && !l[1]) return; x.globalAlpha = 0.55; x.fillStyle = shade("--panel"); if (l[0]) x.fillRect(0, 0, Math.max(0, -v * pps), H); if (l[1]) { const a = Math.max(0, (total() - v) * pps); x.fillRect(a, 0, W - a, H); } x.globalAlpha = 1; };   // inside a shot: the bars before and after it, faint
  if (!peaks) { dim(); x.fillStyle = shade("--mid"); x.font = "12px Segoe UI, sans-serif"; if (board.music) x.fillText("loading music…", 8, H / 2 + 4); return; }   // without music the row's button says what to do
  x.fillStyle = shade(story ? "--bar" : "--soft"); const per = peaks.length / musicDur;
  for (let px = 0; px < W; px++) {       // one solid wave, a column per pixel
    const tm = off + v + px / pps; if (tm >= musicDur) break;
    const a = Math.floor(tm * per), b = Math.max(a + 1, Math.floor((tm + 1 / pps) * per)); let m = 0;
    for (let k = a; k < b && k < peaks.length; k++) if (peaks[k] > m) m = peaks[k];
    const h = Math.max(1, m * (H - 4)); x.fillRect(px, (H - h) / 2, 1, h);
  }
  dim();
}
async function loadMusic() {
  snapAuto(); peaks = null; musicDur = 0; audio.removeAttribute("src");
  { const b = $("mload"), has = !!board.music; b.classList.toggle("has", has); b.textContent = has ? "Load another…" : "Load music file…"; }
  if (!board.music) { drawWave(); return; }
  const url = "/file/" + board.music + "?v=" + Date.now(); audio.src = url; drawWave();
  try {
    const buf = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await (await fetch(url)).arrayBuffer());
    const d = buf.getChannelData(0), n = Math.ceil(buf.duration * Math.min(2000, 4e6 / buf.duration)), stp = d.length / n, p = new Float32Array(n);
    for (let k = 0; k < n; k++) { let m = 0; for (let j = Math.floor(k * stp), e = Math.floor((k + 1) * stp); j < e; j++) { const v = Math.abs(d[j]); if (v > m) m = v; } p[k] = m; }
    peaks = p; musicDur = buf.duration;
  } catch (e) { say("Could not read the music file.", "err"); }
  drawWave(); if (view === "music") mTimeline();
}
/* a music file from this computer: it is copied into the film's music folder and plays under the film as its finished track */
$("mload").addEventListener("pointerdown", e => e.stopPropagation());   // not a drag of the playhead
$("mload").onclick = () => {
  if (!board) return; if (mbusy) return say("The music is still being worked on. Try again in a moment.");
  const inp = el("input"); inp.type = "file"; inp.accept = ".mp3,.wav,audio/mpeg,audio/wav"; inp.style.display = "none"; document.body.append(inp);
  inp.onchange = async () => {
    const file = inp.files[0]; inp.remove(); if (!file) return;
    if (!/\.(mp3|wav)$/i.test(file.name)) return say("Choose an mp3 or a wav file.", "err");
    if (file.size > 200000000) return say("This music file is too large (200 MB at most).", "err");
    if (mbusy) return say("The music is still being worked on. Try again in a moment.");
    mbusy = true; say("Loading " + file.name + "…", "busy");
    try {
      try { await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await file.arrayBuffer()); } catch (e) { return say("This file cannot be played here. Use another mp3 or wav.", "err"); }
      let j; try { j = await (await fetch("/api/music_file", { method: "POST", headers: { "X-Name": encodeURIComponent(file.name), ...sent() }, body: file })).json(); } catch (e) { j = { error: "The board's server did not answer." }; }
      if (j.error || !j.file) return say(!j.error || /not found|Decode/.test(j.error) ? "Start the board again: its server is older than this button." : j.error, "err");
      tracks = j.music || tracks; remember(); held = null; board.music_base = j.file;
      if (board.music === j.file) { mVer++; saveBoard(true); await loadMusic(); }   // the same name again: the new file is read
      else { saveBoard(true); mbusy = false; await joinMusic(); }   // it plays as it is, with the film's endings laid over it if there are any
      if (view === "music") musicPanel();
      say(j.file.replace("music/", "") + " plays under the film.");
    } finally { mbusy = false; }
  };
  inp.click();
};
