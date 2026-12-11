const { app, BrowserWindow, ipcMain, shell, dialog, protocol, net, safeStorage } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { pathToFileURL } = require('url');
const config = require('./config');
const nuvem = require('./nuvem');
const relatorio = require('./relatorio');
const planilha = require('./planilha');
const painelRelatorio = require('./painel-relatorio');
const pdf = require('./pdf');
let win;
let auditProcess = null;
const progressFile = path.join(app.getPath('temp'), 'FP_HARDWARE_AUDIT_PROGRESS.txt');
const portableRoot = () => app.isPackaged ? path.dirname(process.resourcesPath) : __dirname;
const resource = (name) => app.isPackaged ? path.join(process.resourcesPath, 'resources', name) : path.join(__dirname, 'resources', name);

// ---------------------------------------------------------------------------
// Interface. O codigo novo (Next.js) e compilado para a pasta ui/ e carregado
// por um protocolo proprio, para que os caminhos absolutos gerados pelo Next
// funcionem. Sem a pasta ui/, a interface original (index.html) continua sendo
// usada. FP_UI=legacy forca a interface original e FP_DEV_URL aponta para o
// servidor de desenvolvimento do Next (npm run dev).
// ---------------------------------------------------------------------------
const uiDir = app.isPackaged ? path.join(process.resourcesPath, 'ui') : path.join(__dirname, 'ui');
const devUrl = (process.env.FP_DEV_URL || '').trim();
const nextUiPronta = () => fs.existsSync(path.join(uiDir, 'index.html'));
const usarNextUi = () => !!devUrl || (process.env.FP_UI !== 'legacy' && nextUiPronta());
const CSP_NEXT = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'";
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
]);
function registrarProtocoloUi() {
  protocol.handle('app', async (request) => {
    try {
      const { pathname } = new URL(request.url);
      let rel = decodeURIComponent(pathname || '/');
      if (!rel || rel === '/') rel = '/index.html';
      if (rel.endsWith('/')) rel += 'index.html';
      const arquivo = path.normalize(path.join(uiDir, rel));
      if (arquivo !== uiDir && !arquivo.startsWith(uiDir + path.sep)) return new Response('', { status: 403 });
      if (!fs.existsSync(arquivo)) return new Response('', { status: 404 });
      return await net.fetch(pathToFileURL(arquivo).toString());
    } catch (err) {
      return new Response(String(err && err.message), { status: 500 });
    }
  });
}
function createWindow() {
  win = new BrowserWindow({ width: 1180, height: 780, minWidth: 960, minHeight: 650, backgroundColor: '#f4f7fb', icon: resource('icon.ico'), title: 'Auditoria TI - Versão 1.12.3', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false } });
  win.webContents.session.webRequest.onHeadersReceived({ urls: ['app://*/*'] }, (details, callback) => {
    callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [CSP_NEXT] } });
  });
  if (devUrl) win.loadURL(devUrl);
  else if (usarNextUi()) win.loadURL('app://auditoria/index.html');
  else win.loadFile('index.html');
}
app.setAppUserModelId(config.appId);
const modoVerificacao = process.argv.includes('--verificar-nuvem');
app.whenReady().then(async () => {
  if (modoVerificacao) {
    // Execução sem janela, disparada pelo Agendador de Tarefas do Windows.
    try {
      const verificacao = require('./verificacao');
      const resultado = await verificacao.executar(config);
      console.log(resultado.message || (resultado.ok ? 'Verificação concluída.' : 'Falha na verificação.'));
      app.exit(resultado.ok ? 0 : 1);
    } catch (falha) {
      console.error(falha.message);
      app.exit(1);
    }
    return;
  }

  if (usarNextUi() && !devUrl) registrarProtocoloUi();
  createWindow();
  setInterval(() => { if (!win || win.isDestroyed()) return; try { const raw = fs.readFileSync(progressFile, 'utf8').trim(); const [pct, ...parts] = raw.split('|'); win.webContents.send('audit-progress', { percent: Number(pct) || 0, status: parts.join('|') || 'Executando auditoria...' }); } catch {} }, 700);
});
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
  // Quem está logado no aplicativo é quem responde pela auditoria. O script
  // grava esse nome no relatório; a conta do Windows que executa (elevada)
  // continua registrada em separado.
  const sessaoAtual = nuvem.situacao(config);
  const auditor = String(sessaoAtual?.nome || sessaoAtual?.email || '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 120);
  const quoteWinArg = (value) => '"' + String(value).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/g, '$1$1') + '"';
  const argumentLine = [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', quoteWinArg(script),
    '-SectorChoice', quoteWinArg(safeSector), '-OutputRoot', quoteWinArg(root),
    '-AuditadoPor', quoteWinArg(auditor || 'Nao informado')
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
ipcMain.handle('check-office', async () => {
  if (process.platform !== 'win32') return { ok: false, message: 'Disponível somente no Windows.' };
  const ps = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$product = 'Não identificado'; $version = 'Não identificado'; $arch = 'Não identificado'; $install = 'Não identificado'; $activation = 'Não identificado'; $account = 'Não identificada'; $accountSource = 'Não identificada'
$apps = @()
$paths = @('HKLM:\SOFTWARE\Microsoft\Office\ClickToRun\Configuration','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Office\ClickToRun\Configuration')
foreach($p in $paths){ if(Test-Path $p){ $c=Get-ItemProperty $p; if($c.ProductReleaseIds){$product=[string]$c.ProductReleaseIds}; if($c.VersionToReport){$version=[string]$c.VersionToReport}; if($c.Platform){$arch=[string]$c.Platform}; $install='Click-to-Run'; break } }
if($install -eq 'Não identificado'){
  $uninstall=@('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*') | ForEach-Object { Get-ItemProperty $_ } | Where-Object { $_.DisplayName -match 'Microsoft (Office|365)' }
  if($uninstall){$product=($uninstall | Select-Object -First 1).DisplayName; $version=($uninstall | Select-Object -First 1).DisplayVersion; $install='MSI ou instalador legado'}
}
$appsMap=@{WINWORD='Word';EXCEL='Excel';POWERPNT='PowerPoint';OUTLOOK='Outlook';MSACCESS='Access';ONENOTE='OneNote'}
foreach($exe in $appsMap.Keys){$found=Get-ChildItem 'C:\Program Files\Microsoft Office','C:\Program Files (x86)\Microsoft Office' -Filter ($exe+'.EXE') -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1; if($found){$apps += $appsMap[$exe]}}
if($apps.Count -eq 0){$apps=@('Não identificados')}
# OSPP.VBS informa licenciamento instalado, sem expor chaves completas.
$ospp=Get-ChildItem 'C:\Program Files\Microsoft Office','C:\Program Files (x86)\Microsoft Office' -Filter 'OSPP.VBS' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
if($ospp){$lic=& cscript.exe //Nologo $ospp.FullName /dstatus 2>$null | Out-String; if($lic -match 'LICENSE STATUS:\s*---LICENSED---'){$activation='Ativado'} elseif($lic -match 'LICENSE STATUS:'){$activation='Não ativado ou com licença em estado diferente de Licensed'}}
# Procura somente endereços de e-mail em chaves de identidade do Office do usuário atual.
$identityPaths=@('HKCU:\Software\Microsoft\Office\16.0\Common\Identity\Identities','HKCU:\Software\Microsoft\Office\15.0\Common\Identity\Identities')
foreach($ip in $identityPaths){ if(Test-Path $ip){ foreach($key in (Get-ChildItem $ip -ErrorAction SilentlyContinue)){ $v=Get-ItemProperty $key.PSPath; foreach($n in @('EmailAddress','Email','UserName')){ $candidate=[string]$v.$n; if($candidate -match '^[^\s@]+@[^\s@]+\.[^\s@]+$'){ $account=$candidate; $accountSource='Identidade registrada no Office (perfil atual)'; break } }; if($account -ne 'Não identificada'){break} } }; if($account -ne 'Não identificada'){break} }
if($product -match 'O365|Microsoft365|M365|365'){if($product -eq 'Não identificado'){$product='Microsoft 365'}; if($activation -eq 'Não identificado'){$activation='Não confirmado'}}
if($product -eq 'Não identificado' -and $apps[0] -eq 'Não identificados'){$activation='Office não localizado'}
[pscustomobject]@{product=$product;version=$version;architecture=$arch;installation=$install;activation=$activation;account=$account;accountSource=$accountSource;apps=$apps;note='A conta é obtida apenas das identidades locais do Office no perfil atual. A presença do e-mail não comprova, por si só, a licença atribuída no Microsoft 365.'} | ConvertTo-Json -Compress -Depth 4
`;
  const encoded = Buffer.from(ps, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-EncodedCommand',encoded], { windowsHide:true, stdio:['ignore','pipe','pipe'] });
    let stdout='', stderr=''; child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8'); child.stdout.on('data',x=>stdout+=x); child.stderr.on('data',x=>stderr+=x);
    child.once('error',err=>resolve({ok:false,message:`Falha ao iniciar diagnóstico: ${err.message}`}));
    child.once('close',code=>{ try { const data=JSON.parse(stdout.trim()); resolve({ok:true,data}); } catch { resolve({ok:false,message:`Não foi possível interpretar o resultado do Office. ${stderr.trim()||stdout.trim()||`Código ${code}`}`}); } });
  });
});


// Abre o painel nativo de gerenciamento do BitLocker (inclui unidades removíveis).

// Diagnósticos adicionais independentes, locais e somente leitura. Nenhum resultado é salvo.
const TOOL_KEYS = new Set(['antivirus','firewall','users','policies','disks','performance','inventory','peripherals','connectivity','adapters','printers','updates','integrity','startup','events','software','services']);
ipcMain.handle('run-tool-check', async (_event, key) => {
  if (process.platform !== 'win32') return { ok:false, message:'Disponível somente no Windows.' };
  if (!TOOL_KEYS.has(key)) return { ok:false, message:'Ferramenta inválida.' };
  const ps = String.raw`
$ErrorActionPreference='SilentlyContinue'; [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false); $OutputEncoding = New-Object System.Text.UTF8Encoding($false); $items=@(); $note='Consulta local somente leitura. Os dados não são adicionados aos relatórios oficiais.'
function Add($label,$value){ if($null -eq $value -or [string]::IsNullOrWhiteSpace([string]$value)){$value='Não identificado'}; $script:items += [pscustomobject]@{label=$label;value=[string]$value} }
switch('__KEY__') {
'antivirus' {
 try{$d=Get-MpComputerStatus; Add 'Windows Defender instalado/gerenciável' ([bool]$d); if($d){Add 'Proteção em tempo real' $d.RealTimeProtectionEnabled;Add 'Antispyware ativo' $d.AntispywareEnabled;Add 'Assinaturas atualizadas' $d.AntivirusSignatureLastUpdated;Add 'Modo do Defender' $d.AMRunningMode}}catch{Add 'Windows Defender' 'Não foi possível consultar (pode estar em modo passivo ou indisponível)'}
 $av=Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct; foreach($a in $av){Add 'Antivírus registrado no Windows' ($a.displayName+'; estado bruto='+$a.productState)}
 $bd=Get-CimInstance Win32_Service | Where-Object {$_.Name -match 'Bitdefender|vsserv|bd' -or $_.DisplayName -match 'Bitdefender'}; Add 'Serviços Bitdefender encontrados' (($bd|ForEach-Object {$_.DisplayName+' ['+$_.State+']'}) -join '; '); Add 'Serviços BEST em execução' (@($bd|Where-Object {$_.State -eq 'Running'}).Count)
 Add 'Comunicação GravityZone' 'Não confirmada localmente; requer telemetria/console GravityZone ou API autorizada'
}
'firewall' {Get-NetFirewallProfile | ForEach-Object {Add ('Firewall '+$_.Name) ('Habilitado='+$_.Enabled+'; padrão entrada='+$_.DefaultInboundAction+'; saída='+$_.DefaultOutboundAction)}}
'users' {Get-LocalUser | ForEach-Object {Add ('Conta local: '+$_.Name) ('Ativa='+$_.Enabled+'; último logon='+$_.LastLogon)}; try{Get-LocalGroupMember -Group 'Administrators' | ForEach-Object {Add 'Membro de Administradores' ($_.Name+' ('+$_.ObjectClass+')')}}catch{Add 'Grupo Administradores' 'Não foi possível enumerar'}}
'policies' {$u=Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System';Add 'UAC habilitado' ($u.EnableLUA -eq 1);Add 'Exigir CTRL+ALT+DEL' ($u.DontDisplayLastUserName);$p=net accounts;Add 'Política de senha' (($p|Select-String 'Comprimento mínimo|Histórico de senhas|Tempo máximo|Bloqueio').Line -join '; ');$scr=Get-ItemProperty 'HKCU:\Control Panel\Desktop';Add 'Protetor de tela' $scr.ScreenSaveActive;Add 'Bloqueio por inatividade (segundos)' $scr.ScreenSaveTimeOut}
'disks' {Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object {Add ('Unidade '+$_.DeviceID) ('Livre '+[math]::Round($_.FreeSpace/1GB,1)+' GB de '+[math]::Round($_.Size/1GB,1)+' GB ('+[math]::Round(100*$_.FreeSpace/$_.Size,1)+'% livre)')};Get-PhysicalDisk | ForEach-Object {Add ('Disco físico '+$_.FriendlyName) ('Saúde='+$_.HealthStatus+'; operacional='+$_.OperationalStatus+'; tipo='+$_.MediaType)}}
'performance' {$cpu=(Get-CimInstance Win32_Processor|Measure-Object LoadPercentage -Average).Average;Add 'Uso atual de CPU (%)' $cpu;$os=Get-CimInstance Win32_OperatingSystem;Add 'Memória física usada (GB)' ([math]::Round(($os.TotalVisibleMemorySize-$os.FreePhysicalMemory)/1MB,2));Add 'Memória física total (GB)' ([math]::Round($os.TotalVisibleMemorySize/1MB,2));Get-Process|Sort-Object WorkingSet64 -Descending|Select-Object -First 8|ForEach-Object {Add ('Processo: '+$_.ProcessName) ('RAM '+[math]::Round($_.WorkingSet64/1MB,1)+' MB')}}
'inventory' {$c=Get-CimInstance Win32_ComputerSystem;Add 'Fabricante/modelo' ($c.Manufacturer+' '+$c.Model);Add 'Processador' (Get-CimInstance Win32_Processor|Select-Object -First 1 -ExpandProperty Name);Add 'Memória RAM (GB)' ([math]::Round($c.TotalPhysicalMemory/1GB,2));$b=Get-CimInstance Win32_BIOS;Add 'BIOS' ($b.SMBIOSBIOSVersion+'; serial='+$b.SerialNumber);Add 'Placa-mãe' ((Get-CimInstance Win32_BaseBoard|Select-Object -First 1|ForEach-Object {$_.Manufacturer+' '+$_.Product}))}
'peripherals' {Get-CimInstance Win32_DesktopMonitor|ForEach-Object {Add 'Monitor' ($_.Name+'; resolução='+$_.ScreenWidth+'x'+$_.ScreenHeight)};Get-PnpDevice -PresentOnly|Where-Object {$_.Class -in @('Printer','Image','Monitor','USB')}|Select-Object -First 60|ForEach-Object {Add ('Dispositivo '+$_.Class) ($_.FriendlyName+'; '+$_.Status)}}
'connectivity' {$g=Get-NetRoute -DestinationPrefix '0.0.0.0/0'|Sort-Object RouteMetric|Select-Object -First 1;Add 'Gateway padrão' $g.NextHop;if($g){Add 'Teste do gateway' (Test-Connection $g.NextHop -Count 2 -Quiet)};Add 'Resolução DNS microsoft.com' ((Resolve-DnsName microsoft.com -ErrorAction SilentlyContinue|Select-Object -First 1 -ExpandProperty IPAddress));Add 'Conectividade HTTPS externa' (Test-NetConnection www.microsoft.com -Port 443 -InformationLevel Quiet)}
'adapters' {Get-NetAdapter -IncludeHidden|ForEach-Object {$a=$_;$ip=(Get-NetIPAddress -InterfaceIndex $a.ifIndex -AddressFamily IPv4|Where-Object {$_.IPAddress -notlike '169.254*'}|Select-Object -ExpandProperty IPAddress)-join ', ';Add ('Adaptador '+$a.Name) ('Status='+$a.Status+'; MAC='+$a.MacAddress+'; velocidade='+$a.LinkSpeed+'; IPv4='+$ip)}}
'printers' {Get-Printer|ForEach-Object {Add 'Impressora' ($_.Name+'; driver='+$_.DriverName+'; porta='+$_.PortName+'; estado='+$_.PrinterStatus)};$sp=Get-Service Spooler;Add 'Serviço Spooler' ($sp.Status+'; inicialização='+$sp.StartType)}
'updates' {Get-HotFix|Sort-Object InstalledOn -Descending|Select-Object -First 12|ForEach-Object {Add ('Atualização '+$_.HotFixID) ($_.Description+'; instalada em '+$_.InstalledOn)};Add 'Observação' 'O histórico listado não garante que não existam atualizações pendentes.'}
'integrity' {$r=& dism.exe /Online /Cleanup-Image /CheckHealth 2>&1|Out-String;Add 'DISM CheckHealth' ($r.Trim());Add 'Observação' 'Consulta de integridade; nenhum reparo foi executado.'}
'startup' {Get-CimInstance Win32_StartupCommand|Select-Object -First 60|ForEach-Object {Add ('Inicialização: '+$_.Name) ($_.Command+'; localização='+$_.Location+'; usuário='+$_.User)}}
'events' {Get-WinEvent -FilterHashtable @{LogName='System';Level=1,2;StartTime=(Get-Date).AddDays(-7)} -MaxEvents 30|ForEach-Object {Add ('Evento '+$_.Id+' ('+$_.LevelDisplayName+')') ($_.TimeCreated.ToString('dd/MM/yyyy HH:mm')+' - '+$_.ProviderName+': '+(($_.Message -replace '\s+',' ').Substring(0,[Math]::Min(220,($_.Message -replace '\s+',' ').Length))))}}
'software' {$paths=@('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*');Get-ItemProperty $paths|Where-Object {$_.DisplayName}|Sort-Object DisplayName|Select-Object -First 100|ForEach-Object {Add $_.DisplayName ($_.DisplayVersion+'; '+$_.Publisher)}}
'services' {Get-CimInstance Win32_Service|Where-Object {$_.Name -match 'wuauserv|BITS|WinDefend|MpsSvc|EventLog|Dnscache|LanmanWorkstation|Spooler|BD|EP|VSS'}|ForEach-Object {Add ('Serviço '+$_.DisplayName) ($_.State+'; inicialização='+$_.StartMode)}}
}
if($items.Count -eq 0){Add 'Resultado' 'Nenhum item retornado ou consulta não disponível nesta edição do Windows.'}
[pscustomobject]@{items=$items;note=$note}|ConvertTo-Json -Depth 5 -Compress
`.replace('__KEY__', key)
  const encoded=Buffer.from(ps,'utf16le').toString('base64');
  return new Promise(resolve=>{const child=spawn('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-EncodedCommand',encoded],{windowsHide:true,stdio:['ignore','pipe','pipe']});let out='',err='';child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d);child.on('error',e=>resolve({ok:false,message:e.message}));child.on('close',code=>{try{const start=out.indexOf('{'),data=JSON.parse(out.slice(start));resolve({ok:true,...data});}catch{resolve({ok:false,message:err||out||`A consulta terminou sem resultado (código ${code}).`});}});});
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

// Abre diretamente Configurações > Contas > Outros usuários.
ipcMain.handle('open-other-users', async () => {
  if (process.platform !== 'win32') return { ok: false, message: 'Este atalho está disponível somente no Windows.' };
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

// ---------------------------------------------------------------------------
// Conta e sessão. O login é obrigatório para abrir o aplicativo. A sessão é
// lembrada por 7 dias e guardada criptografada na pasta do usuário (DPAPI).
// Nenhuma senha é gravada.
// ---------------------------------------------------------------------------
let nuvemEnviando = false;

const arquivoSessao = path.join(app.getPath('userData'), 'sessao.bin');

function gravarSessao(dados) {
  try {
    fs.mkdirSync(path.dirname(arquivoSessao), { recursive: true });
    const texto = JSON.stringify(dados);
    if (safeStorage.isEncryptionAvailable()) {
      fs.writeFileSync(arquivoSessao, safeStorage.encryptString(texto));
    } else {
      fs.writeFileSync(arquivoSessao, texto, 'utf8');
    }
  } catch {}
}

function lerSessao() {
  try {
    const bruto = fs.readFileSync(arquivoSessao);
    const texto = safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(bruto)
      : bruto.toString('utf8');
    return JSON.parse(texto);
  } catch {
    return null;
  }
}

function apagarSessao() {
  try { fs.unlinkSync(arquivoSessao); } catch {}
}

ipcMain.handle('auth-situacao', () => nuvem.situacao(config));

ipcMain.handle('auth-restaurar', async () => {
  const salvo = lerSessao();
  const resultado = await nuvem.restaurar(config, salvo);
  if (resultado.conectado && !resultado.offline) {
    // Só renova o prazo de 7 dias quando o login foi validado na nuvem.
    const paraGuardar = nuvem.sessaoParaGuardar();
    if (paraGuardar) gravarSessao(paraGuardar);
  } else if (!resultado.conectado) {
    apagarSessao();
  }
  return resultado;
});

ipcMain.handle('auth-entrar', async (_evento, email, senha) => {
  try {
    const resultado = await nuvem.entrar(config, email, senha);
    const paraGuardar = nuvem.sessaoParaGuardar();
    if (paraGuardar) gravarSessao(paraGuardar);
    return { ...resultado, message: `Bem-vindo, ${resultado.nome || resultado.email}.` };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

ipcMain.handle('auth-sair', () => {
  apagarSessao();
  return nuvem.sair(config);
});

ipcMain.handle('auth-alterar-senha', async (_evento, dados) => {
  try {
    const resultado = await nuvem.alterarSenha(config, dados);
    // A troca de senha renova os tokens: grava a sessão atualizada.
    const paraGuardar = nuvem.sessaoParaGuardar();
    if (paraGuardar) gravarSessao(paraGuardar);
    return { ...resultado, message: 'Senha alterada com sucesso.' };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

ipcMain.handle('usuarios-redefinir-senha', async (_evento, dados) => {
  try {
    await nuvem.redefinirSenha(config, dados);
    return { ok: true, message: 'Senha redefinida. O usuário deverá trocá-la no próximo acesso.' };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

ipcMain.handle('usuarios-listar', async () => {
  try {
    return { ok: true, usuarios: await nuvem.listarUsuarios(config) };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

ipcMain.handle('usuarios-criar', async (_evento, dados) => {
  try {
    const resultado = await nuvem.criarUsuario(config, dados);
    return { ok: true, message: 'Usuário criado.', id: resultado?.id };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

ipcMain.handle('usuarios-atualizar', async (_evento, dados) => {
  try {
    await nuvem.atualizarUsuario(config, dados);
    return { ok: true, message: 'Usuário atualizado.' };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

ipcMain.handle('cloud-dashboard', async (_evento, pastaId) => {
  try {
    return await nuvem.dashboard(config, pastaId);
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

ipcMain.handle('pastas-listar', async () => {
  try {
    return { ok: true, pastas: await nuvem.listarPastas(config) };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

ipcMain.handle('pastas-criar', async (_evento, nome) => {
  try {
    const id = await nuvem.criarPasta(config, nome);
    return { ok: true, id, message: 'Pasta criada.' };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

ipcMain.handle('pastas-renomear', async (_evento, dados) => {
  try {
    await nuvem.renomearPasta(config, dados?.id, dados?.nome);
    return { ok: true, message: 'Pasta renomeada.' };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

ipcMain.handle('pastas-excluir', async (_evento, id) => {
  try {
    await nuvem.excluirPasta(config, id);
    return { ok: true, message: 'Pasta excluída. As auditorias dela ficaram em "Sem pasta".' };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

// ---------------------------------------------------------------------------
// Histórico: listagem, movimentação entre pastas e download dos relatórios.
// ---------------------------------------------------------------------------
function nomeSeguro(texto) {
  return (
    String(texto || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'sem_nome'
  );
}

function arquivoUnico(dir, base, extensao) {
  let alvo = path.join(dir, `${base}${extensao}`);
  let numero = 2;
  while (fs.existsSync(alvo) && numero <= 999) {
    alvo = path.join(dir, `${base}_${numero}${extensao}`);
    numero += 1;
  }
  return alvo;
}

// O caminho escolhido na janela de salvar pode já existir. Para não substituir
// um arquivo por engano, grava ao lado com um sufixo (_2, _3...).
function caminhoSemSubstituir(escolhido) {
  const extensao = path.extname(escolhido);
  const base = escolhido.slice(0, escolhido.length - extensao.length);
  let alvo = escolhido;
  let numero = 2;
  while (fs.existsSync(alvo) && numero <= 999) {
    alvo = `${base}_${numero}${extensao}`;
    numero += 1;
  }
  return alvo;
}

function csvCampo(valor) {
  const texto = String(valor ?? '').replace(/\r?\n/g, ' ').trim();
  return `"${texto.replace(/"/g, '""')}"`;
}

function partesData(valor) {
  const data = valor ? new Date(valor) : null;
  if (!data || Number.isNaN(data.getTime())) {
    return { dia: 'sem-data', carimbo: 'semdata', legivel: '' };
  }
  const dois = (numero) => String(numero).padStart(2, '0');
  return {
    dia: `${data.getFullYear()}-${dois(data.getMonth() + 1)}-${dois(data.getDate())}`,
    carimbo: `${data.getFullYear()}${dois(data.getMonth() + 1)}${dois(data.getDate())}_${dois(data.getHours())}${dois(data.getMinutes())}${dois(data.getSeconds())}`,
    legivel: data.toLocaleString('pt-BR')
  };
}

ipcMain.handle('auditorias-listar', async (_evento, filtros) => {
  try {
    return { ok: true, ...(await nuvem.listarAuditorias(config, filtros)) };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

ipcMain.handle('auditorias-mover', async (_evento, dados) => {
  const ids = Array.isArray(dados?.ids) ? dados.ids : [];
  if (!ids.length) return { ok: false, message: 'Selecione ao menos uma auditoria.' };
  try {
    const quantidade = await nuvem.moverAuditorias(config, ids, dados?.pastaId || null);
    const destino = dados?.pastaId ? 'para a pasta escolhida' : 'para "Sem pasta"';
    return { ok: true, message: `${quantidade} auditoria(s) movida(s) ${destino}.` };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

// Grava uma auditoria em HTML, JSON e/ou CSV. Nunca sobrescreve: se o nome já
// existir, cria _2, _3...
function gravarAuditoria(auditoria, pastaDestino, formatos) {
  fs.mkdirSync(pastaDestino, { recursive: true });
  const base = relatorio.nomeBase(auditoria);
  let arquivos = 0;

  if (formatos.includes('html')) {
    fs.writeFileSync(arquivoUnico(pastaDestino, base, '.html'), relatorio.gerarHtml(auditoria), 'utf8');
    arquivos += 1;
  }
  if (formatos.includes('json')) {
    fs.writeFileSync(
      arquivoUnico(pastaDestino, base, '.json'),
      JSON.stringify(relatorio.documentoJson(auditoria), null, 2),
      'utf8'
    );
    arquivos += 1;
  }
  if (formatos.includes('csv')) {
    const linhas = [
      ['Data', 'Computador', 'Setor', 'Pasta', 'Categoria', 'Item', 'Status', 'Detalhes', 'Auditado por']
        .map(csvCampo)
        .join(';')
    ].concat(relatorio.linhasCsv(auditoria).map((linha) => linha.map(csvCampo).join(';')));
    fs.writeFileSync(
      arquivoUnico(pastaDestino, base, '.csv'),
      '\uFEFF' + linhas.join('\r\n') + '\r\n',
      'utf8'
    );
    arquivos += 1;
  }
  return arquivos;
}

function normalizarFormatos(valor) {
  const permitidos = ['html', 'json', 'csv'];
  const lista = Array.isArray(valor) ? valor.map((item) => String(item).toLowerCase()) : [];
  const filtrados = permitidos.filter((formato) => lista.includes(formato));
  return filtrados.length ? filtrados : ['html', 'json'];
}

async function indexarArquivos(raiz) {
  const nomes = new Set();
  const pilha = [raiz];
  while (pilha.length) {
    const atual = pilha.pop();
    let entradas;
    try {
      entradas = await fs.promises.readdir(atual, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entrada of entradas) {
      const completo = path.join(atual, entrada.name);
      if (entrada.isDirectory()) pilha.push(completo);
      else nomes.add(entrada.name.replace(/\.[^.]+$/, '').toLowerCase());
    }
  }
  return nomes;
}

ipcMain.handle('auditorias-baixar', async (_evento, entrada, extras) => {
  const ids = Array.isArray(entrada) ? entrada : entrada?.ids;
  const formatos = normalizarFormatos(extras?.formatos ?? entrada?.formatos);
  if (!Array.isArray(ids) || !ids.length) {
    return { ok: false, message: 'Selecione ao menos uma auditoria para baixar.' };
  }
  if (ids.length > 200) {
    return { ok: false, message: 'Selecione no máximo 200 auditorias por download.' };
  }
  try {
    const dados = await nuvem.baixarAuditorias(config, ids);
    if (!dados.length) return { ok: false, message: 'Nenhuma auditoria encontrada.' };

    const escolhida = await dialog.showOpenDialog(win, {
      title: 'Pasta onde salvar os relatórios',
      buttonLabel: 'Salvar aqui',
      properties: ['openDirectory', 'createDirectory']
    });
    if (escolhida.canceled || !escolhida.filePaths[0]) {
      return { ok: true, cancelado: true, message: 'Download cancelado. Nenhum arquivo foi salvo.' };
    }
    const destino = escolhida.filePaths[0];

    const linhas = [
      ['Data', 'Computador', 'Setor', 'Pasta', 'Categoria', 'Item', 'Status', 'Detalhes', 'Auditado por']
        .map(csvCampo)
        .join(';')
    ];
    let arquivos = 0;

    // Agrupa por máquina: cada computador recebe a própria pasta. Quando há
    // mais de uma auditoria da mesma máquina, cada uma fica em uma subpasta
    // com a data e a hora.
    const grupos = new Map();
    for (const auditoria of dados) {
      const chave = String(auditoria.computador || 'SEM COMPUTADOR').toUpperCase();
      if (!grupos.has(chave)) grupos.set(chave, []);
      grupos.get(chave).push(auditoria);
    }

    for (const [chave, lista] of grupos) {
      const maquina = nomeSeguro(chave).toUpperCase();
      for (const auditoria of lista) {
        const { dia, hora, legivel } = relatorio.partesData(auditoria.data);
        const pastaMaquina = path.join(destino, maquina);
        const pastaDestino =
          lista.length > 1 ? path.join(pastaMaquina, `${dia}_${hora}`) : pastaMaquina;

        arquivos += gravarAuditoria(auditoria, pastaDestino, formatos);

        for (const linha of relatorio.linhasCsv(auditoria)) {
          linhas.push([legivel, ...linha.slice(1)].map(csvCampo).join(';'));
        }
      }
    }

    const planilhaConsolidada = arquivoUnico(
      destino,
      `Auditorias_${partesData(new Date().toISOString()).carimbo}`,
      '.csv'
    );
    fs.writeFileSync(planilhaConsolidada, '\uFEFF' + linhas.join('\r\n') + '\r\n', 'utf8');

    return {
      ok: true,
      message: `Download concluído.\n\nAuditorias: ${dados.length}\nMáquinas: ${grupos.size}\nFormatos: ${formatos.join(
        ', '
      ).toUpperCase()}\nArquivos gerados: ${arquivos}\nPlanilha consolidada: ${path.basename(
        planilhaConsolidada
      )}\n\nDestino: ${destino}`,
      baixadas: dados.length,
      arquivos,
      destino
    };
  } catch (erro) {
    return { ok: false, message: `Falha no download: ${erro.message}` };
  }
});

ipcMain.handle('auditorias-excluir', async (_evento, ids) => {
  if (!Array.isArray(ids) || !ids.length) {
    return { ok: false, message: 'Selecione ao menos uma auditoria.' };
  }
  const confirmacao = await dialog.showMessageBox(win, {
    type: 'warning',
    buttons: ['Excluir', 'Cancelar'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    title: 'Excluir auditorias da nuvem',
    message: `${ids.length} auditoria(s) serão excluídas da nuvem.`,
    detail:
      'Esta ação não pode ser desfeita. Os relatórios que estiverem neste computador ou na pasta da rede não são afetados.'
  });
  if (confirmacao.response !== 0) {
    return { ok: true, cancelado: true, message: 'Exclusão cancelada. Nada foi apagado.' };
  }

  try {
    const quantidade = await nuvem.excluirAuditorias(config, ids);
    return {
      ok: true,
      message: `${quantidade} auditoria(s) excluída(s) da nuvem.`,
      excluidas: quantidade
    };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

// ---------------------------------------------------------------------------
// Exportação do histórico para Excel, painel da diretoria (PDF e Excel),
// sincronização da nuvem para uma pasta e verificação diária.
// ---------------------------------------------------------------------------
async function buscarTodasAuditorias(filtros, limiteTotal = 5000) {
  const itens = [];
  let offset = 0;
  let total = 0;
  do {
    const pagina = await nuvem.listarAuditorias(config, {
      ...filtros,
      limite: 200,
      offset
    });
    total = pagina.total;
    itens.push(...pagina.itens);
    offset += pagina.itens.length;
    if (!pagina.itens.length) break;
  } while (offset < total && itens.length < limiteTotal);
  return { itens: itens.slice(0, limiteTotal), total };
}

function filtrosLegiveis(filtros) {
  const partes = [];
  const de = filtros?.de ? new Date(`${filtros.de}T00:00:00`).toLocaleDateString('pt-BR') : '';
  const ate = filtros?.ate ? new Date(`${filtros.ate}T00:00:00`).toLocaleDateString('pt-BR') : '';
  if (de || ate) partes.push(`Período: ${de || 'início'} a ${ate || 'hoje'}`);
  else partes.push('Período: todo o histórico');
  partes.push(filtros?.pastaNome ? `Pasta: ${filtros.pastaNome}` : 'Todas as pastas');
  return partes.join(' · ');
}

ipcMain.handle('auditorias-exportar', async (_evento, filtros) => {
  try {
    const { itens, total } = await buscarTodasAuditorias(filtros, 5000);
    if (!itens.length) {
      return { ok: false, message: 'Nenhuma auditoria encontrada com estes filtros.' };
    }

    const carimbo = partesData(new Date().toISOString()).carimbo;
    const escolha = await dialog.showSaveDialog(win, {
      title: 'Salvar planilha do histórico',
      defaultPath: path.join(app.getPath('documents'), `Auditorias_${carimbo}.xlsx`),
      filters: [{ name: 'Planilha do Excel', extensions: ['xlsx'] }]
    });
    if (escolha.canceled || !escolha.filePath) {
      return { ok: true, cancelado: true, message: 'Exportação cancelada.' };
    }

    const linhas = [
      [
        'Data',
        'Computador',
        'Setor',
        'Auditado por',
        'Pasta',
        'Aprovados',
        'Atenção',
        'Reprovados',
        'Itens',
        '% de aprovação'
      ]
    ];
    for (const item of itens) {
      const taxa = item.totalItens ? Math.round((item.aprovados / item.totalItens) * 1000) / 10 : 0;
      linhas.push([
        relatorio.partesData(item.data).legivel,
        item.computador,
        item.setor,
        item.auditadoPor || 'não registrado',
        item.pastaNome || 'Sem pasta',
        item.aprovados,
        item.atencao,
        item.reprovados,
        item.totalItens,
        taxa
      ]);
    }

    const destinoArquivo = caminhoSemSubstituir(escolha.filePath);
    const gravado = planilha.escreverXlsx(destinoArquivo, [{ nome: 'Auditorias', linhas }]);
    return {
      ok: true,
      message: `Planilha salva com ${itens.length} auditoria(s)${
        total > itens.length ? ` (limite de ${itens.length} de ${total})` : ''
      }.${destinoArquivo !== escolha.filePath ? '\n\nJá existia um arquivo com o nome escolhido; a planilha foi salva sem substituí-lo.' : ''}\n\n${gravado.arquivo}`,
      exportadas: itens.length,
      arquivo: gravado.arquivo
    };
  } catch (erro) {
    return { ok: false, message: `Falha ao exportar: ${erro.message}` };
  }
});

ipcMain.handle('painel-diretoria', async (_evento, filtros) => {
  try {
    return await nuvem.painelDiretoria(config, filtros);
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

async function dadosDoPainel(filtros) {
  const dados = await nuvem.painelDiretoria(config, filtros);
  if (!dados.indicadores.auditadas) {
    throw new Error('Nenhuma auditoria encontrada com estes filtros. A visão da diretoria usa somente os dados da nuvem.');
  }
  return dados;
}

ipcMain.handle('painel-pdf', async (_evento, filtros) => {
  try {
    const dados = await dadosDoPainel(filtros);
    const carimbo = partesData(new Date().toISOString()).carimbo;
    const escolha = await dialog.showSaveDialog(win, {
      title: 'Salvar relatório da diretoria em PDF',
      defaultPath: path.join(app.getPath('documents'), `Painel_Diretoria_${carimbo}.pdf`),
      filters: [{ name: 'Documento PDF', extensions: ['pdf'] }]
    });
    if (escolha.canceled || !escolha.filePath) {
      return { ok: true, cancelado: true, message: 'Geração do PDF cancelada.' };
    }

    const html = painelRelatorio.gerarHtml(dados, {
      filtros: filtrosLegiveis(filtros),
      gerado: new Date().toLocaleString('pt-BR'),
      versao: `Versão ${app.getVersion()}`
    });
    const gravado = await pdf.gerarPdf(html, caminhoSemSubstituir(escolha.filePath));
    return {
      ok: true,
      message: `PDF gerado.${gravado.arquivo !== escolha.filePath ? '\n\nJá existia um arquivo com o nome escolhido; o PDF foi salvo sem substituí-lo.' : ''}\n\n${gravado.arquivo}`,
      arquivo: gravado.arquivo
    };
  } catch (erro) {
    return { ok: false, message: `Falha ao gerar o PDF: ${erro.message}` };
  }
});

ipcMain.handle('painel-excel', async (_evento, filtros) => {
  try {
    const dados = await dadosDoPainel(filtros);
    const carimbo = partesData(new Date().toISOString()).carimbo;
    const escolha = await dialog.showSaveDialog(win, {
      title: 'Salvar painel da diretoria em Excel',
      defaultPath: path.join(app.getPath('documents'), `Painel_Diretoria_${carimbo}.xlsx`),
      filters: [{ name: 'Planilha do Excel', extensions: ['xlsx'] }]
    });
    if (escolha.canceled || !escolha.filePath) {
      return { ok: true, cancelado: true, message: 'Exportação cancelada.' };
    }

    const indicadores = dados.indicadores;
    const abas = [
      {
        nome: 'Indicadores',
        linhas: [
          ['Indicador', 'Valor', 'Observação'],
          ['Máquinas auditadas', indicadores.auditadas, 'Computadores com auditoria no período'],
          ['Máquinas aprovadas', indicadores.aprovadas, 'Nenhum item reprovado'],
          ['Máquinas reprovadas', indicadores.reprovadas, 'Pelo menos um item reprovado'],
          ['Aprovação (%)', indicadores.taxaAprovacao, 'Aprovadas ÷ auditadas'],
          [
            'Máquinas com itens em atenção',
            indicadores.comAtencao,
            'Aguardam análise do técnico; não entram no percentual'
          ],
          ['Filtros', filtrosLegiveis(filtros), ''],
          ['Gerado em', new Date().toLocaleString('pt-BR'), '']
        ]
      },
      {
        nome: 'Aprovação por setor',
        linhas: [
          ['Setor', 'Máquinas', 'Aprovadas', 'Reprovadas', '% de aprovação'],
          ...dados.porSetor.map((item) => [
            item.setor,
            item.maquinas,
            item.aprovadas,
            item.reprovadas,
            item.taxa
          ])
        ]
      },
      {
        nome: 'Maiores erros',
        linhas: [
          ['Erro encontrado', 'Máquinas afetadas', '% das máquinas', 'Setores'],
          ...dados.topErros.map((item) => [
            item.erro,
            item.maquinas,
            item.percentual,
            item.setores.join(', ')
          ])
        ]
      },
      {
        nome: 'Erros por setor',
        linhas: [
          ['Setor', 'Erro encontrado', 'Máquinas afetadas', '% das máquinas do setor'],
          ...dados.errosPorSetor.map((item) => [item.setor, item.erro, item.maquinas, item.percentual])
        ]
      },
      {
        nome: 'Evolução mensal',
        linhas: [
          ['Mês', 'Máquinas', 'Aprovadas', '% de aprovação'],
          ...dados.porMes.map((item) => [item.mes, item.maquinas, item.aprovadas, item.taxa])
        ]
      }
    ];

    const gravado = planilha.escreverXlsx(caminhoSemSubstituir(escolha.filePath), abas);
    return {
      ok: true,
      message: `Planilha salva com ${abas.length} aba(s).${
        gravado.arquivo !== escolha.filePath
          ? '\n\nJá existia um arquivo com o nome escolhido; a planilha foi salva sem substituí-lo.'
          : ''
      }\n\n${gravado.arquivo}`,
      arquivo: gravado.arquivo
    };
  } catch (erro) {
    return { ok: false, message: `Falha ao exportar: ${erro.message}` };
  }
});

// Sincroniza da nuvem para uma pasta: grava somente o que ainda não existe.
// Nada é sobrescrito nem apagado.
ipcMain.handle('nuvem-sincronizar', async () => {
  if (!nuvem.configurada(config)) {
    return {
      ok: false,
      message: 'Nuvem não configurada. Preencha "supabase.url" e "supabase.chave" em resources/config.json.'
    };
  }
  try {
    const { itens, total } = await buscarTodasAuditorias({}, 5000);
    if (!itens.length) {
      return { ok: false, message: 'Nenhuma auditoria encontrada na nuvem.' };
    }

    const escolhida = await dialog.showOpenDialog(win, {
      title: 'Pasta da rede que será comparada com a nuvem',
      defaultPath: AUDIT_NETWORK_PATH,
      buttonLabel: 'Comparar esta pasta',
      properties: ['openDirectory', 'createDirectory']
    });
    if (escolhida.canceled || !escolhida.filePaths[0]) {
      return { ok: true, cancelado: true, message: 'Sincronização cancelada. Nenhum arquivo foi gravado.' };
    }
    const destino = escolhida.filePaths[0];

    let existentes;
    try {
      existentes = await indexarArquivos(destino);
    } catch (erro) {
      return {
        ok: false,
        message: `Não foi possível ler a pasta escolhida:\n${destino}\n\n${accessHint}\nDetalhe: ${
          erro.code || erro.message
        }`
      };
    }

    const novas = itens.filter(
      (item) =>
        !existentes.has(
          relatorio
            .nomeBase({ computador: item.computador, data: item.data })
            .toLowerCase()
        )
    );
    const jaExistem = itens.length - novas.length;

    if (!novas.length) {
      return {
        ok: true,
        message: `Nada a baixar: as ${itens.length} auditoria(s) da nuvem já estão em\n${destino}`,
        novas: 0,
        existentes: jaExistem
      };
    }

    const confirmacao = await dialog.showMessageBox(win, {
      type: 'question',
      buttons: ['Baixar', 'Cancelar'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
      title: 'Baixar da nuvem para a pasta',
      message: `${novas.length} auditoria(s) nova(s) serão gravadas em HTML, JSON e CSV.`,
      detail: `Destino: ${destino}\n\nJá existem na pasta (serão ignoradas): ${jaExistem}\nNenhum arquivo será substituído ou apagado.\nEstrutura: SETOR\\COMPUTADOR_DATA.`
    });
    if (confirmacao.response !== 0) {
      return { ok: true, cancelado: true, message: 'Sincronização cancelada. Nenhum arquivo foi gravado.' };
    }

    const enviarProgresso = (dados) => {
      if (win && !win.isDestroyed()) win.webContents.send('sync-cloud-progress', dados);
    };

    let gravadas = 0;
    let arquivos = 0;
    let processadas = 0;
    const falhas = [];
    const formatos = ['html', 'json', 'csv'];
    const totalNovas = novas.length;

    for (let inicio = 0; inicio < totalNovas; inicio += 100) {
      const lote = novas.slice(inicio, inicio + 100);
      let detalhes = [];
      try {
        detalhes = await nuvem.baixarAuditorias(
          config,
          lote.map((item) => item.id)
        );
      } catch (erro) {
        falhas.push({ computador: `lote ${inicio / 100 + 1}`, mensagem: erro.message });
        continue;
      }

      for (const auditoria of detalhes) {
        try {
          const { dia } = relatorio.partesData(auditoria.data);
          const setor = nomeSeguro(auditoria.setor || 'SEM SETOR').toUpperCase();
          const pastaDestino = path.join(
            destino,
            setor,
            `${nomeSeguro(auditoria.computador)}_${dia}`
          );
          arquivos += gravarAuditoria(auditoria, pastaDestino, formatos);
          gravadas += 1;
        } catch (erro) {
          falhas.push({ computador: auditoria.computador, mensagem: erro.message });
        }
        processadas += 1;
        enviarProgresso({
          feitos: processadas,
          total: totalNovas,
          arquivos,
          computador: auditoria.computador
        });
      }
    }

    let message = `Sincronização concluída.\n\nBaixadas da nuvem: ${gravadas}\nJá existiam na pasta: ${jaExistem}\nFalhas: ${falhas.length}\nArquivos gerados: ${arquivos}\nDestino: ${destino}`;
    if (total > itens.length) {
      message += `\n\nAtenção: a nuvem tem ${total} auditoria(s); foram consideradas as ${itens.length} mais recentes.`;
    }
    if (falhas.length) {
      message +=
        '\n\nPrimeiras falhas:\n' +
        falhas
          .slice(0, 5)
          .map((falha) => `${falha.computador}: ${falha.mensagem}`)
          .join('\n');
    }

    return {
      ok: falhas.length === 0,
      message,
      novas: gravadas,
      existentes: jaExistem,
      arquivos,
      falhas: falhas.length
    };
  } catch (erro) {
    return { ok: false, message: `Falha na sincronização: ${erro.message}` };
  }
});

function exigirAcessoTotal() {
  const situacao = nuvem.situacao(config);
  if (situacao.papel !== 'total') {
    throw new Error('Somente o acesso total pode gerenciar a verificação diária.');
  }
}

ipcMain.handle('verificacao-status', async () => {
  try {
    const verificacao = require('./verificacao');
    const local = await verificacao.status();
    let infoNuvem = { ok: false, registros: [], message: '' };
    if (nuvem.configurada(config)) {
      try {
        infoNuvem = { ok: true, registros: await nuvem.listarVerificacoes(config, 20), message: '' };
      } catch (erro) {
        infoNuvem = { ok: false, registros: [], message: erro.message };
      }
    }
    return { ok: true, ...local, nuvem: infoNuvem };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

ipcMain.handle('verificacao-instalar', async (_evento, dados) => {
  try {
    exigirAcessoTotal();
    const verificacao = require('./verificacao');

    let outras = [];
    try {
      const registros = await nuvem.listarVerificacoes(config, 50);
      const atual = os.hostname().toUpperCase();
      outras = [...new Set(registros.map((item) => item.computador.toUpperCase()))].filter(
        (nome) => nome && nome !== atual
      );
    } catch {}

    if (outras.length) {
      const confirmacao = await dialog.showMessageBox(win, {
        type: 'warning',
        buttons: ['Instalar mesmo assim', 'Cancelar'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        title: 'Verificação já registrada em outro computador',
        message: `Já existem verificações registradas em: ${outras.join(', ')}.`,
        detail:
          'O ideal é manter uma única rotina ativa. Se este é o computador escolhido para ficar ligado todos os dias, remova a rotina do outro computador depois.'
      });
      if (confirmacao.response !== 0) {
        return { ok: true, cancelado: true, message: 'Instalação cancelada. Nada foi alterado.' };
      }
    }

    const resultado = await verificacao.instalar({ ...dados, config });
    return {
      ok: true,
      message: `Verificação diária instalada neste computador.\n\nPrimeira consulta registrada: ${
        resultado.primeiro?.totalAuditorias ?? 0
      } auditoria(s) no banco.\nHorário: todos os dias às ${'09:00'} (ou ao ligar, se o horário passar).`,
      tarefa: resultado.tarefa
    };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

ipcMain.handle('verificacao-executar', async () => {
  try {
    exigirAcessoTotal();
    const verificacao = require('./verificacao');
    const resultado = await verificacao.executar(config);
    return { ok: resultado.ok, message: resultado.message, ultima: resultado };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});

ipcMain.handle('verificacao-remover', async () => {
  try {
    exigirAcessoTotal();
    const verificacao = require('./verificacao');
    const tarefa = await verificacao.remover();
    return { ok: true, message: 'Verificação diária removida deste computador.', tarefa };
  } catch (erro) {
    return { ok: false, message: erro.message };
  }
});


// ---------------------------------------------------------------------------
// Importação de relatórios antigos: lê uma pasta e envia para a nuvem.
// A pasta de origem não é alterada.
// ---------------------------------------------------------------------------
const importar = require('./importar');
let importacaoPendente = null;
let importando = false;

ipcMain.handle('importar-escolher', async () => {  if (!nuvem.configurada(config)) {
    return { ok: false, message: 'Nuvem não configurada. Preencha "supabase.url" e "supabase.chave" em resources/config.json.' };
  }
  const escolhida = await dialog.showOpenDialog(win, {
    title: 'Pasta com os relatórios antigos',
    buttonLabel: 'Analisar pasta',
    properties: ['openDirectory']
  });
  if (escolhida.canceled || !escolhida.filePaths[0]) {
    return { ok: true, cancelado: true, message: 'Importação cancelada.' };
  }

  try {
    const leitura = importar.escanear(escolhida.filePaths[0]);
    if (!leitura.arquivos.length) {
      return {
        ok: false,
        message: `Nenhum relatório válido encontrado nesta pasta.\n\nArquivos JSON analisados: ${leitura.totalEncontrados}\nIgnorados: ${leitura.invalidos.length}`
      };
    }
    importacaoPendente = leitura;
    return {
      ok: true,
      raiz: leitura.raiz,
      validos: leitura.arquivos.length,
      ignorados: leitura.invalidos.length,
      totalEncontrados: leitura.totalEncontrados,
      truncado: leitura.truncado
    };
  } catch (erro) {
    return { ok: false, message: `Não foi possível ler a pasta: ${erro.message}` };
  }
});

ipcMain.handle('importar-executar', async (_evento, pastaId) => {
  if (importando) return { ok: false, message: 'Uma importação já está em andamento.' };
  if (!importacaoPendente) return { ok: false, message: 'Escolha a pasta antes de importar.' };

  const { raiz, arquivos } = importacaoPendente;
  importando = true;
  try {
    const resultado = await nuvem.enviar(config, arquivos, pastaId || null, (dados) => {
      if (win && !win.isDestroyed()) win.webContents.send('import-progress', dados);
    });
    importacaoPendente = null;

    let message = `Importação concluída.\n\nEnviados: ${resultado.enviados.length}\nJá existiam: ${resultado.jaExistiam.length}\nFalhas: ${resultado.falhas.length}\nOrigem: ${raiz}`;
    if (resultado.falhas.length) {
      message +=
        '\n\nPrimeiras falhas:\n' +
        resultado.falhas
          .slice(0, 5)
          .map((falha) => `${falha.arquivo}: ${falha.mensagem}`)
          .join('\n');
    }

    return {
      ok: resultado.falhas.length === 0,
      message,
      enviados: resultado.enviados.length,
      jaExistiam: resultado.jaExistiam.length,
      falhas: resultado.falhas.length
    };
  } catch (erro) {
    // Mantém a seleção para permitir nova tentativa (ex.: sessão expirada).
    return { ok: false, message: `Falha na importação: ${erro.message}` };
  } finally {
    importando = false;
  }
});

// Copia os relatórios locais para uma pasta escolhida (normalmente a da rede).
// Somente adiciona arquivos novos: nunca sobrescreve nem exclui.
async function copiarRelatoriosParaPasta(roots, files) {
  const enviarProgresso = (dados) => {
    if (win && !win.isDestroyed()) win.webContents.send('sync-progress', dados);
  };

  if (!files.length) {
    return { ok: false, cancelado: true, message: 'Nenhum relatório local foi encontrado para copiar.' };
  }

  const escolhida = await dialog.showOpenDialog(win, {
    title: 'Selecione a pasta que receberá os relatórios novos',
    defaultPath: AUDIT_NETWORK_PATH,
    buttonLabel: 'Selecionar pasta',
    properties: ['openDirectory', 'createDirectory']
  });
  if (escolhida.canceled || !escolhida.filePaths[0]) {
    return { ok: true, cancelado: true, message: 'Cópia para a pasta cancelada. Nenhum arquivo foi copiado.' };
  }

  const destino = escolhida.filePaths[0];
  if (roots.some((raiz) => syncTool.isInside(destino, raiz))) {
    return {
      ok: false,
      cancelado: false,
      message: 'A pasta de destino não pode estar dentro da pasta local de relatórios. Escolha a pasta da rede.'
    };
  }

  try {
    if (!(await fs.promises.stat(destino)).isDirectory()) throw new Error('não é uma pasta');
  } catch (err) {
    return {
      ok: false,
      message: `Não foi possível acessar a pasta escolhida:\n${destino}\n\n${accessHint}\nDetalhe: ${err.code || err.message}`
    };
  }

  let plano;
  try {
    plano = await syncTool.planSync(files, destino, enviarProgresso);
  } catch (err) {
    return {
      ok: false,
      message: `Não foi possível verificar os arquivos existentes em:\n${destino}\n\n${accessHint}\nDetalhe: ${err.code || err.message}`
    };
  }

  if (!plano.pending.length) {
    return {
      ok: true,
      message: `Nada a copiar: todos os ${files.length} arquivo(s) locais já existem em\n${destino}`
    };
  }

  const pastas = new Set(plano.pending.map((arquivo) => path.dirname(arquivo.rel))).size;
  const confirmacao = await dialog.showMessageBox(win, {
    type: 'question',
    buttons: ['Copiar', 'Cancelar'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
    title: 'Confirmar cópia para a pasta',
    message: `${plano.pending.length} novo(s) arquivo(s) em ${pastas} pasta(s) serão copiados.`,
    detail: `Destino: ${destino}\n\nJá existem no destino (serão ignorados): ${plano.existing}\nNenhum arquivo será excluído ou substituído.\nEstrutura mantida: SETOR\\COMPUTADOR_DATA\\arquivos.`
  });
  if (confirmacao.response !== 0) {
    return { ok: true, cancelado: true, message: 'Cópia cancelada. Nenhum arquivo foi copiado.' };
  }

  const resultado = await syncTool.copyPending(plano.pending, destino, enviarProgresso);
  let message = `Cópia para a pasta concluída.\n\nCopiados: ${resultado.copied.length}\nJá existiam: ${plano.existing + resultado.skipped.length}\nFalhas: ${resultado.failed.length}\nDestino: ${destino}`;
  if (resultado.aborted) {
    message += '\n\nA cópia foi interrompida após falhas consecutivas. Os arquivos já copiados foram mantidos.';
  }
  if (resultado.failed.length) {
    message +=
      '\n\nPrimeiras falhas:\n' +
      resultado.failed.slice(0, 5).map((falha) => `${falha.rel} (${falha.code || 'erro'})`).join('\n');
  }
  if (resultado.failed.some((falha) => isAccessError(falha.code))) message += `\n\n${accessHint}`;

  return {
    ok: resultado.failed.length === 0 && !resultado.aborted,
    message,
    copiados: resultado.copied.length,
    existentes: plano.existing + resultado.skipped.length,
    falhasCopia: resultado.failed.length
  };
}

ipcMain.handle('cloud-upload', async (_evento, pastaId) => {
  if (nuvemEnviando) return { ok: false, message: 'Um envio já está em andamento.' };
  if (!nuvem.configurada(config)) {
    return { ok: false, message: 'Nuvem não configurada. Preencha "supabase.url" e "supabase.chave" em resources/config.json.' };
  }
  nuvemEnviando = true;
  const enviarProgresso = (dados) => {
    if (win && !win.isDestroyed()) win.webContents.send('cloud-progress', dados);
  };
  try {
    const { roots, files } = syncTool.collectLocalReports([
      path.join(portableRoot(), 'Relatorios'),
      path.join(app.getPath('desktop'), 'Relatorios')
    ]);
    if (!files.length) {
      return { ok: false, message: 'Nenhum relatório local foi encontrado. Execute uma auditoria primeiro.' };
    }

    // 1. Nuvem. Se falhar, a cópia para a pasta ainda é tentada.
    let textoNuvem = '';
    let nuvemOk = false;
    let enviados = 0;
    let jaExistiam = 0;
    let falhas = 0;
    try {
      const relatorios = files.filter((arquivo) => arquivo.rel.toLowerCase().endsWith('.json'));
      if (!relatorios.length) {
        textoNuvem = 'Nuvem: nenhum relatório JSON local para enviar.';
      } else {
        const resultado = await nuvem.enviar(config, relatorios, pastaId || null, enviarProgresso);
        enviados = resultado.enviados.length;
        jaExistiam = resultado.jaExistiam.length;
        falhas = resultado.falhas.length;
        nuvemOk = falhas === 0;
        textoNuvem = `Nuvem: ${enviados} enviado(s), ${jaExistiam} já existia(m), ${falhas} falha(s).`;
        if (falhas) {
          textoNuvem +=
            '\n' +
            resultado.falhas
              .slice(0, 3)
              .map((falha) => `- ${falha.arquivo}: ${falha.mensagem}`)
              .join('\n');
        }
      }
    } catch (erro) {
      textoNuvem = `Nuvem: falhou — ${erro.message}`;
    }

    // 2. Pasta de destino escolhida pelo operador.
    const copia = await copiarRelatoriosParaPasta(roots, files);

    return {
      ok: nuvemOk && copia.ok,
      message: `${textoNuvem}\n\n${copia.message}`,
      enviados,
      jaExistiam,
      falhas,
      copiados: copia.copiados || 0,
      existentesNaPasta: copia.existentes || 0,
      falhasCopia: copia.falhasCopia || 0,
      cancelado: Boolean(copia.cancelado)
    };
  } catch (erro) {
    return { ok: false, message: `Falha no envio: ${erro.message}` };
  } finally {
    nuvemEnviando = false;
  }
});
