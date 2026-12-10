# Rebaixa para o grupo "Usuarios" as contas LOCAIS que estao no grupo "Administradores".
#
# Regras de seguranca:
#  - So atua em contas de usuario LOCAIS da maquina (origem "Local").
#  - NUNCA altera: a conta interna Administrador (RID-500), contas/grupos do Active Directory,
#    contas Microsoft/Entra ID, grupos locais, a conta que executou o app (elevacao) e o usuario
#    que abriu o aplicativo. Nao se comunica com o Active Directory.
#  - Mostra uma janela com os detalhes de cada conta e so altera apos o operador confirmar.
#  - Recusa a operacao se a maquina ficasse sem nenhum administrador utilizavel.
#
# Parametros: -ResultFile (resultado para o app), -LaunchUser (usuario que abriu o app),
#             -OutputRoot (pasta do app; grava um log em Relatorios\_AcoesLocais).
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
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

if ($OutputRoot -match '^[A-Za-z]:$') { $OutputRoot += '\' }   # raiz de unidade (o app remove a barra final)
$Title = 'FP - TI HARDWARE | Administradores locais'

function Write-Result([string]$Status, [string]$Message) {
    if (-not $ResultFile) { return }
    try { Set-Content -LiteralPath $ResultFile -Value ($Status + '|' + $Message) -Encoding UTF8 -Force } catch { }
}

function Show-Msg([string]$Text, [string]$Icon = 'Information') {
    $owner = $null
    try {
        # Janela-dona invisivel e TopMost: garante que a mensagem apareca na frente de tudo
        $owner = New-Object System.Windows.Forms.Form
        $owner.TopMost = $true
        $owner.ShowInTaskbar = $false
        $owner.StartPosition = 'CenterScreen'
        $owner.Size = New-Object System.Drawing.Size(1, 1)
        $owner.Opacity = 0
        $owner.Show()
        [void][System.Windows.Forms.MessageBox]::Show($owner, $Text, $Title, 'OK', $Icon)
    } catch { }
    finally { if ($owner) { $owner.Dispose() } }
}

function Resolve-AccountSid([string]$Account) {
    try { return ((New-Object System.Security.Principal.NTAccount($Account)).Translate([System.Security.Principal.SecurityIdentifier])).Value }
    catch { return $null }
}

function Format-Value($Value, [string]$Empty = '-') {
    if ($null -eq $Value -or [string]$Value -eq '') { return $Empty }
    if ($Value -is [datetime]) { return $Value.ToString('dd/MM/yyyy HH:mm') }
    if ($Value -is [bool]) { if ($Value) { return 'Sim' } else { return 'Nao' } }
    return [string]$Value
}

function Write-ActionLog($Lines) {
    if (-not $OutputRoot) { return }
    try {
        $dir = Join-Path $OutputRoot 'Relatorios\_AcoesLocais'
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        $file = Join-Path $dir ('RebaixarAdmins_{0}_{1}.txt' -f $env:COMPUTERNAME, (Get-Date -Format 'yyyyMMdd-HHmmss'))
        Set-Content -LiteralPath $file -Value $Lines -Encoding UTF8
    } catch { }
}

try {
    $principal = New-Object System.Security.Principal.WindowsPrincipal([System.Security.Principal.WindowsIdentity]::GetCurrent())
    if (-not $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'O script nao esta executando com permissao administrativa.'
    }

    $adminGroup = Get-LocalGroupCompat -SID 'S-1-5-32-544' | Select-Object -First 1
    $usersGroup = Get-LocalGroupCompat -SID 'S-1-5-32-545' | Select-Object -First 1
    try { $members = @(Get-LocalGroupMemberCompat -Group $adminGroup) }
    catch { throw "Nao foi possivel listar os membros do grupo Administradores (pode haver conta orfa ou excluida): $($_.Exception.Message)" }

    # Contas protegidas (nunca alteradas)
    $protected = @{}
    $protected[[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value] = 'Conta que executou o aplicativo (elevacao)'
    if ($LaunchUser) {
        foreach ($candidate in @("$env:COMPUTERNAME\$LaunchUser", $LaunchUser)) {
            $s = Resolve-AccountSid $candidate
            if ($s) { if (-not $protected.ContainsKey($s)) { $protected[$s] = 'Usuario que abriu o aplicativo' }; break }
        }
    }

    # Grupos locais de cada conta (para exibir ao operador)
    $groupMap = @{}
    foreach ($g in @(Get-LocalGroupCompat)) {
        try {
            foreach ($gm in @(Get-LocalGroupMemberCompat -Group $g)) {
                if ($gm.SID) {
                    $k = $gm.SID.Value
                    if (-not $groupMap.ContainsKey($k)) { $groupMap[$k] = New-Object System.Collections.Generic.List[string] }
                    [void]$groupMap[$k].Add($g.Name)
                }
            }
        } catch { }
    }

    # Classificacao de cada membro do grupo Administradores
    $items = New-Object System.Collections.Generic.List[object]
    foreach ($m in $members) {
        $sid = if ($m.SID) { $m.SID.Value } else { '' }
        $source = [string]$m.PrincipalSource
        $localUser = $null
        if ($sid) { try { $localUser = Get-LocalUserCompat -SID $sid } catch { $localUser = $null } }

        $candidate = $false
        if ($sid -match '-500$')                          { $situation = 'Mantido - Administrador interno (RID-500)' }
        elseif ($sid -and $protected.ContainsKey($sid))   { $situation = 'PROTEGIDO - ' + $protected[$sid] }
        elseif ($source -eq 'Local' -and $localUser)      { $situation = 'REBAIXAR para Usuario padrao'; $candidate = $true }
        elseif ($source -eq 'Local')                      { $situation = 'Mantido - grupo local' }
        elseif ($source -eq 'ActiveDirectory')            { $situation = 'Mantido - Active Directory' }
        else                                              { $situation = "Mantido - origem '$source' (nao alterado)" }

        $profile = $null
        if ($localUser) { try { $profile = Get-WmiObject -Class Win32_UserProfile -Filter "SID='$sid'" } catch { } }
        $groups = if ($sid -and $groupMap.ContainsKey($sid)) { ($groupMap[$sid] | Sort-Object) -join ', ' } else { '-' }

        $items.Add((New-CompatObject @{
            Member = $m; Sid = $sid; Candidate = $candidate; Situation = $situation; Source = $source
            LocalUser = $localUser; Profile = $profile; Groups = $groups
        })) | Out-Null
    }

    $candidates = @($items | Where-Object { $_.Candidate })
    if ($candidates.Count -eq 0) {
        Show-Msg "Nenhum usuário local com permissão de administrador foi encontrado além das contas que são mantidas (Administrador interno, Active Directory e quem executou o aplicativo).`n`nNada será alterado."
        Write-Result 'OK' 'Nenhum usuario local administrador adicional foi encontrado. Nada foi alterado.'
        exit 0
    }

    # Trava anti-bloqueio: apos rebaixar, precisa restar ao menos um administrador utilizavel
    $remainingUsable = @($items | Where-Object {
        -not $_.Candidate -and (($_.LocalUser -and $_.LocalUser.Enabled) -or ($_.Source -and $_.Source -ne 'Local'))
    })
    if ($remainingUsable.Count -eq 0) {
        $msg = 'Operacao bloqueada: depois do rebaixamento a maquina ficaria sem nenhum administrador utilizavel (conta Administrador interna ativa, conta do Active Directory ou conta de quem executou). Ative a conta Administrador local e tente novamente.'
        Show-Msg $msg 'Warning'
        Write-Result 'ERRO' $msg
        exit 1
    }

    # ---------------------------------------------------------------------------------
    # Janela de confirmacao com todos os detalhes
    # ---------------------------------------------------------------------------------
    $form = New-Object System.Windows.Forms.Form
    $form.Text = $Title
    $form.StartPosition = 'CenterScreen'
    $form.Size = New-Object System.Drawing.Size(1280, 640)
    $form.MinimumSize = New-Object System.Drawing.Size(900, 480)
    $form.TopMost = $true

    $grid = New-Object System.Windows.Forms.DataGridView
    $grid.Dock = 'Fill'
    $grid.AllowUserToAddRows = $false
    $grid.AllowUserToDeleteRows = $false
    $grid.AllowUserToResizeRows = $false
    $grid.RowHeadersVisible = $false
    $grid.SelectionMode = 'FullRowSelect'
    $grid.BackgroundColor = [System.Drawing.Color]::White
    $grid.AutoSizeColumnsMode = 'AllCells'
    $grid.ColumnHeadersHeightSizeMode = 'AutoSize'
    $grid.Font = New-Object System.Drawing.Font('Segoe UI', 9)

    $checkColumn = New-Object System.Windows.Forms.DataGridViewCheckBoxColumn
    $checkColumn.HeaderText = 'Rebaixar'
    [void]$grid.Columns.Add($checkColumn)
    $headers = @('Situação', 'Conta', 'Nome completo', 'Descrição', 'Ativa', 'SID', 'Último logon', 'Senha definida em',
                 'Senha expira em', 'Pode trocar a senha', 'Senha obrigatória', 'Conta expira em', 'Origem',
                 'Pasta do perfil', 'Último uso do perfil', 'Sessão aberta', 'Grupos locais')
    $n = 0
    foreach ($h in $headers) { $n++; [void]$grid.Columns.Add("c$n", $h) }
    foreach ($col in $grid.Columns) { if ($col.Index -gt 0) { $col.ReadOnly = $true } }

    foreach ($it in $items) {
        $u = $it.LocalUser
        $p = $it.Profile
        $values = @(
            $it.Candidate,
            $it.Situation,
            [string]$it.Member.Name,
            (Format-Value $(if ($u) { $u.FullName })),
            (Format-Value $(if ($u) { $u.Description })),
            $(if ($u) { Format-Value $u.Enabled } else { '-' }),
            $it.Sid,
            $(if ($u) { Format-Value $u.LastLogon 'Nunca' } else { '-' }),
            $(if ($u) { Format-Value $u.PasswordLastSet 'Nunca' } else { '-' }),
            $(if ($u) { Format-Value $u.PasswordExpires 'Nunca expira' } else { '-' }),
            $(if ($u) { Format-Value $u.UserMayChangePassword } else { '-' }),
            $(if ($u) { Format-Value $u.PasswordRequired } else { '-' }),
            $(if ($u) { Format-Value $u.AccountExpires 'Nunca' } else { '-' }),
            $it.Source,
            $(if ($p) { Format-Value $p.LocalPath } else { 'Sem perfil criado' }),
            $(if ($p) { Format-Value $p.LastUseTime } else { '-' }),
            $(if ($p) { Format-Value $p.Loaded } else { '-' }),
            $it.Groups
        )
        $rowIndex = $grid.Rows.Add([object[]]$values)
        $row = $grid.Rows[$rowIndex]
        $row.Tag = $it.Sid
        if ($it.Candidate) {
            $row.DefaultCellStyle.BackColor = [System.Drawing.Color]::FromArgb(255, 243, 205)
        } else {
            $row.Cells[0].ReadOnly = $true
            $row.DefaultCellStyle.ForeColor = [System.Drawing.Color]::Gray
        }
    }
    $grid.add_CurrentCellDirtyStateChanged({
        if ($grid.IsCurrentCellDirty) { $grid.CommitEdit([System.Windows.Forms.DataGridViewDataErrorContexts]::Commit) }
    })

    $header = New-Object System.Windows.Forms.Label
    $header.Dock = 'Top'
    $header.Height = 92
    $header.Padding = New-Object System.Windows.Forms.Padding(12, 10, 12, 4)
    $header.Font = New-Object System.Drawing.Font('Segoe UI', 10)
    $header.Text = ("ATENÇÃO: foram encontrados {0} usuário(s) LOCAL(IS) com permissão de administrador neste computador ({1}).`r`n" +
        "As linhas em amarelo serão removidas do grupo Administradores e movidas para o grupo Usuários (padrão). Desmarque a caixa de quem deve permanecer como está.`r`n" +
        "Não serão alterados: Administrador interno (RID-500), contas do Active Directory, quem executou o aplicativo e grupos. A mudança vale a partir do próximo logon da conta.") -f $candidates.Count, $env:COMPUTERNAME

    $buttons = New-Object System.Windows.Forms.FlowLayoutPanel
    $buttons.Dock = 'Bottom'
    $buttons.Height = 58
    $buttons.FlowDirection = 'RightToLeft'
    $buttons.Padding = New-Object System.Windows.Forms.Padding(12, 10, 12, 10)

    $btnCancel = New-Object System.Windows.Forms.Button
    $btnCancel.Text = 'Cancelar operação'
    $btnCancel.Size = New-Object System.Drawing.Size(170, 36)
    $btnCancel.DialogResult = [System.Windows.Forms.DialogResult]::Cancel
    $btnOk = New-Object System.Windows.Forms.Button
    $btnOk.Text = 'Continuar e alterar para Usuário padrão'
    $btnOk.Size = New-Object System.Drawing.Size(290, 36)
    $btnOk.DialogResult = [System.Windows.Forms.DialogResult]::OK
    [void]$buttons.Controls.Add($btnCancel)
    [void]$buttons.Controls.Add($btnOk)

    $form.Controls.Add($grid)
    $form.Controls.Add($buttons)
    $form.Controls.Add($header)
    $form.CancelButton = $btnCancel
    $form.AcceptButton = $btnCancel     # Enter nao confirma por acidente
    $form.ActiveControl = $btnCancel

    $answer = $form.ShowDialog()
    $grid.EndEdit() | Out-Null
    $selectedSids = @()
    if ($answer -eq [System.Windows.Forms.DialogResult]::OK) {
        foreach ($row in $grid.Rows) { if ($row.Cells[0].Value -eq $true -and $row.Tag) { $selectedSids += [string]$row.Tag } }
    }
    $form.Dispose()

    if ($answer -ne [System.Windows.Forms.DialogResult]::OK) {
        Write-Result 'CANCELADO' 'Operacao cancelada pelo operador. Nenhuma alteracao foi feita.'
        exit 0
    }
    if ($selectedSids.Count -eq 0) {
        Write-Result 'CANCELADO' 'Nenhuma conta foi marcada. Nenhuma alteracao foi feita.'
        exit 0
    }

    # ---------------------------------------------------------------------------------
    # Aplicacao: primeiro adiciona ao grupo Usuarios, depois remove de Administradores
    # ---------------------------------------------------------------------------------
    $log = New-Object System.Collections.Generic.List[string]
    [void]$log.Add("Computador: $env:COMPUTERNAME")
    [void]$log.Add("Data/Hora: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')")
    [void]$log.Add("Executado por: $([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) (usuario que abriu o app: $LaunchUser)")
    [void]$log.Add('')
    $okCount = 0; $failCount = 0
    $usersMembers = @(); try { $usersMembers = @(Get-LocalGroupMemberCompat -Group $usersGroup | ForEach-Object { if ($_.SID) { $_.SID.Value } }) } catch { }

    foreach ($sid in $selectedSids) {
        $it = $items | Where-Object { $_.Sid -eq $sid } | Select-Object -First 1
        $name = [string]$it.Member.Name
        try {
            if ($usersMembers -notcontains $sid) { Add-LocalGroupMemberCompat -Group $usersGroup -Member $it.Member }
            Remove-LocalGroupMemberCompat -Group $adminGroup -Member $it.Member
            $stillAdmin = @(Get-LocalGroupMemberCompat -Group $adminGroup | Where-Object { $_.SID -and $_.SID.Value -eq $sid })
            if ($stillAdmin.Count -gt 0) { throw 'A conta continua no grupo Administradores apos a remocao.' }
            $okCount++
            [void]$log.Add("[OK]    $name ($sid) - removida de Administradores e incluida em Usuarios.")
        } catch {
            $failCount++
            [void]$log.Add("[FALHA] $name ($sid) - $($_.Exception.Message)")
        }
    }
    Write-ActionLog $log

    $summary = "Concluído.`r`n`r`nContas alteradas para Usuário padrão: $okCount`r`nFalhas: $failCount`r`n`r`n" + (($log | Select-Object -Skip 4) -join "`r`n") +
        "`r`n`r`nA mudança vale a partir do próximo logon de cada conta."
    Show-Msg $summary $(if ($failCount -gt 0) { 'Warning' } else { 'Information' })
    if ($failCount -gt 0) {
        Write-Result 'ERRO' "$okCount conta(s) alterada(s) e $failCount falha(s). Veja o log em Relatorios\_AcoesLocais."
        exit 1
    }
    Write-Result 'OK' "$okCount conta(s) local(is) alterada(s) para Usuario padrao. A mudanca vale a partir do proximo logon de cada conta."
    exit 0
}
catch {
    $msg = $_.Exception.Message
    Show-Msg "Falha na operação:`r`n$msg" 'Error'
    Write-Result 'ERRO' $msg
    exit 1
}
