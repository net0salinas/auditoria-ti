'use strict';
// Verificação diária do banco pelo Agendador de Tarefas do Windows.
//
// A tarefa é instalada somente quando o usuário escolhe esse computador, e roda
// o próprio aplicativo com o argumento --verificar-nuvem. Ela entra no Supabase
// com uma conta de serviço, registra a data/hora e a quantidade de auditorias e
// encerra. A senha fica criptografada pelo Windows (DPAPI) na pasta do usuário.
const { app, safeStorage } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const nuvem = require('./nuvem');

const NOME_TAREFA = 'Auditoria TI - Verificacao diaria';
const HORARIO = '09:00';

const arquivoCredenciais = () => path.join(app.getPath('userData'), 'verificacao.bin');
const arquivoUltima = () => path.join(app.getPath('userData'), 'verificacao-ultima.json');

function gravarCredenciais(login, senha) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('O Windows não oferece armazenamento seguro neste computador.');
  }
  const texto = JSON.stringify({ login: String(login || '').trim(), senha: String(senha || '') });
  const dados = safeStorage.encryptString(texto);
  fs.mkdirSync(path.dirname(arquivoCredenciais()), { recursive: true });
  fs.writeFileSync(arquivoCredenciais(), dados);
}

function lerCredenciais() {
  try {
    const bruto = fs.readFileSync(arquivoCredenciais());
    if (!safeStorage.isEncryptionAvailable()) return null;
    const texto = safeStorage.decryptString(bruto);
    const dados = JSON.parse(texto);
    if (!dados?.login || !dados?.senha) return null;
    return { login: String(dados.login), senha: String(dados.senha) };
  } catch {
    return null;
  }
}

function apagarCredenciais() {
  try {
    fs.unlinkSync(arquivoCredenciais());
  } catch {}
}

function lerUltima() {
  try {
    const texto = fs.readFileSync(arquivoUltima(), 'utf8');
    const dados = JSON.parse(texto);
    return dados && typeof dados === 'object' ? dados : null;
  } catch {
    return null;
  }
}

function gravarUltima(dados) {
  try {
    fs.mkdirSync(path.dirname(arquivoUltima()), { recursive: true });
    fs.writeFileSync(arquivoUltima(), JSON.stringify(dados, null, 2), 'utf8');
  } catch {}
}

function executarPowershell(script) {
  return new Promise((resolve) => {
    let saida = '';
    let erro = '';
    let child;
    try {
      child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
        { windowsHide: true }
      );
    } catch (falha) {
      resolve({ ok: false, saida: '', erro: falha.message });
      return;
    }
    child.stdout.on('data', (dados) => {
      saida += dados.toString();
    });
    child.stderr.on('data', (dados) => {
      erro += dados.toString();
    });
    child.on('error', (falha) => resolve({ ok: false, saida, erro: falha.message }));
    child.on('exit', (codigo) => resolve({ ok: codigo === 0, codigo, saida, erro }));
  });
}

function escaparPs(texto) {
  return String(texto || '').replace(/'/g, "''");
}

function comandoTarefa() {
  const argumentos = app.isPackaged ? ['--verificar-nuvem'] : [app.getAppPath(), '--verificar-nuvem'];
  return {
    exe: process.execPath,
    argumentos: argumentos.map((parte) => `"${parte}"`).join(' ')
  };
}

// O PowerShell entrega as datas como "/Date(1796997600000)/". Converte para
// ISO, que a interface mostra no formato local.
function dataTarefa(valor) {
  const texto = String(valor ?? '').trim();
  if (!texto) return '';
  const achado = texto.match(/\/Date\((-?\d+)(?:[+-]\d{4})?\)\//);
  if (!achado) return texto;
  const data = new Date(Number(achado[1]));
  return Number.isNaN(data.getTime()) ? '' : data.toISOString();
}

async function consultarTarefa() {
  const comando = comandoTarefa();  const script = [
    "$ErrorActionPreference='SilentlyContinue'",
    "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8",
    `$t = Get-ScheduledTask -TaskName '${escaparPs(NOME_TAREFA)}'`,
    'if (-not $t) { @{ instalada = $false } | ConvertTo-Json -Compress; exit 0 }',
    `$i = Get-ScheduledTaskInfo -TaskName '${escaparPs(NOME_TAREFA)}'`,
    '@{ instalada = $true; estado = [string]$t.State; proxima = $i.NextRunTime; ultima = $i.LastRunTime; codigo = $i.LastTaskResult } | ConvertTo-Json -Compress'
  ].join('; ');

  const resultado = await executarPowershell(script);
  const texto = String(resultado.saida || '').trim();
  const linha = texto.split(/\r?\n/).filter(Boolean).pop() || '';
  let dados = null;
  try {
    dados = JSON.parse(linha);
  } catch {
    dados = null;
  }
  return {
    instalada: Boolean(dados?.instalada),
    estado: String(dados?.estado || ''),
    proxima: dataTarefa(dados?.proxima),
    ultima: dataTarefa(dados?.ultima),
    codigo: dados?.codigo ?? null,
    comando,
    saida: dados ? '' : texto.slice(0, 300),
    erro: resultado.ok ? '' : String(resultado.erro || '').slice(0, 300)
  };
}

async function status() {
  const tarefa = await consultarTarefa();
  return {
    ok: true,
    tarefa,
    credenciais: Boolean(lerCredenciais()),
    ultima: lerUltima(),
    computador: os.hostname().toUpperCase()
  };
}

async function instalar(dados) {
  await consultarTarefa();
  const login = String(dados?.login || '').trim();
  const senha = String(dados?.senha || '');
  if (!login || !senha) throw new Error('Informe o usuário e a senha da conta de serviço.');

  // Confere a conta e já registra a primeira verificação, sem trocar a sessão
  // de quem está usando o aplicativo.
  const primeiro = await nuvem.registrarVerificacaoComCredenciais(
    dados?.config,
    login,
    senha,
    os.hostname().toUpperCase()
  );
  gravarCredenciais(login, senha);

  const comando = comandoTarefa();
  const script = [
    "$ErrorActionPreference='Stop'",
    "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8",
    `$acao = New-ScheduledTaskAction -Execute '${escaparPs(comando.exe)}' -Argument '${escaparPs(comando.argumentos)}'`,
    `$gatilho = New-ScheduledTaskTrigger -Daily -At '${HORARIO}'`,
    '$config = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1)',
    `Register-ScheduledTask -TaskName '${escaparPs(NOME_TAREFA)}' -Action $acao -Trigger $gatilho -Settings $config -Description 'Consulta diaria do banco de auditorias para manter o projeto ativo.' -Force | Out-Null`,
    "'ok'"
  ].join('; ');

  const resultado = await executarPowershell(script);
  if (!resultado.ok || !resultado.saida.includes('ok')) {
    apagarCredenciais();
    throw new Error(
      `Não foi possível instalar a tarefa no Agendador do Windows. ${String(
        resultado.erro || resultado.saida || ''
      ).trim().slice(0, 300)}`
    );
  }
  return { tarefa: await consultarTarefa(), primeiro };
}

async function remover() {
  const script = [
    "$ErrorActionPreference='SilentlyContinue'",
    `Unregister-ScheduledTask -TaskName '${escaparPs(NOME_TAREFA)}' -Confirm:$false`,
    "'ok'"
  ].join('; ');
  const resultado = await executarPowershell(script);
  apagarCredenciais();
  if (!resultado.ok) {
    throw new Error(`Não foi possível remover a tarefa. ${String(resultado.erro || '').trim().slice(0, 300)}`);
  }
  return consultarTarefa();
}

// Executa a verificação: login com a conta de serviço e registro no banco.
// Usada tanto pelo botão "Executar agora" quanto pela tarefa agendada.
async function executar(config) {
  const computador = os.hostname().toUpperCase();
  const credenciais = lerCredenciais();
  const base = { executadoEm: new Date().toISOString(), computador };

  if (!credenciais) {
    const dados = { ...base, ok: false, message: 'Conta de serviço não configurada. Instale a verificação novamente.' };
    gravarUltima(dados);
    return dados;
  }

  try {
    const registro = await nuvem.registrarVerificacaoComCredenciais(
      config,
      credenciais.login,
      credenciais.senha,
      computador
    );
    const dados = {
      ...base,
      ok: true,
      executadoEm: registro.executadoEm || base.executadoEm,
      total: registro.totalAuditorias,
      message: `Verificação concluída. ${registro.totalAuditorias} auditoria(s) no banco.`
    };
    gravarUltima(dados);
    return dados;
  } catch (falha) {
    const dados = { ...base, ok: false, message: falha.message };
    gravarUltima(dados);
    return dados;
  }
}

module.exports = {
  NOME_TAREFA,
  status,
  instalar,
  remover,
  executar,
  consultarTarefa,
  comandoTarefa,
  lerCredenciais,
  lerUltima,
  gravarUltima
};
