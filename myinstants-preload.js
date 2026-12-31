// Läuft nur auf der MyInstants-Seite. Meldet, welcher Sound dort gestartet oder gestoppt wurde.
const { ipcRenderer, webFrame } = require('electron');
let label = '', labelAt = 0;
window.addEventListener('click', e => {
  const box = e.target.closest && e.target.closest('.instant, [class*="instant"]'); if (!box) return;
  const a = box.querySelector('a[href*="/instant/"], .instant-link'); label = ((a || box).textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60); labelAt = Date.now();
}, true);
const url = e => { try { return new URL(String(e.detail), location.href).href; } catch { return ''; } };
window.addEventListener('chemboard-play', e => ipcRenderer.send('mi:play', { url: url(e), name: Date.now() - labelAt < 4000 ? label : '' }));
window.addEventListener('chemboard-stop', e => ipcRenderer.send('mi:stop', url(e)));
webFrame.executeJavaScript(`(() => {
  const M = HTMLMediaElement.prototype, play = M.play, pause = M.pause;
  const say = (t, el) => window.dispatchEvent(new CustomEvent('chemboard-' + t, { detail: el.currentSrc || el.src || '' }));
  M.play = function () { say('play', this); return play.call(this); };
  M.pause = function () { if (!this.paused) say('stop', this); return pause.call(this); };
})()`);
