// Richtet mit Admin-Rechten ein virtuelles Mikrofon ein: VB-CABLE von VB-Audio, unverändert und direkt vom Hersteller.
// Chemboard selbst bekommt nie Admin-Rechte, Windows fragt nur für das Setup von VB-Audio.
const { spawn } = require('child_process'), path = require('path'), fs = require('fs'), os = require('os');
const URLS = ['46', '45'].map(n => `https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack${n}.zip`);
// Meldet jeden Schritt als Zeile „schritt:…“, Fehler als „fehler:…“. CHEM_SHOW=1 zeigt das Fenster von VB-Audio statt still zu installieren.
const SCRIPT = `[Console]::OutputEncoding=[Text.Encoding]::UTF8
$ErrorActionPreference='Stop'
function Find-Cable{@(Get-CimInstance Win32_SoundDevice|Where-Object{$_.Name -match 'VB-Audio Virtual Cable'}).Count -gt 0}
try{
Write-Output 'schritt:pruefen'
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::ExtractToDirectory($env:CHEM_ZIP,$env:CHEM_DIR)
$f=Join-Path $env:CHEM_DIR 'VBCABLE_Setup_x64.exe'
$s=Get-AuthenticodeSignature -LiteralPath $f
if($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch 'VB-Audio|Vincent Burel'){Write-Output ('fehler:Signatur '+$s.Status);exit 20}
Write-Output 'schritt:erlaubnis'
$a=@{FilePath=$f;WorkingDirectory=$env:CHEM_DIR;Verb='RunAs';PassThru=$true}
if($env:CHEM_SHOW -ne '1'){$a.ArgumentList='-i','-h'}
try{$p=Start-Process @a}catch{
$n=$_.Exception;while($n -and -not ($n -is [ComponentModel.Win32Exception])){$n=$n.InnerException}
if(($n -and $n.NativeErrorCode -eq 1223) -or $_.Exception.Message -match 'canceled|cancelled|abgebrochen'){exit 21}
Write-Output ('fehler:'+$_.Exception.Message);exit 23}
Write-Output 'schritt:installieren'
$p.WaitForExit()
$c=$null;try{$c=$p.ExitCode}catch{}
Write-Output 'schritt:suchen'
for($i=0;$i -lt 10;$i++){if(Find-Cable){exit 0};Start-Sleep 1}
if($null -ne $c -and @(0,3010,1641) -notcontains $c){Write-Output ('fehler:VB-CABLE-Setup meldet '+$c);exit 22}
exit 10
}catch{Write-Output ('fehler:'+$_.Exception.Message);exit 1}`;
const ERR = {
  20: 'Die Datei von VB-Audio hat keine gültige Signatur. Chemboard hat sie nicht gestartet.',
  21: 'Die Abfrage von Windows wurde abgelehnt. Ohne Admin-Rechte geht es nicht.',
  22: 'Windows hat den Treiber nicht installiert.',
  23: 'Windows hat das Setup von VB-CABLE nicht gestartet.',
};
const shell = (env, line) => new Promise(ok => {
  const p = spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], { windowsHide: true, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let rest = '', err = ''; p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8'); p.stderr.on('data', d => { err = (err + d).slice(0, 300); });
  p.stdout.on('data', d => { rest += d; const l = rest.split(/\r?\n/); rest = l.pop(); l.forEach(line); });
  p.on('error', e => { line('fehler:' + e.message); ok(1); }); p.on('close', c => { if (rest) line(rest); if (c && err) line('fehler:' + err.trim()); ok(c ?? 1); });
});

async function download(get) {
  for (const u of URLS) try {
    const r = await get(u, { signal: AbortSignal.timeout(60000) }); if (!r.ok) continue;
    const b = Buffer.from(await r.arrayBuffer()); if (b.length > 1e5 && b.length < 2e7 && b.readUInt32BE(0) === 0x504b0304) return b;
  } catch {}
  throw new Error('VB-CABLE lässt sich gerade nicht herunterladen. Prüfe deine Internetverbindung.');
}
let busy = false;
// Ergebnis: { restart: true }, wenn das Mikrofon erst nach einem Neustart auftaucht
async function install({ get, show = false, step = () => {}, run = shell, platform = process.platform }) {
  if (platform !== 'win32') throw new Error('Das geht nur unter Windows.');
  if (busy) throw new Error('Die Einrichtung läuft schon.');
  busy = true; let dir, detail = '';
  try {
    step('laden'); const zip = await download(get); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chemboard-'));
    fs.writeFileSync(path.join(dir, 'cable.zip'), zip);
    const code = await run({ CHEM_ZIP: path.join(dir, 'cable.zip'), CHEM_DIR: path.join(dir, 'cable'), CHEM_SHOW: show ? '1' : '' }, l => {
      if (l.startsWith('schritt:')) step(l.slice(8).trim()); else if (l.startsWith('fehler:') && !detail) detail = l.slice(7).trim().slice(0, 200);
    });
    if (code !== 0 && code !== 10) throw new Error((ERR[code] || 'Die Einrichtung hat nicht geklappt.') + (detail ? ` (${detail}, Code ${code})` : ` (Code ${code})`));
    return { restart: code === 10 };
  } finally { busy = false; if (dir) try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch {} }
}
// Das Setup legt diese Datei an, wenn jemand dort „Ja, ich habe Admin-Rechte“ gewählt hat. Sie gilt genau einmal.
function wanted(dir) { const f = path.join(dir, 'mikrofon-einrichten.txt'); if (!fs.existsSync(f)) return false; try { fs.rmSync(f); } catch { return false; } return true; }
module.exports = { install, wanted, SCRIPT };
