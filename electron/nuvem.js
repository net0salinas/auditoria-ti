'use strict';
// Integração com o Supabase: login do técnico, envio das auditorias e leitura
// dos dados consolidados da nuvem.
//
// Usa a API REST do Supabase por fetch, sem bibliotecas externas, para manter o
// aplicativo portátil sem dependências em tempo de execução.
const fs = require('fs');
const crypto = require('crypto');

const STATUS_INVALIDO = /^(NAO INFORMADO|NÃO INFORMADO|NONE|NULL)$/i;
let sessao = null;

const limpar = (valor) => {
  const texto = String(valor ?? '').trim();
  return STATUS_INVALIDO.test(texto) ? '' : texto;
};

function urlBase(config) {
  return String(config?.supabase?.url || '').trim().replace(/\/+$/, '');
}

function chavePublica(config) {
  return String(config?.supabase?.chave || '').trim();
}

function configurada(config) {
  const url = urlBase(config);
  return Boolean(url && chavePublica(config) && /^https:\/\//i.test(url));
}

function exigirConfiguracao(config) {
  if (!configurada(config)) {
    throw new Error(
      'Nuvem não configurada. Preencha "supabase.url" e "supabase.chave" em resources/config.json.'
    );
  }
}

async function requisitar(url, opcoes) {
  let resposta;
  try {
    resposta = await fetch(url, opcoes);
  } catch (falha) {
    throw new Error(`Sem conexão com a nuvem. Verifique a internet e o endereço do Supabase. (${falha.message})`);
  }
  const texto = await resposta.text();
  let dados = null;
  try {
    dados = texto ? JSON.parse(texto) : null;
  } catch {
    dados = { mensagemBruta: texto };
  }
  return { ok: resposta.ok, status: resposta.status, dados };
}

function descreverErro(dados, status, contexto) {
  const detalhe =
    dados?.error_description || dados?.msg || dados?.message || dados?.error || dados?.mensagemBruta || '';
  const texto = String(detalhe);
  if (status === 400 && /invalid login credentials/i.test(texto)) {
    return 'E-mail ou senha incorretos.';
  }
  if (status === 400 && /email not confirmed/i.test(texto)) {
    return 'O e-mail ainda não foi confirmado no Supabase.';
  }
  if (status === 429) {
    return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.';
  }
  if (status === 401 || status === 403) {
    return `${contexto}: acesso negado. Faça login novamente.${texto ? ` (${texto})` : ''}`;
  }
  if (status === 404) {
    return `${contexto}: recurso não encontrado. Confira o endereço do Supabase e se o script SQL foi executado.`;
  }
  return `${contexto}: ${texto || `erro ${status}`}`;
}

function montarSessao(dados, emailInformado) {
  return {
    accessToken: dados.access_token,
    refreshToken: dados.refresh_token,
    expiraEm: Date.now() + (Number(dados.expires_in) || 3600) * 1000,
    email: dados.user?.email || emailInformado,
    usuarioId: dados.user?.id || ''
  };
}

function situacao(config) {
  return {
    ok: true,
    configurada: configurada(config),
    conectado: Boolean(sessao && sessao.accessToken),
    email: sessao?.email || '',
    usuarioId: sessao?.usuarioId || ''
  };
}

async function entrar(config, email, senha) {
  exigirConfiguracao(config);
  const login = String(email || '').trim();
  if (!login || !senha) throw new Error('Informe o e-mail e a senha.');

  const { ok, status, dados } = await requisitar(
    `${urlBase(config)}/auth/v1/token?grant_type=password`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: chavePublica(config) },
      body: JSON.stringify({ email: login, password: String(senha) })
    }
  );

  if (!ok) throw new Error(descreverErro(dados, status, 'Não foi possível entrar'));
  sessao = montarSessao(dados || {}, login);
  return situacao(config);
}

function sair(config) {
  sessao = null;
  return situacao(config);
}

async function renovarSessao(config) {
  if (!sessao?.refreshToken) throw new Error('Sessão expirada. Faça login novamente.');
  const { ok, status, dados } = await requisitar(
    `${urlBase(config)}/auth/v1/token?grant_type=refresh_token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: chavePublica(config) },
      body: JSON.stringify({ refresh_token: sessao.refreshToken })
    }
  );
  if (!ok) {
    sessao = null;
    throw new Error(descreverErro(dados, status, 'Sessão expirada'));
  }
  sessao = montarSessao(dados || {}, sessao.email);
  return sessao;
}

async function garantirSessao(config) {
  if (!sessao?.accessToken) throw new Error('Faça login para acessar a nuvem.');
  if (Date.now() < sessao.expiraEm - 60000) return sessao;
  return renovarSessao(config);
}

async function chamarFuncao(config, nome, corpo) {
  await garantirSessao(config);
  const enviar = () =>
    requisitar(`${urlBase(config)}/rest/v1/rpc/${nome}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: chavePublica(config),
        Authorization: `Bearer ${sessao.accessToken}`
      },
      body: JSON.stringify(corpo)
    });

  let resultado = await enviar();
  if (resultado.status === 401) {
    await renovarSessao(config);
    resultado = await enviar();
  }
  if (!resultado.ok) throw new Error(descreverErro(resultado.dados, resultado.status, 'Falha na nuvem'));
  return resultado.dados;
}

function montarPayload(documento, arquivoRelativo, hash) {
  const resultados = Array.isArray(documento?.Resultados) ? documento.Resultados.filter(Boolean) : [];
  const contar = (alvo) =>
    resultados.filter((item) => String(item?.Status ?? '').trim().toUpperCase() === alvo).length;

  return {
    hash,
    arquivo: arquivoRelativo,
    computador: limpar(documento?.Computador) || 'NAO IDENTIFICADO',
    setor: limpar(documento?.Setor) || null,
    usuarioExecucao: limpar(documento?.UsuarioExecucao) || null,
    execucaoElevada: Boolean(documento?.ExecucaoElevada),
    dataHoraGeracao: limpar(documento?.DataHoraGeracao) || null,
    schemaVersion: limpar(documento?.SchemaVersion) || null,
    relatorio: limpar(documento?.Relatorio) || null,
    totalItens: resultados.length,
    aprovados: contar('APROVADO'),
    emAtencao: contar('ATENCAO'),
    reprovados: contar('REPROVADO'),
    informativos: contar('INFORMATIVO'),
    itens: resultados.map((item) => ({
      categoria: limpar(item?.Categoria) || null,
      item: limpar(item?.Item) || null,
      status: String(item?.Status ?? '').trim().toUpperCase() || 'INFORMATIVO',
      detalhes: limpar(item?.Detalhes) || null,
      dataHora: limpar(item?.DataHora) || null
    }))
  };
}

async function enviar(config, arquivos, onProgress) {
  exigirConfiguracao(config);
  await garantirSessao(config);

  const resultado = { enviados: [], jaExistiam: [], falhas: [] };

  for (let indice = 0; indice < arquivos.length; indice++) {
    const arquivo = arquivos[indice];
    try {
      const conteudo = fs.readFileSync(arquivo.src);
      const hash = crypto.createHash('sha256').update(conteudo).digest('hex');
      const documento = JSON.parse(conteudo.toString('utf8').replace(/^\uFEFF/, ''));
      const payload = montarPayload(documento, arquivo.rel, hash);
      const resposta = await chamarFuncao(config, 'registrar_auditoria', { payload });
      if (resposta && resposta.criado === false) resultado.jaExistiam.push(arquivo.rel);
      else resultado.enviados.push(arquivo.rel);
    } catch (falha) {
      resultado.falhas.push({ arquivo: arquivo.rel, mensagem: falha.message });
    }
    if (onProgress) {
      onProgress({
        feitos: indice + 1,
        total: arquivos.length,
        enviados: resultado.enviados.length,
        arquivo: arquivo.rel
      });
    }
  }

  return resultado;
}

async function dashboard(config) {
  exigirConfiguracao(config);
  const dados = await chamarFuncao(config, 'dashboard_nuvem', {});
  const maquinas = (Array.isArray(dados?.maquinas) ? dados.maquinas : []).map((maquina) => ({
    computador: String(maquina?.computador || ''),
    setor: String(maquina?.setor || ''),
    data: String(maquina?.data || ''),
    usuario: String(maquina?.usuario || ''),
    elevada: Boolean(maquina?.elevada),
    arquivo: String(maquina?.arquivo || ''),
    aprovados: Number(maquina?.aprovados) || 0,
    atencao: Number(maquina?.atencao) || 0,
    reprovados: Number(maquina?.reprovados) || 0,
    informativos: Number(maquina?.informativos) || 0,
    falhas: Array.isArray(maquina?.falhas) ? maquina.falhas.map((nome) => String(nome)) : []
  }));

  return {
    ok: true,
    gerado: String(dados?.gerado || ''),
    totalRelatorios: Number(dados?.totalRelatorios) || 0,
    maquinas
  };
}

module.exports = { situacao, entrar, sair, enviar, dashboard, configurada };
