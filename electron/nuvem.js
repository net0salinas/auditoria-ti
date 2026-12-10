'use strict';
// Integração com o Supabase: login do técnico, perfil, envio das auditorias,
// leitura dos dados consolidados e administração de usuários.
//
// Usa a API REST do Supabase por fetch, sem bibliotecas externas, para manter o
// aplicativo portátil sem dependências em tempo de execução.
const fs = require('fs');
const crypto = require('crypto');

const STATUS_INVALIDO = /^(NAO INFORMADO|NÃO INFORMADO|NONE|NULL)$/i;
const VALIDADE_SESSAO_MS = 7 * 24 * 60 * 60 * 1000;
// Contas com nome curto (ex.: ti.valdir) usam este domínio interno apenas como
// identificador no Supabase Auth. Não é um e-mail real.
const DOMINIO_LOGIN = 'auditoria.local';
const FORMATO_LOGIN = /^[a-z0-9][a-z0-9._-]{2,29}$/;
let sessao = null;

// Aceita "ti.valdir" ou "pessoa@empresa.com.br". O primeiro vira
// "ti.valdir@auditoria.local"; o segundo é usado como está.
function normalizarIdentificador(valor) {
  const texto = String(valor || '').trim().toLowerCase();
  if (!texto) return { email: '', login: '', erro: 'Informe o e-mail ou o usuário.' };
  if (texto.includes('@')) return { email: texto, login: '', erro: '' };
  if (!FORMATO_LOGIN.test(texto)) {
    return {
      email: '',
      login: texto,
      erro:
        'Usuário inválido. Use de 3 a 30 caracteres: letras minúsculas, números, ponto, hífen ou sublinhado (ex.: ti.valdir).'
    };
  }
  return { email: `${texto}@${DOMINIO_LOGIN}`, login: texto, erro: '' };
}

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
    const erro = new Error(
      `Sem conexão com a nuvem. Verifique a internet e o endereço do Supabase. (${falha.message})`
    );
    erro.codigo = 'rede';
    throw erro;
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

function descreverErro(dados, status, contexto, dica404) {
  const detalhe =
    dados?.error_description ||
    dados?.msg ||
    dados?.message ||
    dados?.mensagem ||
    dados?.error ||
    dados?.mensagemBruta ||
    '';
  const texto = String(detalhe);

  if (status === 400 && /invalid login credentials/i.test(texto)) return 'E-mail ou senha incorretos.';
  if (status === 400 && /email not confirmed/i.test(texto)) return 'O e-mail ainda não foi confirmado no Supabase.';
  if (status === 429) return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.';
  if (status === 401 || status === 403) return `${contexto}: acesso negado.${texto ? ` (${texto})` : ''}`;
  if (status === 404) {
    if (dica404) return dica404;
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
    usuarioId: dados.user?.id || '',
    nome: '',
    papel: '',
    ativo: true,
    offline: false
  };
}

function situacao(config) {
  return {
    ok: true,
    configurada: configurada(config),
    conectado: Boolean(sessao?.usuarioId),
    email: sessao?.email || '',
    nome: sessao?.nome || '',
    login: sessao?.login || '',
    papel: sessao?.papel || '',
    ativo: sessao?.ativo !== false,
    deveTrocarSenha: Boolean(sessao?.deveTrocarSenha),
    offline: Boolean(sessao?.offline)
  };
}

function sessaoParaGuardar() {
  if (!sessao?.refreshToken || !sessao?.usuarioId) return null;
  return {
    refreshToken: sessao.refreshToken,
    email: sessao.email,
    nome: sessao.nome,
    papel: sessao.papel,
    usuarioId: sessao.usuarioId,
    salvoEm: Date.now()
  };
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
    const erro = new Error(descreverErro(dados, status, 'Sessão expirada'));
    sessao = null;
    throw erro;
  }
  const anterior = sessao;
  sessao = { ...montarSessao(dados || {}, anterior.email), nome: anterior.nome, papel: anterior.papel };
  return sessao;
}

async function garantirSessao(config) {
  if (!sessao?.refreshToken && !sessao?.accessToken) {
    throw new Error('Faça login para acessar a nuvem.');
  }
  if (sessao.accessToken && Date.now() < sessao.expiraEm - 60000) return sessao;
  return renovarSessao(config);
}

async function buscarPerfil(config, id) {
  const atual = await garantirSessao(config);
  const alvo = id || atual.usuarioId;
  const { ok, status, dados } = await requisitar(
    `${urlBase(config)}/rest/v1/perfis?select=nome,email,login,papel,ativo,deve_trocar_senha&id=eq.${encodeURIComponent(alvo)}&limit=1`,
    {
      headers: {
        apikey: chavePublica(config),
        Authorization: `Bearer ${atual.accessToken}`
      }
    }
  );
  if (!ok) throw new Error(descreverErro(dados, status, 'Não foi possível ler o perfil'));
  const perfil = Array.isArray(dados) ? dados[0] : null;
  return perfil || null;
}

async function entrar(config, identificador, senha) {
  exigirConfiguracao(config);
  const alvo = normalizarIdentificador(identificador);
  if (alvo.erro) throw new Error(alvo.erro);
  if (!senha) throw new Error('Informe a senha.');

  const { ok, status, dados } = await requisitar(
    `${urlBase(config)}/auth/v1/token?grant_type=password`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: chavePublica(config) },
      body: JSON.stringify({ email: alvo.email, password: String(senha) })
    }
  );

  if (!ok) throw new Error(descreverErro(dados, status, 'Não foi possível entrar'));
  sessao = montarSessao(dados || {}, alvo.email);

  const perfil = await buscarPerfil(config);
  if (!perfil) {
    sessao = null;
    throw new Error(
      'Login aceito, mas o perfil não foi encontrado. Execute o script supabase/schema.sql no projeto.'
    );
  }
  if (!perfil.ativo) {
    sessao = null;
    throw new Error('Seu perfil está inativo. Fale com o administrador.');
  }

  sessao.nome = perfil.nome || alvo.email;
  sessao.login = perfil.login || '';
  sessao.papel = perfil.papel || 'tecnico';
  sessao.ativo = true;
  sessao.deveTrocarSenha = Boolean(perfil.deve_trocar_senha);
  return situacao(config);
}

async function restaurar(config, salvo) {
  if (!configurada(config)) return { ok: true, configurada: false, conectado: false };
  if (!salvo?.refreshToken || !salvo?.usuarioId) return { ...situacao(config), conectado: false };

  const idade = Date.now() - Number(salvo.salvoEm || 0);
  if (!Number.isFinite(idade) || idade > VALIDADE_SESSAO_MS) {
    return { ...situacao(config), conectado: false, message: 'A sessão lembrada expirou. Entre novamente.' };
  }

  sessao = {
    accessToken: '',
    refreshToken: salvo.refreshToken,
    expiraEm: 0,
    email: salvo.email || '',
    usuarioId: salvo.usuarioId,
    nome: salvo.nome || '',
    papel: salvo.papel || 'tecnico',
    ativo: true,
    deveTrocarSenha: false,
    offline: false
  };

  try {
    await renovarSessao(config);
    const perfil = await buscarPerfil(config);
    if (!perfil) {
      sessao = null;
      return { ok: true, conectado: false, message: 'Perfil não encontrado. Entre novamente.' };
    }
    if (!perfil.ativo) {
      sessao = null;
      return { ok: true, conectado: false, message: 'Seu perfil está inativo.' };
    }
    sessao.nome = perfil.nome || sessao.email;
    sessao.login = perfil.login || sessao.login || '';
    sessao.papel = perfil.papel || 'tecnico';
    sessao.deveTrocarSenha = Boolean(perfil.deve_trocar_senha);
    return situacao(config);
  } catch (falha) {
    if (falha.codigo === 'rede') {
      // Sem internet: mantém a sessão lembrada para o técnico poder auditar.
      sessao.offline = true;
      sessao.deveTrocarSenha = false;
      return {
        ...situacao(config),
        message: 'Sem conexão com a nuvem. Usando a sessão lembrada neste computador.'
      };
    }
    sessao = null;
    return { ok: true, conectado: false, message: 'A sessão expirou. Entre novamente.' };
  }
}

function sair(config) {
  sessao = null;
  return situacao(config);
}

// Troca a senha do próprio usuário. Com senhaAtual preenchida, confere antes de
// alterar (usado na tela Minha conta). No primeiro acesso ela é dispensada,
// porque a senha acabou de ser informada no login.
async function alterarSenha(config, dados) {
  exigirConfiguracao(config);
  const atual = await garantirSessao(config);
  const nova = String(dados?.novaSenha || '');
  const senhaAtual = String(dados?.senhaAtual || '');

  if (nova.length < 8) throw new Error('A nova senha deve ter ao menos 8 caracteres.');
  if (senhaAtual && senhaAtual === nova) {
    throw new Error('A nova senha precisa ser diferente da senha atual.');
  }

  if (senhaAtual) {
    const conferencia = await requisitar(`${urlBase(config)}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: chavePublica(config) },
      body: JSON.stringify({ email: atual.email, password: senhaAtual })
    });
    if (!conferencia.ok) {
      throw new Error(
        conferencia.status === 400
          ? 'Senha atual incorreta.'
          : descreverErro(conferencia.dados, conferencia.status, 'Não foi possível confirmar a senha atual')
      );
    }
  }

  const troca = await requisitar(`${urlBase(config)}/auth/v1/user`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      apikey: chavePublica(config),
      Authorization: `Bearer ${atual.accessToken}`
    },
    body: JSON.stringify({ password: nova })
  });
  if (!troca.ok) {
    throw new Error(descreverErro(troca.dados, troca.status, 'Não foi possível alterar a senha'));
  }

  // Renova a sessão com a nova senha: confirma a troca e atualiza os tokens.
  const login = await requisitar(`${urlBase(config)}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: chavePublica(config) },
    body: JSON.stringify({ email: atual.email, password: nova })
  });
  if (!login.ok) {
    sessao = null;
    throw new Error(
      'Senha alterada, mas não foi possível renovar a sessão. Entre novamente com a nova senha.'
    );
  }

  sessao = {
    ...montarSessao(login.dados || {}, atual.email),
    nome: atual.nome,
    papel: atual.papel,
    deveTrocarSenha: false
  };

  try {
    await chamarFuncao(config, 'marcar_senha_alterada', {});
  } catch {
    // Se o script SQL não tiver a função, a senha já foi trocada; o próximo
    // login volta a pedir a troca e o usuário pode repetir.
  }

  return situacao(config);
}

async function redefinirSenha(config, dados) {
  return chamarAdministracao(config, {
    acao: 'redefinir-senha',
    id: String(dados?.id || ''),
    senha: String(dados?.senha || '')
  });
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

async function chamarAdministracao(config, corpo) {
  exigirConfiguracao(config);
  await garantirSessao(config);
  const enviar = () =>
    requisitar(`${urlBase(config)}/functions/v1/admin-usuarios`, {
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
  if (!resultado.ok) {
    const dica404 =
      resultado.status === 404
        ? 'A função "admin-usuarios" não está publicada no seu projeto Supabase. No painel, abra Edge Functions → Deploy a new function → Via editor, use exatamente o nome admin-usuarios, cole o arquivo supabase/functions/admin-usuarios/index.ts e clique em Deploy.'
        : undefined;
    throw new Error(descreverErro(resultado.dados, resultado.status, 'Falha na administração', dica404));
  }
  return resultado.dados;
}

function montarPayload(documento, arquivoRelativo, hash, pastaId) {
  const resultados = Array.isArray(documento?.Resultados) ? documento.Resultados.filter(Boolean) : [];
  const contar = (alvo) =>
    resultados.filter((item) => String(item?.Status ?? '').trim().toUpperCase() === alvo).length;

  return {
    hash,
    arquivo: arquivoRelativo,
    pastaId: pastaId || null,
    computador: limpar(documento?.Computador) || 'NAO IDENTIFICADO',
    setor: limpar(documento?.Setor) || null,
    auditadoPor: limpar(documento?.AuditadoPor) || null,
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

async function enviar(config, arquivos, pastaId, onProgress) {
  exigirConfiguracao(config);
  await garantirSessao(config);

  const resultado = { enviados: [], jaExistiam: [], falhas: [] };

  for (let indice = 0; indice < arquivos.length; indice++) {
    const arquivo = arquivos[indice];
    try {
      const conteudo = fs.readFileSync(arquivo.src);
      const hash = crypto.createHash('sha256').update(conteudo).digest('hex');
      const documento = JSON.parse(conteudo.toString('utf8').replace(/^\uFEFF/, ''));
      const payload = montarPayload(documento, arquivo.rel, hash, pastaId);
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

async function dashboard(config, pastaId) {
  exigirConfiguracao(config);
  const dados = await chamarFuncao(config, 'dashboard_nuvem', { p_pasta: pastaId || null });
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

async function listarUsuarios(config) {
  const dados = await chamarAdministracao(config, { acao: 'listar' });
  return (Array.isArray(dados?.usuarios) ? dados.usuarios : []).map((usuario) => ({
    id: String(usuario?.id || ''),
    nome: String(usuario?.nome || ''),
    email: String(usuario?.email || ''),
    login: String(usuario?.login || ''),
    papel: String(usuario?.papel || 'tecnico'),
    ativo: Boolean(usuario?.ativo),
    deveTrocarSenha: Boolean(usuario?.deve_trocar_senha),
    criadoEm: String(usuario?.criado_em || '')
  }));
}

async function criarUsuario(config, dados) {
  return chamarAdministracao(config, {
    acao: 'criar',
    nome: String(dados?.nome || '').trim(),
    login: String(dados?.login || '').trim().toLowerCase(),
    senha: String(dados?.senha || ''),
    papel: String(dados?.papel || 'tecnico')
  });
}

async function atualizarUsuario(config, dados) {
  return chamarAdministracao(config, {
    acao: 'atualizar',
    id: String(dados?.id || ''),
    ...(dados?.nome !== undefined ? { nome: String(dados.nome) } : {}),
    ...(dados?.papel !== undefined ? { papel: String(dados.papel) } : {}),
    ...(dados?.ativo !== undefined ? { ativo: Boolean(dados.ativo) } : {})
  });
}

async function listarPastas(config) {
  exigirConfiguracao(config);
  const atual = await garantirSessao(config);
  const { ok, status, dados } = await requisitar(
    `${urlBase(config)}/rest/v1/pastas_com_total?select=id,nome,total_auditorias,criado_em`,
    {
      headers: {
        apikey: chavePublica(config),
        Authorization: `Bearer ${atual.accessToken}`
      }
    }
  );
  if (!ok) throw new Error(descreverErro(dados, status, 'Não foi possível listar as pastas'));

  return (Array.isArray(dados) ? dados : [])
    .map((pasta) => ({
      id: String(pasta?.id || ''),
      nome: String(pasta?.nome || ''),
      total: Number(pasta?.total_auditorias) || 0
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

async function criarPasta(config, nome) {
  const id = await chamarFuncao(config, 'criar_pasta', { p_nome: String(nome || '').trim() });
  return String(id || '');
}

async function renomearPasta(config, id, nome) {
  await chamarFuncao(config, 'renomear_pasta', {
    p_id: String(id || ''),
    p_nome: String(nome || '').trim()
  });
}

async function excluirPasta(config, id) {
  await chamarFuncao(config, 'excluir_pasta', { p_id: String(id || '') });
}

async function listarAuditorias(config, filtros) {
  const resposta = await chamarFuncao(config, 'listar_auditorias', {
    p_de: filtros?.de || null,
    p_ate: filtros?.ate || null,
    p_setor: filtros?.setor || null,
    p_pasta: filtros?.pastaId || null,
    p_computador: filtros?.computador || null,
    p_limite: Number(filtros?.limite) || 50,
    p_offset: Number(filtros?.offset) || 0,
    p_ordem: filtros?.ordem || null,
    p_situacao: filtros?.situacao || null
  });

  const itens = (Array.isArray(resposta?.itens) ? resposta.itens : []).map((item) => ({
    id: String(item?.id || ''),
    data: String(item?.data || ''),
    computador: String(item?.computador || ''),
    setor: String(item?.setor || ''),
    auditadoPor: String(item?.auditadoPor || ''),
    pastaId: String(item?.pastaId || ''),
    pastaNome: String(item?.pastaNome || ''),
    aprovados: Number(item?.aprovados) || 0,
    atencao: Number(item?.atencao) || 0,
    reprovados: Number(item?.reprovados) || 0,
    totalItens: Number(item?.totalItens) || 0,
    arquivo: String(item?.arquivo || '')
  }));

  return { total: Number(resposta?.total) || 0, itens };
}

async function moverAuditorias(config, ids, pastaId) {
  return chamarFuncao(config, 'mover_auditorias', {
    p_ids: Array.isArray(ids) ? ids : [],
    p_pasta: pastaId || null
  });
}

async function baixarAuditorias(config, ids) {
  return chamarFuncao(config, 'baixar_auditorias', {
    p_ids: Array.isArray(ids) ? ids : []
  });
}

async function excluirAuditorias(config, ids) {
  return chamarFuncao(config, 'excluir_auditorias', {
    p_ids: Array.isArray(ids) ? ids : []
  });
}

function lista(valor) {
  return Array.isArray(valor) ? valor : [];
}

// Visão da diretoria: indicadores por máquina, erros por setor e evolução.
async function painelDiretoria(config, filtros) {
  exigirConfiguracao(config);
  const dados = await chamarFuncao(config, 'painel_diretoria', {
    p_de: filtros?.de || null,
    p_ate: filtros?.ate || null,
    p_pasta: filtros?.pastaId || null
  });

  const indicadores = dados?.indicadores || {};
  return {
    ok: true,
    gerado: String(dados?.gerado || ''),
    indicadores: {
      auditadas: Number(indicadores.auditadas) || 0,
      aprovadas: Number(indicadores.aprovadas) || 0,
      reprovadas: Number(indicadores.reprovadas) || 0,
      comAtencao: Number(indicadores.comAtencao) || 0,
      taxaAprovacao: Number(indicadores.taxaAprovacao) || 0
    },
    porSetor: lista(dados?.porSetor).map((item) => ({
      setor: String(item?.setor || 'Não informado'),
      maquinas: Number(item?.maquinas) || 0,
      aprovadas: Number(item?.aprovadas) || 0,
      reprovadas: Number(item?.reprovadas) || 0,
      taxa: Number(item?.taxa) || 0
    })),
    porMes: lista(dados?.porMes).map((item) => ({
      mes: String(item?.mes || ''),
      maquinas: Number(item?.maquinas) || 0,
      aprovadas: Number(item?.aprovadas) || 0,
      taxa: Number(item?.taxa) || 0
    })),
    topErros: lista(dados?.topErros).map((item) => ({
      erro: String(item?.erro || 'Verificação não identificada'),
      maquinas: Number(item?.maquinas) || 0,
      percentual: Number(item?.percentual) || 0,
      setores: lista(item?.setores).map((setor) => String(setor))
    })),
    errosPorSetor: lista(dados?.errosPorSetor).map((item) => ({
      setor: String(item?.setor || 'Não informado'),
      erro: String(item?.erro || 'Verificação não identificada'),
      maquinas: Number(item?.maquinas) || 0,
      percentual: Number(item?.percentual) || 0
    }))
  };
}

async function registrarVerificacao(config, computador) {
  const dados = await chamarFuncao(config, 'registrar_verificacao', {
    p_computador: String(computador || '')
  });
  return {
    id: Number(dados?.id) || 0,
    executadoEm: String(dados?.executadoEm || ''),
    totalAuditorias: Number(dados?.totalAuditorias) || 0
  };
}

async function listarVerificacoes(config, limite = 10) {
  const dados = await chamarFuncao(config, 'listar_verificacoes', {
    p_limite: Number(limite) || 10
  });
  return lista(dados).map((item) => ({
    computador: String(item?.computador || ''),
    executadoEm: String(item?.executadoEm || ''),
    totalAuditorias: Number(item?.totalAuditorias) || 0
  }));
}

// Login com a conta de serviço sem trocar a sessão do aplicativo. Usado pela
// verificação diária e pela instalação, para não desconectar o técnico.
async function registrarVerificacaoComCredenciais(config, login, senha, computador) {
  exigirConfiguracao(config);
  const alvo = normalizarIdentificador(login);
  if (alvo.erro) throw new Error(alvo.erro);
  if (!senha) throw new Error('Informe a senha da conta de serviço.');

  const acesso = await requisitar(`${urlBase(config)}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: chavePublica(config) },
    body: JSON.stringify({ email: alvo.email, password: String(senha) })
  });
  if (!acesso.ok) {
    throw new Error(descreverErro(acesso.dados, acesso.status, 'Não foi possível entrar com a conta de serviço'));
  }

  const registro = await requisitar(`${urlBase(config)}/rest/v1/rpc/registrar_verificacao`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: chavePublica(config),
      Authorization: `Bearer ${acesso.dados.access_token}`
    },
    body: JSON.stringify({ p_computador: String(computador || '') })
  });
  if (!registro.ok) {
    throw new Error(descreverErro(registro.dados, registro.status, 'Falha ao registrar a verificação'));
  }
  return {
    id: Number(registro.dados?.id) || 0,
    executadoEm: String(registro.dados?.executadoEm || ''),
    totalAuditorias: Number(registro.dados?.totalAuditorias) || 0
  };
}

module.exports = {
  situacao,
  entrar,
  restaurar,
  sair,
  sessaoParaGuardar,
  alterarSenha,
  redefinirSenha,
  enviar,
  dashboard,
  listarPastas,
  criarPasta,
  renomearPasta,
  excluirPasta,
  listarAuditorias,
  moverAuditorias,
  baixarAuditorias,
  excluirAuditorias,
  painelDiretoria,
  registrarVerificacao,
  registrarVerificacaoComCredenciais,
  listarVerificacoes,
  listarUsuarios,
  criarUsuario,
  atualizarUsuario,
  configurada
};
