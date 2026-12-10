const { app, BrowserWindow, ipcMain, shell, dialog, protocol, net, safeStorage } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { pathToFileURL } = require('url');
const config = require('./config');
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
  win = new BrowserWindow({ width: 1180, height: 780, minWidth: 960, minHeight: 650, backgroundColor: '#f4f7fb', icon: resource('icon.ico'), title: 'Auditoria TI - Versão 1.11.0', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false } });
  win.webContents.session.webRequest.onHeadersReceived({ urls: ['app://*/*'] }, (details, callback) => {
    callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [CSP_NEXT] } });
  });
  if (devUrl) win.loadURL(devUrl);
  else if (usarNextUi()) win.loadURL('app://auditoria/index.html');
  else win.loadFile('index.html');
}
app.setAppUserModelId(config.appId);
app.whenReady().then(() => { if (usarNextUi() && !devUrl) registrarProtocoloUi(); createWindow(); setInterval(() => { if (!win || win.isDestroyed()) return; try { const raw = fs.readFileSync(progressFile, 'utf8').trim(); const [pct, ...parts] = raw.split('|'); win.webContents.send('audit-progress', { percent: Number(pct) || 0, status: parts.join('|') || 'Executando auditoria...' }); } catch {} }, 700); });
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
const nuvem = require('./nuvem');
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

ipcMain.handle('auditorias-baixar', async (_evento, ids) => {  if (!Array.isArray(ids) || !ids.length) {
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
      ['Data', 'Computador', 'Setor', 'Pasta', 'Categoria', 'Item', 'Status', 'Detalhes']
        .map(csvCampo)
        .join(';')
    ];
    let arquivos = 0;

    for (const auditoria of dados) {
      const { dia, carimbo, legivel } = partesData(auditoria.data);
      const setor = nomeSeguro(auditoria.setor || 'SEM SETOR').toUpperCase();
      const pastaDestino = path.join(destino, setor, `${nomeSeguro(auditoria.computador)}_${dia}`);
      fs.mkdirSync(pastaDestino, { recursive: true });

      const itens = Array.isArray(auditoria.itens) ? auditoria.itens : [];
      const contar = (status) =>
        itens.filter((item) => String(item.status || '').toUpperCase() === status).length;

      const documento = {
        SchemaVersion: auditoria.schema || '1.0',
        Relatorio: auditoria.relatorio || auditoria.computador,
        DataHoraGeracao: auditoria.data,
        Computador: auditoria.computador,
        Setor: auditoria.setor,
        UsuarioExecucao: auditoria.usuario,
        ExecucaoElevada: Boolean(auditoria.elevada),
        Resumo: {
          Total: itens.length,
          PorStatus: {
            APROVADO: contar('APROVADO'),
            INFORMATIVO: contar('INFORMATIVO'),
            ATENCAO: contar('ATENCAO'),
            REPROVADO: contar('REPROVADO')
          }
        },
        Resultados: itens.map((item) => ({
          DataHora: item.dataHora || auditoria.data,
          Computador: auditoria.computador,
          Setor: auditoria.setor,
          UsuarioExecucao: auditoria.usuario,
          Categoria: item.categoria,
          Item: item.item,
          Status: item.status,
          Detalhes: item.detalhes
        }))
      };

      const base = `Auditoria_${nomeSeguro(auditoria.relatorio || auditoria.computador)}_${carimbo}`;
      fs.writeFileSync(
        arquivoUnico(pastaDestino, base, '.json'),
        JSON.stringify(documento, null, 2),
        'utf8'
      );
      arquivos += 1;

      for (const item of itens) {
        linhas.push(
          [
            legivel,
            auditoria.computador,
            auditoria.setor,
            auditoria.pasta || 'Sem pasta',
            item.categoria,
            item.item,
            item.status,
            item.detalhes
          ]
            .map(csvCampo)
            .join(';')
        );
      }
    }

    const planilha = arquivoUnico(
      destino,
      `Auditorias_${partesData(new Date().toISOString()).carimbo}`,
      '.csv'
    );
    fs.writeFileSync(planilha, '\uFEFF' + linhas.join('\r\n') + '\r\n', 'utf8');

    return {
      ok: true,
      message: `Download concluído.\n\nAuditorias: ${dados.length}\nArquivos JSON: ${arquivos}\nPlanilha: ${path.basename(planilha)}\n\nDestino: ${destino}`,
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
