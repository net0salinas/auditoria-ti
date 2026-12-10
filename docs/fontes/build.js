// Monta as duas saídas HTML e gera sumário, lista de figuras e lista de quadros.
// - index.html ...... leitura em tela, com navegação lateral
// - impressao.html .. versão paginada pelo Paged.js, usada para gerar o PDF
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FONTES = __dirname;
const CONTEUDO = path.join(FONTES, 'conteudo');

const ORDEM = [
  '00-pretextual.html',
  '01-introducao.html',
  '02-visao-geral.html',
  '03-requisitos.html',
  '04-interface.html',
  '05-execucao.html',
  '06-resultados.html',
  '07-relatorios.html',
  '08-dashboard.html',
  '09-ferramentas.html',
  '10-office.html',
  '11-acoes.html',
  '12-rede.html',
  '13-arquitetura.html',
  '14-dados.html',
  '15-seguranca.html',
  '89-consideracoes.html',
  '90-referencias.html',
  '91-apendices.html'
];

function ler(nome) {
  const arquivo = path.join(CONTEUDO, nome);
  if (!fs.existsSync(arquivo)) throw new Error('Fragmento não encontrado: ' + nome);
  return fs.readFileSync(arquivo, 'utf8');
}

function texto(html) {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function item(id, rotulo, classe) {
  return `        <li class="${classe}"><a href="#${id}"><span class="t">${rotulo}</span><span class="dots"></span></a></li>`;
}

function gerarSumario(html) {
  const linhas = [];
  const secoes = /<section class="capitulo[^"]*" id="[^"]+">([\s\S]*?)<\/section>/g;
  let s;
  while ((s = secoes.exec(html))) {
    const corpo = s[1];
    const h1 = /<h1[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/h1>/.exec(corpo);
    if (!h1) continue;
    linhas.push(item(h1[1], texto(h1[2]), 'lvl1'));
    const h2s = /<h2[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/g;
    let h2;
    while ((h2 = h2s.exec(corpo))) linhas.push(item(h2[1], texto(h2[2]), 'lvl2'));
  }
  return `<nav class="sumario" aria-label="Sumário">\n  <ol>\n${linhas.join('\n')}\n  </ol>\n</nav>`;
}

function gerarLista(html, tag, classe, idAttr, rotuloAttr) {
  const linhas = [];
  const re = new RegExp(`<${tag}[^>]*id="([^"]+)"[^>]*class="${classe}"[\\s\\S]*?<${rotuloAttr}>([\\s\\S]*?)</${rotuloAttr}>|<${tag}[^>]*class="${classe}"[^>]*id="([^"]+)"[\\s\\S]*?<${rotuloAttr}>([\\s\\S]*?)</${rotuloAttr}>`, 'g');
  let m;
  while ((m = re.exec(html))) {
    const id = m[1] || m[3];
    const rotulo = m[2] || m[4];
    linhas.push(item(id, texto(rotulo), 'lvl1'));
  }
  return `<nav class="${classe === 'quadro' ? 'lista' : 'lista'}" aria-label="Lista"><ol>\n${linhas.join('\n')}\n</ol></nav>`;
}

const fragmentos = ORDEM.map(ler).join('\n\n');

// Sumário
const sumario = gerarSumario(fragmentos);

// Figuras: <figure id="fig-N"><figcaption>...</figcaption>
const figuras = [];
{
  const re = /<figure id="(fig-\d+)"[\s\S]*?<figcaption>([\s\S]*?)<\/figcaption>/g;
  let m;
  while ((m = re.exec(fragmentos))) figuras.push(item(m[1], texto(m[2]), 'lvl1'));
}

// Quadros: <div class="quadro" id="qua-N"><p class="quadro-titulo">...</p>
const quadros = [];
{
  const re = /<div class="quadro" id="(qua-\d+)">\s*<p class="quadro-titulo">([\s\S]*?)<\/p>/g;
  let m;
  while ((m = re.exec(fragmentos))) quadros.push(item(m[1], texto(m[2]), 'lvl1'));
}

const listaFiguras = `<nav class="lista" aria-label="Lista de figuras"><ol>\n${figuras.join('\n')}\n</ol></nav>`;
const listaQuadros = `<nav class="lista" aria-label="Lista de quadros"><ol>\n${quadros.join('\n')}\n</ol></nav>`;

const conteudo = fragmentos
  .replace('<!--SUMARIO-->', sumario)
  .replace('<!--LISTA-FIGURAS-->', listaFiguras)
  .replace('<!--LISTA-QUADROS-->', listaQuadros);

function montar(template, corpo) {
  const base = fs.readFileSync(path.join(FONTES, template), 'utf8');
  return base.replace('<!--CONTEUDO-->', corpo);
}

const index = montar('template-index.html', conteudo);
const impressao = montar('template-impressao.html', conteudo);

fs.writeFileSync(path.join(ROOT, 'index.html'), index, 'utf8');
fs.writeFileSync(path.join(ROOT, 'impressao.html'), impressao, 'utf8');

console.log(`Fragmentos: ${ORDEM.length}`);
console.log(`Figuras: ${figuras.length} | Quadros: ${quadros.length} | Entradas no sumário: ${(sumario.match(/<li /g) || []).length}`);
console.log(`index.html: ${(index.length / 1024).toFixed(0)} KB`);
console.log(`impressao.html: ${(impressao.length / 1024).toFixed(0)} KB`);
