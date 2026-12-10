const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('fpApp', {
  startAudit: (sector) => ipcRenderer.invoke('start-audit', sector),
  openReports: (where) => ipcRenderer.invoke('open-reports', where),
  openDesktop: () => ipcRenderer.invoke('open-desktop'),
  generateDashboard: () => ipcRenderer.invoke('generate-dashboard'),
  getDashboardData: () => ipcRenderer.invoke('get-dashboard-data'),
  checkOffice: () => ipcRenderer.invoke('check-office'),
  runToolCheck: (tool) => ipcRenderer.invoke('run-tool-check', tool),
  openPortableFolder: () => ipcRenderer.invoke('open-portable-folder'),
  openBitlocker: () => ipcRenderer.invoke('open-bitlocker'),
  openGpedit: () => ipcRenderer.invoke('open-gpedit'),
  demoteLocalAdmins: () => ipcRenderer.invoke('demote-local-admins'),
  openOtherUsers: () => ipcRenderer.invoke('open-other-users'),
  openNetworkFolder: (key) => ipcRenderer.invoke('open-network-folder', key),
  repairDomainTrust: () => ipcRenderer.invoke('repair-domain-trust'),
  syncReports: () => ipcRenderer.invoke('sync-reports-network'),
  onSyncProgress: (callback) => ipcRenderer.on('sync-progress', (_event, data) => callback(data)),
  onProgress: (callback) => ipcRenderer.on('audit-progress', (_event, data) => callback(data)),
  onFinished: (callback) => ipcRenderer.on('audit-finished', (_event, data) => callback(data)),
  getInfo: () => ipcRenderer.invoke('get-app-info')
});
