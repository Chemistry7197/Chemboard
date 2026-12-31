const { pick } = require('../apps.js'), assert = require('assert');
const P = [[10, 1, 'explorer.exe'], [20, 10, 'Spotify.exe'], [21, 20, 'Spotify.exe'], [22, 20, 'Spotify.exe'], [30, 10, 'msedge.exe'], [31, 30, 'msedge.exe'], [40, 10, 'Discord.exe'], [50, 50, 'vlc.exe'], [60, 10, 'game.exe'], [70, 71, 'a.exe'], [71, 70, 'a.exe']].map(([i, p, n]) => ({ i, p, n }));
const l = pick(P, [{ i: 21, t: 'Künstler - Lied' }, { i: 31, t: 'YouTube' }, { i: 40, t: 'Discord' }, { i: 60, t: 'Spiel' }, { i: 10, t: 'Ordner' }, { i: 70, t: 'Kreis' }]);
assert.equal(l[0].pid, 20); assert.equal(l[0].title, 'Künstler - Lied'); assert.equal(l[1].name, 'VLC'); assert.equal(l[2].pid, 30); assert(!l.some(x => /discord|explorer/i.test(x.name))); assert.equal(l.length, 5);
console.log('Programmliste: alle Prüfungen bestanden');
