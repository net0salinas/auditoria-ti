// Testa a integração com o Supabase sem acessar a rede: o fetch é substituído
// por uma simulação das respostas do Supabase.
// Uso: node scripts/testar-nuvem.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const nuvem = require('../electron/nuvem');

const config = { supabase: { url: 'https://teste.supabase.co', chave: 'sb_publishable_teste' } };
const chamadas = [];
let envios = 0;
let falharRede = false;

function responder(dados, status = 200) {
  return new Response(JSON.stringify(dados), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

global.fetch = async (url, opcoes = {}) => {
  if (falharRede) throw new Error('rede indisponível');
  const corpo = opcoes.body ? JSON.parse(opcoes.body) : null;
  chamadas.push({ url, corpo, headers: opcoes.headers || {} });

  if (url.includes('/auth/v1/token?grant_type=password')) {
    if (corpo?.password === 'errada') {
      return responder({ error: 'invalid_grant', error_description: 'Invalid login credentials' }, 400);
    }
    return responder({
      access_token: 'token-de-teste',
      refresh_token: 'refresh-de-teste',
      expires_in: 3600,
      user: { id: 'usuario-1', email: corpo.email }
    });
  }

  if (url.includes('/auth/v1/token?grant_type=refresh_token')) {
    return responder({
      access_token: 'token-renovado',
      refresh_token: 'refresh-renovado',
      expires_in: 3600,
      user: { id: 'usuario-1', email: 'ti.valdir@auditoria.local' }
    });
  }

  if (url.endsWith('/auth/v1/user')) {
    return responder({ id: 'usuario-1', email: 'ti.valdir@auditoria.local' });
  }

  if (url.endsWith('/rest/v1/rpc/marcar_senha_alterada')) {
    return new Response(null, { status: 204 });
  }

  if (url.includes('/rest/v1/perfis')) {
    return responder([
      {
        nome: 'Técnico de Teste',
        email: 'ti.valdir@auditoria.local',
        login: 'ti.valdir',
        papel: 'total',
        ativo: true,
        deve_trocar_senha: true
      }
    ]);
  }

  if (url.endsWith('/rest/v1/rpc/registrar_auditoria')) {
    envios += 1;
    return responder({ id: `auditoria-${envios}`, criado: envios === 1 });
  }

  if (url.includes('/rest/v1/pastas_com_total')) {
    return responder([
      { id: 'pasta-2', nome: 'Filial Campinas', total_auditorias: 3 },
      { id: 'pasta-1', nome: 'Dezembro 2026', total_auditorias: 12 }
    ]);
  }

  if (url.endsWith('/rest/v1/rpc/criar_pasta')) return responder('pasta-3');
  if (url.endsWith('/rest/v1/rpc/renomear_pasta')) return new Response(null, { status: 204 });
  if (url.endsWith('/rest/v1/rpc/excluir_pasta')) return new Response(null, { status: 204 });

  if (url.endsWith('/rest/v1/rpc/listar_auditorias')) {
    return responder({
      total: 2,
      itens: [
        {
          id: 'aud-1',
          data: '2021-03-10T09:00:00-03:00',
          computador: 'FP-TI-01',
          setor: 'TI',
          pastaId: 'pasta-1',
          pastaNome: 'Dezembro 2026',
          aprovados: 10,
          atencao: 1,
          reprovados: 1,
          totalItens: 12,
          arquivo: 'TI/x.json'
        },
        {
          id: 'aud-2',
          data: '2021-04-02T10:00:00-03:00',
          computador: 'FP-RH-01',
          setor: 'RH',
          pastaId: null,
          pastaNome: null,
          aprovados: 8,
          atencao: 0,
          reprovados: 0,
          totalItens: 8,
          arquivo: 'RH/y.json'
        }
      ]
    });
  }

  if (url.endsWith('/rest/v1/rpc/mover_auditorias')) return responder(2);

  if (url.endsWith('/rest/v1/rpc/excluir_auditorias')) return responder(2);

  if (url.endsWith('/rest/v1/rpc/painel_diretoria')) {
    return responder({
      gerado: '2026-12-10T12:00:00Z',
      indicadores: {
        auditadas: 3,
        aprovadas: 2,
        reprovadas: 1,
        comAtencao: 1,
        taxaAprovacao: 66.7
      },
      porSetor: [
        { setor: 'TI', maquinas: 2, aprovadas: 1, reprovadas: 1, taxa: 50 },
        { setor: 'RH', maquinas: 1, aprovadas: 1, reprovadas: 0, taxa: 100 }
      ],
      porMes: [
        { mes: '2026-11', maquinas: 1, aprovadas: 1, taxa: 100 },
        { mes: '2026-12', maquinas: 2, aprovadas: 1, taxa: 50 }
      ],
      topErros: [
        { erro: 'Antivírus', maquinas: 1, percentual: 33.3, setores: ['TI'] }
      ],
      errosPorSetor: [
        { setor: 'TI', erro: 'Antivírus', maquinas: 1, percentual: 50 }
      ]
    });
  }

  if (url.endsWith('/rest/v1/rpc/registrar_verificacao')) {
    return responder({
      id: 10,
      executadoEm: '2026-12-10T12:00:00Z',
      totalAuditorias: 42
    });
  }

  if (url.endsWith('/rest/v1/rpc/listar_verificacoes')) {
    return responder([
      { computador: 'FP-TI-01', executadoEm: '2026-12-10T12:00:00Z', totalAuditorias: 42 },
      { computador: 'FP-TI-02', executadoEm: '2026-12-09T12:00:00Z', totalAuditorias: 41 }
    ]);
  }

  if (url.endsWith('/rest/v1/rpc/baixar_auditorias')) {
    return responder([
      {
        id: 'aud-1',
        computador: 'FP-TI-01',
        setor: 'TI',
        pasta: 'Dezembro 2026',
        usuario: 'EXEMPLO\\tecnico',
        elevada: true,
        data: '2021-03-10T09:00:00-03:00',
        schema: '1.0',
        relatorio: 'FP-TI-01',
        itens: [
          { categoria: 'Rede', item: 'Firewall', status: 'APROVADO', detalhes: 'ok', dataHora: null }
        ]
      }
    ]);
  }

  if (url.endsWith('/rest/v1/rpc/dashboard_nuvem')) {
    return responder({
      gerado: '2026-12-10T10:00:00Z',
      totalRelatorios: 3,
      maquinas: [
        {
          computador: 'FP-TI-01',
          setor: 'TI',
          data: '2026-12-08T09:12:00-03:00',
          usuario: 'EXEMPLO\\tecnico',
          elevada: true,
          arquivo: 'TI/auditoria.json',
          aprovados: 90,
          atencao: 2,
          reprovados: 2,
          informativos: 0,
          falhas: ['Firewall Domain', 'Antivírus']
        }
      ]
    });
  }

  if (url.endsWith('/functions/v1/admin-usuarios')) {
    if (corpo?.acao === 'listar') {
      return responder({
        ok: true,
        usuarios: [
          {
            id: 'usuario-1',
            nome: 'Técnico de Teste',
            email: 'ti.valdir@auditoria.local',
            login: 'ti.valdir',
            papel: 'total',
            ativo: true,
            deve_trocar_senha: true,
            criado_em: '2026-01-01T00:00:00Z'
          }
        ]
      });
    }
    if (corpo?.acao === 'criar') return responder({ ok: true, id: 'usuario-2' });
    if (corpo?.acao === 'atualizar') return responder({ ok: true });
    if (corpo?.acao === 'redefinir-senha') return responder({ ok: true });
  }

  return responder({ message: `rota não esperada: ${url}` }, 404);
};

function relatorioExemplo() {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'auditoria-nuvem-'));
  const arquivo = path.join(pasta, 'auditoria.json');
  const agora = '2026-12-08T09:12:00-03:00';
  fs.writeFileSync(
    arquivo,
    JSON.stringify({
      SchemaVersion: '1.0',
      Relatorio: 'FP-TI-01',
      DataHoraGeracao: agora,
      Computador: 'FP-TI-01',
      Setor: 'TI',
      UsuarioExecucao: 'EXEMPLO\\tecnico',
      ExecucaoElevada: true,
      Resultados: [
        { Categoria: 'Rede', Item: 'Firewall Domain', Status: 'APROVADO', Detalhes: 'ok', DataHora: agora },
        { Categoria: 'Segurança', Item: 'Antivírus', Status: 'REPROVADO', Detalhes: 'ausente', DataHora: agora },
        { Categoria: 'Windows Update', Item: 'Pendências', Status: 'ATENCAO', Detalhes: '2', DataHora: agora },
        { Categoria: 'Hardware', Item: 'Inventário', Status: 'INFORMATIVO', Detalhes: 'ok', DataHora: agora }
      ]
    }),
    'utf8'
  );
  return arquivo;
}

async function principal() {
  // 1. Login incorreto.
  await assert.rejects(() => nuvem.entrar(config, 'ti.valdir', 'errada'), /E-mail ou senha incorretos/);

  // 1b. Usuário curto vira e-mail interno.
  await nuvem.entrar(config, 'TI.Valdir', 'certa');
  const requisicaoLogin = chamadas.filter((c) => c.url.includes('grant_type=password')).at(-1);
  assert.strictEqual(requisicaoLogin.corpo.email, 'ti.valdir@auditoria.local');

  // 1c. E-mail completo é usado como está.
  await nuvem.entrar(config, 'pessoa@empresa.com.br', 'certa');
  const requisicaoEmail = chamadas.filter((c) => c.url.includes('grant_type=password')).at(-1);
  assert.strictEqual(requisicaoEmail.corpo.email, 'pessoa@empresa.com.br');

  // 1d. Usuário fora do formato é recusado antes de chamar a nuvem.
  await assert.rejects(() => nuvem.entrar(config, 'a b', 'certa'), /Usuário inválido/);

  // 2. Login correto, com perfil.
  const conta = await nuvem.entrar(config, 'ti.valdir', 'certa');
  assert.strictEqual(conta.conectado, true);
  assert.strictEqual(conta.papel, 'total');
  assert.strictEqual(conta.nome, 'Técnico de Teste');
  assert.strictEqual(conta.email, 'ti.valdir@auditoria.local');
  assert.strictEqual(conta.deveTrocarSenha, true);

  // 2b. Troca de senha do primeiro acesso (sem informar a senha atual).
  const aposTroca = await nuvem.alterarSenha(config, { novaSenha: 'senhaNova123' });
  assert.strictEqual(aposTroca.deveTrocarSenha, false);
  const trocaEnviada = chamadas.filter((c) => c.url.endsWith('/auth/v1/user')).at(-1);
  assert.strictEqual(trocaEnviada.corpo.password, 'senhaNova123');
  assert.strictEqual(trocaEnviada.headers.Authorization, 'Bearer token-de-teste');
  assert.ok(chamadas.some((c) => c.url.endsWith('/rpc/marcar_senha_alterada')));

  // 2c. Na tela Minha conta, a senha atual é conferida.
  await assert.rejects(
    () => nuvem.alterarSenha(config, { senhaAtual: 'errada', novaSenha: 'outraSenha123' }),
    /Senha atual incorreta/
  );
  await assert.rejects(
    () => nuvem.alterarSenha(config, { novaSenha: 'curta' }),
    /ao menos 8 caracteres/
  );

  // 3. Envio.
  const arquivo = relatorioExemplo();
  const envio = await nuvem.enviar(config, [{ rel: 'TI/auditoria.json', src: arquivo }], 'pasta-1');
  assert.deepStrictEqual(envio.enviados, ['TI/auditoria.json']);
  assert.strictEqual(envio.falhas.length, 0);

  const requisicaoEnvio = chamadas.filter((c) => c.url.endsWith('/rpc/registrar_auditoria')).at(-1);
  const payload = requisicaoEnvio.corpo.payload;
  assert.strictEqual(payload.pastaId, 'pasta-1');
  assert.strictEqual(payload.totalItens, 4);
  assert.strictEqual(payload.aprovados, 1);
  assert.strictEqual(payload.emAtencao, 1);
  assert.strictEqual(payload.reprovados, 1);
  assert.strictEqual(payload.informativos, 1);
  assert.strictEqual(payload.hash.length, 64);

  // 4. Reenvio.
  const repetido = await nuvem.enviar(config, [{ rel: 'TI/auditoria.json', src: arquivo }], 'pasta-1');
  assert.deepStrictEqual(repetido.jaExistiam, ['TI/auditoria.json']);

  // 4b. Pastas.
  const pastas = await nuvem.listarPastas(config);
  assert.deepStrictEqual(
    pastas.map((pasta) => pasta.nome),
    ['Dezembro 2026', 'Filial Campinas']
  );
  assert.strictEqual(pastas[0].total, 12);

  const novaPasta = await nuvem.criarPasta(config, 'Janeiro 2027');
  assert.strictEqual(novaPasta, 'pasta-3');
  const pedidoCriacao = chamadas.filter((c) => c.url.endsWith('/rpc/criar_pasta')).at(-1);
  assert.deepStrictEqual(pedidoCriacao.corpo, { p_nome: 'Janeiro 2027' });

  await nuvem.renomearPasta(config, 'pasta-1', 'Dezembro 2026 - revisado');
  const pedidoRenome = chamadas.filter((c) => c.url.endsWith('/rpc/renomear_pasta')).at(-1);
  assert.deepStrictEqual(pedidoRenome.corpo, {
    p_id: 'pasta-1',
    p_nome: 'Dezembro 2026 - revisado'
  });

  await nuvem.excluirPasta(config, 'pasta-2');
  const pedidoExclusao = chamadas.filter((c) => c.url.endsWith('/rpc/excluir_pasta')).at(-1);
  assert.deepStrictEqual(pedidoExclusao.corpo, { p_id: 'pasta-2' });

  // 4c. Histórico: período, movimentação e download.
  const lista = await nuvem.listarAuditorias(config, {
    de: '2021-01-01',
    ate: '2021-06-30',
    limite: 50
  });
  assert.strictEqual(lista.total, 2);
  assert.strictEqual(lista.itens[0].computador, 'FP-TI-01');
  assert.strictEqual(lista.itens[1].pastaNome, '');
  const pedidoLista = chamadas.filter((c) => c.url.endsWith('/rpc/listar_auditorias')).at(-1);
  assert.deepStrictEqual(pedidoLista.corpo, {
    p_de: '2021-01-01',
    p_ate: '2021-06-30',
    p_setor: null,
    p_pasta: null,
    p_computador: null,
    p_limite: 50,
    p_offset: 0,
    p_ordem: null,
    p_situacao: null
  });

  const listada = await nuvem.listarAuditorias(config, {
    ordem: 'computador_desc',
    situacao: 'com_reprovados',
    limite: 50,
    offset: 0
  });
  assert.strictEqual(listada.total, 2);
  const pedidoOrdenado = chamadas.filter((c) => c.url.endsWith('/rpc/listar_auditorias')).at(-1);
  assert.strictEqual(pedidoOrdenado.corpo.p_ordem, 'computador_desc');
  assert.strictEqual(pedidoOrdenado.corpo.p_situacao, 'com_reprovados');

  const movidas = await nuvem.moverAuditorias(config, ['aud-1', 'aud-2'], 'pasta-1');
  assert.strictEqual(movidas, 2);
  const pedidoMover = chamadas.filter((c) => c.url.endsWith('/rpc/mover_auditorias')).at(-1);
  assert.deepStrictEqual(pedidoMover.corpo, { p_ids: ['aud-1', 'aud-2'], p_pasta: 'pasta-1' });

  const baixadas = await nuvem.baixarAuditorias(config, ['aud-1']);
  assert.strictEqual(baixadas.length, 1);
  assert.strictEqual(baixadas[0].pasta, 'Dezembro 2026');
  const pedidoBaixar = chamadas.filter((c) => c.url.endsWith('/rpc/baixar_auditorias')).at(-1);
  assert.deepStrictEqual(pedidoBaixar.corpo, { p_ids: ['aud-1'] });

  const excluidas = await nuvem.excluirAuditorias(config, ['aud-1', 'aud-2']);
  assert.strictEqual(excluidas, 2);
  const pedidoExcluir = chamadas.filter((c) => c.url.endsWith('/rpc/excluir_auditorias')).at(-1);
  assert.deepStrictEqual(pedidoExcluir.corpo, { p_ids: ['aud-1', 'aud-2'] });

  // 4d. Visão da diretoria: contagem por máquina.
  const painel = await nuvem.painelDiretoria(config, {
    de: '2026-11-01',
    ate: '2026-12-31',
    pastaId: 'pasta-1'
  });
  assert.strictEqual(painel.indicadores.auditadas, 3);
  assert.strictEqual(painel.indicadores.aprovadas, 2);
  assert.strictEqual(painel.indicadores.taxaAprovacao, 66.7);
  assert.strictEqual(painel.porSetor[0].setor, 'TI');
  assert.strictEqual(painel.topErros[0].erro, 'Antivírus');
  assert.deepStrictEqual(painel.topErros[0].setores, ['TI']);
  const pedidoPainel = chamadas.filter((c) => c.url.endsWith('/rpc/painel_diretoria')).at(-1);
  assert.deepStrictEqual(pedidoPainel.corpo, {
    p_de: '2026-11-01',
    p_ate: '2026-12-31',
    p_pasta: 'pasta-1'
  });

  // 4e. Verificação diária: registro na sessão atual e com conta de serviço.
  const verificacao = await nuvem.registrarVerificacao(config, 'FP-TI-01');
  assert.strictEqual(verificacao.totalAuditorias, 42);
  const pedidoVerificacao = chamadas.filter((c) => c.url.endsWith('/rpc/registrar_verificacao')).at(-1);
  assert.deepStrictEqual(pedidoVerificacao.corpo, { p_computador: 'FP-TI-01' });

  const verificacoes = await nuvem.listarVerificacoes(config, 5);
  assert.strictEqual(verificacoes.length, 2);
  assert.strictEqual(verificacoes[0].computador, 'FP-TI-01');
  const pedidoListaVerificacoes = chamadas
    .filter((c) => c.url.endsWith('/rpc/listar_verificacoes'))
    .at(-1);
  assert.deepStrictEqual(pedidoListaVerificacoes.corpo, { p_limite: 5 });

  const comServico = await nuvem.registrarVerificacaoComCredenciais(
    config,
    'ti.servico',
    'senha12345',
    'FP-TI-01'
  );
  assert.strictEqual(comServico.id, 10);
  const loginServico = chamadas.filter((c) => c.url.includes('grant_type=password')).at(-1);
  assert.strictEqual(loginServico.corpo.email, 'ti.servico@auditoria.local');
  const pedidoServico = chamadas.filter((c) => c.url.endsWith('/rpc/registrar_verificacao')).at(-1);
  assert.strictEqual(pedidoServico.headers.Authorization, 'Bearer token-de-teste');

  // 5. Dashboard.
  const dashboard = await nuvem.dashboard(config, 'pasta-1');
  assert.strictEqual(dashboard.totalRelatorios, 3);
  assert.strictEqual(dashboard.maquinas[0].computador, 'FP-TI-01');
  assert.deepStrictEqual(dashboard.maquinas[0].falhas, ['Firewall Domain', 'Antivírus']);
  const pedidoDashboard = chamadas.filter((c) => c.url.endsWith('/rpc/dashboard_nuvem')).at(-1);
  assert.deepStrictEqual(pedidoDashboard.corpo, { p_pasta: 'pasta-1' });

  // 6. Administração.
  const usuarios = await nuvem.listarUsuarios(config);
  assert.strictEqual(usuarios.length, 1);
  assert.strictEqual(usuarios[0].papel, 'total');
  assert.strictEqual(usuarios[0].login, 'ti.valdir');
  assert.strictEqual(usuarios[0].ativo, true);
  assert.strictEqual(usuarios[0].deveTrocarSenha, true);

  await nuvem.redefinirSenha(config, { id: 'usuario-2', senha: 'provisoria123' });
  const redefinicao = chamadas.filter((c) => c.url.endsWith('/admin-usuarios')).at(-1).corpo;
  assert.deepStrictEqual(redefinicao, { acao: 'redefinir-senha', id: 'usuario-2', senha: 'provisoria123' });

  await nuvem.criarUsuario(config, {
    nome: 'Novo Técnico',
    login: 'ti.novo',
    senha: 'senha12345',
    papel: 'tecnico'
  });
  const criacao = chamadas.filter((c) => c.url.endsWith('/admin-usuarios')).at(-1).corpo;
  assert.strictEqual(criacao.acao, 'criar');
  assert.strictEqual(criacao.login, 'ti.novo');
  assert.strictEqual(criacao.papel, 'tecnico');

  await nuvem.atualizarUsuario(config, { id: 'usuario-2', papel: 'admin' });
  const alteracao = chamadas.filter((c) => c.url.endsWith('/admin-usuarios')).at(-1).corpo;
  assert.deepStrictEqual(alteracao, { acao: 'atualizar', id: 'usuario-2', papel: 'admin' });

  // 7. Sessão lembrada: restaura dentro dos 7 dias.
  const guardada = nuvem.sessaoParaGuardar();
  assert.ok(guardada.refreshToken);
  const restaurada = await nuvem.restaurar(config, guardada);
  assert.strictEqual(restaurada.conectado, true);
  assert.strictEqual(restaurada.offline, false);

  // 8. Sessão lembrada antiga é descartada.
  const antiga = await nuvem.restaurar(config, { ...guardada, salvoEm: Date.now() - 8 * 24 * 3600 * 1000 });
  assert.strictEqual(antiga.conectado, false);

  // 9. Sem conexão: mantém a sessão lembrada e entra em modo offline.
  nuvem.sair(config);
  falharRede = true;
  const offline = await nuvem.restaurar(config, guardada);
  assert.strictEqual(offline.conectado, true);
  assert.strictEqual(offline.offline, true);
  falharRede = false;

  // 10. Logout.
  const depois = nuvem.sair(config);
  assert.strictEqual(depois.conectado, false);

  console.log('OK: login por usuário e e-mail, perfil, envio, dashboard, administração e sessão de 7 dias conferidos.');
  console.log(`Requisições simuladas: ${chamadas.length}`);
}

principal().catch((erro) => {
  console.error('FALHA:', erro.message);
  process.exit(1);
});
