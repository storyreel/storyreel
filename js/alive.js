// Every page tells the server that it is open, and that it is closing. A board started with start_board.bat has no
// window of its own to close: its server ends once the last page is closed (stop_with_board in board_server.py).
(() => {
  const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const say = open => { try { navigator.sendBeacon("/api/page", JSON.stringify({ id, open })); } catch (e) {} };
  say(true);
  addEventListener("pageshow", e => { if (e.persisted) say(true); });   // back from the browser's page cache
  addEventListener("pagehide", () => say(false));
})();
