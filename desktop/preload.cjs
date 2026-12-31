'use strict';

const { contextBridge, ipcRenderer } = require('electron');
const commands = new Set(['new', 'open', 'save', 'save-as', 'save-and-close', 'export', 'help', 'examples', 'simulate', 'scope', 'undo', 'redo', 'cut', 'copy', 'paste', 'selectAll', 'analysis', 'palette', 'open-kicad', 'assistant', 'open-given', 'open-kicad-given', 'settings']);

// Only these narrow capabilities cross the isolated renderer boundary.
contextBridge.exposeInMainWorld('circuitlabDesktop', Object.freeze({
  getInfo: () => ipcRenderer.invoke('circuitlab:get-info'),
  openProject: (given) => ipcRenderer.invoke('circuitlab:open-project', given === true),
  saveProject: (value) => ipcRenderer.invoke('circuitlab:save-project', value),
  exportFile: (value) => ipcRenderer.invoke('circuitlab:export-file', value),
  exportPdf: (value) => ipcRenderer.invoke('circuitlab:export-pdf', value),
  openKicad: (given) => ipcRenderer.invoke('circuitlab:open-kicad', given === true),
  openBoard: () => ipcRenderer.invoke('circuitlab:open-board'),
  setDocument: (value) => ipcRenderer.invoke('circuitlab:set-document', value),
  signalReady: () => ipcRenderer.invoke('circuitlab:ready'),
  recovered: () => ipcRenderer.invoke('circuitlab:recovered'),
  assistantSetup: () => ipcRenderer.invoke('circuitlab:assistant-setup'),
  allowAssistant: (value) => ipcRenderer.invoke('circuitlab:assistant-allow', value === true),
  hardwareAcceleration: (value) => ipcRenderer.invoke('circuitlab:hardware-acceleration', typeof value === 'boolean' ? value : null),
  language: (value) => ipcRenderer.invoke('circuitlab:language', ['auto', 'es', 'en'].includes(value) ? value : null),
  updates: (value) => ipcRenderer.invoke('circuitlab:updates', typeof value === 'boolean' || ['check', 'skip', 'open'].includes(value) ? value : null),
  onUpdates: (callback) => { if (typeof callback === 'function') ipcRenderer.on('circuitlab:updates', (_event, state) => callback(state)); },
  onAssistant: (callback) => { if (typeof callback === 'function') ipcRenderer.on('circuitlab:assistant', (_event, state) => callback(state)); },
  onCommand: (callback) => {
    if (typeof callback !== 'function') throw TypeError('Se requiere una función.');
    const listener = (_event, command) => { if (commands.has(command)) callback(command); };
    ipcRenderer.on('circuitlab:command', listener);
    return () => ipcRenderer.removeListener('circuitlab:command', listener);
  },
}));
