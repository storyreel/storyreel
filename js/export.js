// Export: video, After Effects, PDF.

/* ---------- export: the storyboard has one frame rate, and everything that leaves the board uses it ----------
   Video: the film plays once and what the Movie window shows is recorded with the music. After Effects: a script that
   builds a composition with one layer per frame. Contact sheet: every frame on one page, to print. The files go into
   the project's storyboard/v2/export folder. */
let rec = null, recCtx = null, recPics = null, actx = null, adest = null;
function recFrame() {                    // the picture the Movie window shows right now, onto the film's canvas
  const src = url => { const v = VID.get(url), P = SQ.get(url); return v ? (v.readyState >= 2 ? v : null) : P ? (P.shown >= 0 ? P.cv : null) : recPics && recPics.get(url) || null; };   // a clip: its video as it plays; a sequence: its canvas; a picture: as it was loaded before the film started
  const cover = im => { const w = im.videoWidth || im.naturalWidth || im.width, h = im.videoHeight || im.naturalHeight || im.height, k = Math.max(1920 / w, 1080 / h); if (w && h) recCtx.drawImage(im, (1920 - w * k) / 2, (1080 - h * k) / 2, w * k, h * k); };   // it fills the frame, as in the Film window
  const im = src(monKey); if (!im && monKey !== "none" && (VID.has(monKey) || SQ.has(monKey))) return;   // a clip that is not ready yet: the picture before it stays for these frames
  recCtx.fillStyle = "#0c0e11"; recCtx.fillRect(0, 0, 1920, 1080);
  if (im) cover(im);
  const o = monOver && src(monOver.url); if (o) { recCtx.globalAlpha = monOver.k; cover(o); recCtx.globalAlpha = 1; }   // a blend: the next picture over it, as far as it has faded in
  if (!im && !o && monSaid && !$("mnone").hidden) recWords();
}
function recWords() {                    // a frame without a picture, in the video: its name and its words, as the Film window shows them
  const k = monSaid.indexOf("\n"), x = recCtx, fam = getComputedStyle(document.body).fontFamily, lines = [];
  x.textAlign = "center"; x.textBaseline = "middle"; x.font = "46px " + fam;
  for (const par of monSaid.slice(k + 1).split("\n")) {   // the words, broken into lines that fit the frame
    let line = ""; for (const w of par.split(/\s+/).filter(Boolean)) { const more = line ? line + " " + w : w; if (line && x.measureText(more).width > 1300) { lines.push(line); line = w; } else line = more; }
    if (line) lines.push(line);
  }
  if (lines.length > 8) { lines.length = 8; lines[7] += " …"; }
  const lh = 64, y = 540 - (lines.length - 1) * lh / 2 + 24;
  x.fillStyle = "#e9e7e2"; lines.forEach((l, n) => x.fillText(l, 960, y + n * lh));
  x.font = "32px " + fam; x.fillStyle = "#8b8e94"; x.fillText(monSaid.slice(0, k), 960, y - lh - 4);
}
async function exportVideo() {
  closePop(); if (rec) return;
  if (!window.MediaRecorder) return say("This browser cannot record video.", "err");
  await showView("board"); await flushPad(); if (zoom) await zoomOut(); if (playing) pause(); peek = null;
  say("Getting the pictures ready…", "busy");
  const pics = new Map(), urls = new Set(), fps = board.fps;   // every picture is loaded before the film starts, so each cut shows at once
  for (const s of board.shots) for (const f of s.beats || [s]) { const b = bestOf(f, s) || bestOf(s); if (b && b.kind === "image") urls.add(b.url); }   // a clip is recorded from its video as it plays
  await Promise.all([...urls].map(u => new Promise(done => { const im = new Image(); im.onload = () => { pics.set(u, im); done(); }; im.onerror = done; im.src = u; })));
  const c = el("canvas"); c.width = 1920; c.height = 1080; recCtx = c.getContext("2d"); recPics = pics;
  const stream = c.captureStream(fps);
  try {
    if (board.music) {
      if (!actx) { actx = new AudioContext(); const node = actx.createMediaElementSource(audio); node.connect(actx.destination); adest = actx.createMediaStreamDestination(); node.connect(adest); }
      await actx.resume(); for (const tr of adest.stream.getAudioTracks()) stream.addTrack(tr);
    }
  } catch (e) { say("Recording without sound: " + e.message, "err"); }
  const chunks = []; rec = new MediaRecorder(stream, { mimeType: "video/webm", videoBitsPerSecond: 8e6 });
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = async () => {
    const whole = t >= total() - 0.05; rec = null; recPics = null; say("Saving the video…", "busy");
    try {
      const j = await (await fetch("/api/v2/export_video", { method: "POST", headers: { "Content-Type": "video/webm", "X-Fps": String(fps), ...sent() }, body: new Blob(chunks, { type: "video/webm" }) })).json();
      say(j.error || (whole ? "Video saved: " : "Stopped early; what was recorded is saved: ") + j.path + " (" + mb(j.bytes) + ")", j.error ? "err" : "");
    } catch (e) { say("The board's server did not answer.", "err"); }
  };
  t = target = 0; monKey = ""; monitor();   // the clips of the first frames are made here; the film starts when their first pictures are there
  await new Promise(done => { const t0 = performance.now(), wait = () => { if ([...VID.values()].every(v => v.readyState >= 2 || v.error) && [...SQ.values()].every(P => P.shown >= 0) || performance.now() - t0 > 8000) done(); else setTimeout(wait, 50); }; wait(); });
  t = target = 0; monKey = ""; monitor(); recFrame(); rec.start(); play();
  say("Recording at " + fps + " frames per second: the film plays once through. Keep this page in front; pausing ends it.", "busy");
}
async function exportAE() {
  closePop(); await showView("board"); await flushPad(); clearTimeout(saveTimer); boardDirty = false; say("Writing the After Effects script…", "busy");
  try {
    const a = await post("/api/v2/board", board); if (a.error) return say(a.error, "err");
    const j = await post("/api/v2/export_ae", {}); if (j.error) return say(j.error, "err");
    say("Saved " + j.path + " (" + j.shots + (j.shots === 1 ? " frame" : " frames") + (j.empty ? ", " + j.empty + " without a picture left empty" : "") + "). In After Effects: File > Scripts > Run Script File.");
  } catch (e) { say("The board's server did not answer.", "err"); }
}
async function exportAudio() {           // the music's parts with their times, the tempo and the cuts, as a text file for a music tool. It says so where the user is
  const tell = (text, kind) => view === "music" ? mstat(text, kind === "err") : view === "script" ? scSay(text) : say(text, kind);
  closePop(); await flushPad(); clearTimeout(saveTimer); boardDirty = false; tell("Writing the audio plan…", "busy");
  try {
    const a = await post("/api/v2/board", board); if (a.error) return tell(a.error, "err");
    const j = await post("/api/v2/export_audio", {});
    if (j.error) return tell(j.error === "not found" ? "Start the board again: its server is older than the audio plan." : j.error, "err");
    tell("Saved " + j.path + (j.parts ? " (" + j.parts + (j.parts === 1 ? " part)" : " parts)") : " (no parts yet: the times and the cuts)"));
  } catch (e) { tell("The board's server did not answer.", "err"); }
  mark();
}
$("expb").onclick = () => pop($("expb"), p => {
  p.style.width = "330px";
  const l = el("label"), s = el("span"), m = el("select"), note = el("span", "dimtxt"); s.textContent = "Frames per second"; s.style.minWidth = "0";
  for (const v of [24, 25, 30]) { const o = el("option"); o.value = v; o.textContent = v; m.append(o); } m.value = board.fps; m.style.flex = "none"; l.append(s, m);
  const tell = () => { note.textContent = "One frame rate for the whole storyboard: cuts land on whole frames, and every export uses it. The film is " + Math.round(film() * board.fps) + " frames long."; };
  m.onchange = () => { remember(); held = null; board.fps = +m.value; saveBoard(true); tell(); if (view === "board") place(); }; tell();
  const btn = (label, title, go) => { const b = el("button", "txt"); b.textContent = label; b.title = title; b.onclick = go; return b; };
  p.append(l, note,
    btn("Video", "The film plays once and is recorded with the music as a .webm file", exportVideo),
    btn("After Effects script", "A script file that builds a composition in After Effects: one layer per frame, the music, and your notes as markers", exportAE),
    btn("Contact sheet", "Every frame on one page, to print or save as PDF. Opens in a new tab.", async () => { closePop(); await flushPad(); clearTimeout(saveTimer); boardDirty = false; try { await post("/api/v2/board", board); } catch (e) {} mark(); window.open("/sheet", "_blank"); }),
    btn("Audio plan", "The music's parts with their times, the tempo and the cuts, as text for a music tool such as Suno or ElevenLabs", exportAudio));
});
