// The Music view: the film's music along the film, part by part.

/* ---------- music: the film's music along the film, part by part ----------
   The model makes one piece of music per description. A whole film in one go always came out as "a little song" that
   swells in the middle and fades before the end, so the music is made in parts and cut together here: every part starts
   with a shot, the cuts sit on bar lines of the pieces, and the levels are matched. Joining happens in the page; the
   joined track is saved under its own name (board2_song.wav), so a track that was already in the project is left alone.
   Or a finished track plays under the film, and only the endings are laid over it.
   The page shows it along the film: the shots, the parts one after another, the endings laid over them. Every choice
   that changes the track joins it again by itself, so what plays is always what the page shows. */
let tracks = [], mfiles = {}, mkeys = [], mbusy = false; const pv = new Audio(), SR = 44100, SONG = "board2_song", SONGF = "music/" + SONG + ".wav";
let mSel = null, mHeard = null, mMaking = null, mLooking = null, mNewAt = null, mBaseWas = "", mt = 0, mVer = 0, mRaf = 0;   // the part in hand, the take listened to last ({ id, f }), the part being made, the part the model is describing ("new": one still to come), the shot a new part starts with, the finished track before the parts were chosen, where the film's music is (s), the joined track's version, the frame loop
let mq = localStorage.getItem("b2MusicModel") === "high" ? "high" : "";   // the model for new takes: a choice of this computer, like its model files
const mSess = Date.now().toString(36);   // so a track joined again under the same name is not taken from the browser's cache
const mstat = (text, err) => { const m = $("mstat"); m.textContent = m.title = text || ""; m.classList.toggle("err", !!err); };
const mclock = v => { v = Math.max(0, Math.round(v * 10) / 10); const m = Math.floor(v / 60), r = Math.round((v - m * 60) * 10) / 10; return m + ":" + (r < 10 ? "0" : "") + r; };   // 64.5 -> 1:04.5
const cssv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const MI = {
  play: '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"></path></svg>',
  pause: '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"></path></svg>',
  play12: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"></path></svg>',
  pause12: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"></path></svg>',
  chev: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg>',
  dots: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6"></circle><circle cx="12" cy="12" r="1.6"></circle><circle cx="19" cy="12" r="1.6"></circle></svg>',
  check: '<svg class="ck" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4 10-10"></path></svg>',
  plus: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12h14M12 5v14"></path></svg>',
  home: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5 5h2.6v14H5zM19 5v14L8.5 12z"></path></svg>',
  pic: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="m3 16 5-5 4 4 3-3 6 6"></path><circle cx="15.5" cy="9.5" r="1.5"></circle></svg>'
};

/* the track: what plays under the film */
const mFile = () => !!board.music_base;  // a finished track; the parts that are not endings are then not heard
function mTrackCard() {
  const opts = tracks.filter(f => f !== SONGF), mb = $("mbase"), base = board.music_base || "";   // any track of the music folder except the one joining writes
  if (base && !opts.includes(base)) opts.unshift(base);
  mb.textContent = ""; for (const f of opts) { const o = el("option"); o.value = f; o.textContent = f.replace("music/", ""); mb.append(o); }
  mb.value = base || (opts.includes(mBaseWas) ? mBaseWas : opts[0] || "");
  $("mbyparts").checked = !base; $("mbyfile").checked = !!base; $("mbyfile").disabled = !opts.length;
  $("mbyfile").closest("label").title = opts.length ? "" : "There is no track in the film's music folder.";
  mb.hidden = $("hear").hidden = !base;
}
function mUnder(base) {                  // the parts (""), or a finished track
  if (base === (board.music_base || "")) return;
  if (board.music_base) mBaseWas = board.music_base;
  remember(); held = null; board.music_base = base; saveBoard(true); musicPanel(); rejoin();
}
$("mbyparts").onchange = () => mUnder("");
$("mbyfile").onchange = () => mUnder($("mbase").value);
$("mbase").onchange = () => mUnder($("mbase").value);
$("hear").onclick = () => { const f = board.music_base; if (!f) return; if (!pv.paused && pv.dataset.f === f) return pv.pause(); mSrc(f, mSess); pv.play().catch(() => {}); };

/* tempo and model */
function tempoNote() {
  $("bpm").value = Math.round(board.bpm); $("bpb").value = board.beats_per_bar;
  $("barnote").textContent = "A bar is " + fmt(barLen()) + " s, the film " + fmt(film() / barLen()) + " bars. Cuts on the Board snap to them.";
}
for (const [id, key, lo, hi] of [["bpm", "bpm", 20, 300], ["bpb", "beats_per_bar", 1, 12]]) $(id).onchange = () => {
  const v = clamp(Math.round(+$(id).value) || board[key], lo, hi);
  if (v !== board[key]) { remember(); held = null; board[key] = v; saveBoard(true); }
  tempoNote(); mTimeline();
};
function mModel() { $("mfast").setAttribute("aria-pressed", String(mq !== "high")); $("mhq").setAttribute("aria-pressed", String(mq === "high")); }
for (const [id, v] of [["mfast", ""], ["mhq", "high"]]) $(id).onclick = () => { mq = v; localStorage.setItem("b2MusicModel", v); mModel(); musicPanel(); };

/* listening: the film's music from the playhead, a take, or the finished track. One player for all of them */
function mSrc(f, v) { if (pv.dataset.f === f && pv.dataset.v === String(v || "")) return; pv.dataset.f = f; pv.dataset.v = String(v || ""); pv.src = "/file/" + f + (v ? "?v=" + v : ""); }
function mPlay(from) {                   // the film's music from the playhead (once more pauses it), or from a time
  if (!board.music) return mstat(mFile() ? "Choose a finished track." : "No part has a take yet: nothing plays under the film.");
  if (from == null && !pv.paused && pv.dataset.f === board.music) return pv.pause();
  if (from != null) mt = from; else if (mt >= film() - 0.05) mt = 0;
  mSrc(board.music, mSess + "-" + mVer); pv.currentTime = mt; pv.play().catch(() => {}); mHead();
}
function mTake(p, f) {                   // a take of a part; once more pauses it
  mHeard = { id: p.id, f }; mSel = p.id;
  if (!pv.paused && pv.dataset.f === f) return pv.pause();
  mSrc(f); pv.play().catch(() => {}); musicPanel();
}
function mHead() { const F = film(), ph = $("mph"); if (ph) ph.style.left = (F ? clamp(mt / F, 0, 1) * 100 : 0) + "%"; $("mtime").textContent = mclock(Math.floor(mt)) + " / " + mclock(F); }
function mSync() {                       // play or pause, wherever it shows
  const on = f => !!f && !pv.paused && pv.dataset.f === f, fm = on(board.music);
  $("mplay").innerHTML = fm ? MI.pause12 : MI.play12; $("mplay").setAttribute("aria-label", fm ? "Pause the film's music" : "Play the film's music");
  $("hear").innerHTML = on(board.music_base) && !fm ? MI.pause12 : MI.play12;
  for (const b of $("mparts").querySelectorAll(".mtake")) {
    const p = on(b.dataset.file); b.classList.toggle("play", p); b.querySelector(".pi").innerHTML = p ? MI.pause : MI.play;
    b.setAttribute("aria-label", (p ? "Pause take " : "Listen to take ") + b.dataset.n + (b.classList.contains("use") ? ", in use" : "")); if (!p) b.style.background = "";
  }
  if (!pv.paused) mLoop();
}
function mStep() {                       // while something plays: the playhead, or how far into the take it is
  if (pv.dataset.f === board.music) { mt = pv.currentTime; if (mt >= film() && !pv.paused) { mt = film(); pv.pause(); } mHead(); }
  else { const b = $("mparts").querySelector(".mtake.play"); if (b && pv.duration) { const k = (pv.currentTime / pv.duration * 100).toFixed(1); b.style.background = "linear-gradient(90deg, var(--track) " + k + "%, transparent " + k + "%)"; } }
}
function mLoop() { cancelAnimationFrame(mRaf); const step = () => { if (pv.paused) return; mStep(); mRaf = requestAnimationFrame(step); }; mRaf = requestAnimationFrame(step); }   // smooth while the page is in sight
pv.addEventListener("timeupdate", () => { if (!pv.paused) mStep(); });   // and on without it
pv.addEventListener("play", mSync); pv.addEventListener("pause", mSync);
pv.addEventListener("ended", () => { if (pv.dataset.f === board.music) { mt = film(); mHead(); } });
$("mplay").onclick = () => mPlay();

/* the time line: the shots with their pictures, and the music rows under them. Every part is a clip on a row, as in a
   music program: it moves along the film and into another row, its ends make it shorter or longer, and with Alt its
   take slides under it, so that another stretch of the take plays. Clips in a row follow one another; the rows play
   together. A clip's start and end snap to the cuts or to the bar lines. A clip keeps its time in the film when the
   cuts on the Board change. */
const MROW = 48, MROWS = 5;              // the height of a music row (px); the most rows
let mDrag = null, mLater = false, mSnap = localStorage.getItem("b2MusicSnap") === "bars" ? "bars" : "cuts";   // the clip in hand; a time line to draw once it is let go; what clips snap to
const mWaves = new Map(), mWaveNow = new Map();   // sound file -> a promise of { pk: its loudness, 100 steps a second, dur, end: where it has died away }, and the same once it is read
function fileWave(f) {
  if (!mWaves.has(f)) mWaves.set(f, (async () => {
    const buf = await new OfflineAudioContext(1, 1, SR).decodeAudioData(await (await fetch("/file/" + f)).arrayBuffer());
    const d = buf.getChannelData(0), n = Math.max(1, Math.min(6000, Math.ceil(buf.duration * 100))), stp = d.length / n, pk = new Float32Array(n);
    let mx = 0; for (let k = 0; k < n; k++) { let m = 0; for (let j = Math.floor(k * stp), e = Math.floor((k + 1) * stp); j < e; j++) { const v = Math.abs(d[j]); if (v > m) m = v; } pk[k] = m; if (m > mx) mx = m; }
    let i = n - 1; while (i > 0 && pk[i] < 0.02 * mx) i--;   // where it has died away
    const w = { pk, dur: buf.duration, end: (i + 1) / n * buf.duration }; mWaveNow.set(f, w); return w;
  })().catch(() => null));
  return mWaves.get(f);
}
function mDraw(cv, pk, dur, a, b) {      // the loudness of a sound from a to b seconds, across a clip
  const c = cv.parentNode, dpr = devicePixelRatio || 1, w = Math.max(1, Math.round(cv.clientWidth * dpr)), h = Math.max(1, Math.round(cv.clientHeight * dpr));
  cv.width = w; cv.height = h; if (!pk || !dur || b <= a) return;
  const x = cv.getContext("2d"), ghost = c.classList.contains("mghost"), on = ghost || c.classList.contains("on"), per = pk.length / dur;
  x.fillStyle = cssv(on ? "--acc" : "--text"); x.globalAlpha = ghost ? .35 : on ? .5 : c.classList.contains("base") ? .1 : .14;
  for (let px = 0; px < w; px++) {
    const t0 = a + (b - a) * px / w, t1 = a + (b - a) * (px + 1) / w; if (t1 <= 0) continue; if (t0 >= dur) break;
    let m = 0; for (let k = Math.max(0, Math.floor(t0 * per)), e = Math.max(k + 1, Math.floor(t1 * per)); k < e && k < pk.length; k++) if (pk[k] > m) m = pk[k];
    const hh = Math.max(dpr, m * (h - 6 * dpr)); x.fillRect(px, (h - hh) / 2, 1, hh);
  }
}
function mClipWave(cv, p) {              // the stretch of its take that a clip plays
  if (!cv || !p.pick) return;
  const go = w => { if (w && cv.isConnected) mDraw(cv, w.pk, w.dur, p.off || 0, (p.off || 0) + Math.min(p.len, film() - p.t)); };
  const w = mWaveNow.get(p.pick); if (w) go(w); else fileWave(p.pick).then(go);
}
async function mMini(cv, f) {            // a take's loudness in ten strokes
  const w = await fileWave(f); if (!w || !cv.isConnected) return;
  const dpr = devicePixelRatio || 1; cv.width = 38 * dpr; cv.height = 14 * dpr; const x = cv.getContext("2d"); x.scale(dpr, dpr);
  let mx = 0; for (const v of w.pk) if (v > mx) mx = v;
  x.strokeStyle = getComputedStyle(cv).color; x.globalAlpha = .7; x.lineWidth = 1.6; x.lineCap = "round";
  for (let k = 0; k < 10; k++) {
    let m = 0; for (let i = Math.floor(k * w.pk.length / 10), e = Math.floor((k + 1) * w.pk.length / 10); i < e; i++) if (w.pk[i] > m) m = w.pk[i];
    const hh = 2 + (mx ? m / mx : 0) * 9, X = 2 + k * 3.7; x.beginPath(); x.moveTo(X, 7 - hh / 2); x.lineTo(X, 7 + hh / 2); x.stroke();
  }
}

/* the parts as clips: t and len are where a clip starts in the film and how long it is, row its music row, off where in
   its take it begins */
const mCuts = () => { let a = 0; return board.shots.map(s => { const x = a; a += s.dur; return x; }); };   // where each shot starts in the film
const mLaid = p => typeof p.t === "number" && typeof p.len === "number";   // a part from before the rows is not a clip yet
const mRowCount = () => clamp(Math.max(board.music_rows || 2, ...board.parts.filter(mLaid).map(p => (p.row || 0) + 1)), 1, MROWS);
const mOthers = (p, row) => board.parts.filter(o => o !== p && mLaid(o) && (o.row || 0) === row);
const mFree = (p, row, s, len) => mOthers(p, row).every(o => s >= o.t + o.len - 1e-6 || s + len <= o.t + 1e-6);
const mSound = p => { const w = p.pick && mWaveNow.get(p.pick); return w ? w.end : Infinity; };   // how long its take sounds; no end for a part without a take, or one not read yet
const mFin = p => p.from === "end" && isFinite(mSound(p)) && (p.off || 0) + p.len >= mSound(p) - 0.15;   // an ending whose last chord is in its clip
const mShotIn = time => { let i = 0; mCuts().forEach((x, k) => { if (x <= time + 1e-6) i = k; }); return i; };
const mOnCut = time => Math.abs(mCuts()[mShotIn(time)] - time) < 0.01;
function mFromName(time) {               // where a clip starts: a shot's name on its cut, "bar 6" on a bar line, else the time
  if (mOnCut(time)) return board.shots[mShotIn(time)].name;
  const b = time / barLen(); return Math.abs(b - Math.round(b)) < 0.01 ? "bar " + (Math.round(b) + 1) : mclock(time);
}
function mRowFor(p, s, len, prefer) {    // a row with room from s on: the one it prefers, else the first, else a new one; -1: none
  const n = mRowCount();
  if (prefer != null && prefer < n && mFree(p, prefer, s, len)) return prefer;
  for (let r = 0; r < n; r++) if (mFree(p, r, s, len)) return r;
  return n < MROWS ? n : -1;
}
const mUseRow = r => { if (r >= mRowCount()) board.music_rows = r + 1; };   // a clip put into a new row: the row stays
function mLay() {                        // parts from before the rows start with their shot and run until the next part: they become clips. True if any did
  const old = board.parts.filter(p => !mLaid(p)); if (!old.length) return false;
  const st = mCuts(), F = film(), none = !board.parts.some(mLaid), at = p => { const i = board.shots.findIndex(s => s.id === p.at); return i < 0 ? 0 : st[i]; };
  const list = old.map(p => ({ p, start: at(p), over: p.from === "end" })).sort((a, b) => a.over - b.over || a.start - b.start), on = list.filter(q => !q.over);
  for (const q of list) {                // the music first; then the endings, over it to the end of the film
    const nx = q.over ? null : on.find(o => o.start > q.start + 0.05), p = q.p;
    p.t = Math.min(q.start, Math.max(0, F - 0.25)); p.len = Math.max(0.25, (nx ? nx.start : F) - p.t);
    const r = mRowFor(p, p.t, p.len, q.over ? 1 : 0); p.row = r < 0 ? 0 : r; mUseRow(p.row);
  }
  if (none) board.music_rows = Math.min(MROWS, Math.max(...board.parts.map(p => p.row + 1)) + 1);   // and an empty row to put more music into
  return true;
}
async function mAutoOff(p) {             // where in its take a clip begins: after a quiet start, at its fullest passage, or so that its last chord ends the clip. False: the take was shorter than the clip, which is now as long as its take
  const w = p.pick && await fileWave(p.pick); if (!w) { p.off = 0; return true; }
  const bar = barLen(), per = w.pk.length / w.dur, se = w.end, fits = p.len <= se + 0.05;
  if (!fits) {                           // an ending keeps where it ends, any other clip where it starts
    const cut = p.len - Math.max(0.25, se); p.len -= cut;
    if (p.from === "end" && mLaid(p)) { p.t += cut; const s = board.shots[mShotIn(p.t)]; if (s) p.at = s.id; }
  }
  if (p.from === "end") { p.off = Math.max(0, se - p.len); return fits; }
  const loud = (a, b) => { let v = 0, n = 0; for (let k = Math.floor(a * per), e = Math.min(w.pk.length, Math.floor(b * per)); k < e; k++) { v += w.pk[k] * w.pk[k]; n++; } return n ? Math.sqrt(v / n) : 0; };
  const cand = []; for (let t0 = p.from === "full" ? 2 * bar : 0; t0 <= se - p.len - 6; t0 += bar) cand.push(t0);   // on a bar line of the piece, away from its fade-out
  if (!cand.length) cand.push(0);
  const lv = cand.map(t0 => loud(t0, t0 + p.len)), ref = Math.max(...lv), s0 = p.from === "full" ? cand[lv.indexOf(ref)] : cand.find(t0 => loud(t0, t0 + bar) > 0.35 * ref);
  p.off = Math.min(s0 === undefined ? cand[0] : s0, Math.max(0, se - p.len)); return fits;
}
async function mEnsure() {               // every part a clip, and every take's place in its clip found. True if something changed
  let ch = mLay();
  for (const p of board.parts) if (p.pick && typeof p.off !== "number") { await mAutoOff(p); ch = true; }
  if (ch) saveBoard();
  return ch;
}
function mSpans() {                      // the clips in film order: { p, start, len, row, over }; a clip that runs past the end of the film is cut there
  const F = film();
  return board.parts.filter(mLaid).map(p => ({ p, start: p.t, len: Math.min(p.len, F - p.t), row: p.row || 0, over: p.from === "end" }))
    .filter(q => q.len > 0.05).sort((a, b) => a.start - b.start || a.row - b.row);
}

function mTimeline() {
  if (mDrag) { mLater = true; return; }   // the clip in hand keeps its place on the page until it is let go
  const box = $("mtracks"), F = film(), fa = document.activeElement;   // what has the keyboard keeps it when the time line is drawn anew
  const keep = fa && box.contains(fa) && fa.dataset.grip ? [box, '[data-id="' + CSS.escape(fa.dataset.id) + '"][data-grip="' + fa.dataset.grip + '"]'] : fa && fa.classList.contains("maddrow") ? [$("mlabs"), ".maddrow"] : null;
  box.textContent = ""; $("mlabs").textContent = ""; if (!board || !F) return;
  const W = box.clientWidth || 600, bar = barLen(), nb = Math.ceil(F / bar - 1e-6), pxb = W * bar / F, pc = v => clamp(v / F, 0, 1) * 100 + "%";
  const every = [1, 2, 4, 8, 16, 32, 64].find(k => pxb * k >= 24) || 128, lines = [1, 2, 4, 8, 16, 32, 64].find(k => pxb * k >= 6) || 128;   // bar numbers far enough apart to read; lines not too close
  const n = mRowCount(), base = mFile(), st = mCuts(), row = h => { const d = el("div", "mtr"); d.style.height = h + "px"; box.append(d); return d; };
  const grid = el("div", "mgrid"); for (let k = lines; k < nb; k += lines) { const i = el("i"); i.style.left = pc(k * bar); grid.append(i); } box.append(grid);   // under the pictures and the clips
  const nums = row(18), pics = row(52);
  for (let k = 0; k < nb; k += every) { const s = el("span", "mbarn"); s.textContent = k + 1; s.style.left = pc(k * bar); nums.append(s); }
  board.shots.forEach((s, i) => {
    const b = bestOf(s), bu = b && (b.x ? thumbOf(b.x) : b.url), d = el("div", "mshot"), nm = el("span", "mtname");
    d.style.left = pc(st[i]); d.style.width = pc(s.dur); d.title = s.name; nm.textContent = s.name; d.append(nm);
    if (bu) d.style.backgroundImage = 'url("' + bu + '")'; pics.append(d);
  });
  if (base) {                            // a finished track under it all, as long as the film
    const w = el("div", "mclipw"), c = el("div", "mclip base"), cv = el("canvas"), b = el("b"), name = board.music_base.replace("music/", "");
    w.style.left = "0%"; w.style.width = "100%"; c.title = name + ": the finished track. Only the endings are heard over it"; b.textContent = name; c.append(cv, b); w.append(c); row(MROW).append(w);
    fileWave(board.music_base).then(x => { if (x && cv.isConnected) mDraw(cv, x.pk, x.dur, 0, F); });
  }
  const rows = el("div"); rows.id = "mrows"; rows.style.height = n * MROW + "px"; box.append(rows);
  for (let r = 0; r < n; r++) { const i = el("i", "mrow" + (r % 2 ? " alt" : "")); i.style.top = r * MROW + "px"; rows.append(i); }
  const clips = mSpans().map(q => { const w = mClip(q.p); rows.append(w); return [w, q.p]; });
  for (const [w, p] of clips) mClipWave(w.querySelector("canvas"), p);
  const ph = el("div"); ph.id = "mph"; box.append(ph); mHead(); mLabels(n, base);
  const g = keep && keep[0].querySelector(keep[1]); if (g) g.focus({ preventScroll: true });
}
function mLabels(n, base) {              // the rows' names; an empty row can go, and there can be another
  const L = $("mlabs"), lab = (h, text) => { const s = el("span"); s.style.height = h + "px"; s.textContent = text; L.append(s); return s; };
  lab(18, ""); lab(52, "Film"); if (base) lab(MROW, "Track");
  for (let r = 0; r < n; r++) {
    const s = lab(MROW, "Music " + (r + 1));
    if (n > 1 && !board.parts.some(p => mLaid(p) && (p.row || 0) === r)) {
      const x = el("button", "mrx"); x.innerHTML = CROSS; x.title = "Take this empty row away"; x.setAttribute("aria-label", "Take away music row " + (r + 1));
      x.onclick = () => { for (const p of board.parts) if (mLaid(p) && p.row > r) p.row--; board.music_rows = n - 1; saveBoard(); musicPanel(); };
      s.append(x);
    }
  }
  if (n < MROWS) {
    const a = el("button", "txt maddrow"); a.innerHTML = MI.plus; a.append("Row"); a.title = "Another music row: its music plays at the same time as the others";
    a.onclick = () => { board.music_rows = n + 1; saveBoard(); musicPanel(); }; L.append(a);
  }
}
function mClip(p) {                      // a part's clip, and its two ends to take in hand
  const F = film(), end = p.t + p.len, out = mFile() && p.from !== "end", w = el("div", "mclipw" + (out ? " out" : "") + (mFin(p) ? " fin" : ""));
  const c = el("button", "mclip" + (p.pick ? "" : " empty") + (p.id === mSel ? " on" : "")), b = el("b");
  w.dataset.id = c.dataset.id = p.id; c.dataset.grip = "move";
  w.style.left = clamp(p.t / F, 0, 1) * 100 + "%"; w.style.width = clamp(Math.min(p.len, F - p.t) / F, 0, 1) * 100 + "%"; w.style.top = (p.row || 0) * MROW + "px";
  b.textContent = p.name + (p.pick ? "" : " · no take yet"); c.append(el("canvas"), b, el("i", "mfinbar"));
  c.title = p.name + " · " + mclock(p.t) + " – " + mclock(end) + (out ? " · not heard under the finished track" : "") + "\nDrag to move it, also into another row. Drag an end to make it shorter or longer. Alt and drag: another stretch of its take. Double-click: its part";
  c.setAttribute("aria-label", p.name + ", " + mclock(p.t) + " to " + mclock(end) + ", music row " + ((p.row || 0) + 1) + ". The arrow keys move it, up and down into another row; with Alt, another stretch of its take plays.");
  c.onclick = e => { if (e.detail) return; mSel = p.id; mMark(); mt = p.t; mHead(); if (!pv.paused && pv.dataset.f === board.music) pv.currentTime = mt; };   // Enter: the part in hand, and the playhead at its start
  w.append(c);
  for (const k of ["trimL", "trimR"]) {
    const g = el("button", "mtrim " + (k === "trimL" ? "l" : "r")); g.dataset.id = p.id; g.dataset.grip = k;
    g.title = k === "trimL" ? "Drag to make it start earlier or later" : "Drag to make it end earlier or later";
    g.setAttribute("aria-label", (k === "trimL" ? "Start of " + p.name + ", " + mclock(p.t) : "End of " + p.name + ", " + mclock(end)) + ". The arrow keys move it.");
    w.append(g);
  }
  for (const g of w.querySelectorAll("button")) g.onkeydown = e => mKey(e, g.dataset.grip, p);
  return w;
}
function mRepaint() { mTimeline(); for (const c of $("mparts").querySelectorAll(".mtake canvas")) mMini(c, c.parentNode.dataset.file); }   // other colours: the drawn sound takes them on
function mMark() {                       // the part in hand: its card and its clip lit
  for (const a of $("mparts").querySelectorAll("article[data-id]")) a.classList.toggle("on", a.dataset.id === mSel);
  for (const c of $("mtracks").querySelectorAll("button.mclip")) {
    const on = c.dataset.id === mSel; if (c.classList.contains("on") === on) continue;
    c.classList.toggle("on", on); const p = board.parts.find(o => o.id === c.dataset.id); if (p) mClipWave(c.querySelector("canvas"), p);
  }
}

/* moving clips: with the mouse, or with the arrow keys */
function mTargets() {                    // where a clip may start or end: the cuts or every bar line, and the start and the end of the film
  const F = film(), a = [0];
  if (mSnap === "bars") { const bar = barLen(); for (let x = bar; x < F - 1e-6; x += bar) a.push(x); } else a.push(...mCuts().slice(1));
  a.push(F); return a;
}
function mCands(kind, p, row) {          // the places a drag may land, in order
  const F = film(), bar = Math.min(barLen(), F), tg = mTargets(), others = mOthers(p, row), eps = 1e-6, end = p.t + p.len, out = [];
  const se = mSound(p), t0 = p.t - (p.pick ? p.off || 0 : 0), take = !!p.pick && isFinite(se);   // where its take begins in the film
  if (kind === "move") {
    const raw = tg.concat(tg.map(x => x - p.len)); for (const o of others) raw.push(o.t - p.len, o.t + o.len);
    for (const s of raw) if (s >= -eps && s + p.len <= F + eps && mFree(p, row, s, p.len)) out.push(s);
  } else if (kind === "trimL") {         // not before its take begins, not into the clip before it, a bar long at least
    let lo = take ? Math.max(0, t0) : 0; for (const o of others) if (o.t + o.len <= p.t + eps) lo = Math.max(lo, o.t + o.len);
    const raw = tg.concat(take ? [t0] : [], others.map(o => o.t + o.len));
    for (const s of raw) if (s >= lo - eps && s <= end - bar + eps) out.push(s);
  } else {                               // the end: not past where its take has died away, not into the clip after it
    let hi = take ? Math.min(F, t0 + se) : F; for (const o of others) if (o.t >= end - eps) hi = Math.min(hi, o.t);
    const raw = tg.concat(take ? [t0 + se] : [], others.map(o => o.t));
    for (const x of raw) if (x <= hi + eps && x >= p.t + bar - eps) out.push(x);
  }
  const seen = new Set(); return out.map(v => Math.round(v * 1000) / 1000).filter(v => !seen.has(v) && seen.add(v)).sort((a, b) => a - b);
}
const mNearest = (list, v) => list.length ? list.reduce((a, x) => Math.abs(x - v) < Math.abs(a - v) ? x : a, list[0]) : null;
function mApply(kind, p, v, row) {
  if (kind === "move") { p.t = v; p.row = row; }
  else if (kind === "trimL") { const d = v - p.t; p.t = v; p.len -= d; if (p.pick) p.off = Math.max(0, (p.off || 0) + d); }   // its music stays where it is in the film
  else p.len = v - p.t;
  p.at = board.shots[mShotIn(p.t)].id;   // the shot it starts in
}
$("mtracks").addEventListener("pointerdown", e => {   // a clip or one of its ends: taken in hand. Elsewhere the playhead goes there
  if (e.button !== 0) return; if (mDrag) mUp();
  const r = $("mtracks").getBoundingClientRect(), F = film(); if (!F || !r.width) return;
  const time = clamp((e.clientX - r.left) / r.width * F, 0, F), g = e.target.closest("[data-grip]"), p = g && board.parts.find(o => o.id === g.dataset.id);
  if (p) {
    try { g.setPointerCapture(e.pointerId); } catch (x) {}
    mDrag = { kind: g.dataset.grip === "move" && e.altKey ? "slip" : g.dataset.grip, p, x0: e.clientX, y0: e.clientY, w: r.width, time, t0: p.t, end0: p.t + p.len, row0: p.row || 0, off0: p.off || 0, moved: false };
    if (mSel !== p.id) { mSel = p.id; mMark(); }
    return;
  }
  mt = time; mHead(); if (!pv.paused && pv.dataset.f === board.music) pv.currentTime = time;
});
function mMove(e) {
  const d = mDrag; if (!d) return;
  if (e.buttons === 0) return mUp();
  const dx = e.clientX - d.x0, dy = e.clientY - d.y0, p = d.p;
  if (!d.moved) {
    if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
    if (d.kind === "slip" && !(p.pick && isFinite(mSound(p)))) return;   // no take to slide, or not read yet
    d.moved = true; remember(); held = null;
  }
  const F = film(), ds = dx / d.w * F, first = !$("mtip");
  if (d.kind === "slip") p.off = clamp(Math.round((d.off0 - ds) / beat()) * beat(), 0, Math.max(0, mSound(p) - p.len));   // in whole beats, so it stays on the beat
  else if (d.kind === "move") {
    let r = clamp(d.row0 + Math.round(dy / MROW), 0, mRowCount() - 1), v = mNearest(mCands("move", p, r), d.t0 + ds);
    if (v == null) { r = p.row || 0; v = mNearest(mCands("move", p, r), d.t0 + ds); }   // no room in that row: it stays in its own
    if (v != null) mApply("move", p, v, r);
  } else { const v = mNearest(mCands(d.kind, p, p.row || 0), (d.kind === "trimL" ? d.t0 : d.end0) + ds); if (v != null) mApply(d.kind, p, v, p.row || 0); }
  mHand(first);
}
function mHand(first) {                  // the clip in hand where it is now: a tip says where, a line marks the edge that moves, and the whole take shows while it slides
  const d = mDrag, p = d.p, F = film(), pc = v => clamp(v / F, 0, 1) * 100 + "%", rows = $("mrows"), w = rows && rows.querySelector('.mclipw[data-id="' + p.id + '"]'); if (!w) return;
  const end = p.t + p.len, r = p.row || 0, at = v => clamp(v / F * 100, 9, 91) + "%";
  w.style.left = pc(p.t); w.style.width = pc(Math.min(p.len, F - p.t)); w.style.top = r * MROW + "px"; w.classList.toggle("fin", mFin(p)); mClipWave(w.querySelector("canvas"), p);
  if (first) {
    w.querySelector(".mclip").classList.toggle("grab", d.kind === "move");
    for (const g of w.querySelectorAll(".mtrim")) g.classList.toggle("on", g.dataset.grip === d.kind);
    const tip = el("span"); tip.id = "mtip"; rows.append(tip);
    if (d.kind === "slip") {
      const b = el("div"), g = el("div", "mghost"), cv = el("canvas"), wv = mWaveNow.get(p.pick); b.id = "mghostbox"; g.append(cv); b.append(g); rows.append(b);
      g.style.width = wv.dur / F * 100 + "%"; mDraw(cv, wv.pk, wv.dur, 0, wv.dur);
    } else { const g = el("i"); g.id = "mguide"; $("mtracks").append(g); }
  }
  const tip = $("mtip"); tip.style.top = r * MROW - 22 + "px";
  if (d.kind === "slip") {
    const g = rows.querySelector(".mghost"); g.style.left = (p.t - (p.off || 0)) / F * 100 + "%"; g.style.top = r * MROW + "px";
    tip.style.left = at(p.t + p.len / 2); tip.textContent = "plays " + mclock(p.off) + " – " + mclock(p.off + p.len) + " of its take";
    return;
  }
  const x = d.kind === "trimR" ? end : p.t, fr = mFromName(p.t); $("mguide").style.left = pc(x); tip.style.left = at(d.kind === "move" ? p.t + p.len / 2 : x);
  tip.textContent = d.kind === "move" ? p.name + " · " + mclock(p.t) + " – " + mclock(end) + " · Music " + (r + 1)
    : d.kind === "trimL" ? (mOnCut(p.t) ? "from " + fr : (fr.startsWith("bar ") ? fr + " · " : "") + "in " + board.shots[mShotIn(p.t)].name) + " · " + mclock(p.t)
    : "to " + mclock(end) + (end >= F - 1e-3 ? " · the end of the film" : mOnCut(end) ? " · the cut to " + board.shots[mShotIn(end)].name : "");
}
function mUp() {                         // the clip let go: saved, and joined again. Not moved: a click, and the playhead goes there
  const d = mDrag; if (!d) return; mDrag = null;
  for (const id of ["mtip", "mguide", "mghostbox"]) { const x = $(id); if (x) x.remove(); }
  if (d.moved) { mLater = false; saveBoard(); musicPanel(); rejoin(); return; }
  mt = d.time; mHead(); if (!pv.paused && pv.dataset.f === board.music) pv.currentTime = mt;
  if (mLater) { mLater = false; mTimeline(); }
}
$("mtracks").addEventListener("pointermove", mMove);
for (const k of ["pointerup", "pointercancel", "lostpointercapture"]) $("mtracks").addEventListener(k, mUp);
$("mtracks").addEventListener("dblclick", e => {   // a double-click on a clip goes to its part
  const c = e.target.closest(".mclip"), a = c && c.dataset.id && $("mparts").querySelector('article[data-id="' + c.dataset.id + '"]'); if (!a) return;
  a.scrollIntoView({ block: "center", behavior: "smooth" }); const ta = a.querySelector("textarea"); if (ta) ta.focus({ preventScroll: true });
});
function mKey(e, grip, p) {              // the arrow keys: to the next place it may go; up and down into another row; with Alt, another stretch of its take
  const dir = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0, vert = grip === "move" && (e.key === "ArrowUp" || e.key === "ArrowDown");
  if (!dir && !vert) return; e.preventDefault(); if (mDrag) return;
  if (vert) {
    const r = (p.row || 0) + (e.key === "ArrowUp" ? -1 : 1); if (r < 0 || r >= mRowCount()) return;
    const v = mNearest(mCands("move", p, r), p.t); if (v == null) return mstat("There is no room for “" + p.name + "” in music row " + (r + 1) + ".");
    remember(); held = null; mApply("move", p, v, r);
  } else if (grip === "move" && e.altKey) {
    if (!p.pick || !isFinite(mSound(p))) return;
    remember(); held = null; p.off = clamp((p.off || 0) - dir * beat(), 0, Math.max(0, mSound(p) - p.len));
  } else {
    const cur = grip === "trimR" ? p.t + p.len : p.t, list = mCands(grip, p, p.row || 0).filter(v => dir > 0 ? v > cur + 1e-6 : v < cur - 1e-6); if (!list.length) return;
    remember(); held = null; mApply(grip, p, dir > 0 ? list[0] : list[list.length - 1], p.row || 0);
  }
  mSel = p.id; saveBoard(); musicPanel(); rejoin();
  const g = $("mtracks").querySelector('[data-id="' + p.id + '"][data-grip="' + grip + '"]'); if (g) g.focus();
}
function mSnapUI() { $("msnapc").setAttribute("aria-pressed", String(mSnap === "cuts")); $("msnapb").setAttribute("aria-pressed", String(mSnap === "bars")); }
for (const [id, v] of [["msnapc", "cuts"], ["msnapb", "bars"]]) $(id).onclick = () => { mSnap = v; localStorage.setItem("b2MusicSnap", v); mSnapUI(); };
function mHome() { mt = 0; if (!pv.paused && pv.dataset.f === board.music) pv.currentTime = 0; mHead(); }   // back to the start of the film; what plays goes on from there
$("mhome").innerHTML = MI.home; $("mhome").onclick = mHome;

async function musicRefresh() {
  if (!board.music_base && board.music && board.music !== SONGF) board.music_base = board.music;   // a track chosen before the page had two ways: it is the finished track under the parts
  try { const j = await (await fetch("/api/music_parts")).json(); mfiles = j.parts || {}; mkeys = j.keys || []; } catch (e) {}
  musicPanel();
  if (await mEnsure()) musicPanel();     // where each take begins in its clip, once the takes are read
}
const mFit = ta => { if (!ta.offsetParent) return; ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px"; };   // a field as tall as its text
function mKeep() {                       // the field being typed in, to find it again after the parts are drawn anew
  const a = document.activeElement, art = a && a.dataset && a.dataset.f && $("mparts").contains(a) && a.closest("article");
  return art ? { id: art.dataset.id, f: a.dataset.f, s0: a.selectionStart, s1: a.selectionEnd } : null;
}
function mBack(k) {
  const art = k && $("mparts").querySelector('article[data-id="' + k.id + '"]'), x = art && art.querySelector('[data-f="' + k.f + '"]'); if (!x) return;
  x.focus({ preventScroll: true }); if (k.s0 != null) try { x.setSelectionRange(k.s0, k.s1); } catch (e) {}
}
function mShotMenu(m, cur, go) {         // the shots to start with, and where each starts
  m.classList.add("smenu", "mshots"); const st = mCuts();
  board.shots.forEach((s, i) => {
    const b = el("button", "txt"), n = el("span"), tm = el("span", "mst"); n.textContent = s.name; tm.textContent = mclock(st[i]); b.append(n, tm);
    b.setAttribute("aria-pressed", String(s.id === cur)); b.onclick = () => { closePop(); go(s.id); }; m.append(b);
  });
}
function mChip(id, text, title) { const b = el("button", "mchip"); b.id = id; b.append(text); b.insertAdjacentHTML("beforeend", MI.chev); b.title = title; b.setAttribute("aria-haspopup", "menu"); return b; }
function mStartAt(p, x) {                // the clip moved to start at a cut: in its own row if there is room, else in the first row that has some
  const len = Math.max(0.25, Math.min(p.len, film() - x)), r = mRowFor(p, x, len, p.row || 0);
  if (r < 0) return mstat("There is no room from " + mFromName(x) + " on in any music row.", true);
  remember(); held = null; p.t = x; p.len = len; p.row = r; mUseRow(r); p.at = board.shots[mShotIn(x)].id;
  saveBoard(); musicPanel(); rejoin();
}
async function mRingOut(p) {             // an ending: its clip ends with the film, and its take's last chord with its clip. Once more: an ordinary part again, where it is
  if (mbusy) return mstat("Still working on the last request…");
  if (p.from === "end") { remember(); held = null; p.from = "start"; saveBoard(); musicPanel(); rejoin(); return; }
  const F = film(), len = Math.min(p.len, F), r = mRowFor(p, F - len, len, p.row || 0);
  if (r < 0) return mstat("There is no room at the end of the film in any music row.", true);
  remember(); held = null; p.from = "end"; p.t = F - len; p.len = len; p.row = r; mUseRow(r);
  if (p.pick) { await mAutoOff(p); p.t = Math.max(0, F - p.len); }   // a take shorter than the clip: the clip still ends with the film
  p.at = board.shots[mShotIn(p.t)].id; saveBoard(); musicPanel(); rejoin();
}
function mPart(p, q) {
  const over = p.from === "end", st = mCuts(), si = mShotIn(p.t || 0), shot = board.shots[si];
  const a = el("article", "mpart" + (p.id === mSel ? " on" : "") + (mFile() && !over ? " out" : "")); a.dataset.id = p.id;
  const th = el("button", "th"), b = shot && bestOf(shot), bu = b && (b.x ? thumbOf(b.x) : b.url);
  if (bu) th.style.backgroundImage = 'url("' + bu + '")'; else th.classList.add("none");
  th.title = "Listen to the film's music from here"; th.setAttribute("aria-label", "Listen to the film's music from " + p.name);
  th.onclick = () => { mSel = p.id; mMark(); mPlay(p.t || 0); };
  const body = el("div", "mbody"), hd = el("div", "mhd");
  const name = el("input", "mname"); name.type = "text"; name.maxLength = 40; name.value = p.name; name.spellcheck = false; name.dataset.f = "name"; name.setAttribute("aria-label", "Name of the part");
  name.oninput = () => { p.name = name.value.slice(0, 40); saveBoard(); mTimeline(); };
  name.onblur = () => { if (!name.value.trim()) { p.name = name.value = "Part"; saveBoard(); mTimeline(); } };
  hd.append(name);
  if (over) { const g = el("span", "mtag"); g.textContent = "Ending"; hd.append(g); }
  const from = mChip("mfrom-" + p.id, "from " + mFromName(p.t || 0), "Where this part starts. Its clip can also be dragged");
  from.onclick = () => pop(from, m => mShotMenu(m, mOnCut(p.t || 0) ? shot.id : null, id => { const x = st[board.shots.findIndex(s => s.id === id)]; if (Math.abs(x - p.t) > 1e-3) mStartAt(p, x); }));
  const key = mChip("mkey-" + p.id, p.key || "C major", "Minor keys sound darker, major keys brighter. New takes are made in it.");
  key.onclick = () => pop(key, m => {
    m.classList.add("smenu", "mkeypop");
    for (const k of mkeys) { const x = el("button", "txt"); x.textContent = k; x.setAttribute("aria-pressed", String(k === p.key)); x.onclick = () => { closePop(); p.key = k; saveBoard(); musicPanel(); }; m.append(x); }
  });
  const tm = el("span", "mtimes"); tm.textContent = q ? mclock(q.start) + " – " + mclock(q.start + q.len) + (p.pick ? " · its take from " + mclock(p.off || 0) : "") + (mFile() && !over ? " · not heard under the finished track" : "") : "after the end of the film";   // an ending says so in its tag
  const more = el("button", "ring sm"); more.id = "mmore-" + p.id; more.innerHTML = MI.dots; more.setAttribute("aria-haspopup", "menu"); more.setAttribute("aria-label", "More for " + p.name); more.title = "Where its takes start, ringing out at the end, removing it";
  more.onclick = () => pop(more, m => {
    m.classList.add("smenu");
    const item = (label, on, go, title) => { const x = el("button", "txt"); x.textContent = label; if (on != null) x.setAttribute("aria-pressed", String(on)); if (title) x.title = title; x.onclick = () => { closePop(); go(); }; m.append(x); };
    const set = async v => {               // and the take in use starts there in its clip again
      if (mbusy) return mstat("Still working on the last request…");
      remember(); held = null; p.from = v; if (p.pick) await mAutoOff(p); saveBoard(); musicPanel(); rejoin();
    };
    if (!over) {
      const l = el("div", "lbl"); l.textContent = "Its takes start at"; m.append(l);
      item("their beginning", p.from !== "full", () => set("start"), "Where the piece begins, after a quiet start");
      item("their fullest passage", p.from === "full", () => set("full"), "Where the piece is loudest and fullest");
      m.append(el("hr"));
    }
    item("Ring out at the end of the film", over, () => mRingOut(p), "Its clip ends with the film, and the last chord of its take dies away there");
    m.append(el("hr"));
    item("Remove the part", null, () => { remember(); held = null; board.parts = board.parts.filter(o => o !== p); if (mSel === p.id) mSel = null; saveBoard(); musicPanel(); rejoin(); }, "Take this part off; its takes stay on disk");
  });
  const act = el("span", "mact"); act.append(mLook(p, null), more); hd.append(from, key, tm, act);
  const text = el("textarea", "mtext"); text.rows = 1; text.maxLength = 1000; text.dataset.f = "text"; text.value = p.text || ""; text.placeholder = "Describe the music: instruments, mood, pace.";
  text.setAttribute("aria-label", "How " + p.name + " sounds"); text.oninput = () => { p.text = text.value; mFit(text); saveBoard(); };
  text.readOnly = mLooking === p.id;   // the model is writing it
  const tk = el("div", "mtk"), list = (mfiles[p.id] || []).slice().reverse(), lab = el("span", "tklab");   // the oldest take first
  lab.textContent = list.length ? "Takes" : "No takes yet"; tk.append(lab);
  list.forEach((f, k) => {
    const hq = /hq\.mp3$/.test(f), used = p.pick === f, n = (k + 1) + (hq ? " HQ" : ""), x = el("button", "mtake" + (used ? " use" : ""));
    x.dataset.file = f; x.dataset.n = n; x.innerHTML = '<span class="pi">' + MI.play + '</span><canvas width="38" height="14" aria-hidden="true"></canvas>';
    const lb = el("span"); lb.textContent = n; x.append(lb); if (used) x.insertAdjacentHTML("beforeend", MI.check);
    x.title = (used ? "In use in the film. " : "") + "Click to listen" + (hq ? " (made with the high quality model)" : "");
    x.onclick = () => mTake(p, f); tk.append(x); mMini(x.querySelector("canvas"), f);
    if (!used && mHeard && mHeard.id === p.id && mHeard.f === f) {
      const u = el("button", "txt museit"); u.textContent = "Use it"; u.title = "Use this take in the film";
      u.onclick = async () => {            // and where it begins in the clip, found as for the part's first take
        if (mbusy) return mstat("Still working on the last request…");
        remember(); held = null; p.pick = f; mHeard = null; const fits = await mAutoOff(p); saveBoard(); musicPanel(); rejoin();
        if (!fits) mstat("This take is shorter than the part: “" + p.name + "” now ends at " + mclock(p.t + p.len) + ".");
      };
      const r = el("button", "txt"); r.textContent = "Remove"; r.title = "Take it off the page; its file goes into music/parts/removed";
      r.onclick = () => mRemoveTake(p, f, n); tk.append(u, r);
    }
  });
  const make = el("button", "txt"); make.innerHTML = MI.plus; make.append(mMaking === p.id ? "Making…" : list.length ? "Make 2 more" : "Make 2");
  make.title = "Two more takes of this part, with the " + (mq === "high" ? "high quality" : "fast") + " model"; make.disabled = mMaking === p.id; make.onclick = () => genPart(p, 2);
  const lvl = el("label", "mlvl"), vol = el("input"); vol.type = "range"; vol.min = 20; vol.max = 100; vol.value = Math.round((p.vol == null ? 1 : p.vol) * 100); vol.dataset.f = "vol";
  vol.title = "Its level in the film"; vol.oninput = () => { p.vol = vol.value / 100; saveBoard(); }; vol.onchange = rejoin; lvl.append("Level", vol);
  tk.append(make, el("span", "sp"), lvl);
  body.append(hd, text, tk); a.append(th, body);
  a.addEventListener("focusin", () => { if (mSel !== p.id) { mSel = p.id; mMark(); } });
  return a;
}
function mNew() {                        // the next part: writing its music makes it
  const a = el("article", "mpart mnew"); a.dataset.id = "new";
  const st = mCuts(), begun = board.parts.filter(mLaid).map(p => p.t);   // the first shot that no clip starts with
  const shot = board.shots.find(s => s.id === mNewAt) || board.shots.find((s, i) => !begun.some(x => Math.abs(x - st[i]) < 0.01)) || board.shots[0];
  const th = el("div", "th none"), body = el("div", "mbody"), hd = el("div", "mhd"), name = el("span", "mname"); name.textContent = mNextName();
  const from = mChip("mfrom-new", "from " + shot.name, "The shot the new part starts with");
  from.onclick = () => pop(from, m => mShotMenu(m, shot.id, id => { mNewAt = id; musicPanel(); }));
  const act = el("span", "mact"); act.append(mLook(null, shot)); hd.append(name, from, act);
  const text = el("textarea", "mtext"); text.rows = 1; text.maxLength = 1000; text.dataset.f = "text"; text.placeholder = "Describe the music of a new part: instruments, mood, pace."; text.setAttribute("aria-label", "A new part: how it sounds");
  text.readOnly = mLooking === "new";
  text.oninput = () => { const p = mAdd(shot, text.value); if (!p) return; musicPanel(); mBack({ id: p.id, f: "text", s0: text.value.length, s1: text.value.length }); };
  body.append(hd, text); a.append(th, body); return a;
}
const mNextName = () => { const names = new Set(board.parts.map(p => p.name)); let n = board.parts.length + 1; while (names.has("Part " + n)) n++; return "Part " + n; };
function mAdd(shot, text) {              // a new part from a shot on, until the next part starts, in the first row with room; in the key of the music before it. Null: no room
  const F = film(), x = mCuts()[board.shots.indexOf(shot)] || 0, next = Math.min(F, ...board.parts.filter(o => mLaid(o) && o.t > x + 0.05).map(o => o.t));
  const len = Math.max(Math.min(barLen(), F - x), next - x), r = mRowFor(null, x, len, 0);
  if (r < 0) { mstat("There is no room from " + shot.name + " on in any music row.", true); return null; }
  const before = mSpans().filter(q => !q.over && q.start <= x + 1e-6).pop();
  remember(); held = null;
  const p = { id: "m" + Date.now().toString(36), name: mNextName(), at: shot.id, text, key: before && before.p.key || "C major", from: "start", vol: 1, pick: "", t: x, len, row: r, off: 0 };
  board.parts.push(p); mUseRow(r); mSel = p.id; mNewAt = null; saveBoard(); return p;
}

/* the picture-describing model writes how a part sounds: it sees the pictures of the part's shots, side by side in one
   picture, and reads their story */
function mLook(p, shot) {
  const b = el("button", "txt mlook"); b.innerHTML = MI.pic; b.append(mLooking === (p ? p.id : "new") ? "Looking…" : "Describe from the pictures"); b.disabled = !!mLooking;
  b.title = "The model looks at the pictures of the part's shots, reads their story and writes how its music sounds. Needs the optional model for describing drawings (see Setup).";
  b.onclick = () => mWords(p, shot); return b;
}
const mEven = (list, n) => list.length <= n ? list : Array.from({ length: n }, (_, k) => list[Math.round(k * (list.length - 1) / (n - 1))]);   // n of them, spread evenly, the first and the last among them
function mShotsOf(p, shot) {             // the shots a part's clip runs under. A new part (p null): from its shot until the next part starts
  const st = mCuts(), F = film(), a = p && mLaid(p) ? p.t : st[board.shots.indexOf(shot)] || 0;
  const b = p && mLaid(p) ? Math.min(F, p.t + p.len) : Math.min(F, ...board.parts.filter(o => mLaid(o) && o.t > a + 0.05).map(o => o.t));
  return board.shots.filter((s, i) => st[i] < b - 0.05 && st[i] + s.dur > a + 0.05);
}
function mStrip(urls) {                  // the pictures in one picture, in reading order, a dark line between them -> a PNG data URL ("" if none loads)
  return Promise.all(urls.map(u => new Promise(done => { const im = new Image(); im.onload = () => done(im); im.onerror = () => done(null); im.src = u; }))).then(all => {
    const ims = all.filter(im => im && im.naturalWidth && im.naturalHeight), n = ims.length; if (!n) return "";
    const cols = n <= 3 ? n : n === 4 ? 2 : 3, W = 384, H = 216, G = 8, c = el("canvas"); c.width = cols * (W + G) + G; c.height = Math.ceil(n / cols) * (H + G) + G;
    const x = c.getContext("2d"); x.fillStyle = "#202020"; x.fillRect(0, 0, c.width, c.height);
    ims.forEach((im, k) => {             // each fills its panel, on white like a sheet
      const px = G + (k % cols) * (W + G), py = G + Math.floor(k / cols) * (H + G), s = Math.max(W / im.naturalWidth, H / im.naturalHeight), w = im.naturalWidth * s, h = im.naturalHeight * s;
      x.save(); x.beginPath(); x.rect(px, py, W, H); x.clip(); x.fillStyle = "#fff"; x.fillRect(px, py, W, H); x.drawImage(im, px + (W - w) / 2, py + (H - h) / 2, w, h); x.restore();
    });
    return c.toDataURL("image/png");
  });
}
async function mWords(p, shot) {         // p: a part; null for a new part from shot on, made with what the model writes
  if (mbusy) return mstat("Still working on the last request…");
  const list = mShotsOf(p, shot), urls = [];
  for (const s of list) { const b = bestOf(s), u = b && (b.x ? thumbOf(b.x) : b.url); if (u) urls.push(u); }
  if (!urls.length) return mstat("None of its shots has a picture yet.", true);
  if (p && (p.text || "").trim() && !confirm("Replace the description with what the model makes of the pictures?")) return;
  mbusy = true; mLooking = p ? p.id : "new"; musicPanel(); mstat("Looking at the pictures…");
  let j;
  try {
    const image = await mStrip(mEven(urls, 6));
    j = image ? await post("/api/v2/music_words", { image, story: mEven(list.map(s => s.text || "").filter(t => t.trim()), 8), ending: !!p && p.from === "end" }) : { error: "The pictures of its shots could not be loaded." };
  } catch (e) { j = { error: "The board's server did not answer." }; }
  mbusy = false; mLooking = null;
  if (!j.error && !(j.text || "").trim()) j.error = "The model found no words for these pictures." + (p && (p.text || "").trim() ? " Your text stays as it was." : "");
  if (j.error) { musicPanel(); return mstat(j.error === "not found" ? "Start the board again: its server is older than this button." : j.error, true); }
  if (!p) mAdd(shot, j.text); else if (board.parts.includes(p)) { p.text = j.text; saveBoard(); }
  musicPanel(); mstat("Described in " + j.seconds.toFixed(1) + " s.");
}
async function mRemoveTake(p, f, n) {    // a take off the page. Its file goes into music/parts/removed; the server checks against the saved board that the film does not use it
  if (mbusy) return mstat("Still working on the last request…");
  if (pv.dataset.f === f) pv.pause();
  mbusy = true; clearTimeout(saveTimer); boardDirty = false; inFlight++; mark();
  let j;
  try { j = await post("/api/v2/board", board); if (!j.error) j = await post("/api/v2/take_remove", { file: f }); }
  catch (e) { j = { error: "The board's server did not answer." }; }
  mbusy = false; inFlight--; mark();
  if (j.error) return mstat(j.error === "not found" ? "Start the board again: its server is older than removing takes." : j.error, true);
  if (mHeard && mHeard.f === f) mHeard = null; mWaves.delete(f); mWaveNow.delete(f);
  mstat("Removed take " + n + " of “" + p.name + "”. Its file is in music/parts/removed.");
  await musicRefresh();
}
function musicPanel() {
  if (!board) return;
  if (mLay()) saveBoard();               // parts from before the music rows become clips
  const keep = mKeep(), box = $("mparts"), spans = mSpans();
  mTrackCard(); tempoNote(); mModel(); mSnapUI();
  $("mcount").textContent = board.parts.length + (board.parts.length === 1 ? " part · " : " parts · ") + fmt(film()) + " s";
  box.textContent = "";
  const order = board.parts.map((p, i) => ({ p, i })).sort((x, y) => x.p.t - y.p.t || (x.p.row || 0) - (y.p.row || 0) || x.i - y.i);   // in film order, as their clips
  for (const { p } of order) box.append(mPart(p, spans.find(q => q.p === p)));
  if (board.shots.length) box.append(mNew());
  for (const ta of box.querySelectorAll("textarea")) mFit(ta);
  mTimeline(); mSync(); mBack(keep);
}

/* making takes, and joining them into the film's track */
/* A choice that changes the track (another take, a level, where a part starts, the finished track) joins again by
   itself, so what you hear is always what the page shows. */
let rejoinTimer = null;
function rejoin() { clearTimeout(rejoinTimer); rejoinTimer = setTimeout(async () => { if (mbusy) return rejoin(); await joinMusic(); }, 300); }
async function genPart(p, n) {
  if (mbusy) return mstat("Still working on the last request…"); if (!(p.text || "").trim()) return mstat("Describe the music of “" + p.name + "” first.", true);
  mbusy = true; mMaking = p.id; musicPanel(); const len = mLaid(p) ? p.len : 20;
  for (let k = 0; k < n; k++) {
    mstat("Making “" + p.name + "”, take " + (k + 1) + " of " + n + "…");
    let j; try { j = await post("/api/music", { id: p.id, text: p.text, bpm: board.bpm, sig: String(board.beats_per_bar), key: p.key, quality: mq, ending: p.from === "end", seconds: p.from === "end" ? Math.max(10, Math.ceil(len) + 4) : Math.ceil(len) + 14, seed: 1 + Math.floor(Math.random() * 1e6) }); } catch (e) { j = { error: "The board's server did not answer." }; }
    if (j.error) { mbusy = false; mMaking = null; musicPanel(); return mstat(j.error, true); }
    if (!p.pick) { p.pick = j.file; await mAutoOff(p); saveBoard(); rejoin(); }   // a part's first take plays in the film straight away
    await musicRefresh(); mstat("Made in " + j.seconds + " s.");
  }
  mbusy = false; mMaking = null; musicPanel();
}
async function joinMusic() {
  if (mbusy) return; await mEnsure(); if (mbusy) return;   // every part a clip, and every take's place in it found
  const base = board.music_base || ""; let spans = mSpans().filter(q => q.p.pick);
  if (base) spans = spans.filter(q => q.over);
  if (!spans.length) {                   // nothing to cut together or to lay over: the finished track plays as it is, or nothing does
    if ((board.music || "") === base) return;
    board.music = base; mVer++; saveBoard(true); await loadMusic(); musicPanel();
    return mstat(base ? base.replace("music/", "") + " plays under the film." : "No part has a take yet: nothing plays under the film.");
  }
  const was = !pv.paused && pv.dataset.f === board.music ? pv.currentTime : null;   // the film's music that was playing goes on after joining
  mbusy = true; mstat("Joining…"); if (was != null) pv.pause();
  try {
    const T = film(), pad = 0.15, N = Math.round(T * SR), mix = [new Float32Array(N), new Float32Array(N)], short = [], lost = []; let put = 0;
    const fadeBase = () => { const tail = Math.min(N, Math.floor(1.2 * SR)); for (const c of mix) for (let i = 0; i < tail; i++) { const f = i / tail; c[N - 1 - i] *= f * f; } };
    spans.sort((a, b) => (a.over ? 1 : 0) - (b.over ? 1 : 0)); let faded = false;   // all rows' music first, the endings on top
    if (base) {                             // a finished track as it is; endings are set against its own loudness
      const b = await new OfflineAudioContext(2, 1, SR).decodeAudioData(await (await fetch("/file/" + base + "?v=" + Date.now())).arrayBuffer());
      for (let c = 0; c < 2; c++) mix[c].set(b.getChannelData(b.numberOfChannels > 1 ? c : 0).subarray(0, N));
    }
    const under = (i0, i1) => { let v = 0, n = 0; for (const c of mix) for (let i = Math.max(0, i0); i < Math.min(N, i1); i += 8) { v += c[i] * c[i]; n++; } return n ? Math.sqrt(v / n) : 0; };
    for (const q of spans) {
      const got = await fetch("/file/" + q.p.pick); if (!got.ok) { lost.push(q.p.name); continue; }   // its sound file is gone: the part is left out
      if (q.over && !faded) { fadeBase(); faded = true; }
      const buf = await new OfflineAudioContext(2, 1, SR).decodeAudioData(await got.arrayBuffer()); put++;
      const ch = [buf.getChannelData(0), buf.getChannelData(buf.numberOfChannels > 1 ? 1 : 0)], dur = buf.duration;
      const rms = (a, b) => { let v = 0, n = 0; for (const c of ch) for (let i = Math.max(0, Math.floor(a * SR)), e = Math.min(c.length, Math.floor(b * SR)); i < e; i += 8) { v += c[i] * c[i]; n++; } return n ? Math.sqrt(v / n) : 0; };
      // the clip plays its take from off on, as long as it is; a little before and after it as well, so that clips that meet cross-fade
      const off = clamp(q.p.off || 0, 0, Math.max(0, dur - 0.05)), len = Math.min(q.len, dur - off); if (q.len > dur - off + 0.05) short.push(q.p.name);
      const a = Math.max(0, off - pad), b = Math.min(dur, off + len + pad), n = Math.floor((b - a) * SR), i0 = Math.floor(a * SR), at = Math.round((q.start - (off - a)) * SR);
      const w = mWaveNow.get(q.p.pick), fin = q.over && !!w && off + len >= w.end - 0.15;   // an ending's last chord in its clip: it dies away by itself
      const g = q.p.vol * (q.over && base ? Math.max(under(at, at + n), 0.02) : 0.12) / Math.max(rms(off, off + len), 1e-6);   // the same loudness for every part, times its level; an ending over a finished track as loud as the track is there
      const ramp = Math.floor(2 * pad * SR), r2 = fin ? Math.floor(0.03 * SR) : ramp;
      for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) { const k = at + i; if (k < 0 || k >= N) continue; mix[c][k] += ch[c][i0 + i] * g * Math.min(1, i / ramp, (n - 1 - i) / r2); }
    }
    if (!put && !base) throw new Error("the sound files of the chosen takes are missing (" + lost.join(", ") + "). Make them again.");
    if (!faded) fadeBase(); let peak = 1e-6;
    for (const c of mix) for (let i = 0; i < N; i++) { const v = Math.abs(c[i]); if (v > peak) peak = v; }
    const wav = new DataView(new ArrayBuffer(44 + N * 4)), wr = (o, s) => { for (let i = 0; i < s.length; i++) wav.setUint8(o + i, s.charCodeAt(i)); };
    wr(0, "RIFF"); wav.setUint32(4, 36 + N * 4, true); wr(8, "WAVEfmt "); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 2, true);
    wav.setUint32(24, SR, true); wav.setUint32(28, SR * 4, true); wav.setUint16(32, 4, true); wav.setUint16(34, 16, true); wr(36, "data"); wav.setUint32(40, N * 4, true);
    const k = 0.89 / peak; for (let i = 0; i < N; i++) for (let c = 0; c < 2; c++) wav.setInt16(44 + i * 4 + c * 2, Math.round(clamp(mix[c][i] * k, -1, 1) * 32767), true);
    const url = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(new Blob([wav.buffer], { type: "audio/wav" })); });
    const j = await post("/api/music_save", { name: SONG, wav: url });
    if (j.error) throw new Error(j.error);
    tracks = j.music; board.music = j.file; mVer++; saveBoard(true); await loadMusic();
    mstat((base ? "Laid " + put + " ending" + (put === 1 ? "" : "s") + " over " + base.replace("music/", "") + "." : "Joined " + put + " part" + (put === 1 ? "" : "s") + ".")
      + (short.length ? " Its take is shorter than its clip: " + short.join(", ") + "." : "") + (lost.length ? " Left out, the sound file is missing: " + lost.join(", ") + "." : ""), short.length + lost.length > 0);
    mbusy = false; musicPanel(); if (was != null) mPlay(was);
  } catch (e) { mstat("Joining failed: " + e.message, true); }
  mbusy = false;
}
