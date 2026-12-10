# Repara a relacao de confianca (canal seguro) entre este computador e o dominio da empresa.
#
# Estrategia (da menos para a mais invasiva; nada e excluido e o computador NAO sai do dominio):
#  0. Diagnostico: dominio atual, DNS, alcance do controlador de dominio (porta 389) e estado do canal seguro.
#     Se o canal seguro ja estiver integro, nao altera nada.
#  1. Tentativa com a identidade atual (a conta usada para executar o app como administrador).
#  2. Se falhar, solicita UMA conta com permissao no dominio em uma janela de credenciais do Windows
#     (a senha de uma conta ja logada nao pode ser lida pelo Windows). A senha fica apenas na memoria,
#     nunca e gravada em disco nem em log.
#  O reparo redefine a senha da conta do computador no AD (Test-ComputerSecureChannel -Repair e, se preciso,
#  Reset-ComputerMachinePassword). Isso restabelece a relacao de confianca sem perder perfis, GPOs nem inventario.
#  Se o computador NAO estiver em nenhum dominio, ingressa no dominio da empresa (Add-Computer).
#
# Parametros: -ResultFile (resultado para o app), -LaunchUser (usuario que abriu o app), -OutputRoot (pasta do app).
param(
    [string]$ResultFile = '',
    [string]$LaunchUser = '',
    [string]$OutputRoot = ''
)

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $ScriptDir) { $ScriptDir = (Get-Location).Path }
. (Join-Path $ScriptDir 'WIN7-COMPAT.ps1')

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if ($OutputRoot -match '^[A-Za-z]:$') { $OutputRoot += '\' }   # raiz de unidade (o app remove a barra final)
# Dominio padrao (exemplo). O valor real fica em config.ps1, ao lado deste script.
$DomainName = 'exemplo.local'
$PastaConfig = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $PastaConfig) { $PastaConfig = (Get-Location).Path }
$ArquivoConfig = Join-Path $PastaConfig 'config.ps1'
if (Test-Path -LiteralPath $ArquivoConfig) { . $ArquivoConfig }
if ($Dominio) { $DomainName = $Dominio }
$Title = 'FP - TI HARDWARE | Relacao de confianca com o dominio'
$Log = New-Object System.Collections.Generic.List[string]

function Write-Result([string]$Status, [string]$Message) {
    if (-not $ResultFile) { return }
    try { Set-Content -LiteralPath $ResultFile -Value ($Status + '|' + $Message) -Encoding UTF8 -Force } catch { }
}

function Write-Step([string]$Text, [string]$Color = 'Gray') {
    $Log.Add(('[{0}] {1}' -f (Get-Date -Format 'HH:mm:ss'), $Text))
    Write-Host $Text -ForegroundColor $Color
}

function Save-Log([string]$Status, [string]$Message) {
    if (-not $OutputRoot) { return }
    try {
        $dir = Join-Path $OutputRoot 'Relatorios\_AcoesLocais'
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        $file = Join-Path $dir ('RelacaoConfianca_{0}_{1}.txt' -f $env:COMPUTERNAME, (Get-Date -Format 'yyyyMMdd-HHmmss'))
        $head = @(
            'REPARO DA RELACAO DE CONFIANCA COM O DOMINIO',
            "Computador: $env:COMPUTERNAME",
            "Dominio: $DomainName",
            "Executado por: $([Security.Principal.WindowsIdentity]::GetCurrent().Name)",
            "Resultado: $Status",
            "Mensagem: $Message",
            ''
        )
        Set-Content -LiteralPath $file -Value ($head + $Log) -Encoding UTF8
    } catch { }
}

function Complete-Run([string]$Status, [string]$Message) {
    $color = 'Yellow'
    if ($Status -eq 'OK') { $color = 'Green' } elseif ($Status -eq 'ERRO') { $color = 'Red' }
    Write-Host ''
    Write-Host $Message -ForegroundColor $color
    Save-Log $Status $Message
    Write-Result $Status $Message
    Write-Host ''
    [void](Read-Host 'Pressione Enter para fechar esta janela')
    exit 0
}

# Resolve o dominio no DNS e testa a porta LDAP (389) dos controladores encontrados.
function Test-DomainReachable {
    $addresses = @()
    try {
        $addresses = @([System.Net.Dns]::GetHostAddresses($DomainName) | Where-Object { $_.AddressFamily -eq 'InterNetwork' })
    } catch {
        return (New-CompatObject @{ Ok = $false; Detail = "O nome $DomainName nao foi resolvido pelo DNS. Conecte o computador a rede da empresa (cabo ou VPN) e confira se o DNS aponta para o controlador de dominio." })
    }
    foreach ($ip in $addresses) {
        $client = New-Object System.Net.Sockets.TcpClient
        try {
            $async = $client.BeginConnect($ip, 389, $null, $null)
            if ($async.AsyncWaitHandle.WaitOne(3000, $false) -and $client.Connected) {
                $client.EndConnect($async)
                return (New-CompatObject @{ Ok = $true; Detail = "Controlador de dominio alcancado em $ip." })
            }
        } catch { } finally { $client.Close() }
    }
    return (New-CompatObject @{ Ok = $false; Detail = "Nenhum controlador de $DomainName respondeu na porta 389. Verifique cabo/Wi-Fi/VPN, firewall e DNS." })
}

# Descobre o nome de um controlador de dominio (opcional; se falhar, o Windows escolhe sozinho).
function Get-DomainController {
    try {
        $out = & nltest.exe "/dsgetdc:$DomainName" 2>&1
        $m = $out | Select-String -Pattern '^\s*DC:\s*\\\\(\S+)'
        if ($m) { return $m.Matches[0].Groups[1].Value }
    } catch { }
    return $null
}

# Janela nativa de credenciais do Windows. A senha nao e gravada em nenhum lugar.
function Get-DomainCredential([string]$Prefill) {
    $message = "Informe uma conta com permissao no dominio $DomainName. A senha sera usada apenas nesta operacao e nao e armazenada."
    $cred = $Host.UI.PromptForCredential($Title, $message, $Prefill, '')
    if (-not $cred) { return $null }
    if ($cred.UserName -notmatch '[\\@]') {
        $cred = New-Object System.Management.Automation.PSCredential(($cred.UserName + '@' + $DomainName), $cred.Password)
    }
    return $cred
}

# Repara o canal seguro. Sem credencial usa a identidade atual do processo.
# Usa primeiro os cmdlets modernos (quando existirem) e, no Windows 7, cai para
# o nltest.exe nativo por meio da camada WIN7-COMPAT.
function Invoke-Repair($Credential, [string]$Server) {
    $common = @{}
    if ($Server) { $common['Server'] = $Server }
    if ($Credential) { $common['Credential'] = $Credential }
    $errors = New-Object System.Collections.Generic.List[string]
    if (Test-CommandExists 'Test-ComputerSecureChannel') {
        try {
            Write-Step '  Reparando o canal seguro (Test-ComputerSecureChannel -Repair)...'
            $fixed = Test-ComputerSecureChannel -Repair @common -ErrorAction Stop
            if ($fixed -and (Test-ComputerSecureChannel -ErrorAction SilentlyContinue)) { return (New-CompatObject @{ Ok = $true; Error = '' }) }
        } catch {
            $errors.Add($_.Exception.Message)
            Write-Step ('  Falhou: ' + $_.Exception.Message) 'Yellow'
        }
    }
    if (Test-CommandExists 'Reset-ComputerMachinePassword') {
        try {
            Write-Step '  Redefinindo a senha da conta do computador (Reset-ComputerMachinePassword)...'
            Reset-ComputerMachinePassword @common -ErrorAction Stop
            if (Test-ComputerSecureChannel -ErrorAction SilentlyContinue) { return (New-CompatObject @{ Ok = $true; Error = '' }) }
        } catch {
            $errors.Add($_.Exception.Message)
            Write-Step ('  Falhou: ' + $_.Exception.Message) 'Yellow'
        }
    }
    try {
        Write-Step '  Reparando o canal seguro com o nltest nativo...'
        $fallback = Repair-ComputerSecureChannelCompat -Credential $Credential -Server $Server
        if ($fallback.Ok) { return $fallback }
        if ($fallback.Error) { $errors.Add($fallback.Error) }
    } catch {
        $errors.Add($_.Exception.Message)
        Write-Step ('  Falhou: ' + $_.Exception.Message) 'Yellow'
    }
    return (New-CompatObject @{ Ok = $false; Error = ($errors -join ' | ') })
}

$SuccessText = "Relacao de confianca com $DomainName restabelecida e verificada. O computador permaneceu no dominio. Recomenda-se fazer logoff e entrar novamente com a conta de dominio."
$FailureHelp = "Causas comuns: conta do computador excluida ou desabilitada no Active Directory (nesse caso e preciso redefinir/recriar o objeto no AD e reingressar), usuario sem permissao no dominio, horario do computador muito diferente do servidor, DNS fora do dominio ou rede/VPN indisponivel."

try {
    $principal = New-Object System.Security.Principal.WindowsPrincipal([System.Security.Principal.WindowsIdentity]::GetCurrent())
    if (-not $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'O script nao esta executando com permissao administrativa.'
    }
    $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name

    Write-Host ''
    Write-Host '=== REPARO DA RELACAO DE CONFIANCA COM O DOMINIO ===' -ForegroundColor Cyan
    Write-Step "Computador: $env:COMPUTERNAME | Executando como: $identity"

    $cs = Get-WmiObject -Class Win32_ComputerSystem
    $joined = [bool]$cs.PartOfDomain
    if ($joined) { Write-Step "Dominio atual: $($cs.Domain)" } else { Write-Step "Este computador NAO esta associado a um dominio (grupo de trabalho: $($cs.Domain))." 'Yellow' }
    if ($joined -and ($cs.Domain -ine $DomainName)) {
        Complete-Run 'ERRO' "Este computador esta associado a outro dominio ($($cs.Domain)), e nao a $DomainName. Nada foi alterado."
    }

    Write-Step "Verificando comunicacao com $DomainName..."
    $reach = Test-DomainReachable
    if (-not $reach.Ok) { Complete-Run 'ERRO' ($reach.Detail + ' Nada foi alterado.') }
    Write-Step ('  ' + $reach.Detail) 'Green'
    $dc = Get-DomainController
    if ($dc) { Write-Step "  Controlador de dominio selecionado: $dc" }

    # Sugestao de usuario na janela de credenciais.
    $prefill = ''
    if ($identity -like '*\*' -and $identity -notlike "$env:COMPUTERNAME\*") { $prefill = $identity }
    elseif ($LaunchUser) { $prefill = "$LaunchUser@$DomainName" }

    if (-not $joined) {
        # Computador fora de dominio: ingressa no dominio da empresa.
        $cred = Get-DomainCredential $prefill
        if (-not $cred) { Complete-Run 'CANCELADO' 'Operacao cancelada. Nenhuma alteracao foi feita.' }
        Write-Step "Ingressando o computador em $DomainName com a conta $($cred.UserName)..."
        try { Add-Computer -DomainName $DomainName -Credential $cred -Force -ErrorAction Stop }
        catch { Complete-Run 'ERRO' ("Nao foi possivel ingressar no dominio: $($_.Exception.Message)`r`n`r`n$FailureHelp") }
        Write-Step 'Ingresso concluido. E necessario reiniciar o computador.' 'Green'
        $answer = Read-Host 'Reiniciar agora? (S/N)'
        $msg = "O computador ingressou em $DomainName. Reinicie para concluir."
        if ($answer -match '^[sSyY]') { $msg = "O computador ingressou em $DomainName e sera reiniciado em instantes."; Save-Log 'OK' $msg; Write-Result 'OK' $msg; & shutdown.exe /r /t 15 /c 'FP - TI HARDWARE: reinicio apos ingresso no dominio.'; exit 0 }
        Complete-Run 'OK' $msg
    }

    Write-Step 'Testando o canal seguro atual...'
    $healthy = $false
    try { $healthy = [bool](Test-ComputerSecureChannelCompat -Server $dc) } catch { Write-Step ('  ' + $_.Exception.Message) 'Yellow' }
    if ($healthy) { Complete-Run 'OK' "A relacao de confianca com $DomainName ja esta integra. Nenhuma alteracao foi necessaria." }
    Write-Step '  Canal seguro com FALHA. Iniciando o reparo.' 'Yellow'

    Write-Step "Tentativa 1: identidade atual ($identity)"
    $res = Invoke-Repair $null $dc
    if ($res.Ok) { Write-Step '  Reparado.' 'Green'; Complete-Run 'OK' $SuccessText }

    $authPattern = '(?i)senha|password|credential|credenciais|logon|nome de usu|user name|0x8007052e|0x80070569|acesso negado|access is denied|unauthorized|not authorized'
    $attempt = 0
    while ($true) {
        $attempt++
        Write-Step "Tentativa 2 (credencial informada), numero $attempt de 2..."
        $cred = Get-DomainCredential $prefill
        if (-not $cred) { Complete-Run 'CANCELADO' 'Operacao cancelada. Nenhuma alteracao foi feita.' }
        Write-Step "  Conta informada: $($cred.UserName)"
        $res = Invoke-Repair $cred $dc
        if ($res.Ok) { Write-Step '  Reparado.' 'Green'; Complete-Run 'OK' $SuccessText }
        if ($attempt -ge 2 -or $res.Error -notmatch $authPattern) { break }
        Write-Host 'ATENCAO: senhas incorretas repetidas podem bloquear a conta no dominio.' -ForegroundColor Yellow
        $again = Read-Host 'Tentar novamente com outra senha? (S/N)'
        if ($again -notmatch '^[sSyY]') { break }
    }
    Complete-Run 'ERRO' ("Nao foi possivel restabelecer a relacao de confianca. Detalhe: $($res.Error)`r`n`r`n$FailureHelp")
}
catch {
    Complete-Run 'ERRO' ("Falha inesperada: $($_.Exception.Message)")
}
