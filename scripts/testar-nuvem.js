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

function responder(dados, status = 200) {
  return new Response(JSON.stringify(dados), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

global.fetch = async (url, opcoes = {}) => {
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
      user: { id: 'usuario-1', email: 'tecnico@exemplo.com' }
    });
  }

  if (url.endsWith('/rpc/registrar_auditoria')) {
    envios += 1;
    return responder({ id: `auditoria-${envios}`, criado: envios === 1 });
  }

  if (url.endsWith('/rpc/dashboard_nuvem')) {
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
          arquivo: 'TI/FP-TI-01_2026-12-08/auditoria.json',
          aprovados: 90,
          atencao: 2,
          reprovados: 2,
          informativos: 0,
          falhas: ['Firewall Domain', 'Antivírus']
        }
      ]
    });
  }

  return responder({ message: `rota não esperada: ${url}` }, 404);
};

async function principal() {
  // 1. Login incorreto.
  await assert.rejects(
    () => nuvem.entrar(config, 'tecnico@exemplo.com', 'errada'),
    /E-mail ou senha incorretos/
  );

  // 2. Login correto.
  const situacao = await nuvem.entrar(config, 'tecnico@exemplo.com', 'certa');
  assert.strictEqual(situacao.ok, true);
  assert.strictEqual(situacao.conectado, true);
  assert.strictEqual(situacao.email, 'tecnico@exemplo.com');

  // 3. Envio de um relatório real em formato de exemplo.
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

  const resultado = await nuvem.enviar(config, [{ rel: 'TI/FP-TI-01/auditoria.json', src: arquivo }]);
  assert.deepStrictEqual(resultado.enviados, ['TI/FP-TI-01/auditoria.json']);
  assert.strictEqual(resultado.falhas.length, 0);

  const envio = chamadas.filter((chamada) => chamada.url.endsWith('/rpc/registrar_auditoria')).at(-1);
  assert.strictEqual(envio.headers.apikey, 'sb_publishable_teste');
  assert.strictEqual(envio.headers.Authorization, 'Bearer token-de-teste');
  const payload = envio.corpo.payload;
  assert.strictEqual(payload.computador, 'FP-TI-01');
  assert.strictEqual(payload.totalItens, 4);
  assert.strictEqual(payload.aprovados, 1);
  assert.strictEqual(payload.emAtencao, 1);
  assert.strictEqual(payload.reprovados, 1);
  assert.strictEqual(payload.informativos, 1);
  assert.strictEqual(payload.itens.length, 4);
  assert.strictEqual(payload.hash.length, 64);
  assert.strictEqual(payload.dataHoraGeracao, agora);

  // 4. Reenvio do mesmo arquivo (a função devolve "criado: false").
  const repetido = await nuvem.enviar(config, [{ rel: 'TI/FP-TI-01/auditoria.json', src: arquivo }]);
  assert.deepStrictEqual(repetido.jaExistiam, ['TI/FP-TI-01/auditoria.json']);

  // 5. Dados do dashboard.
  const dashboard = await nuvem.dashboard(config);
  assert.strictEqual(dashboard.ok, true);
  assert.strictEqual(dashboard.totalRelatorios, 3);
  assert.strictEqual(dashboard.maquinas.length, 1);
  assert.strictEqual(dashboard.maquinas[0].computador, 'FP-TI-01');
  assert.strictEqual(dashboard.maquinas[0].reprovados, 2);
  assert.deepStrictEqual(dashboard.maquinas[0].falhas, ['Firewall Domain', 'Antivírus']);

  // 6. Logout encerra a sessão.
  const depois = nuvem.sair(config);
  assert.strictEqual(depois.conectado, false);

  console.log('OK: login, envio, reenvio, dashboard e logout conferidos.');
  console.log(`Requisições simuladas: ${chamadas.length}`);
}

principal().catch((erro) => {
  console.error('FALHA:', erro.message);
  process.exit(1);
});
