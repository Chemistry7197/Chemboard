// Richtet mit Admin-Rechten ein virtuelles Mikrofon ein: VB-CABLE von VB-Audio, unverändert und direkt vom Hersteller.
// Chemboard selbst bekommt nie Admin-Rechte, Windows fragt nur für das Setup von VB-Audio.
const { execFile } = require('child_process'), path = require('path'), fs = require('fs'), os = require('os');
const URLS = ['46', '45'].map(n => `https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack${n}.zip`);
const SCRIPT = `$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::ExtractToDirectory($env:CHEM_ZIP,$env:CHEM_DIR)
$f=Join-Path $env:CHEM_DIR 'VBCABLE_Setup_x64.exe'
$s=Get-AuthenticodeSignature -LiteralPath $f
if($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch 'VB-Audio|Vincent Burel'){exit 20}
try{$p=Start-Process -FilePath $f -ArgumentList '-i','-h' -WorkingDirectory $env:CHEM_DIR -Verb RunAs -Wait -PassThru}catch{exit 21}
for($i=0;$i -lt 10;$i++){if(Get-CimInstance Win32_SoundDevice|Where-Object{$_.Name -match 'VB-Audio Virtual Cable'}){exit 0};Start-Sleep 1}
if($null -ne $p.ExitCode -and @(0,3010,1641) -notcontains $p.ExitCode){exit 22}
exit 10`;
const ERR = {
  20: 'Die Datei von VB-Audio hat keine gültige Signatur. Chemboard hat sie nicht gestartet.',
  21: 'Ohne Admin-Rechte geht es nicht: Die Abfrage von Windows wurde abgelehnt. Du kannst es jederzeit nochmal versuchen oder einen Weg ohne Admin-Rechte nehmen.',
  22: 'Windows hat den Treiber nicht installiert. Öffne die Seite von VB-CABLE und installiere ihn dort von Hand.',
};
const shell = env => new Promise(ok => execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', SCRIPT],
  { windowsHide: true, env: { ...process.env, ...env } }, e => ok(e ? (typeof e.code === 'number' ? e.code : 1) : 0)));

async function download(get) {
  for (const u of URLS) try {
    const r = await get(u, { signal: AbortSignal.timeout(60000) }); if (!r.ok) continue;
    const b = Buffer.from(await r.arrayBuffer()); if (b.length > 1e5 && b.length < 2e7 && b.readUInt32BE(0) === 0x504b0304) return b;
  } catch {}
  throw new Error('VB-CABLE lässt sich gerade nicht herunterladen. Prüfe deine Internetverbindung.');
}
let busy = false;
// Ergebnis: { restart: true }, wenn das Mikrofon erst nach einem Neustart auftaucht
async function install({ get, run = shell, platform = process.platform }) {
  if (platform !== 'win32') throw new Error('Das geht nur unter Windows.');
  if (busy) throw new Error('Die Einrichtung läuft schon.');
  busy = true; let dir;
  try {
    const zip = await download(get); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chemboard-'));
    fs.writeFileSync(path.join(dir, 'cable.zip'), zip);
    const code = await run({ CHEM_ZIP: path.join(dir, 'cable.zip'), CHEM_DIR: path.join(dir, 'cable') });
    if (code !== 0 && code !== 10) throw new Error(ERR[code] || 'Die Einrichtung hat nicht geklappt. Öffne die Seite von VB-CABLE und installiere es dort von Hand.');
    return { restart: code === 10 };
  } finally { busy = false; if (dir) try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} }
}
// Das Setup legt diese Datei an, wenn jemand dort „Ja, ich habe Admin-Rechte“ gewählt hat. Sie gilt genau einmal.
function wanted(dir) { const f = path.join(dir, 'mikrofon-einrichten.txt'); if (!fs.existsSync(f)) return false; try { fs.rmSync(f); } catch { return false; } return true; }
module.exports = { install, wanted };
