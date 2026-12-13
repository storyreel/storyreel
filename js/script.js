// The Script view: the story of the film, shot by shot.

/* ---------- script: the story of the film, shot by shot ----------
   One paragraph per shot. Enter starts a new shot at the caret; Backspace at the start of a shot joins it to the one
   before, but only while it has no pictures (a shot with pictures leaves the film on the board, through the bin). Under
   its story a shot can carry rows: the film's lanes (Action, Camera … or lanes of its own), its mood and light, its
   colours and its notes. Each row comes from the shot's Add menu and goes again when it is left empty. The cast and the
   looks of the film stand beside the story. Nothing here is syntax: what is shown is what is stored. */
const FILM_LANES = [{ key: "action", name: "Action" }, { key: "dialogue", name: "Dialogue" }, { key: "camera", name: "Camera" }, { key: "sound", name: "Sound" }];   // offered while the film has no lanes yet
const XR_LANES = [{ key: "space", name: "Physical Space" }, { key: "input", name: "User Input" }, { key: "shape", name: "Shape" }];   // the HoloFlows lanes for XR, offered while the film lacks them
const SROWS = [["tone", "Mood and light"], ["colour", "Colours"], ["notes", "Notes"]];   // a shot's own fields besides its lanes, named as in its description
const PLUS12 = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12h14M12 5v14"></path></svg>';
const CHECK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4 10-10"></path></svg>';
const CROSS = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>';
const ARROW = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"></path></svg>';
let castRows = [], lookRows = [], sayScript = null;
const openRows = new Set();              // "shot id|row" of rows just added from the menu and not filled in yet
const reEsc = v => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const castNames = () => Object.keys(board.cast || {}).sort((a, b) => b.length - a.length);
function expand(text) {                  // the cast's descriptions in place of their names: this is what the model is told
  const cast = board && board.cast || {}, keys = Object.keys(cast).filter(k => (cast[k] || "").trim()).sort((a, b) => b.length - a.length);
  return keys.length && text ? text.replace(new RegExp("\\b(" + keys.map(reEsc).join("|") + ")\\b", "g"), k => cast[k]) : text || "";
}
function scStep() { remember(); held = null; }   // a shot comes or goes: a step for Ctrl+Z on the board. Typing is not one, as in the board's own fields
function scSettle() {                    // after shots came or went
  tidy(); fixCur(); if (!curShot() && !cur.card && board.shots[0].cards[phase]) cur = { card: board.shots[0].cards[phase], shot: board.shots[0].id };   // as at the start: an empty first shot is not picked
  t = target = Math.min(t, total()); monKey = ""; saveBoard(); scCount();
}
function scSay(text) { clearTimeout(sayScript); $("sstat").textContent = $("sstat").title = text || ""; if (text) sayScript = setTimeout(() => scSay(""), 9000); }
const scCount = () => { $("scount").textContent = board.shots.length + (board.shots.length === 1 ? " shot · " : " shots · ") + fmt(film()) + " s"; };
function scFit(ta) { if (!ta.isConnected) return; ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px"; ta.classList.toggle("long", ta.scrollHeight > 40); }   // a field as tall as its text
async function scOpen(s) { await showView("board"); select({ card: s.cards[phase] || null, shot: s.id }, true); }
const scHas = s => (s.beats || [s]).some(f => Object.values(f.cards || {}).some(Boolean)) || board.rows.some(r => isRender(r) && renderOf(s, r.key));   // pictures of its own, or renders in its folder

function scRender() {                    // the whole tab, from the board
  castRows = Object.entries(board.cast || {}).map(([name, desc]) => ({ name, desc }));
  const seen = new Set(); lookRows = [];
  for (const [name, desc] of Object.entries(board.looks || {})) { seen.add(name); lookRows.push({ name, desc, bound: name }); }
  for (const r of board.rows) { const n = r.type === "colour" && (r.look || r.name); if (n && !seen.has(n)) { seen.add(n); lookRows.push({ name: n, desc: r.style || "", bound: n }); } }   // a row's look the film has not named yet
  scSay(""); scList(); scCast(); scLooks(); mark();
}
function scList(focus) {                 // the story: every shot, then an empty paragraph for the next one
  const list = $("slist"); list.textContent = "";
  for (const s of board.shots) list.append(scShot(s));
  list.append(scNext()); scCount();
  for (const ta of list.querySelectorAll("textarea.edit")) scFit(ta);
  if (focus) scFocus(focus);
}
function scFocus(f) {                    // the caret into a shot's story ({ id, at }) or into one of its rows ({ id, row, at })
  const a = $("slist").querySelector('article[data-id="' + f.id + '"]'); if (!a) return;
  const x = f.row ? a.querySelector('.srow[data-row="' + f.row + '"] textarea') : a.querySelector("textarea.stext"); if (!x) return;
  x.focus(); const p = f.at == null || f.at === Infinity ? x.value.length : Math.min(f.at, x.value.length); x.setSelectionRange(p, p);
}
function scShot(s) {
  const a = el("article", "sshot"); a.dataset.id = s.id;
  const th = el("button", "th"), b = bestOf(s), bu = b && (b.x ? thumbOf(b.x) : b.url);
  if (bu) th.style.backgroundImage = 'url("' + bu + '")'; else th.classList.add("none");
  th.title = "Open this shot on the Board"; th.setAttribute("aria-label", "Open " + s.name + " on the Board"); th.onclick = () => scOpen(s);
  const body = el("div", "sbody"), head = el("div", "shd"), name = el("input", "sname"), dur = el("span", "sdur"), open = el("button", "ring sm sopen");
  name.type = "text"; name.maxLength = 60; name.value = s.name; name.size = Math.max(3, s.name.length); name.spellcheck = false; name.setAttribute("aria-label", "Name of the shot");
  name.oninput = () => { s.name = name.value.slice(0, 60) || "Shot"; name.size = Math.max(3, name.value.length); saveBoard(); };
  name.onblur = () => { if (!name.value.trim()) name.value = s.name; };
  name.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); scFocus({ id: s.id, at: Infinity }); } };
  dur.textContent = fmt(s.dur) + " s" + (s.beats ? " · " + s.beats.length + " frames" : ""); dur.title = "Its length: drag its cut on the Board";
  open.innerHTML = ARROW; open.setAttribute("aria-label", "Open " + s.name + " on the Board"); open.title = "Open this shot on the Board: its drawing, colours, mood, lanes and notes"; open.onclick = () => scOpen(s);
  const add = el("button", "txt sadd"); add.id = "sadd-" + s.id; add.innerHTML = PLUS12; add.append("Add");
  add.title = "Add a lane, the mood and light, the colours or notes to this shot"; add.setAttribute("aria-haspopup", "menu"); add.onclick = () => scMenu(add, s);
  head.append(name, dur, el("span", "sp"), add, open);
  const rows = el("div", "srows"); scRows(rows, s);
  body.append(head, scStory(s), rows); a.append(th, body); return a;
}
function scStory(s) {                    // the story of one shot: a field over a copy of its text, so that the cast's names can be marked
  const w = el("div", "story"), m = el("div", "mirror"), ta = el("textarea", "stext");
  m.setAttribute("aria-hidden", "true"); ta.rows = 1; ta.maxLength = 1500; ta.value = s.text || ""; ta.placeholder = "What does this shot show?"; ta.setAttribute("aria-label", "What " + s.name + " shows");
  const show = () => { m.innerHTML = scMarks(ta.value); }; show();
  ta.oninput = () => { s.text = ta.value; show(); saveBoard(); };
  ta.onkeydown = e => scKeys(e, s, ta);
  w.append(m, ta); return w;
}
function scMarks(v) {                    // the text as HTML, each name of the cast marked
  const esc = x => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"), names = castNames();
  let out = "", k = 0;
  if (names.length) { const re = new RegExp("\\b(" + names.map(reEsc).join("|") + ")\\b", "g"); let m; while ((m = re.exec(v))) { out += esc(v.slice(k, m.index)) + '<mark class="who">' + esc(m[0]) + "</mark>"; k = m.index + m[0].length; } }
  return out + esc(v.slice(k)) + "​";   // the last character keeps an empty last line as tall as the field's
}
function scRemark() { for (const a of $("slist").querySelectorAll("article[data-id]")) a.querySelector(".mirror").innerHTML = scMarks(a.querySelector("textarea.stext").value); }
function scKeys(e, s, ta) {
  const i = board.shots.indexOf(s), a = ta.selectionStart, b = ta.selectionEnd, v = ta.value, plain = !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
  if (e.isComposing || i < 0 || !plain) return;
  if (e.key === "Enter") { e.preventDefault(); scSplit(i, v.slice(0, a), v.slice(b)); }
  else if (e.key === "Backspace" && a === 0 && b === 0 && i > 0) { e.preventDefault(); scJoin(i); }
  else if (e.key === "Delete" && a === v.length && b === v.length && i < board.shots.length - 1) { e.preventDefault(); scJoin(i + 1); }
  else if (e.key === "ArrowUp" && a === 0 && b === 0 && i > 0) { e.preventDefault(); scFocus({ id: board.shots[i - 1].id, at: Infinity }); }
  else if (e.key === "ArrowDown" && a === v.length && b === v.length) { e.preventDefault(); const n = board.shots[i + 1]; if (n) scFocus({ id: n.id, at: 0 }); else $("snext").focus(); }
}
function scNewName(i) {                  // the name of a shot that comes after shot i: after 3 Walk comes 3b, after the last shot the next number
  const num = nm => { const m = /^(\d+)([a-z]?)\b/.exec(nm || ""); return m ? { n: +m[1], l: m[2] } : null; };
  if (i >= board.shots.length - 1) return String(Math.max(0, ...board.shots.map(s => (num(s.name) || { n: 0 }).n)) + 1);
  const p = i >= 0 && num(board.shots[i].name), used = new Set(board.shots.map(s => s.name.split(" ")[0]));
  if (p) for (let k = p.l ? p.l.charCodeAt(0) - 96 : 1; k < 26; k++) { const c = p.n + String.fromCharCode(97 + k); if (!used.has(c)) return c; }
  return "New shot";
}
const scNew = (name, text) => ({ id: newId("s"), name, dur: clamp(barLen(), MIN, 600), text, cards: {} });   // a new shot is one bar long, as on the board
function scSplit(i, before, rest) {      // Enter: what follows the caret becomes a new shot after this one
  const s = board.shots[i]; scStep();
  if (!before.trim() && rest.trim()) {   // at the very start: a new empty shot before this one, and the story stays with its pictures
    board.shots.splice(i, 0, scNew(scNewName(i - 1), "")); scSettle(); scList({ id: s.id, at: 0 }); return;
  }
  const n = scNew(scNewName(i), rest.trim()); s.text = before.replace(/\s+$/, "");
  board.shots.splice(i + 1, 0, n); scSettle(); scList({ id: n.id, at: 0 });
}
function scJoin(i) {                     // shot i and the one before it become one shot: one without pictures goes, its story and rows go on in the other
  const p = board.shots[i - 1], s = board.shots[i], ph = scHas(p), sh = scHas(s);
  if (ph && sh) return scSay(p.name + " and " + s.name + " both have pictures. To take one out, drag it onto the bin on the Board.");
  const empty = x => !(x.text || "").trim() && !SROWS.some(([k]) => x[k]) && !Object.keys(x.lanes || {}).length;
  const keep = sh || (!ph && empty(p) && !empty(s)) ? s : p, gone = keep === s ? p : s;   // an empty shot before a written one goes, and the written one keeps its name
  scStep();
  const head = (p.text || "").replace(/\s+$/, ""), tail = (s.text || "").trim();
  keep.text = head && tail ? head + " " + tail : head || tail;
  for (const [k] of SROWS) { const v = [p[k], s[k]].filter(Boolean); if (v.length) keep[k] = v.join(k === "notes" ? "\n" : ", "); }
  const lanes = {}; for (const x of [p, s]) for (const [k, v] of Object.entries(x.lanes || {})) if (v) lanes[k] = lanes[k] ? lanes[k] + "; " + v : v;
  if (Object.keys(lanes).length) keep.lanes = lanes;
  board.shots.splice(board.shots.indexOf(gone), 1); scSettle(); scList({ id: keep.id, at: head.length });
}
function scNext() {                      // the empty paragraph after the last shot: writing in it makes the next shot
  const a = el("article", "sshot"), th = el("div", "th none"), body = el("div", "sbody"), head = el("div", "shd"), nm = el("span", "sname"), w = el("div", "story"), ta = el("textarea", "stext free");
  nm.textContent = scNewName(board.shots.length - 1); head.append(nm);
  ta.id = "snext"; ta.rows = 1; ta.placeholder = "Write the next shot here. A new paragraph is a new shot."; ta.setAttribute("aria-label", "The next shot");
  ta.oninput = () => { if (!ta.value.trim()) return; scStep(); const n = scNew(nm.textContent, ta.value.replace(/^\s+/, "")); board.shots.push(n); scSettle(); scList({ id: n.id, at: Infinity }); };
  ta.onkeydown = e => {
    if (e.key === "Enter") e.preventDefault();
    else if ((e.key === "ArrowUp" || e.key === "Backspace") && !ta.value) { e.preventDefault(); const l = board.shots[board.shots.length - 1]; if (l) scFocus({ id: l.id, at: Infinity }); }
  };
  w.append(ta); body.append(head, w); a.append(th, body); return a;
}

/* a shot's rows: the film's lanes, then its mood and light, its colours and its notes */
const scDefs = () => board.lanes.map(a => ({ id: "lane:" + a.key, key: a.key, name: a.name, lane: true })).concat(SROWS.map(([key, name]) => ({ id: key, key, name })));
const scVal = (s, r) => (r.lane ? (s.lanes || {})[r.key] : s[r.key]) || "";
function scRows(box, s) {
  box.textContent = "";
  for (const r of scDefs()) { const v = scVal(s, r); if (v.trim() || openRows.has(s.id + "|" + r.id)) box.append(scRow(s, r, v)); }
}
function scRow(s, r, v) {
  const d = el("div", "srow"), lab = el("span", "rlab"), val = el("div", "rval"), ta = el("textarea", "edit"); d.dataset.row = r.id;
  lab.textContent = r.name; ta.rows = 1; ta.value = v; ta.maxLength = r.lane ? 600 : { tone: 400, colour: 200, notes: 3000 }[r.key]; ta.setAttribute("aria-label", r.name + " of " + s.name);
  ta.placeholder = r.lane ? "" : { tone: "low winter sun, long blue shadows", colour: "deep blue, ochre, a little white", notes: "For you and the animation. Never sent to the model." }[r.key];
  const sw = !r.lane && r.key === "colour" ? el("span", "splan") : null;   // the colour plan as the board reads it
  const paint = () => { if (!sw) return; sw.textContent = ""; for (const c of planOf(s).slice(0, 8)) { const i = el("i"); i.style.background = css(c); i.title = nameOf(c); sw.append(i); } sw.hidden = !sw.childElementCount; };
  ta.oninput = () => {
    if (r.lane) { s.lanes = s.lanes || {}; if (ta.value.trim()) s.lanes[r.key] = ta.value; else delete s.lanes[r.key]; if (!Object.keys(s.lanes).length) delete s.lanes; }
    else if (ta.value.trim()) s[r.key] = ta.value; else delete s[r.key];
    paint(); scFit(ta); saveBoard();
  };
  ta.onblur = () => { if (ta.value.trim()) return; openRows.delete(s.id + "|" + r.id); d.remove(); };   // left empty, the row goes
  ta.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && (r.lane || r.key !== "notes")) { e.preventDefault(); ta.blur(); } };   // only notes run over several lines
  if (sw) val.append(sw); val.append(ta); d.append(lab, val); paint(); return d;
}
function scMenu(btn, s) {                // Add: the lanes, then mood and light, colours and notes, with a tick where the shot has one
  pop(btn, p => {
    p.classList.add("smenu"); p.setAttribute("role", "menu");
    const has = r => !!scVal(s, r).trim() || openRows.has(s.id + "|" + r.id);
    const item = r => {
      const b = el("button", "txt" + (has(r) ? " done" : "")); b.setAttribute("role", "menuitem"); b.append(r.name);
      if (has(r)) { b.append(el("span", "sp")); b.insertAdjacentHTML("beforeend", CHECK); }
      b.onclick = () => { closePop(); scAdd(s, r); }; p.append(b);
    };
    const head = el("span", "lbl"); head.textContent = "Lanes"; p.append(head);
    for (const a of board.lanes.length ? board.lanes : FILM_LANES) item({ id: "lane:" + a.key, key: a.key, name: a.name, lane: true });
    const xr = board.lanes.length < 8 ? XR_LANES.filter(a => !board.lanes.some(b => b.key === a.key || b.name.toLowerCase() === a.name.toLowerCase())) : [];
    for (const a of xr) item({ id: "lane:" + a.key, key: a.key, name: a.name, lane: true });
    if (board.lanes.length < 8) { const b = el("button", "txt more"); b.setAttribute("role", "menuitem"); b.innerHTML = PLUS12; b.append("New lane…"); b.onclick = () => scLaneName(p, s); p.append(b); }
    p.append(el("hr"));
    for (const [key, name] of SROWS) item({ id: key, key, name });
  });
}
function scAdd(s, r) {                   // the row shows, empty, with the caret in it
  if (r.lane && !board.lanes.some(a => a.key === r.key)) { board.lanes.push({ key: r.key, name: r.name }); saveBoard(); }   // an offered lane becomes one of the film's
  openRows.add(s.id + "|" + r.id);
  const a = $("slist").querySelector('article[data-id="' + s.id + '"]'); if (!a) return;
  scRows(a.querySelector(".srows"), s); for (const ta of a.querySelectorAll("textarea.edit")) scFit(ta);
  scFocus({ id: s.id, row: r.id, at: Infinity });
}
function scLaneName(p, s) {              // New lane…: its name, typed into the menu
  p.textContent = ""; p.classList.remove("smenu");
  const l = el("label"), sp = el("span"), inp = el("input"), b = el("button", "txt");
  sp.textContent = "Lane"; inp.type = "text"; inp.maxLength = 40; inp.placeholder = "Props, Music, Effects…"; l.append(sp, inp); b.textContent = "Add the lane";
  const go = () => {
    const name = inp.value.trim().replace(/\s+/g, " ").slice(0, 40); if (!name) return inp.focus();
    const same = board.lanes.find(a => a.name.toLowerCase() === name.toLowerCase()); closePop();
    if (same) return scAdd(s, { id: "lane:" + same.key, key: same.key, name: same.name, lane: true });
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 17) || "lane"; let key = base;
    for (let k = 2; board.lanes.some(a => a.key === key); k++) key = base + k;
    scAdd(s, { id: "lane:" + key, key, name, lane: true });
  };
  inp.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); go(); } }; b.onclick = go;
  p.append(l, b); setTimeout(() => inp.focus(), 0);
}
addEventListener("resize", () => { if (board && view === "script") for (const ta of document.querySelectorAll("#vscript textarea.edit")) scFit(ta); });

/* the cast: names the story uses, and how each one looks. Only the model gets the description, in the name's place */
function scCastSave() {                  // the list as the board keeps it: a name in capitals; of two alike the first counts
  const out = {};
  for (const c of castRows) if (c.name && !(c.name in out)) out[c.name] = c.desc;
  board.cast = out; saveBoard(); scRemark();
}
function scCast(focusLast) {
  const box = $("castlist"); box.textContent = "";
  for (const c of castRows) {
    const d = el("div", "crow"), name = el("input", "cname"), ta = el("textarea", "edit"), x = el("button", "ic xbtn");
    name.type = "text"; name.maxLength = 30; name.value = c.name; name.size = Math.max(4, c.name.length); name.placeholder = "NAME"; name.spellcheck = false;
    name.setAttribute("aria-label", "A name in the story"); name.title = "In capitals, as the story writes it: TREE, OLD_MAN";
    ta.rows = 1; ta.maxLength = 600; ta.value = c.desc; ta.setAttribute("aria-label", "How " + (c.name || "it") + " looks");
    const hint = () => { ta.placeholder = c.name ? "How does " + c.name + " look?" : "How does it look?"; }; hint();
    name.oninput = () => {
      const at = name.selectionStart, v = name.value.toUpperCase().replace(/\s/g, "_").replace(/[^A-Z0-9_]/g, "").replace(/^[^A-Z]+/, "");
      if (v !== name.value) { name.value = v; name.setSelectionRange(Math.min(at, v.length), Math.min(at, v.length)); }
      c.name = v; name.size = Math.max(4, v.length); hint(); scCastSave();
    };
    ta.oninput = () => { c.desc = ta.value; scFit(ta); scCastSave(); };
    const drop = () => { castRows = castRows.filter(o => o !== c); scCastSave(); scCast(); };
    d.addEventListener("focusout", e => { if (!d.contains(e.relatedTarget) && !c.name && !c.desc.trim()) drop(); });   // left empty, it goes
    x.innerHTML = CROSS; x.setAttribute("aria-label", "Take " + (c.name || "this name") + " out of the cast"); x.title = "Take it out of the cast"; x.onclick = drop;
    d.append(name, ta, x); box.append(d);
  }
  for (const ta of box.querySelectorAll("textarea")) scFit(ta);
  if (focusLast) { const n = box.querySelectorAll(".cname"); if (n.length) n[n.length - 1].focus(); }
}
$("castadd").onclick = () => { const empty = [...$("castlist").querySelectorAll(".cname")].find(x => !x.value); if (empty) return empty.focus(); castRows.push({ name: "", desc: "" }); scCast(true); };

/* the looks: how a colour row is painted. A row follows its look when the look is renamed or written anew */
const lookUsers = n => board.rows.filter(r => r.type === "colour" && (r.look || r.name) === n);
function scLookSave() {
  const out = {};
  for (const k of lookRows) if (k.name && !(k.name in out)) out[k.name] = k.desc;
  board.looks = out; saveBoard();
}
function scLooks(focusLast) {
  const box = $("looklist"); box.textContent = "";
  for (const k of lookRows) {
    const d = el("div", "lrow"), head = el("div", "lhead"), name = el("input", "lname"), used = el("span", "lused"), x = el("button", "ic xbtn"), ta = el("textarea", "edit");
    name.type = "text"; name.maxLength = 60; name.value = k.name; name.placeholder = "Name"; name.setAttribute("aria-label", "Name of the look");
    ta.rows = 1; ta.maxLength = 600; ta.value = k.desc; ta.placeholder = "How it is painted, in one sentence"; ta.setAttribute("aria-label", "How " + (k.name || "this look") + " is painted");
    const tell = () => { const u = k.bound ? lookUsers(k.bound) : []; used.textContent = u.length ? (u.length > 1 ? "rows " : "row ") + u.map(rowName).join(", ") : ""; x.hidden = !!u.length; }; tell();
    name.oninput = () => {
      k.name = name.value.trim().slice(0, 60);
      const taken = lookRows.some(o => o !== k && o.name === k.name);
      if (k.name && !taken) { if (k.bound && k.bound !== k.name) { for (const r of lookUsers(k.bound)) r.look = k.name; modelCap(); } k.bound = k.name; }   // its rows keep it under the new name
      scLookSave();
    };
    ta.oninput = () => {
      k.desc = ta.value; scFit(ta);
      if (ta.value.trim() && k.bound) for (const r of lookUsers(k.bound)) r.style = ta.value.trim().replace(/\s+/g, " ").slice(0, 600);   // its rows are painted the new way
      scLookSave();
    };
    const drop = () => { lookRows = lookRows.filter(o => o !== k); scLookSave(); scLooks(); };
    d.addEventListener("focusout", e => { if (!d.contains(e.relatedTarget) && !k.name && !k.desc.trim()) drop(); });
    x.innerHTML = CROSS; x.setAttribute("aria-label", "Remove the look " + (k.name || "")); x.title = "Remove this look"; x.onclick = drop;
    head.append(name, used, x); d.append(head, ta); box.append(d);
  }
  for (const ta of box.querySelectorAll("textarea")) scFit(ta);
  if (focusLast) { const n = box.querySelectorAll(".lname"); if (n.length) n[n.length - 1].focus(); }
}
$("lookadd").onclick = () => { const empty = [...$("looklist").querySelectorAll(".lname")].find(x => !x.value); if (empty) return empty.focus(); lookRows.push({ name: "", desc: "", bound: "" }); scLooks(true); };
