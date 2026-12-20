// Playing the film.

/* ---------- playback ---------- */
function seek(time, hard) { if (playing) pause(); target = clamp(time, 0, total()); if (hard) { t = target; grain(); } }
function play() {
  if (t >= total() - 0.02) t = zoom && loopOn ? -leads()[0] : 0;   // from the end back to the start; inside a shot with the loop, to the bar before it
  playing = true; clock0 = performance.now() - t * 1000; $("play").innerHTML = PAUSE; $("play").setAttribute("aria-label", "Pause");
  if (board.music && zoomAt() + t < musicDur) { audio.currentTime = zoomAt() + t; audio.play().catch(() => {}); }   // inside a shot: that shot's piece of the music
}
function pause() { playing = false; audio.pause(); t = target = clamp(t, 0, total()); $("play").innerHTML = PLAY; $("play").setAttribute("aria-label", "Play"); }   // stopped in the loop's bar before or after the shot, the playhead goes to the shot's edge
$("play").innerHTML = PLAY;
$("play").onclick = () => { if (board) playing ? pause() : play(); };
let lastGrain = 0, grainTimer = null;
function grain() {                       // a short piece of sound while you scrub
  if (!board.music || zoomAt() + t >= musicDur || performance.now() - lastGrain < 70) return;
  lastGrain = performance.now(); audio.currentTime = zoomAt() + t; audio.play().catch(() => {});
  clearTimeout(grainTimer); grainTimer = setTimeout(() => { if (!playing) audio.pause(); }, 120);
}
let monKey = "", monOver = null, monOverUrl = "";   // monOver: the picture that fades in over the one shown, and how far (0 to 1)
let monSaid = "";                        // what the Film window says where a frame has no picture: "" for the plain line, else the frame's name, a line break and its words
function monSay(name, text) {            // a frame without a picture shows its words from the script, so a film plays as soon as it is written
  text = (text || "").trim(); const key = text ? name + "\n" + text : "";
  if (key === monSaid) return; monSaid = key;
  const n = $("mnone"); n.textContent = text ? "" : "nothing here yet"; n.classList.toggle("words", !!text); if (!text) return;
  const a = el("span", "who"), b = el("span", "what"); a.textContent = name; b.textContent = text; n.append(a, b);
}
function flat() {                        // what plays, in order: every frame, and in the film the frames inside a shot, each with its start, its length and the blend into it
  const out = [], z = zoomed(); let a = 0;   // p: the shot a frame belongs to, pa: where that shot starts. A render is the whole shot's, and a clip runs from the shot's start
  for (const s of seq()) { const pa = z ? 0 : a; (s.beats && !zoom ? s.beats : [s]).forEach((f, k) => { out.push({ f, s, p: z || s, pa, a, d: f.dur, blend: (k ? f.blend : s.blend) || 0 }); a += f.dur; }); }
  return out;
}
const blendOf = i => { const fs = seq(), f = fs[i]; return i > 0 && f && f.blend ? Math.min(f.blend, f.dur, fs[i - 1].dur) : 0; };   // the blend into frame i: never longer than either of the two frames
const BLEND = '<svg width="13" height="11" viewBox="0 0 24 20" fill="currentColor" aria-hidden="true"><path d="M1 2l10 8L1 18z"></path><path d="M23 2L13 10l10 8z" opacity=".55"></path></svg>';
function setBlend(i, v) {                // the cut after frame i: v seconds of blend, 0 for a plain cut
  const fs = seq(), a = fs[i], b = fs[i + 1]; if (!a || !b) return;
  v = Math.round(clamp(+v || 0, 0, Math.min(a.dur, b.dur)) * board.fps) / board.fps;
  closePop(); if ((b.blend || 0) === v) return; remember(); if (v > 0) b.blend = v; else delete b.blend;
  after(v ? "Blend of " + fmt(v) + " s from " + a.name + " to " + b.name : "A plain cut again from " + a.name + " to " + b.name);
}
function blendPop(anchor, i) {
  const fs = seq(), a = fs[i], b = fs[i + 1]; if (!a || !b) return; const max = Math.min(a.dur, b.dur);
  pop(anchor, p => {
    p.style.width = "260px";
    const head = el("span", "lbl"); head.textContent = "Blend · " + a.name + " → " + b.name;
    const quick = el("div"); quick.style.cssText = "display: flex; gap: 6px; flex-wrap: wrap";
    for (const [label, v] of [["Cut", 0], ["½ s", 0.5], ["1 s", 1], ["2 s", 2]]) { if (v > max + 1e-6) continue; const bt = el("button", "txt"); bt.textContent = label; bt.setAttribute("aria-pressed", String((b.blend || 0) === v)); bt.onclick = () => setBlend(i, v); quick.append(bt); }
    const l = el("label"), sp = el("span"), inp = el("input"); sp.textContent = "Seconds"; inp.type = "number"; inp.min = 0; inp.max = +max.toFixed(2); inp.step = 0.1; inp.value = b.blend || ""; inp.style.cssText = "flex: none; width: 72px"; l.append(sp, inp);
    inp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); setBlend(i, inp.value); } });
    const note = el("span", "dimtxt"); note.textContent = "The two pictures fade into each other, half before the cut and half after it. The cut and both lengths stay as they are. Longest here: " + fmt(max) + " s.";
    p.append(head, quick, l, note);
  });
}
function monitorLead() {                 // inside a shot, in the loop's bar before or after it: the shot that plays there, as the film shows it
  const i0 = board.shots.findIndex(s => s.id === zoom), before = t < 0, p = board.shots[before ? i0 - 1 : i0 + 1];
  for (const v of VID.values()) { if (!v.paused) v.pause(); v.hidden = true; } for (const P of SQ.values()) P.cv.hidden = true;   // the shot's own clips wait for it
  if (monOverUrl) { monOverUrl = ""; $("mimg2").hidden = true; } monOver = null;
  let f = p, b = null;
  if (p) { const at = before ? p.dur + t : t - total(); if (p.beats) { let a = 0; for (const x of p.beats) { f = x; if (at < a + x.dur) break; a += x.dur; } } b = bestOf(f, p) || (f !== p ? bestOf(p) : null); }
  const url = b ? (b.kind === "image" ? b.url : thumbOf(b)) : "", key = url || "none";
  if (key !== monKey) { monKey = key; $("mimg").hidden = !url; if (url) $("mimg").src = url; }
  const nm = p ? p.name + (f !== p ? " " + f.name : "") : "";
  $("mnone").hidden = !!url; if (!url) monSay(nm, p && (f.text || p.text));
  const lab = p ? nm + " · the shot " + (before ? "before" : "after") : "";
  if ($("mlabel").textContent !== lab) $("mlabel").textContent = lab;
}
function monitor() {                     // the Movie window: the frame at the playhead, in its most finished row
  if (zoom && (t < -1e-4 || t > total() + 1e-4)) return monitorLead();
  const st = starts(), i = shotAt(Math.min(t, total() - 1e-4)), s = seq()[i], off = zoomAt(), z = zoomed(); let f = s;
  if (s.beats) { let a = st[i]; for (const b of s.beats) { f = b; if (t < a + b.dur) break; a += b.dur; } }   // in the film a shot plays its frames one after the other
  const L = flat(), tt = Math.min(t, total() - 1e-4); let j = 0; for (let k = 1; k < L.length; k++) if (tt >= L[k].a - 1e-6) j = k;
  const e = L[j]; if (peek && e.p.id !== peek.id) { peek = null; renderMarks(); }   // the playhead left the shot whose render was clicked
  const pic = e => peekOf(e.p) || bestOf(e.f, e.p) || (e.f !== e.s ? bestOf(e.s, e.p) : null);
  const b = pic(e), nx = L[j + 1], bin = j > 0 ? Math.min(e.blend, e.d, L[j - 1].d) : 0, bout = nx ? Math.min(nx.blend, nx.d, e.d) : 0; let under = b, over = null, k = 0, ue = e, oe = null;
  if (bin > 0 && b && tt < e.a + bin / 2) { under = pic(L[j - 1]); ue = L[j - 1]; over = b; oe = e; k = 0.5 + (tt - e.a) / bin; }           // a blend: the second half of the one into this frame,
  else if (bout > 0 && tt > e.a + e.d - bout / 2 && pic(nx)) { over = pic(nx); oe = nx; k = (tt - (e.a + e.d - bout / 2)) / bout; }          // or the first half of the one into the next
  const key = under ? under.url : "none", okey = over ? over.url : "", m2 = $("mimg2"), uv = !!under && under.kind !== "image", ov = !!over && over.kind !== "image";   // a clip or a sequence plays in an element of its own (see clips)
  if (key !== monKey) { monKey = key; $("mimg").hidden = !under || uv; if (under && !uv) $("mimg").src = key; }
  if (okey !== monOverUrl) { monOverUrl = okey; m2.hidden = !over || ov; if (over && !ov) m2.src = okey; }
  monOver = over ? { url: okey, k: clamp(k, 0, 1) } : null; if (over && !ov) m2.style.opacity = monOver.k.toFixed(3);
  clips(uv ? { b: under, at: tt - ue.pa } : null, ov ? { b: over, at: tt - oe.pa, k: monOver.k } : null, L, j, pic);
  $("mnone").hidden = !!(under || over); if (!under && !over) monSay(e.p.name + (e.f !== e.p ? " " + e.f.name : ""), e.f.text || e.p.text);
  const lab = (z ? z.name + " " + s.name : s.name + (f !== s ? " " + f.name : "")) + " · " + fmt(off + st[i]) + " – " + fmt(off + st[i] + s.dur) + " s" + (b && b.row.key !== "drawing" ? " · " + b.row.name : "");
  if ($("mlabel").textContent !== lab) $("mlabel").textContent = lab;
}
/* Clips in the Film window. A render that is a clip plays in time with the film: it starts with its shot, holds its
   last picture if it is shorter than the shot and is cut if it is longer. Its own sound stays off: the film's music is
   the sound. Each clip plays in a video of its own; those of the next two frames are made ahead, so a cut shows at once. */
const VID = new Map(), VDUR = {};        // VID: clip url -> its <video> in the Film window. VDUR: clip url -> its length in seconds, once known
const peekOf = p => { if (!peek || peek.id !== p.id) return null; const r = rowOf(peek.key), x = r && renderOf(p, r.key); return x ? shownAs(r, x) : null; };   // the render that was clicked shows, whatever lies in the rows under it
function clips(u, o, L, j, pic) {        // u: what plays, o: what fades in over it; each { b: the clip or the sequence (see shownAs), at: seconds since its shot started }
  const want = new Map(); if (u) want.set(u.b.url, u.b); if (o) want.set(o.b.url, o.b);
  if (!want.size && !VID.size && !SQ.size && !board.rows.some(isRender)) return;
  for (const x of [L[j + 1], L[j + 2]]) { const b = x && pic(x); if (b && b.kind !== "image") want.set(b.url, b); }
  for (const [url, v] of VID) if (!want.has(url)) { v.pause(); v.removeAttribute("src"); v.load(); v.remove(); VID.delete(url); }
  for (const [url, P] of SQ) if (!want.has(url)) { seqDrop(P); SQ.delete(url); }
  for (const [url, b] of want) {
    if (b.kind === "seq") { if (!SQ.has(url)) SQ.set(url, seqNew(b.x)); continue; }
    if (VID.has(url)) continue;
    const v = el("video"); v.muted = true; v.playsInline = true; v.preload = "auto"; v.hidden = true;
    v.addEventListener("loadedmetadata", () => { if (isFinite(v.duration) && VDUR[url] !== v.duration) { VDUR[url] = v.duration; renderMarks(); } });
    v.src = url; $("mview").append(v); VID.set(url, v);
  }
  const layOf = url => u && u.b.url === url ? u : o && o.b.url === url ? o : null;
  for (const [url, P] of SQ) {             // a sequence has no clock of its own: the picture that belongs to this moment is drawn
    const lay = layOf(url); if (P.cv.hidden !== !lay) P.cv.hidden = !lay;
    if (lay) { P.cv.classList.toggle("over", lay === o); P.cv.style.opacity = lay === o ? o.k.toFixed(3) : ""; }
    seqShow(P, lay ? lay.at : 0, !!lay && playing);   // made ahead: its first pictures are loaded and the first one is drawn
  }
  for (const [url, v] of VID) {
    const lay = layOf(url);
    if (v.hidden !== !lay) v.hidden = !lay;
    if (!lay) { if (!v.paused) v.pause(); if (v.readyState >= 1 && !v.seeking && v.currentTime > 0.02) v.currentTime = 0; continue; }   // made ahead: it waits at its first picture, so the cut into it shows that at once
    v.classList.toggle("over", lay === o); v.style.opacity = lay === o ? o.k.toFixed(3) : "";
    if (v.readyState < 1) continue;        // not loaded yet
    const end = isFinite(v.duration) ? v.duration : 1e9, at = clamp(lay.at, 0, Math.max(0, end - 0.04));
    if (playing && lay.at >= 0 && lay.at < end - 0.04) {   // it runs by itself; only a clear drift is set right
      if (v.paused) { if (Math.abs(v.currentTime - at) > 0.05) v.currentTime = at; v.play().catch(() => {}); }
      else if (!v.seeking && Math.abs(v.currentTime - at) > 0.2) v.currentTime = at;
    } else { if (!v.paused) v.pause(); if (!v.seeking && Math.abs(v.currentTime - at) > 0.02) v.currentTime = at; }
  }
}
/* A sequence in the Film window: a canvas of its own. The pictures around the playhead are loaded ahead and kept as
   bitmaps (at most 1920 wide); a picture that is not there yet leaves the one before it standing. */
const SQ = new Map();                    // sequence url -> { x: the sequence, cv: its canvas, got: place in the sequence -> bitmap, busy: the places being loaded, shown: the place that is drawn, wide and high: the size of its pictures }
function seqNew(x) { const cv = el("canvas", "seqv"); cv.hidden = true; cv.width = cv.height = 2; $("mview").append(cv); return { x, cv, got: new Map(), busy: new Set(), shown: -1, wide: 0, high: 0, dead: false }; }
function seqDrop(P) { P.dead = true; for (const bm of P.got.values()) bm.close(); P.got.clear(); P.cv.remove(); }
function seqLoad(P, k) {
  if (P.got.has(k) || P.busy.has(k)) return; P.busy.add(k);
  fetch(seqUrl(P.x, k)).then(r => r.ok ? r.blob() : Promise.reject(new Error("gone")))
    .then(b => createImageBitmap(b, P.wide > 1920 ? { resizeWidth: 1920, resizeHeight: Math.round(1920 * P.high / P.wide), resizeQuality: "medium" } : {}))
    .then(bm => { if (P.dead) return bm.close(); if (!P.wide) { P.wide = bm.width; P.high = bm.height; } P.got.set(k, bm); })
    .catch(() => {}).finally(() => P.busy.delete(k));
}
function seqShow(P, at, run) {           // at: seconds since its shot started. run: the film is playing, so more is loaded ahead
  const n = seqOf(P.x).nums.length, i = seqAt(P.x, at), ahead = run ? 14 : 3;
  let k = i; while (k > 0 && !P.got.has(k) && i - k < 8) k--;   // not loaded yet: the nearest picture before it
  const bm = P.got.get(k);
  if (bm && P.shown !== k) { if (P.cv.width !== bm.width || P.cv.height !== bm.height) { P.cv.width = bm.width; P.cv.height = bm.height; } P.cv.getContext("2d").drawImage(bm, 0, 0); P.shown = k; }
  for (let m = i; m < Math.min(n, i + ahead) && P.busy.size < 4; m++) seqLoad(P, m);
  for (const [m, old] of P.got) if ((m < i - 3 || m > i + ahead + 6) && m !== P.shown) { old.close(); P.got.delete(m); }
}
const STILL = {};                        // clip url -> a small picture from its middle (a data URL); "" while it is being made, null if this browser cannot play the clip
let stillQ = [], stillBusy = false;
function stillOf(url) { if (STILL[url] === undefined) { STILL[url] = ""; stillQ.push(url); stillRun(); } return STILL[url] || ""; }
function stillRun() {                    // one clip at a time: load it, go to its middle, keep that picture
  if (stillBusy || !stillQ.length) return; stillBusy = true;
  const url = stillQ.shift(), v = el("video"); let over = false;
  const end = () => { if (over) return; over = true; clearTimeout(timer); v.onloadedmetadata = v.onloadeddata = v.onseeked = v.onerror = null; v.removeAttribute("src"); v.load(); stillBusy = false; renderMarks(); stillRun(); };
  const timer = setTimeout(end, 10000);
  const grab = () => { try { const c = el("canvas"); c.width = 320; c.height = Math.max(2, Math.round(320 * v.videoHeight / (v.videoWidth || 320))); c.getContext("2d").drawImage(v, 0, 0, c.width, c.height); STILL[url] = c.toDataURL("image/jpeg", 0.8); } catch (e) {} end(); };
  v.muted = true; v.playsInline = true; v.preload = "auto";
  v.onloadedmetadata = () => { const d = isFinite(v.duration) ? v.duration : 0; if (d) { VDUR[url] = d; v.onseeked = grab; v.currentTime = d / 2; } else v.onloadeddata = grab; };   // a clip of unknown length: its first picture
  v.onerror = () => { STILL[url] = null; end(); };
  v.src = url;
}
function loopBack() {                    // the loop: from the end of the bar after the shot back to the bar before it
  t = -leads()[0]; clock0 = performance.now() - t * 1000;
  if (board.music && zoomAt() + t < musicDur) { audio.currentTime = zoomAt() + t; if (audio.paused) audio.play().catch(() => {}); }
}
function beatLight() {                   // inside a shot: the beat the playhead is in lights up in the count under the music
  const q = beatNo(zoomAt() + t); if (q === beatOn) return; beatOn = q;   // the same beat the clock names
  const bc = $("bcount"), was = bc.querySelector(".on"); if (was) was.classList.remove("on");
  const b = bc.querySelector('[data-k="' + q + '"]'); if (b) b.classList.add("on");
}
function clockUI() {                     // the clock: the film's seconds; inside a shot bar.beat, as the music counts, with the seconds small beside it
  const s = zoomAt() + t, c = zoom ? barBeat(s) : s.toFixed(2), r = zoom ? s.toFixed(2) + " s" : "/ " + film().toFixed(2) + " s";
  if ($("clock").textContent !== c) $("clock").textContent = c;
  if ($("total").textContent !== r) $("total").textContent = r;
}
function tick() {
  if (board) {
    if (playing) {
      if (!audio.paused && !audio.ended) clock0 = performance.now() - (audio.currentTime - zoomAt()) * 1000;
      t = (performance.now() - clock0) / 1000;
      if (t >= total() + leads()[1]) { if (zoom && loopOn && !rec) loopBack(); else { t = total(); pause(); } }
      target = t;
    } else if (Math.abs(target - t) > 0.0005) { t += (target - t) * 0.22; if (Math.abs(target - t) < 0.004) t = target; grain(); }
    placeHead(); monitor(); if (zoom) beatLight();
    if (rec) { recFrame(); if (!playing && rec.state === "recording") rec.stop(); }   // exporting the video: every frame goes onto its canvas; the end of the film ends it
    clockUI();
  }
  requestAnimationFrame(tick);
}
function step(d) {                       // to the frame before or after the playhead
  const st = starts(), i = shotAt(t), k = d > 0 ? Math.min(i + 1, st.length - 1) : (t - st[i] > 0.05 ? i : Math.max(i - 1, 0)), s = seq()[k];
  select({ card: s.cards[phase] || null, shot: s.id }, true);
}
$("prev").onclick = () => { if (board) step(-1); }; $("next").onclick = () => { if (board) step(1); };
