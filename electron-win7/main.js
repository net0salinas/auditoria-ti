const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const config = require('./config');
// O Windows 7/8 nao possui a composicao de GPU usada pelo Chromium atual.
// Desligar a aceleracao evita janela em branco/travamentos nessas versoes.
const windowsMajor = process.platform === 'win32' ? parseInt(os.release().split('.')[0], 10) : 0;
if (windowsMajor > 0 && windowsMajor < 10) {
  app.disableHardwareAcceleration();
}
let win;
let auditProcess = null;
const progressFile = path.join(app.getPath('temp'), 'FP_HARDWARE_AUDIT_PROGRESS.txt');
const portableRoot = () => app.isPackaged ? path.dirname(process.resourcesPath) : __dirname;
const resource = (name) => app.isPackaged ? path.join(process.resourcesPath, 'resources', name) : path.join(__dirname, 'resources', name);
function runPowerShellScript(scriptPath, args = []) {
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath, ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.once('error', (err) => resolve({ ok: false, code: -1, stdout, stderr: stderr + err.message }));
    child.once('close', (code) => resolve({ ok: code === 0, code, stdout, stderr }));
  });
}

function createWindow() {
  win = new BrowserWindow({ width: 1180, height: 780, minWidth: 960, minHeight: 650, backgroundColor: '#f4f7fb', icon: resource('icon.ico'), title: 'Auditoria TI - Versão 1.12.2', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false } });
  win.loadFile('index.html');
}
app.setAppUserModelId(config.appId);
app.whenReady().then(() => { createWindow(); setInterval(() => { if (!win || win.isDestroyed()) return; try { const raw = fs.readFileSync(progressFile, 'utf8').replace(/^\uFEFF/, '').trim(); const [pct, ...parts] = raw.split('|'); win.webContents.send('audit-progress', { percent: Number(pct) || 0, status: parts.join('|') || 'Executando auditoria...' }); } catch {} }, 700); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
ipcMain.handle('start-audit', async (_e, sector) => {
  if (auditProcess) return { ok: false, message: 'Uma auditoria já está em execução.' };
  const script = resource('AUDITORIA.ps1');
  if (!fs.existsSync(script)) return { ok: false, message: 'Script de auditoria não encontrado.' };
  try { fs.writeFileSync(progressFile, '1|Preparando auditoria...'); } catch {}
  // Abre o PowerShell em uma NOVA janela de console e solicita elevacao via UAC.
  // Isso e necessario porque Read-Host (confirmacao e digitacao da senha) precisa de
  // entrada interativa; stdio: 'ignore' em um processo filho do Electron bloqueia a entrada.
  // O processo auxiliar aguarda o PowerShell elevado terminar, permitindo atualizar a interface.
  const safeSector = /^(?:[0-9]|1[01])$/.test(String(sector)) ? String(sector) : '0';
  // A pasta que contém o .exe é a raiz portátil (normalmente o pendrive).
  const root = portableRoot();
  const quoteWinArg = (value) => '"' + String(value).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/g, '$1$1') + '"';
  const argumentLine = [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', quoteWinArg(script),
    '-SectorChoice', quoteWinArg(safeSector), '-OutputRoot', quoteWinArg(root)
  ].join(' ');
  const quotePs = (value) => String(value).replace(/'/g, "''");
  const command = `$argsLine = '${quotePs(argumentLine)}'; $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $argsLine -WindowStyle Normal -Wait -PassThru; exit $p.ExitCode`;
  const encodedCommand = Buffer.from(command, 'utf16le').toString('base64');
  auditProcess = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', encodedCommand], {
    windowsHide: true,
    detached: false,
    stdio: 'ignore'
  });
  auditProcess.on('error', (err) => { auditProcess = null; win?.webContents.send('audit-finished', { ok: false, message: err.message }); });
  auditProcess.on('exit', (code) => { auditProcess = null; win?.webContents.send('audit-finished', { ok: code === 0, message: code === 0 ? 'Auditoria finalizada.' : `Auditoria encerrada com código ${code}.` }); });
  return { ok: true, message: 'Auditoria iniciada. O Windows poderá solicitar autorização de administrador (UAC); depois, uma janela do PowerShell será aberta para as confirmações e a alteração de senha.' };
});
ipcMain.handle('open-reports', async (_e, location) => {
  const desktop = app.getPath('desktop');
  const documents = app.getPath('documents');
  const portableReports = path.join(portableRoot(), 'Relatorios');
  const candidates = location === 'desktop'
    ? [path.join(desktop, 'Relatorios')]
    : location === 'portable'
      ? [portableReports]
      : [portableReports, path.join(desktop, 'Relatorios'), path.join(documents, 'FP-TI-HARDWARE', 'Relatorios')];
  let target = candidates.find(p => fs.existsSync(p));
  if (!target) { const result = await dialog.showMessageBox(win, { type: 'info', message: 'A pasta de relatórios ainda não foi encontrada.', detail: 'Execute uma auditoria ou escolha a pasta Relatorios manualmente.', buttons: ['Selecionar pasta', 'Cancelar'] }); if (result.response === 0) { const picked = await dialog.showOpenDialog(win, { properties: ['openDirectory'] }); if (!picked.canceled) target = picked.filePaths[0]; } }
  if (target) await shell.openPath(target);
  return { ok: !!target };
});
ipcMain.handle('open-desktop', async () => shell.openPath(app.getPath('desktop')));
ipcMain.handle('get-dashboard-data', async () => { try { return { ok: true, data: require('./consolidar').getDashboardData(portableRoot()) }; } catch (error) { return { ok: false, message: error.message }; } });
ipcMain.handle('generate-dashboard', async () => {
  try {
    const generator = require('./consolidar');
    const result = generator.generateDashboard(portableRoot());
    const openError = await shell.openPath(result.file);
    if (openError) return { ok: false, message: openError, file: result.file };
    return { ok: true, message: result.message, file: result.file, stats: result.stats };
  } catch (error) {
    return { ok: false, message: error.message };
  }
});
ipcMain.handle('open-portable-folder', async () => shell.openPath(app.isPackaged ? path.dirname(process.resourcesPath) : __dirname));
ipcMain.handle('get-app-info', () => ({ version: app.getVersion(), logo: 'resources/logo-farma-ponte.png' }));

// Diagnóstico local e somente leitura do Microsoft Office. Não grava relatórios.
// O script é compatível com o Windows PowerShell 2.0 nativo do Windows 7.
ipcMain.handle('check-office', async () => {
  if (process.platform !== 'win32') return { ok: false, message: 'Disponível somente no Windows.' };
  const script = resource('DIAGNOSTICO-OFFICE.ps1');
  if (!fs.existsSync(script)) return { ok: false, message: 'Script de diagnóstico do Office não encontrado.' };
  const result = await runPowerShellScript(script, []);
  try {
    const start = result.stdout.indexOf('{');
    if (start < 0) throw new Error('sem JSON');
    const data = JSON.parse(result.stdout.slice(start).trim());
    return { ok: true, data };
  } catch {
    const detail = (result.stderr || result.stdout || `Código ${result.code}`).trim();
    return { ok: false, message: `Não foi possível interpretar o resultado do Office. ${detail}` };
  }
});


// Abre o painel nativo de gerenciamento do BitLocker (inclui unidades removíveis).

// Diagnósticos adicionais independentes, locais e somente leitura. Nenhum resultado é salvo.
// Executados por FERRAMENTAS.ps1, compatível com o Windows PowerShell 2.0 do Windows 7.
const TOOL_KEYS = new Set(['antivirus','firewall','users','policies','disks','performance','inventory','peripherals','connectivity','adapters','printers','updates','integrity','startup','events','software','services']);
ipcMain.handle('run-tool-check', async (_event, key) => {
  if (process.platform !== 'win32') return { ok:false, message:'Disponível somente no Windows.' };
  if (!TOOL_KEYS.has(key)) return { ok:false, message:'Ferramenta inválida.' };
  const script = resource('FERRAMENTAS.ps1');
  if (!fs.existsSync(script)) return { ok:false, message:'Script de ferramentas não encontrado.' };
  const result = await runPowerShellScript(script, ['-Key', key]);
  try {
    const start = result.stdout.indexOf('{');
    if (start < 0) throw new Error('sem JSON');
    const data = JSON.parse(result.stdout.slice(start).trim());
    return { ok:true, ...data };
  } catch {
    return { ok:false, message:(result.stderr || result.stdout || `A consulta terminou sem resultado (código ${result.code}).`).trim() };
  }
});

ipcMain.handle('open-bitlocker', async () => {
  return new Promise((resolve) => {
    const child = spawn('control.exe', ['/name', 'Microsoft.BitLockerDriveEncryption'], { windowsHide: false });
    child.once('error', (err) => resolve({ ok: false, message: `Não foi possível abrir o gerenciamento do BitLocker: ${err.message}` }));
    child.once('spawn', () => resolve({ ok: true }));
  });
});
// Configura automaticamente as oito politicas locais de BitLocker para unidades removiveis.
// Se o aplicativo ja estiver elevado, reutiliza o token atual; caso contrario, solicita UAC uma vez.
// O sucesso so e informado quando o proprio script grava "OK|..." no arquivo de resultado
// (antes, qualquer falha silenciosa do PowerShell era interpretada como sucesso).
ipcMain.handle('open-gpedit', async () => {
  if (process.platform !== 'win32') return { ok: false, message: 'Disponível somente no Windows.' };
  const script = resource('CONFIGURAR-BITLOCKER-USB.ps1');
  if (!fs.existsSync(script)) return { ok: false, message: 'Script de configuração do BitLocker não encontrado.' };
  const resultFile = path.join(app.getPath('temp'), 'FP_BITLOCKER_RESULT.txt');
  try { fs.writeFileSync(resultFile, 'PENDENTE|'); } catch {}
  const quotePs = (value) => String(value).replace(/'/g, "''");
  const command = [
    `$script = '${quotePs(script)}'`,
    `$result = '${quotePs(resultFile)}'`,
    "$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())",
    "if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {",
    // Ja elevado: executa em um novo PowerShell com ExecutionPolicy Bypass (o caminho pode ter espacos).
    "  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $script -ResultFile $result",
    "  exit $LASTEXITCODE",
    "} else {",
    // Nao elevado: ArgumentList como UMA string com aspas, senao caminhos com espacos quebram.
    "  $argLine = '-NoProfile -ExecutionPolicy Bypass -File \"' + $script + '\" -ResultFile \"' + $result + '\"'",
    "  try { $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru -ArgumentList $argLine -ErrorAction Stop } catch { exit 5 }",
    "  exit $p.ExitCode",
    "}"
  ].join('\n');
  const encoded = Buffer.from(command, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], {
      windowsHide: true,
      stdio: 'ignore'
    });
    child.once('error', (err) => resolve({ ok: false, message: `Não foi possível iniciar a configuração: ${err.message}` }));
    child.once('exit', (code) => {
      let status = '';
      let detail = '';
      try {
        const raw = fs.readFileSync(resultFile, 'utf8').replace(/^﻿/, '').trim();
        const idx = raw.indexOf('|');
        status = idx >= 0 ? raw.slice(0, idx) : raw;
        detail = idx >= 0 ? raw.slice(idx + 1) : '';
      } catch {}
      if (code === 0 && status === 'OK') return resolve({ ok: true, message: detail || 'Políticas configuradas. O computador está sendo reiniciado.' });
      if (status === 'ERRO') return resolve({ ok: false, message: `Falha ao configurar as políticas: ${detail}` });
      if (code === 5) return resolve({ ok: false, message: 'A autorização de administrador (UAC) foi cancelada ou negada. Nenhuma alteração foi feita.' });
      return resolve({ ok: false, message: `A configuração não retornou confirmação (código ${code}). O PowerShell pode ter sido bloqueado por uma política de execução da organização. Nenhuma reinicialização foi iniciada.` });
    });
  });
});

// Rebaixa para "Usuarios" as contas LOCAIS que estao no grupo Administradores.
// O script mostra uma janela de confirmacao com os detalhes das contas e so altera apos o operador confirmar.
ipcMain.handle('demote-local-admins', async () => {
  if (process.platform !== 'win32') return { ok: false, message: 'Disponível somente no Windows.' };
  const script = resource('REBAIXAR-ADMINS-LOCAIS.ps1');
  if (!fs.existsSync(script)) return { ok: false, message: 'Script de rebaixamento de administradores locais não encontrado.' };
  const resultFile = path.join(app.getPath('temp'), 'FP_ADMINS_LOCAIS_RESULT.txt');
  try { fs.writeFileSync(resultFile, 'PENDENTE|'); } catch {}
  const launchUser = os.userInfo().username;
  const root = portableRoot().replace(/\\+$/, '');
  const quotePs = (value) => String(value).replace(/'/g, "''");
  const command = [
    `$script = '${quotePs(script)}'`,
    `$result = '${quotePs(resultFile)}'`,
    `$launch = '${quotePs(launchUser)}'`,
    `$root = '${quotePs(root)}'`,
    "$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())",
    "if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {",
    "  & powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File $script -ResultFile $result -LaunchUser $launch -OutputRoot $root",
    "  exit $LASTEXITCODE",
    "} else {",
    "  $argLine = '-NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File \"' + $script + '\" -ResultFile \"' + $result + '\" -LaunchUser \"' + $launch + '\" -OutputRoot \"' + $root + '\"'",
    "  try { $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru -ArgumentList $argLine -ErrorAction Stop } catch { exit 5 }",
    "  exit $p.ExitCode",
    "}"
  ].join('\n');
  const encoded = Buffer.from(command, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], { windowsHide: true, stdio: 'ignore' });
    child.once('error', (err) => resolve({ ok: false, message: `Não foi possível iniciar a operação: ${err.message}` }));
    child.once('exit', (code) => {
      let status = '';
      let detail = '';
      try {
        const raw = fs.readFileSync(resultFile, 'utf8').replace(/^﻿/, '').trim();
        const idx = raw.indexOf('|');
        status = idx >= 0 ? raw.slice(0, idx) : raw;
        detail = idx >= 0 ? raw.slice(idx + 1) : '';
      } catch {}
      if (status === 'OK' || status === 'CANCELADO') return resolve({ ok: true, message: detail });
      if (status === 'ERRO') return resolve({ ok: false, message: detail });
      if (code === 5) return resolve({ ok: false, message: 'A autorização de administrador (UAC) foi cancelada ou negada. Nenhuma alteração foi feita.' });
      return resolve({ ok: false, message: `A operação não retornou confirmação (código ${code}). O PowerShell pode ter sido bloqueado por uma política da organização. Nenhuma alteração foi confirmada.` });
    });
  });
});

// Abre o painel nativo de contas. No Windows 10/11 usa Configurações > Outros usuários.
// No Windows 7/8, que não possui ms-settings, abre o netplwiz (Contas de usuário).
ipcMain.handle('open-other-users', async () => {
  if (process.platform !== 'win32') return { ok: false, message: 'Este atalho está disponível somente no Windows.' };
  if (windowsMajor > 0 && windowsMajor < 10) {
    return new Promise((resolve) => {
      const child = spawn('netplwiz.exe', [], { windowsHide: false });
      child.once('error', (err) => resolve({ ok: false, message: `Não foi possível abrir as contas de usuário: ${err.message}` }));
      child.once('spawn', () => resolve({ ok: true }));
    });
  }
  try {
    await shell.openExternal('ms-settings:otherusers');
    return { ok: true };
  } catch (err) {
    return { ok: false, message: `Não foi possível abrir Outros usuários nas Configurações do Windows: ${err.message}` };
  }
});


// Atalhos para pastas compartilhadas da rede. O Explorer usa a sessão
// de logon/credenciais SMB já disponíveis para o usuário que iniciou o app.
const networkFolders = config.rede.pastasCompartilhadas;
async function openNetworkFolder(key) {
  if (process.platform !== 'win32') return { ok: false, message: 'Este atalho está disponível somente no Windows.' };
  const target = networkFolders[key];
  if (!target) return { ok: false, message: 'Pasta de rede não reconhecida.' };
  try {
    const error = await shell.openPath(target);
    if (error) return { ok: false, message: `Não foi possível abrir ${target}. Verifique a conexão com a rede e as permissões de acesso. Detalhe: ${error}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, message: `Falha ao abrir a pasta de rede: ${err.message}` };
  }
}
ipcMain.handle('open-network-folder', async (_event, key) => openNetworkFolder(key));

// ---------------------------------------------------------------------------
// Sincronizar relatorios locais com a pasta da rede.
// - O operador escolhe a pasta de destino em uma janela nativa do Windows, aberta na pasta de auditoria configurada.
// - Copia SOMENTE arquivos novos, mantendo a arvore SETOR\COMPUTADOR_DATA\arquivo.
// - Nunca exclui nem substitui arquivos existentes (COPYFILE_EXCL).
// - A copia roda neste proprio processo, ou seja, com a mesma identidade/autenticacao com que o
//   aplicativo foi executado (administrador). Nenhuma senha e solicitada ou armazenada.
// ---------------------------------------------------------------------------
const syncTool = require('./sincronizar');
const AUDIT_NETWORK_PATH = config.rede.pastaAuditoria;
let syncRunning = false;
const isAccessError = (code) => ['EPERM', 'EACCES', 'EBUSY', 'EHOSTUNREACH', 'ENETUNREACH', 'ENETDOWN', 'ECONNREFUSED', 'ETIMEDOUT', 'EIO', 'UNKNOWN'].includes(code);
const accessHint = 'Verifique a conexão com a rede e se a conta usada para executar o aplicativo como administrador tem permissão de leitura e gravação nessa pasta compartilhada.';
function writeSyncLog(lines) {
  try {
    const dir = path.join(portableRoot(), 'Relatorios', '_AcoesLocais');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15);
    const file = path.join(dir, `Sincronizacao_${stamp}.txt`);
    fs.writeFileSync(file, '\ufeff' + lines.join('\r\n') + '\r\n', 'utf8');
    return file;
  } catch { return ''; }
}
ipcMain.handle('sync-reports-network', async () => {
  if (process.platform !== 'win32') return { ok: false, message: 'Disponível somente no Windows.' };
  if (syncRunning) return { ok: false, message: 'Uma sincronização já está em andamento.' };
  syncRunning = true;
  const sendProgress = (data) => { if (win && !win.isDestroyed()) win.webContents.send('sync-progress', data); };
  try {
    const { roots, files } = syncTool.collectLocalReports([path.join(portableRoot(), 'Relatorios'), path.join(app.getPath('desktop'), 'Relatorios')]);
    if (!files.length) return { ok: false, message: 'Nenhum relatório local foi encontrado para sincronizar.\n\nExecute uma auditoria primeiro ou verifique a pasta Relatorios junto ao aplicativo.' };

    const picked = await dialog.showOpenDialog(win, {
      title: 'Selecione a pasta da rede que receberá os novos relatórios',
      defaultPath: AUDIT_NETWORK_PATH,
      buttonLabel: 'Selecionar pasta',
      properties: ['openDirectory', 'createDirectory']
    });
    if (picked.canceled || !picked.filePaths[0]) return { ok: true, cancelled: true, message: 'Sincronização cancelada. Nenhum arquivo foi copiado.' };
    const dest = picked.filePaths[0];

    if (roots.some((r) => syncTool.isInside(dest, r))) return { ok: false, message: 'A pasta de destino não pode estar dentro da pasta local de relatórios. Escolha uma pasta da rede.' };
    try { if (!(await fs.promises.stat(dest)).isDirectory()) throw new Error('não é uma pasta'); }
    catch (err) { return { ok: false, message: `Não foi possível acessar a pasta selecionada:\n${dest}\n\n${accessHint}\nDetalhe: ${err.code || err.message}` }; }

    let plan;
    try { plan = await syncTool.planSync(files, dest, sendProgress); }
    catch (err) { return { ok: false, message: `Não foi possível verificar os arquivos existentes em:\n${dest}\n\n${accessHint}\nDetalhe: ${err.code || err.message}` }; }
    if (!plan.pending.length) return { ok: true, message: `Nada a sincronizar: todos os ${files.length} arquivo(s) locais já existem em\n${dest}` };

    const folders = new Set(plan.pending.map((f) => path.dirname(f.rel))).size;
    const sectors = new Set(files.map((f) => f.rel.split(path.sep)[0].toLowerCase()));
    const sectorWarn = sectors.has(path.basename(dest).toLowerCase()) ? '\n\nATENÇÃO: o nome da pasta escolhida é igual ao de um setor. Os arquivos serão criados em ' + path.join(dest, '<SETOR>', '<COMPUTADOR_DATA>') + '. Se não for isso, cancele e escolha a pasta AUDITORIA.' : '';
    const confirm = await dialog.showMessageBox(win, {
      type: 'question', buttons: ['Sincronizar', 'Cancelar'], defaultId: 0, cancelId: 1, noLink: true,
      title: 'Confirmar sincronização',
      message: `${plan.pending.length} novo(s) arquivo(s) em ${folders} pasta(s) serão enviados para a rede.`,
      detail: `Destino: ${dest}\n\nJá existem no destino (serão ignorados): ${plan.existing}\nNenhum arquivo será excluído ou substituído.\nEstrutura mantida: SETOR\\COMPUTADOR_DATA\\arquivos.${sectorWarn}`
    });
    if (confirm.response !== 0) return { ok: true, cancelled: true, message: 'Sincronização cancelada. Nenhum arquivo foi copiado.' };

    const res = await syncTool.copyPending(plan.pending, dest, sendProgress);
    const log = ['SINCRONIZACAO DE RELATORIOS COM A REDE', `Data: ${new Date().toLocaleString('pt-BR')}`, `Computador: ${os.hostname()}  Usuario: ${os.userInfo().username}`, `Destino: ${dest}`, `Origens: ${roots.join(' | ')}`, `Copiados: ${res.copied.length}  Ja existiam: ${plan.existing + res.skipped.length}  Falhas: ${res.failed.length}${res.aborted ? '  (INTERROMPIDA)' : ''}`, '', '--- COPIADOS ---', ...res.copied, '', '--- FALHAS ---', ...res.failed.map((f) => `${f.rel} | ${f.code} | ${f.message}`)];
    const logFile = writeSyncLog(log);
    const skippedTotal = plan.existing + res.skipped.length;
    let message = `${res.failed.length || res.aborted ? 'Sincronização concluída com problemas.' : 'Sincronização concluída com sucesso.'}\n\nCopiados: ${res.copied.length}\nJá existiam (ignorados): ${skippedTotal}\nFalhas: ${res.failed.length}\nDestino: ${dest}`;
    if (res.aborted) message += '\n\nA operação foi interrompida após falhas consecutivas. Arquivos já copiados foram mantidos; execute novamente para enviar o restante.';
    if (res.failed.some((f) => isAccessError(f.code))) message += `\n\nSem acesso de gravação ao destino. ${accessHint}`;
    if (logFile) message += `\n\nLog: ${logFile}`;
    return { ok: res.failed.length === 0 && !res.aborted, message };
  } catch (err) {
    return { ok: false, message: `Falha na sincronização: ${err.message}` };
  } finally {
    syncRunning = false;
  }
});

// ---------------------------------------------------------------------------
// Reparar a relacao de confianca com o dominio configurado.
// Abre o script em uma janela VISIVEL do PowerShell, elevada (UAC, ou direto se o app ja for administrador),
// porque ele pode pedir uma credencial de dominio e confirmacoes. O sucesso so e informado quando o proprio
// script grava "OK|..." no arquivo de resultado. Nenhuma senha passa por este processo nem e armazenada.
// ---------------------------------------------------------------------------
ipcMain.handle('repair-domain-trust', async () => {
  if (process.platform !== 'win32') return { ok: false, message: 'Disponível somente no Windows.' };
  const script = resource('REPARAR-RELACAO-CONFIANCA-DOMINIO.ps1');
  if (!fs.existsSync(script)) return { ok: false, message: 'Script de reparo da relação de confiança não encontrado.' };
  const resultFile = path.join(app.getPath('temp'), 'FP_DOMINIO_CONFIANCA_RESULT.txt');
  try { fs.writeFileSync(resultFile, 'PENDENTE|'); } catch {}
  const launchUser = os.userInfo().username;
  const root = portableRoot().replace(/\\+$/, '');
  const quotePs = (value) => String(value).replace(/'/g, "''");
  const command = [
    `$script = '${quotePs(script)}'`,
    `$result = '${quotePs(resultFile)}'`,
    `$launch = '${quotePs(launchUser)}'`,
    `$root = '${quotePs(root)}'`,
    "$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())",
    "$argLine = '-NoProfile -ExecutionPolicy Bypass -STA -File \"' + $script + '\" -ResultFile \"' + $result + '\" -LaunchUser \"' + $launch + '\" -OutputRoot \"' + $root + '\"'",
    "try {",
    "  if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {",
    "    $p = Start-Process -FilePath 'powershell.exe' -ArgumentList $argLine -WindowStyle Normal -Wait -PassThru -ErrorAction Stop",
    "  } else {",
    "    $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $argLine -WindowStyle Normal -Wait -PassThru -ErrorAction Stop",
    "  }",
    "} catch { exit 5 }",
    "exit $p.ExitCode"
  ].join('\n');
  const encoded = Buffer.from(command, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], { windowsHide: true, stdio: 'ignore' });
    child.once('error', (err) => resolve({ ok: false, message: `Não foi possível iniciar a operação: ${err.message}` }));
    child.once('exit', (code) => {
      let status = '';
      let detail = '';
      try {
        const raw = fs.readFileSync(resultFile, 'utf8').replace(/^\uFEFF/, '').trim();
        const idx = raw.indexOf('|');
        status = idx >= 0 ? raw.slice(0, idx) : raw;
        detail = idx >= 0 ? raw.slice(idx + 1) : '';
      } catch {}
      if (status === 'OK' || status === 'CANCELADO') return resolve({ ok: true, message: detail });
      if (status === 'ERRO') return resolve({ ok: false, message: detail });
      if (code === 5) return resolve({ ok: false, message: 'A autorização de administrador (UAC) foi cancelada ou negada. Nenhuma alteração foi feita.' });
      return resolve({ ok: false, message: `A operação não retornou confirmação (código ${code}). A janela do PowerShell pode ter sido fechada antes do fim ou bloqueada por uma política da organização. Nenhuma alteração foi confirmada.` });
    });
  });
});
