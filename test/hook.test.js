const { createHook, parse } = require('../hook.js'), assert = require('assert'), { EventEmitter } = require('events');
const lib = new EventEmitter(); let on = 0; lib.start = () => on++; lib.stop = () => on--; const got = [], h = createHook(id => got.push(id), () => lib);
const press = (code, e = {}) => { lib.emit('keydown', { keycode: code, ...e }); lib.emit('keyup', { keycode: code }); }, take = () => got.splice(0).join();
(async () => {
  assert.equal(on, 0); h.set({}, []); assert.equal(on, 0); // ohne Belegung hört nichts mit
  assert.deepEqual(parse('raw:S:39:Ü'), { mods: 'S', code: '39', label: 'Ü' }); assert.equal(parse('raw::52::').label, ':'); assert.equal(parse('F7'), null);
  h.set({ 'raw::20:T': 't', 'raw:S:20:T': 'shiftT', 'raw::42:Umschalt links': 'shift', 'raw::m4:Maustaste 4': 'maus' }, ['CommandOrControl+T']); assert.equal(on, 1);
  press(20); assert.equal(take(), 't'); press(20, { shiftKey: true }); assert.equal(take(), 'shiftT'); press(20, { altKey: true }); assert.equal(take(), 't');
  press(20, { ctrlKey: true }); assert.equal(take(), ''); press(42, { shiftKey: true }); assert.equal(take(), 'shift'); press(21); assert.equal(take(), '');
  lib.emit('keydown', { keycode: 20 }); lib.emit('keydown', { keycode: 20 }); lib.emit('keydown', { keycode: 20 }); assert.equal(take(), 't'); lib.emit('keyup', { keycode: 20 });
  lib.emit('mousedown', { button: 1 }); lib.emit('mousedown', { button: 4 }); lib.emit('mouseup', { button: 4 }); assert.equal(take(), 'maus');
  h.learn(); press(57); assert.equal(await h.last(), '57'); assert.equal(take(), ''); h.set({}, []); assert.equal(on, 0); h.learn(); assert.equal(await h.last(), null); h.close(); assert.equal(on, 0);
  assert.equal(createHook(() => {}, () => { throw new Error('fehlt'); }).set({ 'raw::20:T': 't' }, []), false);
  console.log('Tasten mithören: alle Prüfungen bestanden');
})().catch(e => { console.error(e); process.exit(1); });
