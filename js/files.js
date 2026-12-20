// Where a film is, and what it holds.
// The Open and Save as window is built like the computer's own file window, so there is nothing to learn: places at the
// left, what a folder holds in a list, and at the top a path to copy or to paste. A film is a folder; here it shows as
// one line with its first picture, and nobody has to look into it to open it. The board's server lists the folders
// (/api/films); a film is opened, started or saved under a name as before (useProject, js/app.js).

const FWICON = (() => {                      // the window's small pictures, drawn in lines like the board's
  const i = (d, s) => '<svg width="' + (s || 15) + '" height="' + (s || 15) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"></path></svg>';
  const folder = "M3 7.5V18a1.5 1.5 0 0 0 1.5 1.5h15A1.5 1.5 0 0 0 21 18V9a1.5 1.5 0 0 0-1.5-1.5H12l-2-2.5H4.5A1.5 1.5 0 0 0 3 6.5z";
  return {
    x: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>',
    back: i("M19 12H5M11 6l-6 6 6 6"), up: i("M12 19V5M6 11l6-6 6 6"), go: i("M5 12h14M13 6l6 6-6 6"), into: i("M9 6l6 6-6 6", 12),
    folder: i(folder, 16), newfolder: i(folder + "M12 11v5M9.5 13.5h5"),
    recent: i("M12 7.5V12l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z"), desktop: i("M3.5 5.5h17v11h-17zM9 20h6M12 16.5V20"),
    documents: i("M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20zM14 3.5v4h4"), downloads: i("M12 4v11M8 11l4 4 4-4M5 19.5h14"),
    drive: i("M4 14.5h16v4.5H4zM4 14.5 6.5 5.5h11l2.5 9M16.5 16.75h.01"), show: i("M10 5H5v14h14v-5M14 5h5v5M19 5l-8 8", 14),
    pen: i("M4 20l4-1L19 8l-3-3L5 16z", 14), prog: i("M4 6.5h16v11H4zM4 10.5h16", 14), small: i(folder, 13),   // who made a row's pictures: drawn, or another program; and a folder in an opened line
    model: '<svg width="14" height="14" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="13" fill="none" stroke="currentColor" stroke-width="4"></circle></svg>',   // the model's ring, as on the Live button
    right: '<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 2 6.5 5 3.5 8"></path></svg>',
    down: '<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5"></path></svg>'
  };
})();
const fileDate = sec => {                    // when something was last changed: "19 Dec", with the year when it is not this one
  if (!sec) return "";
  const d = new Date(sec * 1000);
  return d.getDate() + " " + "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[d.getMonth()] + (d.getFullYear() === new Date().getFullYear() ? "" : " " + d.getFullYear());
};

/* ---------- the Open and Save as window ----------
   st: what the server says about the open film (/api/project). first: the films opened before (/api/films), which is
   what the window starts with. must: no film is open, so the window stays until one is. mode "save": it starts as Save as.
   A click marks a line, a double click opens it: a film opens, a folder is gone into. The path at the top is that of the
   marked film, or else of the folder in view. Save as is the same window with a name: the film's folder moves into the
   folder in view, under that name. */
function openFiles(st, first, must, mode) {
  if ($("fwin")) return;
  closePop();
  const mk = (tag, cls, text) => { const e = el(tag, cls); if (text != null) e.textContent = text; return e; };
  const veil = el("div"), w = el("div", "pop"), head = el("div", "fh"), title = el("b"), x = el("button", "ic"), nav = el("div", "fnav"), back = el("button", "ic"), up = el("button", "ic"),
    bar = el("div", "fbar"), pathI = el("input"), missS = mk("span", "fmiss", "not found"), goB = el("button"), copyB = mk("button", "fcopy", "Copy path"), newB = el("button", "txt"),
    body = el("div", "fbody"), placesN = el("nav"), listD = el("div", "flist"),
    footO = el("div", "ffoot"), newFilm = mk("button", "lnk", "New film"), saveAs = mk("button", "lnk", "Save as…"), newVer = mk("button", "lnk", "New version"), openB = mk("button", "pri", "Open"), cancelO = mk("button", "lnk", "Cancel"),
    footS = el("div", "ffoot"), nameL = mk("label", "", "Film name"), nameI = el("input"), saveB = mk("button", "pri", "Save"), cancelS = mk("button", "lnk", "Cancel"),
    end = el("div", "fend"), err = el("div", "err"), whereS = el("span", "fw");
  let list = first, sel = "", hist = [], draft = null, miss = false, busy = false, copyT = 0, rowOf = new Map(), itemOf = new Map(), tb = null;
  const sep = first.sep || "\\", low = p => sep === "\\" ? p.toLowerCase() : p, same = (a, b) => low(a) === low(b);
  const saving = () => mode === "save";
  const can = it => it.film ? !saving() && it.there !== false && !it.open : true;   // what a click marks: a folder, or a film that is there and is not the open one. In Save as only folders: a film is no place for another film
  const marked = () => list.items.find(it => it.path === sel) || null;
  const beside = () => { const d = st.project.replace(/[\\/][^\\/]+$/, ""); return /^[A-Za-z]:$/.test(d) ? d + "\\" : d; };   // the folder the open film lies in
  const clock = s => { s = Math.round(s || 0); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  const close = () => { document.removeEventListener("keydown", key); w.remove(); veil.remove(); };

  const show = () => {                       // everything that follows what is marked, what is typed and what is in view
    const sv = saving(), m = marked(), here = m && m.film ? m.path : list.path, n = nameI.value.trim();
    title.textContent = sv ? "Save as" : "Open"; w.setAttribute("aria-label", title.textContent);
    back.disabled = !hist.length; up.disabled = list.parent == null;
    if (draft === null) { pathI.value = here; if (document.activeElement !== pathI) pathI.scrollLeft = pathI.scrollWidth; }   // a path too long for its field shows its end: the folder itself
    missS.hidden = !miss; goB.hidden = draft === null; copyB.disabled = !pathI.value.trim();
    newB.hidden = !sv; newB.disabled = !list.path;
    for (const [p, tr] of rowOf) { tr.classList.toggle("on", p === sel); tr.setAttribute("aria-selected", p === sel); }
    footO.hidden = sv; footS.hidden = !sv; openB.disabled = !m; saveB.disabled = !list.path;
    whereS.hidden = !sv; whereS.textContent = "";
    if (sv) whereS.append(mk("span", "", "Folder"), ...(list.path ? [mk("code", "", list.path.replace(/[\\/]+$/, "") + sep), mk("b", "", n || "…")] : [mk("code", "", "Choose a place at the left, or paste a path at the top")]));
  };
  const mark = (p, see) => { sel = p; draft = null; miss = false; err.textContent = ""; show(); if (see && rowOf.get(p)) rowOf.get(p).scrollIntoView({ block: "nearest" }); };
  const act = it => {                        // a double click, Enter or the Open button: a film opens, a folder is gone into
    if (!it.film) go(it.path, { inside: !!it.deep }); else if (can(it)) useProject({ path: it.path }, err);
  };
  const crumb = p => {                       // where a folder is, as the computer's own window says it: the place it is in, then the folders down to it
    let root = "", name = "";
    for (const pl of list.places || []) { const r = pl.path.replace(/[\\/]+$/, ""); if (r.length > root.length && (same(p, r) || low(p).startsWith(low(r) + sep))) { root = r; name = pl.name; } }
    return root ? [name, ...p.slice(root.length).split(/[\\/]/).filter(Boolean)].join(" › ") : p;
  };
  const fill = () => {                       // the places and the list, when another folder comes into view
    const sv = saving(), rec = !list.path;
    placesN.textContent = "";
    const place = (name, icon, on, path) => {
      const b = el("button"); b.innerHTML = FWICON[icon] || FWICON.folder; b.append(mk("span", "", name));
      if (on) b.setAttribute("aria-current", "true"); if (path) b.title = path; b.onclick = () => go(path); placesN.append(b);
    };
    place("Recent", "recent", rec, "");
    let group = "recent";
    for (const p of list.places || []) {
      const g = p.kind === "drive" ? "drive" : "known"; if (g !== group) placesN.append(el("hr")); group = g;
      place(p.name, p.kind, !rec && same(p.path, list.path), p.path);
    }
    listD.textContent = ""; rowOf = new Map(); itemOf = new Map();
    const t = el("table"), hd = el("tr"), th0 = el("thead"); tb = el("tbody");
    for (const c of ["Name", rec ? "Where" : "Kind", "Changed"]) { const th = mk("th", "", c); th.scope = "col"; hd.append(th); }
    for (const it of list.items) {
      const tr = el("tr"), th = el("th"), b = el("button", "nm"), pic = el("span", "pic"), nt = el("span", "nt"), nm = mk("span", "", it.name), c2 = el("td"), c3 = mk("td", "", fileDate(it.changed)), ok = can(it);
      th.scope = "row"; tr.className = (it.film ? "film" : "dir") + (it.open ? " open" : ok ? "" : " off");
      if (!it.film) pic.innerHTML = FWICON.folder;
      else if (it.thumb) { const im = el("img"); im.alt = ""; im.loading = "lazy"; im.draggable = false; im.src = "/api/thumb?path=" + encodeURIComponent(it.path) + "&card=" + it.thumb + "&v=" + (it.changed || 0); pic.append(im); }
      if (it.open) nm.append(mk("i", "", "open"));
      nt.append(nm);
      if (it.film && it.shots) nt.append(mk("small", "", (it.versions ? it.versions + " versions · " : "") + it.shots + (it.shots === 1 ? " shot" : " shots") + " · " + clock(it.dur)));
      b.append(pic, nt); b.title = it.path; th.append(b);
      if (rec && it.there === false) c2.textContent = "not found";
      else if (rec) { c2.className = "fwh"; c2.title = it.where || ""; c2.append(Object.assign(el("bdo"), { dir: "ltr", textContent: crumb(it.where || "") })); }
      else {
        c2.textContent = it.film ? "Film" : "Folder";
        if (it.film && it.inside) {          // variants made as folders of their own, inside this film's folder: the way to them
          const more = mk("button", "fin", it.inside + (it.inside === 1 ? " film inside" : " films inside")); more.insertAdjacentHTML("beforeend", FWICON.into);
          more.title = "Films that lie inside this film's folder"; more.onclick = e => { e.stopPropagation(); go(it.path, { inside: true }); }; c2.append(more);
        }
      }
      tr.append(th, c2, c3);
      tr.onclick = e => { if (!ok) return; if (e.detail >= 2) act(it); else mark(it.path); };   // the second click of a double click opens
      rowOf.set(it.path, tr); itemOf.set(tr, it); tb.append(tr);
    }
    th0.append(hd); t.append(th0, tb); listD.append(t);
    if (!list.items.length) listD.append(mk("div", "dimtxt fnone", rec ? (sv ? "No film was saved anywhere yet." : "No film yet.") : "No folders and no films in here."));
  };
  const places0 = () => {                    // Recent in Save as: the folders the films opened before lie in
    const seen = new Set(), items = [];
    for (const f of first.items) if (f.there !== false && f.where && !seen.has(low(f.where))) { seen.add(low(f.where)); items.push({ name: f.where.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || f.where, path: f.where, film: false, where: f.where, deep: true }); }   // deep: if that folder is a film's own (a variant lies in it), it is gone into all the same
    return items;
  };
  const go = async (path, o) => {            // another folder comes into view. o.inside: a film's own folder, for the films in it. o.pick: the line to mark there. o.back: where this came from is not remembered. o.typed: the path was typed, and "not found" stands in its field
    o = o || {}; if (busy) return false; busy = true;
    let j;
    if (!path && saving()) j = { path: "", name: "Recent", parent: null, items: places0(), places: list.places, sep: sep, pick: "" };
    else try { j = await post("/api/films", { path: path, inside: !!o.inside, typed: !!o.typed }); } catch (e) { j = { error: "The board's server did not answer." }; }
    busy = false;
    if (!w.isConnected) return false;
    if (j.error || !j.items) { if (o.typed && j.missing) miss = true; else err.textContent = j.error || "The board's server did not answer."; show(); return false; }
    if (!o.back) hist.push({ path: list.path, inside: !!list.inside, sel: sel });
    list = j; sel = ""; draft = null; miss = false; err.textContent = "";
    const want = o.pick || j.pick, it = want ? j.items.find(i => same(i.path, want)) : null; if (it && can(it)) sel = it.path;
    fill(); show(); if (sel) rowOf.get(sel).scrollIntoView({ block: "nearest" }); else listD.scrollTop = 0;
    return true;
  };
  const goBack = () => { const h = hist.pop(); if (h) go(h.path, { inside: h.inside, pick: h.sel, back: true }).then(ok => { if (!ok) show(); }); };
  const goUp = () => { if (list.parent != null) go(list.parent, { pick: list.path }); };
  const goTyped = async () => {
    const p = (draft || "").trim(); if (!p) { draft = null; miss = false; show(); return; }
    if (await go(p, { typed: true })) pathI.blur();
  };
  const step = d => {                        // the arrow keys move the mark
    const ok = list.items.filter(can); if (!ok.length) return;
    const i = ok.findIndex(it => it.path === sel); mark(ok[i < 0 ? (d > 0 ? 0 : ok.length - 1) : clamp(i + d, 0, ok.length - 1)].path, true);
  };
  const toSave = async () => {               // the same window, with a name: it starts in the folder the open film lies in
    mode = "save"; hist = []; sel = ""; err.textContent = ""; nameI.value = st.name && !st.name.startsWith(UNTITLED) ? st.name : "";
    if (!await go(beside(), { back: true })) { fill(); show(); }
    nameI.focus(); nameI.select();
  };
  const save = () => {
    const n = nameI.value.trim(); err.textContent = "";
    if (!list.path) { err.textContent = "Choose the folder the film goes into first."; return; }
    if (!n) { err.textContent = "Give the film a name."; nameI.focus(); return; }
    useProject({ path: list.path, name: n, move: true }, err);
  };
  const key = e => {                         // the window's keys; the board's own wait meanwhile (js/app.js)
    if (!w.isConnected) { document.removeEventListener("keydown", key); return; }
    const tg = e.target, field = tg && /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName);
    if (e.key === "Escape") { e.preventDefault(); if (field) tg.blur(); else if (!must) close(); return; }
    if (field || e.ctrlKey || e.metaKey) return;
    if (e.altKey && e.key === "ArrowUp" || e.key === "Backspace") { e.preventDefault(); goUp(); }
    else if (e.altKey && e.key === "ArrowLeft") { e.preventDefault(); goBack(); }
    else if (e.altKey) return;
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); step(e.key === "ArrowDown" ? 1 : -1); }
    else if (e.key === "Enter") {
      const b = tg && tg.closest ? tg.closest("button, a") : null, tr = b && b.closest("tbody tr");
      if (b && !tr) return;                  // one of the window's buttons has the keys: Enter presses it
      e.preventDefault(); const it = tr ? itemOf.get(tr) : marked(); if (it && (can(it) || !it.film)) act(it);
    }
  };

  veil.id = "veil"; w.id = "fwin"; w.setAttribute("role", "dialog"); w.setAttribute("aria-modal", "true"); if (must) w.dataset.must = "1";
  x.innerHTML = FWICON.x; x.ariaLabel = x.title = "Close"; back.innerHTML = FWICON.back; back.ariaLabel = back.title = "Back"; up.innerHTML = FWICON.up; up.ariaLabel = up.title = "The folder above";
  pathI.type = "text"; pathI.spellcheck = false; pathI.autocomplete = "off"; pathI.placeholder = "Paste a path, then press Enter"; pathI.setAttribute("aria-label", "Path");
  goB.innerHTML = FWICON.go; goB.ariaLabel = goB.title = "Go to this path"; copyB.title = "Copy this path";
  newB.innerHTML = FWICON.newfolder; newB.append("New folder"); newB.title = "A new folder in the folder in view";
  newFilm.title = "A new film. It starts without a name, as “" + UNTITLED + "” in " + (st.home ? st.home.replace(/[\\/]+$/, "").split(/[\\/]/).pop() : "Documents") + "; Save as… gives it a name and a place";
  saveAs.title = "Give the open film a name, or another place. Its folder moves there."; saveAs.hidden = !st.project;
  newVer.title = "Another cut of the open film: a copy to change, with its own pictures, in the same folder. The film as it is now stays as it is."; newVer.hidden = !st.project || typeof verOpen !== "function";
  nameI.type = "text"; nameI.maxLength = 60; nameI.placeholder = "Name"; nameI.id = "fwname"; nameI.spellcheck = false; nameI.autocomplete = "off"; nameL.htmlFor = "fwname";
  saveB.title = "The film's folder moves into the folder in view, under this name";
  if (!must) x.onclick = cancelO.onclick = cancelS.onclick = veil.onclick = close;
  back.onclick = goBack; up.onclick = goUp; goB.onclick = goTyped;
  pathI.oninput = () => { draft = pathI.value; miss = false; err.textContent = ""; show(); };
  pathI.onfocus = () => { pathI.select(); pathI.onmouseup = e => { e.preventDefault(); pathI.onmouseup = null; }; };   // the whole path is marked, ready to copy or to type over; the click that brought the keys here does not unmark it
  pathI.onblur = () => { pathI.onmouseup = null; const m = marked(); if (draft !== null && draft === (m && m.film ? m.path : list.path)) { draft = null; show(); } };
  pathI.onkeydown = e => {
    if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); goTyped(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); draft = null; miss = false; show(); pathI.blur(); }   // what was typed goes, the path of before is back
  };
  copyB.onclick = async () => {
    const p = pathI.value.trim(); if (!p) return;
    const ok = await copyText(p); clearTimeout(copyT); copyB.textContent = ok ? "Copied" : "Press Ctrl+C";
    if (!ok) { pathI.focus(); pathI.select(); }
    copyT = setTimeout(() => { copyB.textContent = "Copy path"; }, ok ? 1600 : 4000);
  };
  newB.onclick = () => {                     // a line with a name to type; Enter makes the folder and goes into it
    if (!list.path || !tb || tb.querySelector(".mk")) return;
    const tr = el("tr", "mk"), th = el("th"), box = el("span", "nm"), pic = el("span", "pic"), inp = el("input"); th.colSpan = 3; pic.innerHTML = FWICON.folder;
    inp.type = "text"; inp.maxLength = 60; inp.value = "New folder"; inp.spellcheck = false; inp.setAttribute("aria-label", "Name of the new folder");
    const done = async make => {
      if (!tr.isConnected) return;
      const n = inp.value.trim(), at = list.path; tr.remove(); if (!make || !n) return;
      let j; try { j = await post("/api/newfolder", { path: at, name: n }); } catch (e) { j = { error: "The board's server did not answer." }; }
      if (j.error) { err.textContent = j.error; return; }
      go(j.path);
    };
    inp.onkeydown = e => { if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(e.key === "Enter"); } };
    inp.onblur = () => done(false);
    box.append(pic, inp); th.append(box); tr.append(th); tb.prepend(tr); listD.scrollTop = 0; err.textContent = ""; inp.focus(); inp.select();
  };
  newFilm.onclick = () => useProject({ path: st.home, untitled: true }, err);
  newVer.onclick = async () => { newVer.disabled = true; err.textContent = ""; if (!(await verOpen({ new: "" }, t => { err.textContent = t; }))) newVer.disabled = false; };   // js/filmversions.js
  saveAs.onclick = toSave; openB.onclick = () => { const m = marked(); if (m) act(m); }; saveB.onclick = save;
  nameI.oninput = () => { err.textContent = ""; show(); };
  nameI.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); save(); } };

  head.append(title, el("span", "sp")); if (!must) head.append(x);
  bar.append(pathI, missS, goB, copyB); nav.append(back, up, bar, newB); body.append(placesN, listD);
  footO.append(newFilm, saveAs, newVer, el("span", "sp"), openB); if (!must) footO.append(cancelO);
  footS.append(nameL, nameI, saveB, cancelS); end.append(err, whereS);
  w.append(head, nav, body, footO, footS, end); document.body.append(veil, w); document.addEventListener("keydown", key);
  if (saving() && st.project) toSave();
  else { mode = "open"; const f0 = list.items.find(it => it.film && can(it)); if (f0) sel = f0.path; fill(); show(); }   // the film before this one is marked: Enter opens it
}

/* ---------- the Files view ----------
   Where everything of the open film lies: its folder at the top, with a path to copy, then a line for each row of the
   board (how many pictures it has, how large they are, in which folder), for the wall, for the music, and for whatever
   else lies in the film's folder. A line opens to what it holds, shot by shot. The server counts (/api/v2/holds) and
   opens a folder in the computer's own file manager (/api/v2/show); nothing here changes the film.
   Who made a picture is written down nowhere yet, so "Made by" says what the kind of a row tells. */
const fileSize = n => n < 1048576 ? Math.max(1, Math.round(n / 1024)) + " KB" : n < 1073741824 ? (n / 1048576).toFixed(n < 104857600 ? 1 : 0) + " MB" : (n / 1073741824).toFixed(1) + " GB";
const filesOpen = new Set();                 // the lines that are opened, by their key: they stay open when the view is filled again
let filesAsk = 0, filesWas = "";             // filesAsk counts the questions, so an answer that comes late does not replace a newer one; filesWas: the answer that is drawn
const FILESOLD = "Start the board again: its server is older than this view.";
async function filesRefresh() {
  const n = ++filesAsk;
  for (let i = 0; i < 40 && (boardDirty || padDirty || inFlight); i++) await new Promise(r => setTimeout(r, 75));   // what is still being saved is waited for: the view shows the film as it lies on the disk
  let h; try { h = await post("/api/v2/holds", {}); } catch (e) { h = { error: "The board's server did not answer." }; }
  if (n !== filesAsk || view !== "files") return;
  const now = JSON.stringify(h); if (now === filesWas && $("vfiles").firstChild) return;   // nothing changed: nothing is drawn again, so a marked text and "Copied" stay as they are
  filesWas = now; filesDraw(h);
}
async function filesShow(path) {             // the computer's own file manager, at a folder of the film
  let j; try { j = await post("/api/v2/show", { path: path }); } catch (e) { j = { error: "The board's server did not answer." }; }
  if (j.error) say(j.error === "not found" ? FILESOLD : j.error, "err");
}
function filesDraw(h) {
  const box = $("vfiles"), panel = el("div", "sbox fpanel"), mk = (tag, cls, text) => { const e = el(tag, cls); if (text != null) e.textContent = text; return e; };
  box.textContent = ""; box.append(panel);
  if (h.error || !h.pictures) { panel.append(mk("div", "dimtxt", !h.error || h.error === "not found" ? FILESOLD : h.error)); return; }
  const many = (n, unit) => n + " " + unit + (n === 1 ? "" : "s");
  const where = (td, names, show, off) => {  // the folders down to it, and the button that opens the last of them
    const d = el("div", "fwhere"), s = el("span"), text = names && names.length ? names.join(" › ") : "the film's folder";
    s.append(Object.assign(el("bdo"), { dir: "ltr", textContent: text })); s.title = text; d.append(s);
    if (show != null) {
      const b = el("button", "ic"); b.innerHTML = FWICON.show; b.title = "Show in " + h.tool; b.setAttribute("aria-label", b.title); b.disabled = !!off; b.onclick = () => filesShow(show);
      d.append(el("span", "sp"), b);
    }
    td.append(d);
  };
  const madeBy = (td, r) => {                // what the kind of the row tells; who it was is not written down
    const all = el("div", "fbys"), by = (icon, text, more) => { const s = el("span", "fby"), t = mk("span", "", text); s.innerHTML = FWICON[icon]; if (more) t.append(mk("span", "fdim", more)); s.append(t); s.title = text + (more || ""); all.append(s); };
    for (const k of r.kind === "wall" ? r.made || [] : [r.kind]) {
      if (k === "drawing") by("pen", "Drawn");
      else if (k === "colour") by("model", "Image model", r.kind === "colour" && r.src ? " · from the Sketch" : "");
      else if (k === "render") by("prog", "Another program");
      else if (k === "parts") by("model", "Music model");
    }
    td.append(all);
  };
  const sub = (tb, r, it) => {               // a line of an opened row: a shot's picture, a track, an entry of a folder
    const tr = el("tr", "fsub"), th = el("th"), c3 = el("td"), c5 = el("td"), entry = "dir" in it; th.scope = "row";
    if (entry && it.dir) th.insertAdjacentHTML("beforeend", FWICON.small);
    th.append(mk("span", "", it.name)); if (it.note) th.append(mk("small", "", it.note));
    const what = it.says || (entry ? (it.dir ? many(it.n, "file") : "") : it.file ? it.file + (it.more ? " and " + it.more + " more" : "") : "");
    c3.textContent = [what, it.bytes || !what ? fileSize(it.bytes) : ""].filter(Boolean).join(" · ");
    if (entry && it.dir) where(c5, [...r.where, it.name], (r.show ? r.show + "/" : "") + it.name); else where(c5, it.where || r.where, it.show);
    tr.append(th, el("td"), c3, mk("td", "fch", fileDate(it.changed)), c5); tb.append(tr);
  };
  const row = (tb, r) => {
    const tr = el("tr", "frow" + (r.on === false ? " shut" : "")), th = el("th"), b = el("button", "rw"), has = (r.items || []).length > 0, open = has && filesOpen.has(r.key), made = el("td"), holds = el("td"), wh = el("td");
    th.scope = "row"; b.innerHTML = has ? FWICON[open ? "down" : "right"] : '<span class="nochev"></span>'; b.disabled = !has; if (has) b.setAttribute("aria-expanded", open);
    b.append(mk("span", "rn", r.kind === "drawing" ? "Sketch" : r.name));
    const note = r.on === false ? "closed" : r.kind === "film" ? "a film of its own" : r.note; if (note) b.append(mk("small", "", note));
    b.title = r.on === false ? "This row is closed: it is left out of the film. Its pictures are still there." : r.kind === "film" ? "A film of its own lies in this folder" : r.tip || "";
    b.onclick = () => { if (!filesOpen.delete(r.key)) filesOpen.add(r.key); filesDraw(h); };
    th.append(b); madeBy(made, r);
    holds.append("of" in r && r.n !== r.of ? r.n + " of " + r.of + " " + r.unit + "s" : many(r.n, r.unit)); if (r.bytes) holds.append(mk("span", "fdim", " · " + fileSize(r.bytes)));
    where(wh, r.where, r.show, (r.kind === "drawing" || r.kind === "colour") && !r.n);
    tr.append(th, made, holds, mk("td", "fch", fileDate(r.changed)), wh); tb.append(tr);
    if (open) for (const it of r.items) sub(tb, r, it);
    if (open && r.cut) { const more = el("tr", "fsub"), td = mk("th", "", "and " + r.cut + " more"); td.colSpan = 5; more.append(td); tb.append(more); }
  };
  const table = (heads, rows) => {
    const t = el("table"), th0 = el("thead"), hr = el("tr"), tb = el("tbody");
    for (let i = 0; i < 5; i++) { const th = mk("th", "", heads[i] || ""); th.scope = "col"; hr.append(th); }
    for (const r of rows) row(tb, r);
    if (!rows.length) { const tr = el("tr", "fsub"), td = mk("th", "", "Nothing yet."); td.colSpan = 5; tr.append(td); tb.append(tr); }
    th0.append(hr); t.append(th0, tb); return t;
  };
  const top = el("div", "ftop"), path = el("div", "fpath"), bdo = el("bdo"), cut = h.path.replace(/[\\/]+$/, "").lastIndexOf(h.sep), copy = mk("button", "lnk fcp", "Copy path"), show = mk("button", "lnk", "Show in " + h.tool);
  top.innerHTML = FWICON.folder; bdo.dir = "ltr"; bdo.append(mk("span", "", h.path.slice(0, cut + 1)), mk("b", "", h.path.slice(cut + 1))); path.append(bdo); path.title = h.path;
  copy.title = "Copy the path of the film's folder"; show.title = "The film's folder, in " + h.tool;
  copy.onclick = async () => {
    const ok = await copyText(h.path); copy.textContent = ok ? "Copied" : "Press Ctrl+C"; if (!ok) getSelection().selectAllChildren(bdo);
    setTimeout(() => { copy.textContent = "Copy path"; }, ok ? 1600 : 4000);
  };
  show.onclick = () => filesShow("");
  top.append(path, copy, show);
  panel.append(top, table(["Pictures", "Made by", "Holds", "Changed", "In the film's folder"], h.pictures), table(["Music"], h.music), table(["Also in the folder"], h.other));
  if (h.more) panel.append(mk("div", "dimtxt fmore", "This folder is very large: not everything in it was counted."));
}
addEventListener("focus", () => { if (typeof view !== "undefined" && view === "files" && board) filesRefresh(); });   // back from the computer's file manager: what changed there shows
