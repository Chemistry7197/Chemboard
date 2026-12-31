// Leiste unten: Mikro, Lautstärken, Pegel und Verbindung
import { $, h, put, slider, listen, redraw } from './ui.js';
import { S, engine } from './state.js';
import { D, mic, levels, route, routeMic, setupDialog } from './devices.js';
import { toggleVoice } from './voice.js';
import { M, toggleMusic } from './music.js';

export const toggleMute = () => { S.set.muted = !S.set.muted; levels(); draw(); };
function draw() {
  const s = S.set, o = route();
  const strip = (label, k, meter) => h('div', { class: 'mix' }, h('label', {}, label), slider(0, 1.4, .02, s[k], v => { s[k] = v; levels(); if (k === 'vMusic') redraw('music'); }, label), h('div', { class: 'meter' }, h('i', { 'data-m': meter })));
  const btn = (label, on, fn) => h('button', { class: on ? 'on' : '', 'aria-pressed': String(!!on), onclick: fn }, label);
  put($('#mixer'), h('div', { class: 'mix btns' },
    btn(D.micError ? 'Mikro fehlt' : s.muted ? 'Mikro aus' : 'Mikro an', !s.muted && !D.micError, D.micError ? mic : toggleMute), btn(S.voice.on ? 'Effekt an' : 'Effekt aus', S.voice.on, toggleVoice),
    M.now && btn(s.musicOn ? 'Musik an' : 'Musik aus', s.musicOn && !M.wait, toggleMusic)),
  strip('Stimme', 'vVoice', 'mic'), strip('Sounds', 'vSounds', 'snd'), M.now && strip('Musik', 'vMusic', 'mus'), strip('Meine Kopfhörer', 'vMon', 'mon'),
  h('button', { id: 'route', class: o ? '' : 'warn', onclick: setupDialog }, h('b', {}, o ? 'Andere hören dich' : 'Nur du hörst Chemboard'), h('span', {}, o ? `In Discord: ${routeMic(o)}` : 'Hier einrichten')),
  h('div', { class: 'mix btns' }, h('button', { onclick: () => engine.stopAll() }, 'Sounds stoppen')));
}
listen('mixer', draw);

const now = { mic: 0, snd: 0, mus: 0, mon: 0 }, scale = v => Math.min(1, Math.max(0, 1 + Math.log10(Math.max(v, 1e-3)) / 2.4));
export function meters() {
  for (const k in now) {
    const v = k === 'mic' ? (S.set.muted ? 0 : (engine.mic && engine.mic.level) || 0) : engine.level(k);
    now[k] = Math.max(v, now[k] * .9);
  }
  for (const i of document.querySelectorAll('[data-m]')) i.style.transform = `scaleX(${scale(now[i.dataset.m])})`;
}
