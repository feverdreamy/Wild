const { contextBridge, ipcRenderer: r } = require('electron');
const on = ch => f => r.on(ch, (_e, v) => f(v));
contextBridge.exposeInMainWorld('host', {
  load: () => r.invoke('load'), save: p => r.invoke('save', p), retire: id => r.invoke('retire', id), picture: (n, b) => r.invoke('picture', n, b), film: (n, b) => r.invoke('film', n, b),
  keepPlant: p => r.invoke('keep-plant', p), findPlant: () => r.invoke('find-plant'), bringPlant: (id, x) => r.invoke('bring-plant', id, x),
  hit: v => r.send('hit', v), closeLook: v => r.send('close-look', v), menu: () => r.send('menu'), hide: () => r.send('hide'), music: v => r.send('music', v), ready: () => r.send('ready'),
  showPicture: f => r.send('show-picture', f), reload: () => r.send('reload'),
  onBattery: r.sendSync('battery'), onPower: on('power'), graphicsProblem: software => r.send('graphics-problem', !!software),
  onPointer: on('pointer'), onCommand: on('command'), onSettings: on('settings'), onAwake: on('awake'), onAway: on('away'),
});
