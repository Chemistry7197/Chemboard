// Findet laufende Programme, deren Ton man ins Mikrofon schicken kann.
const { execFile } = require('child_process'), path = require('path');
const MUSIC = { spotify: 'Spotify', deezer: 'Deezer', tidal: 'TIDAL', 'amazon music': 'Amazon Music', applemusic: 'Apple Music', itunes: 'iTunes', vlc: 'VLC', foobar2000: 'foobar2000', aimp: 'AIMP', musicbee: 'MusicBee', winamp: 'Winamp', 'youtube music': 'YouTube Music', 'microsoft.media.player': 'Medienwiedergabe' };
const NAMES = { chrome: 'Google Chrome', msedge: 'Microsoft Edge', firefox: 'Firefox', opera: 'Opera', brave: 'Brave', vivaldi: 'Vivaldi' };
const SKIP = /^(chemboard|electron|discord.*|explorer|applicationframehost|textinputhost|systemsettings|lockapp|powershell|pwsh|dwm|searchhost|startmenuexperiencehost|shellexperiencehost|nvidia overlay|steamwebhelper|claude)$/;

// procs: {i: PID, p: Eltern-PID, n: Name}, wins: {i: PID, t: Fenstertitel}
function pick(procs, wins) {
  const by = new Map(procs.map(x => [x.i, { ...x, k: String(x.n).replace(/\.exe$/i, '').toLowerCase() }])), out = new Map();
  const root = x => { const seen = new Set(); while (!seen.has(x.i)) { seen.add(x.i); const up = by.get(x.p); if (!up || up.k !== x.k) break; x = up; } return x; };
  const add = (x, title) => {
    if (!x || SKIP.test(x.k)) return; const r = root(x), old = out.get(r.i);
    if (old) { if (!old.title) old.title = title; return; }
    out.set(r.i, { pid: r.i, key: r.k, name: MUSIC[r.k] || NAMES[r.k] || String(r.n).replace(/\.exe$/i, ''), title, music: !!MUSIC[r.k] });
  };
  for (const w of wins) add(by.get(w.i), String(w.t || '').slice(0, 120));
  for (const x of by.values()) if (MUSIC[x.k]) add(x, '');
  return [...out.values()].sort((a, b) => b.music - a.music || !!NAMES[b.key] - !!NAMES[a.key] || a.name.localeCompare(b.name, 'de'));
}
const SCRIPT = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $p=@(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name | ForEach-Object {@{i=[int64]$_.ProcessId;p=[int64]$_.ParentProcessId;n=$_.Name}}); $w=@(Get-Process | Where-Object {$_.MainWindowTitle} | ForEach-Object {@{i=$_.Id;t=$_.MainWindowTitle}}); @{p=$p;w=$w} | ConvertTo-Json -Depth 3 -Compress";
const list = () => new Promise((ok, no) => execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], { windowsHide: true, timeout: 15000, maxBuffer: 8e6 }, (e, out) => {
  try { if (e) throw e; const d = JSON.parse(out); ok(pick([].concat(d.p || []), [].concat(d.w || []))); } catch { no(new Error('Die laufenden Programme lassen sich nicht auslesen. Versuch es nochmal.')); }
}));
module.exports = { list, pick };
