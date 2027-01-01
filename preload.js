const { contextBridge, ipcRenderer: r } = require('electron');
const inv = ch => (...a) => r.invoke(ch, ...a), on = ch => f => r.on(ch, (_, d) => f(d));
contextBridge.exposeInMainWorld('chem', {
  load: inv('state:load'), save: inv('state:save'), saveSync: j => r.sendSync('state:saveSync', j),
  addFile: inv('own:add'), readFile: inv('own:read'), deleteFile: inv('own:delete'), openFolder: inv('own:folder'),
  hotkeys: inv('hotkeys'), learnKey: inv('hotkeys:learn'), lastKey: inv('hotkeys:last'), onRawkey: on('rawkey'), onHotkey: on('hotkey'), tray: inv('tray'), help: inv('open:help'), recording: inv('open:recording'),
  web: { show: inv('web:show'), go: inv('web:go'), get: inv('web:get'), onPlay: on('web:play'), onStop: on('web:stop'), onNav: on('web:nav') },
  music: { apps: inv('music:apps'), connect: inv('music:connect'), alive: inv('music:alive') },
  cable: { install: inv('cable:install'), wanted: inv('cable:wanted'), onStep: on('cable') },
  presence: inv('presence'), onPresence: on('presence'),
  community: inv('community'), host: inv('host'), confirm: inv('confirm'),
  appInfo: inv('app:info'), autostart: inv('autostart'), backup: inv('backup'), restore: inv('restore'),
});
