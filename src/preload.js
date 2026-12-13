const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (channel) => (cb) => {
  const h = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
};

contextBridge.exposeInMainWorld('api', {
  state: () => ipcRenderer.invoke('state'),
  analyze: (url, opts) => ipcRenderer.invoke('analyze', url, opts),
  addJobs: (specs) => ipcRenderer.invoke('jobs:add', specs),
  jobAction: (id, action) => ipcRenderer.invoke('jobs:action', id, action),
  clearFinished: () => ipcRenderer.invoke('jobs:clear'),
  pauseAll: () => ipcRenderer.invoke('jobs:pauseAll'),
  resumeAll: () => ipcRenderer.invoke('jobs:resumeAll'),
  historyAction: (id, action) => ipcRenderer.invoke('history:action', id, action),
  fileExists: (p) => ipcRenderer.invoke('fileExists', p),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  chooseFolder: (current) => ipcRenderer.invoke('chooseFolder', current),
  openPath: (p) => ipcRenderer.invoke('openPath', p),
  openExternal: (u) => ipcRenderer.invoke('openExternal', u),
  clipboard: () => ipcRenderer.invoke('clipboard'),
  engineInstall: (opts) => ipcRenderer.invoke('engine:install', opts),
  engineUpdate: () => ipcRenderer.invoke('engine:update'),
  engineVersions: () => ipcRenderer.invoke('engine:versions'),
  engineEncoder: () => ipcRenderer.invoke('engine:encoder'),
  convertAdd: (paths) => ipcRenderer.invoke('convert:add', paths),
  convertPick: () => ipcRenderer.invoke('convert:pick'),
  convertOptions: (ids, patch) => ipcRenderer.invoke('convert:options', ids, patch),
  convertStart: (ids) => ipcRenderer.invoke('convert:start', ids),
  convertAction: (id, action) => ipcRenderer.invoke('convert:action', id, action),
  convertClear: (which) => ipcRenderer.invoke('convert:clear', which),
  convertFrame: (file, t, width) => ipcRenderer.invoke('convert:frame', file, t, width),
  convertPreview: (id) => ipcRenderer.invoke('convert:preview', id),
  onPreviewProgress: on('convert:previewProgress'),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateDownload: () => ipcRenderer.invoke('update:download'),
  updateSkip: () => ipcRenderer.invoke('update:skip'),
  updateRestart: () => ipcRenderer.invoke('update:restart'),
  updateRevert: () => ipcRenderer.invoke('update:revert'),
  onUpdateState: on('update:state'),
  onConvertItem: on('convert:item'),
  onConvertItems: on('convert:items'),
  pathForFile: (file) => (webUtils && webUtils.getPathForFile ? webUtils.getPathForFile(file) : ''),
  onJob: on('job'),
  onJobs: on('jobs'),
  onHistory: on('history'),
  onEngineProgress: on('engine:progress'),
  onEngineLog: on('engine:log'),
  onOpenUrl: on('open-url'),
});
