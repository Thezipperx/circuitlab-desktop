'use strict';

const { contextBridge, ipcRenderer } = require('electron');
const commands = new Set(['new', 'open', 'save', 'save-as', 'save-and-close', 'export', 'help', 'examples', 'simulate', 'scope', 'undo', 'redo', 'cut', 'copy', 'paste', 'selectAll', 'analysis', 'palette', 'mode-schematic', 'mode-pcb', 'mode-3d', 'open-kicad', 'save-kicad']);

// Only these narrow capabilities cross the isolated renderer boundary.
contextBridge.exposeInMainWorld('circuitlabDesktop', Object.freeze({
  getInfo: () => ipcRenderer.invoke('circuitlab:get-info'),
  openProject: () => ipcRenderer.invoke('circuitlab:open-project'),
  saveProject: (value) => ipcRenderer.invoke('circuitlab:save-project', value),
  exportFile: (value) => ipcRenderer.invoke('circuitlab:export-file', value),
  exportPdf: (value) => ipcRenderer.invoke('circuitlab:export-pdf', value),
  openKicad: () => ipcRenderer.invoke('circuitlab:open-kicad'),
  saveKicad: (value) => ipcRenderer.invoke('circuitlab:save-kicad', value),
  footprintLibraries: () => ipcRenderer.invoke('circuitlab:footprint-libraries'),
  footprintList: (library) => ipcRenderer.invoke('circuitlab:footprint-list', library),
  footprintRead: (id) => ipcRenderer.invoke('circuitlab:footprint-read', id),
  modelsLocate: (list) => ipcRenderer.invoke('circuitlab:models-locate', list),
  modelsConvert: (list) => ipcRenderer.invoke('circuitlab:models-convert', list),
  modelRead: (file) => ipcRenderer.invoke('circuitlab:model-read', file),
  setDocument: (value) => ipcRenderer.invoke('circuitlab:set-document', value),
  signalReady: () => ipcRenderer.invoke('circuitlab:ready'),
  onCommand: (callback) => {
    if (typeof callback !== 'function') throw TypeError('Se requiere una función.');
    const listener = (_event, command) => { if (commands.has(command)) callback(command); };
    ipcRenderer.on('circuitlab:command', listener);
    return () => ipcRenderer.removeListener('circuitlab:command', listener);
  },
}));
