const { contextBridge, ipcRenderer: r } = require('electron');
const on = ch => f => r.on(ch, (_e, v) => f(v));
contextBridge.exposeInMainWorld('host', {
  load: () => r.invoke('load'), save: p => r.invoke('save', p), retire: id => r.invoke('retire', id), picture: (n, b) => r.invoke('picture', n, b),
  hit: v => r.send('hit', v), closeLook: v => r.send('close-look', v), menu: () => r.send('menu'), hide: () => r.send('hide'), music: v => r.send('music', v), ready: () => r.send('ready'),
  showPicture: f => r.send('show-picture', f), reload: () => r.send('reload'),
  onPointer: on('pointer'), onCommand: on('command'), onSettings: on('settings'), onAwake: on('awake'), onAway: on('away'),
});
