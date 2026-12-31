// Kleine Bausteine der Oberfläche
export const chem = window.chem, $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];

export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...flat(kids)); return e;
}
const flat = kids => kids.flat(3).filter(k => k != null && k !== false);
export const put = (e, ...kids) => e.replaceChildren(...flat(kids));

export const ok = r => { if (r && r.error) throw new Error(r.error); return r; };
export const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, { bad: true }); } };
export const secs = d => d < 10 ? d.toFixed(1).replace('.', ',') + ' s' : d < 60 ? Math.round(d) + ' s' : Math.floor(d / 60) + ':' + String(Math.round(d % 60)).padStart(2, '0');
export const pct = v => v ? Math.round(v * 100) + ' %' : 'aus';

let toastT;
export function toast(msg, { bad = false, label, fn } = {}) {
  const t = $('#toast'); put(t, h('span', {}, msg), label && h('button', { onclick: () => { t.className = ''; fn(); } }, label));
  if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); // oberste Ebene, auch über einem offenen Dialog
  t.className = 'on' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, bad || label ? 6000 : 2600);
}

/* Bedienelemente */
export function slider(min, max, step, val, on, label) {
  const paint = () => i.style.setProperty('--p', (i.value - min) / (max - min) * 100 + '%');
  const i = h('input', { type: 'range', min, max, step, 'aria-label': label, oninput: () => { paint(); on(+i.value); } });
  i.value = val; paint(); i.set = v => { i.value = v; paint(); }; return i;
}
export function ctl(label, min, max, step, val, fmt, on, reset) {
  const f = fmt || pct, o = h('output', {}, f(val)), show = v => { o.textContent = f(v); on(v); }, r = slider(min, max, step, val, show, label);
  if (reset !== undefined) { r.title = 'Doppelklick setzt zurück'; r.ondblclick = () => { r.set(reset); show(reset); }; }
  return h('label', { class: 'ctl' }, h('span', {}, label), r, o);
}
export const check = (val, on, label) => h('input', { type: 'checkbox', checked: val, 'aria-label': label, onchange: e => on(e.target.checked) });
export const field = (label, node, hint) => h('div', { class: 'f' }, h('div', {}, label, hint && h('small', {}, hint)), node);
export const toggle = (label, val, on, hint) => field(label, check(val, on, label), hint);
export const pick = (opts, val, on, label) => h('select', { 'aria-label': label, onchange: e => on(e.target.value) }, opts.map(([v, t]) => h('option', { value: v, selected: v === val }, t)));

/* Dialog */
const dlg = $('#dlg'); let onClose = null;
export const dialogOpen = () => dlg.open;
export function dialog(...kids) { put(dlg, ...kids); if (!dlg.open) dlg.showModal(); emit('layout'); }
export const whenClosed = f => { onClose = f; };
export const closeDialog = () => dlg.close();
export const closeBtn = (t = 'Fertig') => h('button', { class: 'primary', onclick: closeDialog }, t);
dlg.addEventListener('close', () => { if (dlg.open) return; const f = onClose; onClose = null; if (f) f(); emit('layout'); });
dlg.addEventListener('mousedown', e => { if (e.target === dlg) dlg.close(); });
// Dialog mit einem Textfeld: Enter bestätigt
export function askName(title, value, placeholder, action, done, extra) {
  const i = h('input', { type: 'text', value, maxLength: 24, placeholder });
  const go = () => { const n = i.value.trim(); if (!n) return i.focus(); closeDialog(); done(n); };
  i.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  dialog(h('h2', {}, title), field('Name', i), h('div', { class: 'row' }, h('button', { class: 'primary', onclick: go }, action), h('button', { onclick: closeDialog }, 'Abbrechen'), extra));
  i.select();
}

/* Kontextmenü: items = [{ label, fn, on?, danger?, key? } | null] – null ist eine Trennlinie */
const pop = $('#menu'); let back = null;
export function menu(x, y, items) {
  back = document.activeElement;
  put(pop, items.flat().filter(i => i !== false && i !== undefined).map(i => i === null ? h('hr') : h('button', {
    role: i.on === undefined ? 'menuitem' : 'menuitemcheckbox', 'aria-checked': i.on === undefined ? null : String(!!i.on), class: i.danger ? 'danger' : '',
    onclick: () => { closeMenu(); i.fn(); },
  }, h('span', {}, i.label), i.key && h('kbd', {}, i.key))));
  pop.hidden = false; const r = pop.getBoundingClientRect();
  pop.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 6)) + 'px'; pop.style.top = Math.max(6, Math.min(y, innerHeight - r.height - 6)) + 'px';
  pop.querySelector('button').focus(); emit('layout');
}
export const menuOpen = () => !pop.hidden;
export function closeMenu() { if (pop.hidden) return; pop.hidden = true; if (back) back.focus({ preventScroll: true }); emit('layout'); }
addEventListener('mousedown', e => { if (!pop.contains(e.target)) closeMenu(); }, true);
addEventListener('blur', closeMenu);
pop.addEventListener('keydown', e => {
  const b = [...pop.querySelectorAll('button')], i = b.indexOf(document.activeElement), d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (d) { e.preventDefault(); b[(i + d + b.length) % b.length].focus(); } else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeMenu(); }
});

/* Ansichten: jedes Modul meldet seine Zeichenfunktion an */
export const views = {}, nav = { now: 'board' };
const bus = new EventTarget();
export const emit = n => bus.dispatchEvent(new Event(n));
export const listen = (n, f) => bus.addEventListener(n, f);
export const redraw = n => { if (nav.now === n) views[n](); };
export function go(v, anchor) {
  nav.now = v; $$('.view').forEach(e => e.classList.toggle('on', e.id === v));
  $$('nav button').forEach(b => { b.setAttribute('aria-selected', String(b.dataset.view === v)); b.tabIndex = b.dataset.view === v ? 0 : -1; });
  views[v](true); emit('layout'); if (anchor) $('#' + anchor).scrollIntoView();
}
