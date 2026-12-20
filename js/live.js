// The model: completing a sketch, colouring, and the frames of an action.

/* ---------- the model: lines and text in, a completed drawing out. The result is loose until it is dragged out. ---------- */
const SIZES = { fast: [512, 288], normal: [768, 432], fine: [1024, 576] };
const model = { look: "pencil", size: "normal", steps: 4 };
try { Object.assign(model, JSON.parse(localStorage.getItem("b2Model") || "{}")); } catch (e) {}
let result = null, seed = 1, busy = false, again = false, runTimer = null, live = false, warming = false, wakeNo = 0, cloud = false, canCloud = false, usedAt = 0, jobAt = 0, keeping = false, engRun = false, engWait = 0, engInfo = "", drawTime = null;   // drawTime: the drawing time in the cloud, { used, bought (in seconds), keep (the card needs keeping awake), at }
function modelCap() {                    // under the settings button: what the model will make
  localStorage.setItem("b2Model", JSON.stringify(model));
  if (board && colouring()) {
    const r = phaseRow(); const lk = r.look || r.name; $("modelcap").textContent = (lk.length > 12 ? lk.slice(0, 11) + "…" : lk).toLowerCase() + "\n1024 · 4";
    $("modelb").title = "How this row is painted, and its name"; $("modelb").setAttribute("aria-label", "Look of the row " + r.name); return;
  }
  $("modelcap").textContent = ({ pencil: "pencil", ink: "ink", tone: "tones" })[model.look] + "\n" + SIZES[model.size][0] + " · " + model.steps;
  $("modelb").title = "Look, size, steps"; $("modelb").setAttribute("aria-label", "Model settings");
}
modelCap();
function lookMenu(p) {                   // colouring: the row's name and the one sentence that says how it is painted
  const r = phaseRow(); p.style.width = "330px";
  const l1 = el("label"), s1 = el("span"), name = el("input"); s1.textContent = "Row"; name.type = "text"; name.maxLength = 40; name.value = r.name; l1.append(s1, name);
  name.oninput = () => { r.name = name.value.trim().slice(0, 40) || "Colour"; saveBoard(); const rw = document.querySelector('#rows .row[data-row="' + r.key + '"]'), n = rw && rw.previousElementSibling; if (n) n.textContent = rowName(r); phaseLabels(); };
  const cap = el("span", "lbl"); cap.textContent = "How this row is painted";
  const ta = el("textarea"); ta.rows = 6; ta.maxLength = 600; ta.value = r.style || ""; ta.setAttribute("aria-label", "How this row is painted"); ta.oninput = () => { r.style = ta.value.replace(/\s+/g, " ").trimStart(); saveBoard(); };
  const note = el("span", "dimtxt"); note.textContent = "One sentence for every shot of the row. The mood, light and colours of a single shot are in its Description.";
  p.append(l1, cap, ta, note);
}
$("modelb").onclick = () => pop($("modelb"), p => {
  if (colouring()) return lookMenu(p);
  const menu = (label, key, opts) => { const l = el("label"), s = el("span"), m = el("select"); s.textContent = label; for (const [v, t] of opts) { const o = el("option"); o.value = v; o.textContent = t; m.append(o); } m.value = String(model[key]); m.onchange = () => { model[key] = key === "steps" ? +m.value : m.value; modelCap(); }; l.append(s, m); p.append(l); };
  menu("Look", "look", [["pencil", "pencil lines"], ["ink", "ink lines"], ["tone", "lines + grey tones"]]);
  menu("Size", "size", [["fast", "fast 512"], ["normal", "normal 768"], ["fine", "fine 1024"]]);
  menu("Steps", "steps", [["2", "2"], ["3", "3"], ["4", "4"]]);
});
/* Live is off whenever the board opens, and the button is what starts the model: ComfyUI on this machine, or a rented
   card in the cloud. While that is under way it reads "initializing". A card in the cloud costs while it runs, so there
   Live switches itself off after a minute without a stroke, and Live off is the cloud off too: the board is back on this
   computer, and the cloud is never on while Live is off. RunPod has no call that stops a card: it stops by itself once
   the endpoint's idle timeout has passed after its last job. Where that is shorter than Live's minute, the board sends
   it a tiny job every few seconds while Live is on and no picture is being made (keep); with a minute or more the card
   stays awake by itself, and keeping it would only make it run longer. */
const IDLE = 60000, AWAKE = 3000;
/* Drawing time in the cloud: the time Live is on there (not while it initializes), against the minutes bought. The page
   counts it and hands it to the board's server every ten seconds and when Live goes off; the server keeps the total. */
let drawnAt = 0, drawnAdd = 0, drawnSent = 0;   // drawnAt: counted up to then, while Live is on; drawnAdd: seconds not yet handed over
function drawnTick() {
  const now = Date.now(), on = cloud && live && !warming;
  if (drawnAt) drawnAdd += (now - drawnAt) / 1000;
  drawnAt = on ? now : 0;
  if ((drawnAdd >= 10 || !on && drawnAdd > 0) && now - drawnSent > 10000) {   // at most every ten seconds, also when the server does not take it
    const s = drawnAdd; drawnAdd = 0; drawnSent = now;
    post("/api/drawn", { s }).then(j => { if (j.time) { drawTime = { ...j.time, at: Date.now() }; engShow(); } else drawnAdd += s; }).catch(() => { drawnAdd += s; });
  }
}
function timeSpent() { return drawTime ? Math.min(drawTime.bought, drawTime.used + drawnAdd + (drawnAt ? (Date.now() - drawnAt) / 1000 : 0)) : 0; }
const timeShare = () => drawTime && drawTime.bought ? timeSpent() / drawTime.bought : 0;
const timeUp = () => !!(drawTime && drawTime.bought && timeSpent() >= drawTime.bought);   // the key's drawing time is used up
const mins = s => Math.max(0, Math.floor(s / 60));   // seconds as whole minutes: drawing time is sold and shown in minutes
const timeUsed = () => drawTime ? mins(timeSpent()) + " / " + mins(drawTime.bought) + " min" : "";   // used / bought
const timeWords = () => "Drawing time " + timeUsed();
let menuMarks = null;                      // the open ComfyUI menu keeps its marks up to date with this (its menu, in app.js, sets it)
function liveMark() {
  $("live").classList.toggle("on", live && !warming); $("live").classList.toggle("warming", warming); $("live").setAttribute("aria-pressed", String(live));
  $("live").nextElementSibling.textContent = warming ? "initializing" : "Live";
  engName(); if (menuMarks) menuMarks(); if (board) guessShow();
}
function localWait() {                     // ComfyUI on this computer: 1 while it starts, -1 while it stops, 0 otherwise
  if (cloud) return 0;
  if (warming && live || engWait > 0 && Date.now() - engWait < 90000) return 1;
  return engWait < 0 && Date.now() + engWait < 90000 ? -1 : 0;
}
function engName() {                       // the button at the top says where the pictures are made; while a card in the cloud wakes, "Cloud initializing…"
  const t = $("engtxt"), w = localWait();
  if (cloud && warming) { const i = el("i"); i.textContent = "initializing…"; return void t.replaceChildren("Cloud ", i); }
  t.textContent = cloud ? "Cloud on" : w > 0 ? "ComfyUI starting…" : w < 0 ? "ComfyUI stopping…" : engRun ? "ComfyUI on" : "ComfyUI off";
}
liveMark();
/* What Live waits for is said large over the Result window, with a turning circle; the Sketch stays free, and what is drawn
   meanwhile is the first picture. A card in the cloud mostly wakes within 35 seconds. Now and then it takes minutes, when
   the computer it is on is slow or none is free: the cloud server gives up after three. ComfyUI on this computer gets 90
   seconds to start. Each: the words at first, and after so many milliseconds the words from then on. */
const WAITS = {
  card: ["Searching for a card…", "About 30 seconds.", 40000, "Still searching for a card…", "Up to 3 minutes."],
  comfy: ["Starting ComfyUI…", "This takes a little while.", 30000, "Still starting ComfyUI…", "Up to 90 seconds."]
};
let waitTimer = null;
function waitSign(what) {                  // "card", "comfy", or nothing: the wait is over
  const words = (head, long) => { $("rwhat").textContent = head; $("rlong").textContent = long + " You can already draw."; };
  clearTimeout(waitTimer); $("rwait").hidden = !what; if (!what) return;
  const [head, long, ms, head2, long2] = WAITS[what];
  words(head, long); waitTimer = setTimeout(() => words(head2, long2), ms);
}
function liveStop() { live = false; warming = false; waitSign(); drawnTick(); wakeNo++; clearTimeout(runTimer); seeStop(); liveMark(); }
function liveOff(why) { liveStop(); if (why !== undefined) say(why); if (cloud) useCloud(false); }   // in the cloud Live off is the cloud off too
async function liveOn() {
  if (live) return;
  live = true; const mine = ++wakeNo; usedAt = Date.now();
  if (!engKnown) { warming = true; liveMark(); await engStatus(); if (mine !== wakeNo) return; }   // just switched, or the board just opened: first the answer that says where the pictures are made
  if (cloud) {
    warming = true; liveMark(); say(""); waitSign("card");
    let j; try { j = await post("/api/wake", {}); } catch (e) { j = { error: "The board's server did not answer." }; }
    if (mine !== wakeNo) return;            // switched off again while the card was waking
    if (j.error) { liveOff(); return say(j.error, "err"); }
  } else if (!engRun) {
    warming = true; liveMark(); say(""); waitSign("comfy");
    let j; try { j = await post("/api/start_comfy", {}); } catch (e) { j = { error: "The board's server did not answer." }; }
    if (mine !== wakeNo) return;
    if (j.error) { liveOff(); return say(j.error, "err"); }
    engWait = Date.now(); await engStatus();
    while (mine === wakeNo && !engRun && Date.now() - usedAt < 90000) await new Promise(r => setTimeout(r, 1000));   // engStatus looks every 3 s
    if (mine !== wakeNo) return;
    if (!engRun) { liveOff(); return say("ComfyUI did not start within 90 seconds.", "err"); }
  }
  warming = false; waitSign(); usedAt = jobAt = Date.now(); liveMark(); run();
}
$("live").onclick = () => { if (live) liveOff(""); else liveOn(); };
setInterval(() => {                        // the drawing time; in the cloud a minute without a stroke switches Live off, and a card that would stop sooner is kept awake
  drawnTick();
  if (!cloud || !live || warming) return;
  if (timeUp()) return liveOff("Your drawing time is used up." + (cloudBuy ? " More is in the ComfyUI menu, under Drawing time." : ""));
  if (busy || batch) { usedAt = jobAt = Date.now(); return; }
  if (Date.now() - usedAt > IDLE) return liveOff("Live switched off after a minute without a stroke.");
  if (drawTime && drawTime.keep && !keeping && Date.now() - jobAt > AWAKE) { keeping = true; post("/api/keep", {}).catch(() => {}).finally(() => { keeping = false; jobAt = Date.now(); }); }
}, 1000);
const needLive = () => cloud && (!live || warming);   // in the cloud one button decides when a card runs
const NEEDLIVE = () => warming ? "The card is still initializing." : "Press Live first.";
$("reseed").onclick = () => { seed = 1 + Math.floor(Math.random() * 1e9); if (needLive()) return say(NEEDLIVE()); run(); };
function small() { const [w, h] = SIZES[model.size], c = el("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(pad, 0, 0, w, h); return c.toDataURL("image/png"); }
/* The Result keeps the last pictures the model made, until the page is reloaded. The arrows in its head go back to an
   earlier one, and a new picture shows at once. The one that is shown is the one that is dragged out. */
const VARIANTS = 20;
let variants = [], vat = -1;               // oldest first; vat: the one the Result shows, -1 for none
function addVariant(r) { variants.push(r); if (variants.length > VARIANTS) variants.shift(); vat = variants.length - 1; result = r; showResult(); }
function stepVariant(d) { if (!variants.length) return; vat = clamp((vat < 0 ? variants.length : vat) + d, 0, variants.length - 1); result = variants[vat]; showResult(); }
function dropVariant(r) {                  // a picture leaves the Result: kept on the wall or in the film, or thrown away
  const i = variants.indexOf(r); if (i >= 0) { variants.splice(i, 1); if (vat > i) vat--; }
  if (result === r) { result = null; vat = -1; }
  showResult();
}
function clearVariants() { variants = []; vat = -1; result = null; showResult(); }
function showResult() {
  $("out").hidden = !result; $("rnone").hidden = !!result; if (result) $("out").src = result.image;
  $("rnote").textContent = result ? "not kept · drag it to the wall or into the film" : "";
  const n = variants.length; $("rsteps").hidden = !(n > 1 || n && !result);
  $("rcount").textContent = (vat < 0 ? "–" : vat + 1) + " / " + n;
  $("rprev").disabled = vat === 0; $("rnext").disabled = vat < 0 || vat === n - 1;
}
$("rprev").onclick = () => stepVariant(-1); $("rnext").onclick = () => stepVariant(1);
async function run(now) {                // now: without a look before it
  clearTimeout(runTimer); runTimer = null;
  if (!board || !padReady) return;
  if (busy || seeing) { again = true; return; }     // one at a time; the newest state runs next
  if (!now && !drawing && !batch && toSee()) return seeNow(true);   // Describe: first the words, then the picture with them
  const s = curShot(), c = curCard(), text = curText(), guess = curGuess(), ph = phase, z = zoomed(), m = meta(); let path = "/api/gen", doing = "Completing the sketch…", body, src = "", from = null;
  if (!colouring()) {
    const first = z && z.beats[0].cards.drawing, later = z && s && z.beats.indexOf(s) > 0 && !fresh && text.trim() && first && files[first];
    if (later) {                            // a frame inside a shot, without new lines: its sentence is drawn again from the shot's first frame
      path = "/api/v2/beat"; doing = "Drawing this moment from the shot's first frame…"; from = first;
      body = { text: expand(text), scene: expand(z.text), look: model.look, size: model.size, steps: model.steps, seed };
    } else {
      if (!strokes && !text.trim()) return;
      runFor = cur.card;
      body = { image: small(), prompt: expand(guess || text), look: model.look, size: model.size, steps: model.steps, seed, ontop: !!(c && c.ontop) };
    }
  } else {                                // colouring: paint on a colour frame is worked in; anything else is coloured from the drawing
    const row = phaseRow(), d = s && s.cards.drawing && files[s.cards.drawing] ? s.cards.drawing : null;
    const words = { look: row.style || "", tone: expand(m && m.tone), text: expand(z ? [z.text, text].filter(Boolean).join(". ") : text), colours: planWords(m), seed };
    if (padBase === "card" && fresh) { path = "/api/v2/blend"; doing = "Working your colours in…"; src = c && c.src || ""; body = { image: pad.toDataURL("image/png"), look: row.style || "", seed }; }
    else if (padBase === "drawing" || padBase === "blank" && fresh) { path = "/api/v2/colour"; doing = "Colouring…"; src = padBase === "drawing" ? srcOf(s) : ""; body = { image: pad.toDataURL("image/png"), painted: fresh > 0, ...words }; }
    else if (d) { path = "/api/v2/colour"; doing = "Colouring the sketch once more…"; src = srcOf(s); from = d; body = words; }
    else return say(c ? "Paint some colour on it first: then the model works your strokes in." : "Click a frame in the row, or paint on a new sheet.");
  }
  if (needLive() || !engRun) return;      // ComfyUI is off: the empty Result says so in a small line, and the button at the top
  usedAt = Date.now();
  busy = true; again = false; $("rview").classList.add("busy"); say(doing, "busy");
  try {
    if (from) body.image = await picture(from);
    const j = await post(path, body);
    if (j.error) { if (j.why === "out" || j.why === "today") liveOff(); say(j.error, "err"); } else if (ph !== phase) say(""); else { addVariant({ image: j.image, text, row: ph, src }); say(""); }   // today: the day's free drawing time in the cloud is used up
  } catch (e) { say("The board's server did not answer.", "err"); }
  busy = false; usedAt = jobAt = Date.now(); $("rview").classList.remove("busy");
  if (again) run(); else seeSoon(0);      // a picture that was made without a look: that comes now
}
/* ---------- Describe, the switch under Live ----------
   With Live on, the model looks at the sketch as soon as the pen is lifted and says in one short sentence what it shows,
   and the Result is made with these words. A look takes about a second. When you draw on before it is done, it stops,
   and the picture is made at once without it: the next look comes when the pen is up again. The words stand in a line
   over the sketch (#dline), which is there while Describe is on. The model's are in italics: the sheet keeps them as its
   `guess` and never in its text, and they count only while you have written nothing yourself. So the Script, the names
   and the exports never see them, and with Describe off they are neither shown nor used. The tick beside them, or the
   first letter you change, makes them yours: upright, the description of the sheet or the shot, and the model looks no
   more. Only ComfyUI on this computer can do it (`sees` in its status): in the cloud the switch is grey, and the online
   board does not show it. */
const SEEWAIT = 250, INKED = 160;          // SEEWAIT: for a sheet you only click; after a stroke it looks at once (changed, in pad.js). INKED: so many squares of 8 x 8 pixels must have something on them. One line across the sheet is 130: from less the model only makes things up
let see = localStorage.getItem("b2See") === "1", canSee = false, seeTimer = null, sheetNo = 0, seenNo = 0, dunno = false, runFor = null;   // sheetNo goes up with every change of the sheet, seenNo is the one the model saw last; dunno: it could not tell; runFor: the sheet the last Result was made of
let seeing = null;                         // the look under way: { look: its name, id: its sheet, then: a picture waits for its words, off: it was called off }
const seeOn = () => see && canSee && !document.documentElement.classList.contains("phone");
const isSketch = () => { const c = curCard(); return !!c && !colouring() && !c.ontop && !curText().trim(); };   // a sketch without words of yours: no colour frame, no finished drawing
const curGuess = () => seeOn() && isSketch() && curCard().guess || "";   // the model's words, where they count
const toSee = () => seeOn() && live && !warming && engRun && seenNo !== sheetNo && isSketch() && document.activeElement !== $("dwords");   // not while you are in the line: its words stay as they are
function seeMark() {
  const b = $("see"), on = see && canSee; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); b.disabled = !canSee;
  b.parentNode.title = canSee ? "Describe: when you lift the pen, the model writes over the sketch what it sees, in italics. Change it there or press the tick, and it is your description." : "Describe needs ComfyUI on this computer.";
}
function seeReady(can) {                   // the server's status says whether it can describe
  if (can) $("see").parentNode.hidden = false;
  if (can !== canSee) { canSee = can; seeMark(); if (board) guessShow(); }
}
function seeSet(on) { see = on; localStorage.setItem("b2See", on ? "1" : "0"); seeMark(); guessShow(); }
$("see").onclick = () => {
  const had = curGuess(); seeSet(!see);
  if (see && !live) return say("Describe works while Live is on.");
  if (see && curCard() && !isSketch()) return say(curText().trim() ? "This one has your own text, and that counts." : "Describe looks at sketches only.");
  if (toSee()) return seeSoon(0);
  if (!see) seeStop();
  if (live && runFor === cur.card && curGuess() !== had) run();   // the Result with the model's words, or without them
};
function guessShow() {                     // the words for the sketch: in the Description's field, and with Describe on in the line over the sketch. The model's in italics, with a tick beside them; yours upright
  const g = curGuess(), own = curText(), note = padNote(), c = curCard(), f = $("text"), l = $("dwords");
  for (const x of [f, l]) if (!x.classList.contains("mine")) { x.value = g || own; x.classList.toggle("guess", !!g); }   // mine: you are writing in it (typed, in js/pad.js), and one you have just emptied stays empty
  $("dnote").textContent = note; $("dline").hidden = !!note || !seeOn() || colouring(); l.disabled = !c && !curShot();
  l.placeholder = dunno ? "the model cannot tell yet what this shows" : live ? "the model writes here what it sees" : "what does this picture show?";
  f.title = l.title = g ? "What the model sees in your sketch. Change it, or press the tick, and it is your description." : "";
  if (!g && own.trim() && seeOn()) l.title = "Your description. Empty it, and the model writes again.";
  $("dkeep2").hidden = !f.classList.contains("guess"); $("descb").hidden = !$("dkeep2").hidden || !(c && files[cur.card]); lineFit();
}
function lineFit() {                       // the line stands beside the tabs, or over them where that is too narrow; a text longer than its two lines fades out
  const l = $("dwords"), tab = $("tfilm").hidden ? $("tdesc") : $("tfilm"), room = $("threeb").offsetLeft - tab.offsetLeft - tab.offsetWidth;
  $("work").classList.toggle("wline", seeOn() && room < 330);   // 330: the tick, the gaps, and some 280 for the words
  const inIt = document.activeElement === l; if (!inIt) l.scrollTop = 0; l.classList.toggle("cropped", !inIt && l.scrollHeight > l.clientHeight + 3);
}
{ const ro = new ResizeObserver(lineFit); ro.observe($("dwords")); ro.observe($("dline").parentNode); }
function guessKeep() {                     // the tick: the model's words become the description
  const g = curGuess(), s = curShot(), c = curCard(); if (!g) return;
  if (s) s.text = g; else c.text = g;
  seeStop(); guessShow(); saveBoard(); wallDraw(); say("This is the description now. Empty it, and the model writes again.");
}
$("dkeep").onclick = $("dkeep2").onclick = guessKeep;
function dropGuess() { const c = curCard(); dunno = false; if (c && c.guess) { delete c.guess; saveBoard(); } guessShow(); }
function sheetChanged() {                  // the next picture brings a new look (run). Where nobody is going to look, the words go: they may not fit the sketch any more
  seeStop(); sheetNo++; dunno = false; if (seeOn() && live && isSketch()) guessShow(); else dropGuess();
}
function seeStop() {                       // you draw on, or the words are not wanted any more: the look under way ends, and the picture that waits for it is made at once
  clearTimeout(seeTimer); if (!seeing || seeing.off) return;
  seeing.off = true; if (seeing.then && seeing.id === cur.card) again = true;
  post("/api/describe_stop", { look: seeing.look }).catch(() => {});
}
function seeSoon(ms = SEEWAIT) { clearTimeout(seeTimer); if (toSee()) seeTimer = setTimeout(seeNow, ms); }
function inked() {                         // how many of the sheet's squares of 8 x 8 pixels have something on them
  const c = el("canvas"); c.width = pad.width / 8; c.height = pad.height / 8; const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(pad, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 235) n++; return n;
}
async function seeNow(then) {              // then: a picture waits for the words
  if (!toSee() || drawing) return;        // the end of the stroke calls it again
  if (busy || seeing || batch || !padReady) return seeSoon();
  const id = cur.card, c = curCard(), b0 = board, no = sheetNo, at = { look: newId("l"), id, then: !!then }; let j, news = false;
  if (inked() < INKED) { seenNo = no; dropGuess(); if (then) run(); return; }
  seeing = at; again = false; say("Looking at the sketch…", "busy");
  try { j = await post("/api/describe", { image: pad.toDataURL("image/png"), sketch: true, look: at.look }); } catch (e) { j = { error: "The board's server did not answer." }; }
  seeing = null; say("");
  if (j.stopped) { if (again && live) run(true); return; }
  if (j.error) { seeSet(false); if (again || at.then && cur.card === id) await run(); return say(j.error, "err"); }
  if (board === b0 && board.cards[id]) {  // or it was taken back or thrown away meanwhile
    news = !!j.text && j.text !== c.guess; if (news) { c.guess = j.text; saveBoard(); }   // when it cannot tell, what it saw before stays
    if (cur.card === id) { seenNo = no; dunno = !c.guess; guessShow(); }
  }
  if (live && (again || cur.card === id && (at.then || news && curGuess() && runFor === id && !drawing))) run();
}
seeMark();
async function keepResult(r = result) {  // the picture that was dragged out becomes a card of its own; returns its id
  const id = newId("c"), j = await post("/api/v2/card", { id, image: r.image });
  if (j.error) { say(j.error, "err"); return null; }
  files[id] = j.file; board.cards[id] = { row: r.row, text: r.text || "" };
  if (r.row === "drawing") board.cards[id].ontop = true; else if (r.src) board.cards[id].src = r.src;   // a colour frame remembers the drawing it came from
  dropVariant(r);
  return id;
}
const picture = id => new Promise((done, fail) => {   // a card's picture as the model wants it: 1024 x 576 on white
  const im = new Image();
  im.onload = () => { const c = el("canvas"); c.width = 1024; c.height = 576; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 1024, 576); x.drawImage(im, 0, 0, 1024, 576); done(c.toDataURL("image/png")); };
  im.onerror = () => fail(new Error("picture")); im.src = files[id].url;
});

/* ---------- "Colour the rest": every shot that has a drawing but no frame in this row yet. If there is none, the frames
   whose drawing changed can be coloured again instead; the frame that is replaced then falls onto the wall. ---------- */
let batch = null;
function restList() {                    // each entry: f the frame (a shot, or a beat), p its shot. In the film every shot's frames count; inside a shot only its own
  if (!board || !colouring()) return { list: [], again: false };
  const all = (zoomed() ? [zoomed()] : board.shots).flatMap(p => (p.beats || [p]).map(f => ({ f, p })));
  const drawn = x => x.f.cards.drawing && files[x.f.cards.drawing], empty = all.filter(x => drawn(x) && !(x.f.cards[phase] && files[x.f.cards[phase]]));
  return empty.length ? { list: empty, again: false } : { list: all.filter(x => drawn(x) && x.f.cards[phase] && isStale(x.f, x.f.cards[phase])), again: true };
}
function restMark() {
  const b = $("restb"), r = restList(); b.hidden = !batch && !r.list.length; if (b.hidden) return;
  b.textContent = batch ? (batch.beats ? "Stop drawing" : "Stop colouring") : r.again ? "Colour again · " + r.list.length + " changed" : "Colour the rest · " + r.list.length;
  b.title = batch ? "Stops after the frame that is being made now" : r.again ? "Colour the frames again whose sketch changed after they were made. The old frames go onto the wall."
    : "Colour every frame that has a sketch but no picture in this row yet";
}
async function colourRest() {
  if (batch) { batch.stop = true; return; }
  const r = restList(), row = phaseRow(), b0 = board; if (!r.list.length) return;
  if (!row.style) return say("This row has no look yet. Write one with the button under Live.", "err");
  if (needLive()) return say(NEEDLIVE(), "err");
  if (!engRun) return say("ComfyUI is off. Start it with the ComfyUI button at the top.", "err");
  await flushPad(); remember(); held = null; const mine = bundo[bundo.length - 1]; batch = { stop: false }; restMark(); let done = 0, err = "";
  for (const { f, p } of r.list) {
    if (batch.stop || board !== b0 || phase !== row.key) break;
    const d = f.cards.drawing; if (!d || !files[d]) continue;
    say("Colouring " + p.name + (f !== p ? " " + f.name : "") + " · " + (done + 1) + " of " + r.list.length + "…", "busy");
    const from = d + "@" + ver(d), text = f === p ? p.text || "" : [p.text, f.text].filter(Boolean).join(". "); let j;
    try { j = await post("/api/v2/colour", { image: await picture(d), look: row.style, tone: expand(p.tone), text: expand(text), colours: planWords(p), seed: 1 }); } catch (e) { j = { error: "The board's server did not answer." }; }
    if (j.error) { err = j.error; break; }
    if (board !== b0) break;                // taken back meanwhile
    const id = newId("c"), k = await post("/api/v2/card", { id, image: j.image }); if (k.error) { err = k.error; break; }
    files[id] = k.file; board.cards[id] = { row: row.key, text: "", src: from };
    const old = f.cards[row.key], sel = curShot(); f.cards[row.key] = id; if (old && board.cards[old]) { const q = freeSpot(); toWall(old, q.x, q.y); }
    done++; monKey = ""; if (sel && sel.cards === f.cards && phase === row.key) { cur.card = id; loadPad(); }   // the selected frame got its picture
    layout(); wallDraw(); saveBoard(true);
  }
  batch = null; restMark();
  if (!done && bundo[bundo.length - 1] === mine) bundo.pop();
  say(err || (done ? done + (done === 1 ? " frame" : " frames") + " coloured · Ctrl+Z takes it back" : ""), err ? "err" : "");
}
$("restb").onclick = () => { if (batch && batch.beats) batch.stop = true; else colourRest(); };
$("out").addEventListener("pointerdown", e => { if (result) press(e, { kind: "result" }); });

/* ---------- the Film window's picture as a sheet ----------
   What the Film window shows can be dragged out like the result: onto the wall, into a frame or onto a cut. It becomes
   a new sheet of the row that is drawn in; the row it came from keeps its own. Of a clip or a row of numbered pictures
   it is the picture that shows at this moment, of a blend both pictures as they lie over each other. To take a render
   that a row further down covers, click its frame first: the Film window then shows it. */
function filmGrab() {                    // the Film window's picture as it shows now, 1024 x 576; "" while there is none to take
  const c = el("canvas"); c.width = 1024; c.height = 576; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 1024, 576); let n = 0;
  const z = v => v.id === "mimg" ? 0 : v.id === "mimg2" ? 2 : v.classList.contains("over") ? 3 : 1;   // as they lie in the window: the picture, a clip, then what fades in over them
  for (const v of [...$("mview").children].filter(v => !v.hidden && /^(IMG|VIDEO|CANVAS)$/.test(v.tagName)).sort((a, b) => z(a) - z(b))) {
    const w = v.naturalWidth || v.videoWidth || (v.tagName === "CANVAS" ? v.width : 0), h = v.naturalHeight || v.videoHeight || (v.tagName === "CANVAS" ? v.height : 0);
    if (w < 3 || h < 3 || v.tagName === "VIDEO" && v.readyState < 2) continue;   // not loaded yet
    const k = Math.max(1024 / w, 576 / h), o = parseFloat(v.style.opacity);   // it fills the sheet as it fills the window
    x.globalAlpha = o >= 0 ? Math.min(o, 1) : 1;
    try { x.drawImage(v, (1024 - w * k) / 2, (576 - h * k) / 2, w * k, h * k); n++; } catch (e) {}
  }
  if (!n) return "";
  try { return c.toDataURL("image/png"); } catch (e) { return ""; }
}
function filmText() {                    // the words of the frame under the playhead; none in the loop's bars around an opened shot
  if (zoom && (t < -1e-4 || t > total() + 1e-4)) return "";
  const L = flat(), tt = Math.min(t, total() - 1e-4); let j = 0; for (let k = 1; k < L.length; k++) if (tt >= L[k].a - 1e-6) j = k;
  const e = L[j]; return e ? e.f.text || e.s.text || e.p.text || "" : "";
}
async function keepFilm(src) {           // the picture that was taken becomes a card of the row that is drawn in; returns its id
  const id = newId("c"); let j;
  try { j = await post("/api/v2/card", { id, image: src.image }); } catch (e) { j = { error: "The board's server did not answer." }; }
  if (j.error) { say(j.error, "err"); return null; }
  files[id] = j.file; board.cards[id] = { row: phase, text: src.text || "" };
  return id;
}
$("mview").addEventListener("pointerdown", e => { if ($("mnone").hidden) press(e, { kind: "film" }); });

/* ---------- beats: the frames of an action inside one shot ----------
   A double click on a shot opens it. A shot that has no frames inside yet first asks how many it should get, and what
   happens: each frame starts as a copy of the shot's drawing; with a sentence, the model that looks at pictures writes
   what happens in each frame, and the drawing model may try to draw them (it keeps the place well, but often leaves a
   figure where it is: blue lines on the frame say where it belongs). */
function openShot(i) { const s = board.shots[i]; if (!s) return; if (s.beats) zoomIn(i); else splitPop(i); }
function splitPop(i) {
  const s = board.shots[i], cell = cellOf(i); if (!cell) return;
  cell.id = "splitat";
  pop(cell, p => {
    p.style.width = "340px";
    const head = el("span", "lbl"); head.textContent = "Frames inside " + s.name;
    const l1 = el("label"), s1 = el("span"), act = el("input"); s1.textContent = "What happens"; act.type = "text"; act.maxLength = 400; act.placeholder = "optional: the squirrel runs up the tree"; l1.append(s1, act);
    const l2 = el("label"), s2 = el("span"), num = el("input"); s2.textContent = "Frames"; num.type = "number"; num.min = 2; num.max = 12; num.value = 5; num.style.cssText = "flex: none; width: 64px"; l2.append(s2, num);
    const n = () => clamp(Math.round(+num.value) || 5, 2, 12);
    const b1 = el("button", "txt"); b1.textContent = "Split the shot"; b1.title = "Each frame starts as a copy of the sketch. With a sentence above, the model writes what happens in each frame."; b1.onclick = () => go(false);
    const b2 = el("button", "txt"); b2.textContent = "Split, and let the model try to draw them"; b2.title = "The model writes what happens in each frame. Then you show where the figure is in the last frame, and it is drawn at stepped places in between."; b2.onclick = () => go(true);
    const note = el("span", "dimtxt"); note.textContent = "The shot keeps its length and its place in the film. Inside it you work as in the film: Esc brings you back.";
    const off = () => !engRun, warn = el("span", "dimtxt"); warn.id = "splitwarn"; warn.style.color = "var(--hot)";   // the model writes and draws the frames in ComfyUI: said here, before anything is split
    const tell = () => { warn.hidden = !off(); warn.textContent = "ComfyUI is off, so the model can neither write nor draw the frames. Start it with the ComfyUI button at the top, then split. “Split the shot” without a sentence still gives plain copies."; };
    const go = draw => { if ((draw || act.value.trim()) && off()) { tell(); return say("ComfyUI is off: nothing was split. Start it with the ComfyUI button at the top, or split without a sentence.", "err"); } splitShot(i, n(), act.value, draw); };
    tell();
    p.append(head, l1, l2, b1, b2, warn, note); act.addEventListener("keydown", e => { if (e.key === "Enter") b1.click(); }); setTimeout(() => act.focus(), 0);
  });
}
const dataOf = async id => { const blob = await (await fetch(files[id].url)).blob(); return new Promise(done => { const fr = new FileReader(); fr.onload = () => done(fr.result); fr.readAsDataURL(blob); }); };   // a card's picture file as it is
async function splitShot(i, n, action, draw) {
  closePop(); await flushPad();
  const s = board.shots[i]; if (!s || s.beats || zoom) return;
  const d = s.cards.drawing && files[s.cards.drawing] ? s.cards.drawing : null, b0 = board;
  if ((draw || action.trim()) && !d) return say("This shot has no sketch yet for the model to look at. Split it without a sentence, or draw first.", "err");
  say("Splitting " + s.name + " into " + n + " frames…", "busy"); remember(); held = null;
  const beats = [{ id: newId("b"), name: "a", dur: s.dur / n, text: "", cards: s.cards }], data = d ? await dataOf(d) : null;
  for (let k = 1; k < n; k++) {
    const f = { id: newId("b") + k, name: letter(k), dur: s.dur / n, text: "", cards: {} };
    if (data) {
      const id = newId("c") + k, j = await post("/api/v2/card", { id, image: data }); if (j.error || board !== b0) { bundo.pop(); return say(j.error || "", "err"); }
      files[id] = j.file; board.cards[id] = { row: "drawing", text: "" }; if (board.cards[d].ontop) board.cards[id].ontop = true; f.cards.drawing = id;
    }
    beats.push(f);
  }
  s.beats = beats; s.cards = beats[0].cards; tidy(); saveBoard(true); await zoomIn(i);
  if (action.trim() || draw) await planBeats(s, action.trim(), draw);
  else say(n + " frames, each a copy of the sketch. Draw on them; the frame before shows through with the onion skin · Ctrl+Z takes it back");
}
async function planBeats(s, action, draw) {   // the model that looks at pictures writes one sentence per frame
  const first = s.beats[0].cards.drawing, b0 = board, n = s.beats.length;
  say("The model thinks about the " + n + " moments…", "busy");
  let j, img; try { img = await picture(first); j = await post("/api/v2/plan", { image: img, action: expand(action), n }); } catch (e) { j = { error: "The board's server did not answer." }; }
  if (j.error) return say(j.error + " · The frames are copies without text. Unsplit, and split again when it works.", "err");
  if (board !== b0 || !s.beats) return say("");
  j.lines.forEach((line, k) => { if (s.beats[k]) s.beats[k].text = line; }); saveBoard(true); descLoad(); place();
  if (!draw) return say("The model wrote what happens in each frame: see the Description tab, frame by frame.");
  say("The model wrote what happens in each frame. Now show where the figure ends up."); await openPlacer(s, action, true);   // the figure is placed: you show where it ends up
}

/* ---------- frames drawn by placing the figure ----------
   Told in words only, the model leaves a figure where it is or swaps it for another. So the figure is placed instead: the
   model takes it out of the shot's sketch, the page finds where it was (where the two pictures differ) and cuts it out,
   you drag a pale copy to where it is in the last frame, and every frame is drawn on the emptied sketch with a blue mark at
   its stepped place and the cut-out figure as a second picture. Only the figure's area is kept from each answer, so the
   place is the same in every frame. */
let placer = null;                       // the open window: { s, who, src, plate, box, fig, end: { x, y, k }, fresh, busy }
const BLUE = "rgb(30, 90, 255)";
const cv = (w, h) => { const c = el("canvas"); c.width = w; c.height = h; return c; };
const imgOf = url => new Promise((done, fail) => { const im = new Image(); im.onload = () => done(im); im.onerror = () => fail(new Error("A picture could not be read.")); im.src = url; });
async function canvasOf(url, w, h) { const c = cv(w, h), x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.drawImage(await imgOf(url), 0, 0, w, h); return c; }
function wayOf(text) {                   // which way something moves, read from the words of a sentence
  const a = (text || "").toLowerCase(), dy = /\b(upper|top|upwards?|up)\b/.test(a) ? -1 : /\b(lower|bottom|downwards?|down|falls?)\b/.test(a) ? 1 : 0;
  const m = a.match(/\bto(?:wards)? the (?:upper |lower |top |bottom )?(left|right)\b/g) || a.match(/\b(left|right)\b/g), dx = m ? (/left/.test(m[m.length - 1]) ? -1 : 1) : 0;
  return { dx, dy, k: /into the distance|away from (the viewer|us|the camera)/.test(a) ? 0.5 : /towards (the viewer|us|the camera)|closer/.test(a) ? 1.7 : 1, leaves: /\b(away|out of|off|leaves?|disappears?|exits?)\b/.test(a) };
}
function figureOf(src, raw) {            // where the sketch and the emptied picture differ most: the figure -> { box: [x1, y1, x2, y2], plate: the sketch, emptied only there } or null
  const W = src.width, H = src.height, q = 4, w = Math.ceil(W / q), h = Math.ceil(H / q);
  const grey = c => {                     // small and blurred, so lines that were merely redrawn a little differently do not count
    const s = cv(w, h), x = s.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(c, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data, g = new Float32Array(w * h), o = new Float32Array(w * h); for (let i = 0; i < w * h; i++) g[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
    for (let y = 0; y < h; y++) for (let x2 = 0; x2 < w; x2++) { let sum = 0, n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x2 + dx; if (yy >= 0 && yy < h && xx >= 0 && xx < w) { sum += g[yy * w + xx]; n++; } } o[y * w + x2] = sum / n; }
    return o;
  };
  const a = grey(src), b = grey(raw); let on = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) on[i] = Math.abs(a[i] - b[i]) > 18 ? 1 : 0;
  const grow = m => { const o = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let dy = -1; dy <= 1 && !v; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < h && xx >= 0 && xx < w && m[yy * w + xx]) { v = 1; break; } } o[y * w + x] = v; } return o; };
  on = grow(on);                          // parts that belong together touch
  const lab = new Int32Array(w * h); let best = 0, size = 0, n = 0;
  for (let i = 0; i < w * h; i++) {       // the largest connected patch
    if (!on[i] || lab[i]) continue; n++; let c = 0; const st = [i]; lab[i] = n;
    while (st.length) { const p = st.pop(), x = p % w, y = (p - x) / w; c++; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy, k = yy * w + xx; if (xx >= 0 && xx < w && yy >= 0 && yy < h && on[k] && !lab[k]) { lab[k] = n; st.push(k); } } }
    if (c > size) { size = c; best = n; }
  }
  if (size < 6) return null;
  let x1 = w, y1 = h, x2 = 0, y2 = 0; const part = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (lab[i] === best) { part[i] = 1; const x = i % w, y = (i - x) / w; if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y; }
  const wide = grow(grow(grow(part))), mk = cv(w, h), mx = mk.getContext("2d"), md = mx.createImageData(w, h); for (let i = 0; i < w * h; i++) md.data[i * 4 + 3] = wide[i] ? 255 : 0; mx.putImageData(md, 0, 0);
  const cut = cv(W, H), cx = cut.getContext("2d"); cx.drawImage(raw, 0, 0); cx.globalCompositeOperation = "destination-in"; cx.imageSmoothingQuality = "high"; cx.drawImage(mk, 0, 0, W, H);   // the emptied picture, only where the figure was, with a soft edge
  const plate = cv(W, H), px = plate.getContext("2d"); px.drawImage(src, 0, 0); px.drawImage(cut, 0, 0);
  return { box: [Math.max(0, x1 * q), Math.max(0, y1 * q), Math.min(W, (x2 + 1) * q), Math.min(H, (y2 + 1) * q)], plate, part: size / (w * h) };
}
function blueMark(plate, cx, cy, w, h) { const c = cv(plate.width, plate.height), x = c.getContext("2d"); x.drawImage(plate, 0, 0); x.strokeStyle = BLUE; x.lineWidth = 4 * plate.width / 768; x.beginPath(); x.ellipse(cx, cy, Math.max(4, w / 2), Math.max(4, h / 2), 0, 0, 7); x.stroke(); return c; }
function keepFigure(res, plate, cx, cy, w, h) {   // the model's answer -> the emptied sketch with only the figure's area taken from the answer, and no blue left
  const W = plate.width, H = plate.height, c = cv(W, H), x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(res, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H), a = d.data, p = plate.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data, blue = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (a[i * 4 + 2] - a[i * 4] > 45 && a[i * 4 + 2] - a[i * 4 + 1] > 25) blue[i] = 1;
  for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {   // what is left of the blue mark, and a little around it, comes from the emptied sketch
    let hit = 0; for (let dy = -2; dy <= 2 && !hit; dy++) for (let dx = -2; dx <= 2; dx++) { const yy = y + dy, x2 = xx + dx; if (yy >= 0 && yy < H && x2 >= 0 && x2 < W && blue[yy * W + x2]) { hit = 1; break; } }
    if (hit) { const i = (y * W + xx) * 4; a[i] = p[i]; a[i + 1] = p[i + 1]; a[i + 2] = p[i + 2]; }
  }
  x.putImageData(d, 0, 0);
  const m = cv(W, H), mx = m.getContext("2d"); mx.translate(cx, cy); mx.scale(Math.max(8, w * 0.75), Math.max(8, h * 0.7));
  const g = mx.createRadialGradient(0, 0, 0.8, 0, 0, 1); g.addColorStop(0, "#000"); g.addColorStop(1, "#0000"); mx.fillStyle = g; mx.fillRect(-1, -1, 2, 2);
  x.globalCompositeOperation = "destination-in"; x.drawImage(m, 0, 0); x.globalCompositeOperation = "source-over";
  const out = cv(W, H), ox = out.getContext("2d"); ox.drawImage(plate, 0, 0); ox.drawImage(c, 0, 0); return out;
}
function drewIt(pic, plate, a) {          // did the answer put anything at the place? Measured 2026-12-03: an empty answer changes about 1 % of the place strongly, a drawn figure 14 % or more
  const W = plate.width, H = plate.height, x0 = Math.max(0, Math.floor(a.cx - a.w / 2)), y0 = Math.max(0, Math.floor(a.cy - a.h / 2)), x1 = Math.min(W, Math.ceil(a.cx + a.w / 2)), y1 = Math.min(H, Math.ceil(a.cy + a.h / 2));
  if (x1 - x0 < 4 || y1 - y0 < 4) return true;
  const p = pic.getContext("2d", { willReadFrequently: true }).getImageData(x0, y0, x1 - x0, y1 - y0).data, q = plate.getContext("2d", { willReadFrequently: true }).getImageData(x0, y0, x1 - x0, y1 - y0).data;
  let n = 0; for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) > 80) n++; return n / (p.length / 4) > 0.04;
}
function pasteFigure(P, a) {              // the figure as it was cut out of the sketch, laid onto the emptied sketch at its place: its lines darken what is there
  const c = cv(P.plate.width, P.plate.height), x = c.getContext("2d"), fw = P.fig.width * a.sc, fh = P.fig.height * a.sc;
  x.drawImage(P.plate, 0, 0); x.globalCompositeOperation = "multiply"; x.imageSmoothingQuality = "high"; x.drawImage(P.fig, a.cx - fw / 2, a.cy - fh / 2, fw, fh); return c;
}
const placeAt = (P, k, n) => {            // frame k of n: where the figure's middle is, and how large it is; stepped evenly from where it is to where you put it
  const [x1, y1, x2, y2] = P.box, f = k / (n - 1), sc = 1 + (P.end.k - 1) * f, cx0 = (x1 + x2) / 2, cy0 = (y1 + y2) / 2;
  return { cx: cx0 + (P.end.x - cx0) * f, cy: cy0 + (P.end.y - cy0) * f, sc, w: (x2 - x1) * sc, h: (y2 - y1) * sc };
};
function placerSay(text, kind) { if (!placer) return; const n = $("plmsg"); n.textContent = text || ""; n.style.color = kind === "err" ? "var(--err)" : ""; }
function placerDraw() {                  // the sketch, an outline where the figure is now, and pale copies where it will be drawn
  const P = placer; if (!P) return; const c = $("plcv"), x = c.getContext("2d"), W = c.width, H = c.height, acc = getComputedStyle(document.documentElement).getPropertyValue("--acc").trim() || "#b58d78";
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = "source-over"; x.fillStyle = "#fff"; x.fillRect(0, 0, W, H); if (P.src) x.drawImage(P.src, 0, 0);
  $("pldraw").disabled = !P.box || P.busy; $("plsize").disabled = !P.box; if (!P.box) return;
  const [x1, y1, x2, y2] = P.box, n = P.s.beats.length; x.lineWidth = 2; x.strokeStyle = acc; x.setLineDash([6, 5]); x.strokeRect(x1 - 4, y1 - 4, x2 - x1 + 8, y2 - y1 + 8); x.setLineDash([]);
  x.globalCompositeOperation = "multiply";
  for (let k = 1; k < n; k++) { const a = placeAt(P, k, n), fw = P.fig.width * a.sc, fh = P.fig.height * a.sc; x.globalAlpha = k === n - 1 ? 0.8 : 0.3; x.drawImage(P.fig, a.cx - fw / 2, a.cy - fh / 2, fw, fh); }
  x.globalCompositeOperation = "source-over"; x.globalAlpha = 1; const e = placeAt(P, n - 1, n); x.strokeRect(e.cx - e.w / 2 - 4, e.cy - e.h / 2 - 4, e.w + 8, e.h + 8);
}
function closePlacer() { if (!placer) return; $("placer").remove(); placer = null; }
async function placerFind() {            // the model takes the figure out; the page finds where it was
  const P = placer; if (!P || P.busy) return; const who = $("plwho").value.trim().replace(/\s+/g, " ").slice(0, 120);
  if (!who) { placerSay("Write who or what moves, for example: the bird. Then press Find it.", "err"); return $("plwho").focus(); }
  P.busy = true; P.who = who; P.box = null; placerDraw(); placerSay("Taking " + who + " out of the sketch, to see where it is…");
  let j; try { j = await post("/api/v2/remove", { image: P.src.toDataURL("image/png"), who, look: model.look, size: model.size, steps: model.steps, seed: 1 }); } catch (e) { j = { error: "The board's server did not answer." }; }
  if (placer !== P) return; P.busy = false; if (j.error) return placerSay(j.error, "err");
  let f; try { f = figureOf(P.src, await canvasOf(j.image, P.src.width, P.src.height)); } catch (e) { return placerSay(e.message, "err"); }
  if (placer !== P) return; if (!f) return placerSay("The model changed nothing, so it did not find " + who + ". Try another name, for example with where it is: the bird on the branch.", "err");
  const [x1, y1, x2, y2] = f.box, W = P.src.width, H = P.src.height, bw = x2 - x1, bh = y2 - y1, cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, way = wayOf(P.action), pad = 16;
  P.box = f.box; P.plate = f.plate; const fx = Math.max(0, x1 - pad), fy = Math.max(0, y1 - pad), fw = Math.min(W, x2 + pad) - fx, fh = Math.min(H, y2 + pad) - fy;
  P.fig = cv(fw, fh); P.fig.getContext("2d").drawImage(P.src, fx, fy, fw, fh, 0, 0, fw, fh);
  const far = (d, at, size, full) => !d ? at : way.leaves ? (d > 0 ? full - size * 0.1 : size * 0.1) : (d > 0 ? full - size * 0.6 : size * 0.6);   // a first guess from the words: to the edge, or half out of the picture, where the copy can still be seen and dragged
  P.end = way.dx || way.dy ? { x: far(way.dx, cx, bw, W), y: far(way.dy, cy, bh, H), k: way.k } : { x: clamp(cx + (cx < W / 2 ? 1 : -1) * W * 0.25, bw / 2, W - bw / 2), y: cy, k: way.k };
  $("plsize").value = Math.round(P.end.k * 100); placerDraw();
  placerSay((f.part > 0.4 ? "A large part of the picture changed, so check the outline. " : "") + "Drag the pale copy to where " + who + " is in the last frame.");
}
async function openPlacer(s, action, fresh) {   // fresh: the frames are still plain copies, so they are drawn over; otherwise what is on them goes to the bin
  closePop(); closePlacer(); if (!s || !s.beats || zoomed() !== s) return;
  if (needLive()) return say(NEEDLIVE(), "err");
  if (!engRun) return say("ComfyUI is off. Start it with the ComfyUI button at the top, then press Draw frames.", "err");
  const first = s.beats[0].cards.drawing; if (!first || !files[first]) return say("The first frame has no sketch for the model to look at.", "err");
  await flushPad(); const [W, H] = SIZES[model.size], P = placer = { s, who: "", action: action || s.beats.map(b => b.text).filter(Boolean).join(" ") || s.text || "", fresh: !!fresh, box: null, busy: false, end: { x: 0, y: 0, k: 1 } };
  const p = el("div", "pop"); p.id = "placer"; p.setAttribute("role", "dialog"); p.setAttribute("aria-label", "Draw the frames of " + s.name);
  const head = el("div", "th"), hb = el("b"), x = el("button", "ic"); hb.textContent = "Draw the frames of " + s.name; x.textContent = "×"; x.setAttribute("aria-label", "Close"); x.title = "Close (Esc)"; x.onclick = closePlacer; head.append(hb, el("span", "sp"), x);
  const l = el("label"), ls = el("span"), who = el("input"), find = el("button", "txt"); ls.textContent = "Who or what moves"; who.type = "text"; who.id = "plwho"; who.maxLength = 120; who.placeholder = "the bird"; find.textContent = "Find it"; find.title = "The model takes it out of the sketch, so the board sees where it is"; find.onclick = placerFind;
  who.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); placerFind(); } }); l.append(ls, who, find);
  const c = cv(W, H); c.id = "plcv"; c.setAttribute("aria-label", "The sketch. Drag to set where the figure is in the last frame.");
  const l2 = el("label"), s2 = el("span"), size = el("input"); s2.textContent = "Size in the last frame"; size.type = "range"; size.id = "plsize"; size.min = 30; size.max = 250; size.value = 100; size.oninput = () => { P.end.k = size.value / 100; placerDraw(); }; l2.append(s2, size);
  const msg = el("span", "dimtxt"); msg.id = "plmsg"; msg.setAttribute("role", "status");
  const acts = el("div", "acts"), go = el("button", "pri"), no = el("button"); go.id = "pldraw"; go.textContent = "Draw " + (s.beats.length - 1) + " frames"; go.disabled = true; go.onclick = () => drawPlaced(); no.textContent = "Close"; no.onclick = closePlacer;
  const hint = el("span", "dimtxt"); hint.textContent = "The frames in between are stepped evenly. " + (fresh ? "" : "What is on the frames now goes to the bin."); acts.append(go, no, hint);
  p.append(head, l, c, l2, msg, acts); document.body.append(p);
  let grab = null; const at = e => { const r = c.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H }; };   // drag anywhere on the sketch: the last place moves along
  c.addEventListener("pointerdown", e => { if (!P.box || e.button !== 0) return; e.preventDefault(); try { c.setPointerCapture(e.pointerId); } catch (err) {} const m = at(e); grab = { x: m.x - P.end.x, y: m.y - P.end.y }; });
  c.addEventListener("pointermove", e => { if (!grab) return; const m = at(e); P.end.x = clamp(m.x - grab.x, -W * 0.3, W * 1.3); P.end.y = clamp(m.y - grab.y, -H * 0.3, H * 1.3); placerDraw(); });
  for (const n of ["pointerup", "pointercancel"]) c.addEventListener(n, () => { grab = null; });
  c.addEventListener("wheel", e => { if (!P.box) return; e.preventDefault(); P.end.k = clamp(P.end.k * Math.exp(-clamp(e.deltaY, -200, 200) * 0.002), 0.3, 2.5); size.value = Math.round(P.end.k * 100); placerDraw(); }, { passive: false });
  placerSay("Looking at the sketch…");
  try { P.src = await canvasOf(files[first].url, W, H); } catch (e) { return placerSay(e.message, "err"); }
  if (placer !== P) return; placerDraw(); placerSay("Finding out who moves…");
  let j; try { j = P.action ? await post("/api/v2/who", { image: P.src.toDataURL("image/png"), action: expand(P.action) }) : { who: "" }; } catch (e) { j = { who: "" }; }
  if (placer !== P) return; who.value = j.who || "";
  if (who.value) placerFind(); else { placerSay("Write who or what moves, for example: the bird. Then press Find it."); who.focus(); }
}
async function drawPlaced() {            // every frame but the first: the figure drawn at its stepped place on the emptied sketch
  const P = placer; if (!P || !P.box || P.busy) return; const s = P.s, n = s.beats.length, b0 = board, figure = P.fig.toDataURL("image/png"), W = P.src.width, H = P.src.height;
  closePlacer(); if (zoomed() !== s) return; await flushPad(); let mine = null; if (!P.fresh) { remember(); held = null; mine = bundo[bundo.length - 1]; }   // plain copies are simply drawn over; anything else can be taken back
  batch = { stop: false, beats: true }; restMark(); let done = 0, err = "", pasted = 0;
  for (let k = 1; k < n; k++) {
    if (batch.stop || board !== b0 || !s.beats || s.beats.length !== n) break;
    const f = s.beats[k], a = placeAt(P, k, n), gone = a.cx + a.w / 2 < 0 || a.cx - a.w / 2 > W || a.cy + a.h / 2 < 0 || a.cy - a.h / 2 > H; let pic = P.plate;
    say("Drawing frame " + f.name + " · " + k + " of " + (n - 1) + "…", "busy");
    if (!gone) {                           // out of the picture, a frame is the empty place itself
      let j; try { j = await post("/api/v2/place", { image: blueMark(P.plate, a.cx, a.cy, a.w * 1.1, a.h * 1.1).toDataURL("image/png"), figure, who: P.who, text: expand(f.text || ""), look: model.look, size: model.size, steps: model.steps, seed: 1 }); } catch (e) { j = { error: "The board's server did not answer." }; }
      if (j.error) { err = j.error; break; }
      try { pic = keepFigure(await imgOf(j.image), P.plate, a.cx, a.cy, a.w, a.h); } catch (e) { err = e.message; break; }
      if (!drewIt(pic, P.plate, a)) { pic = pasteFigure(P, a); pasted++; }   // over busy lines the model sometimes draws nothing: then the cut-out figure itself is laid there
    }
    if (board !== b0 || !s.beats || !s.beats.includes(f)) break;
    const old = f.cards.drawing, id = P.fresh && old ? old : newId("c") + k, c = await post("/api/v2/card", { id, image: pic.toDataURL("image/png") }); if (c.error) { err = c.error; break; }
    if (board !== b0 || !s.beats || !s.beats.includes(f)) break;
    if (old && old !== id) binCard(old);    // what was drawn there before waits in the bin
    files[id] = c.file; if (!board.cards[id]) board.cards[id] = { row: "drawing", text: "" }; board.cards[id].ontop = true; f.cards.drawing = id;
    done++; monKey = ""; if (cur.shot === f.id) { cur.card = id; loadPad(); } layout(); wallDraw(); saveBoard(true);
  }
  batch = null; restMark(); if (!done && mine && bundo[bundo.length - 1] === mine) bundo.pop();
  say(err || (done ? done + (done === 1 ? " frame" : " frames") + " drawn with " + P.who + " at its place." + (pasted ? " In " + pasted + " the model drew nothing, so the figure was laid in as it is." : "") + " Not right? Press Draw frames again, or draw on a frame yourself." : ""), err ? "err" : "");
}
