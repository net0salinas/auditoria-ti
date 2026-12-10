// Testa a leitura de uma pasta com relatórios antigos.
// Uso: node scripts/testar-importacao.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { escanear } = require('../electron/importar');

function escrever(arquivo, conteudo) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.writeFileSync(arquivo, conteudo, 'utf8');
}

const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'auditoria-importar-'));
const agora = '2021-03-10T09:00:00-03:00';

escrever(
  path.join(raiz, 'TI', 'FP-TI-01_2021-03-10', 'Auditoria_FP-TI-01_20210310_090000.json'),
  JSON.stringify({
    SchemaVersion: '1.0',
    Computador: 'FP-TI-01',
    Setor: 'TI',
    DataHoraGeracao: agora,
    Resultados: [{ Item: 'Firewall', Status: 'APROVADO', Categoria: 'Rede', Detalhes: 'ok' }]
  })
);

// JSON com BOM, como os relatórios reais.
escrever(
  path.join(raiz, 'RH', 'FP-RH-01', 'Auditoria_FP-RH-01.json'),
  '\uFEFF' + JSON.stringify({ Computador: 'FP-RH-01', Setor: 'RH', Resultados: [] })
);

// Arquivos que devem ser ignorados.
escrever(path.join(raiz, 'outro.json'), JSON.stringify({ qualquer: 'coisa' }));
escrever(path.join(raiz, 'quebrado.json'), '{ nao e json');
escrever(path.join(raiz, 'leiame.txt'), 'texto qualquer');

const resultado = escanear(raiz);
assert.strictEqual(resultado.totalEncontrados, 4, 'quatro arquivos .json encontrados');
assert.strictEqual(resultado.arquivos.length, 2, 'dois relatórios válidos');
assert.strictEqual(resultado.invalidos.length, 2, 'dois JSON ignorados');
assert.ok(
  resultado.arquivos.some((arquivo) => arquivo.rel.endsWith('Auditoria_FP-TI-01_20210310_090000.json')),
  'mantém o caminho relativo'
);
assert.ok(
  resultado.arquivos.every((arquivo) => fs.existsSync(arquivo.src)),
  'cada item aponta para o arquivo de origem'
);

// Limite de arquivos.
const pequeno = escanear(raiz, 1);
assert.strictEqual(pequeno.arquivos.length, 1);
assert.strictEqual(pequeno.truncado, true);

// Pasta inexistente não quebra.
const vazio = escanear(path.join(raiz, 'nao-existe'));
assert.strictEqual(vazio.arquivos.length, 0);
assert.strictEqual(vazio.totalEncontrados, 0);

console.log('OK: leitura de pasta, BOM, arquivos inválidos e limite conferidos.');
