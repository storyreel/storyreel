// Runs in the page's head, before anything is drawn.
/* Colours of the board, applied before anything is drawn: a built-in set by its name, or one of your own sets.
   Your own sets are kept in this browser (b2Own). One holds twelve colours; the rest (fields, menus, hover, the
   music strip, error red) follow from those, so a set always stays readable. */
const B2C = (() => {
  const KEYS = ["bg", "dots", "panel", "cell", "line", "edge", "void", "text", "dim", "acc", "live", "head"];
  const MORE = ["hatch", "strip", "bar", "tool", "run", "arc", "mid", "soft", "well", "pop", "hover", "grip", "track", "off", "err", "hot", "hotbg"];
  const hx = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const mix = (a, b, t) => { const B = hx(b); return "#" + hx(a).map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join(""); };
  const lum = h => { const [r, g, b] = hx(h); return (.2126 * r + .7152 * g + .0722 * b) / 255; };
  function derive(c) {
    const light = lum(c.panel) > .45, up = lum(c.text) < lum(c.panel);   // up: dark text, so fields and menus are lighter than the panel
    return { ...c, light, hatch: mix(c.cell, c.line, .5), strip: mix(c.panel, "#000000", .04), bar: c.text, tool: c.text, run: c.live, arc: c.text,
      mid: mix(c.text, c.dim, .4), soft: mix(c.text, c.dim, .2), hover: mix(c.panel, c.text, .08), grip: mix(c.panel, c.text, .22),
      track: mix(c.panel, c.text, .12), off: mix(c.panel, c.text, .32),
      well: up ? mix(c.panel, "#ffffff", .6) : mix(c.panel, "#000000", .2),
      pop: up ? mix(c.panel, "#ffffff", .6) : light ? mix(c.panel, "#000000", .12) : mix(c.panel, "#ffffff", .07),
      ...(light ? { err: "#a8432f", hot: "#b5543f", hotbg: "#f3ddd6" } : { err: "#f0a090", hot: "#e8907f", hotbg: "#3a2422" }) };
  }
  function apply(c) {
    const r = document.documentElement, d = derive(c);
    for (const k of [...KEYS, ...MORE]) r.style.setProperty("--" + k, d[k]);
    r.style.colorScheme = d.light ? "light" : "dark"; if (d.light) r.dataset.light = ""; else delete r.dataset.light;
  }
  function clear() { const r = document.documentElement; for (const k of [...KEYS, ...MORE]) r.style.removeProperty("--" + k); r.style.colorScheme = ""; delete r.dataset.light; }
  function own() { try { const a = JSON.parse(localStorage.getItem("b2Own") || "[]"); return Array.isArray(a) ? a.filter(s => s && s.key && s.c) : []; } catch (e) { return []; } }
  function keep(a) { localStorage.setItem("b2Own", JSON.stringify(a)); }
  return { KEYS, apply, clear, own, keep };
})();
{ const k = localStorage.getItem("b2Colours"), o = k ? B2C.own().find(s => s.key === k) : null;   // Paper, or a set of your own; a choice that is no longer there falls back to Charcoal and copper
  if (k === "paper" || o) { document.documentElement.dataset.colours = k; if (o) B2C.apply(o.c); } }
if (localStorage.getItem("b2Look") !== "round") document.documentElement.classList.add("b7");   // the lines look; "round" is the look as it was before
const PHONE = matchMedia("(max-width: 600px)");   // a narrow screen, a phone held upright: the board then shows one window at a time (html.phone in board.css, js/phone.js)
if (PHONE.matches && document.documentElement.dataset.tab) document.documentElement.classList.add("phone");   // only a page that names a tab in its html tag has that layout: the board, not Setup
