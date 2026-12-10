'use strict';
// Gera arquivos .xlsx (Excel) sem dependências externas.
//
// Um .xlsx é um ZIP com alguns XMLs. Aqui o ZIP é montado à mão (deflate do
// próprio Node) e as planilhas usam texto embutido (inlineStr), o que evita a
// tabela de strings compartilhadas e mantém o arquivo simples.
const fs = require('fs');
const zlib = require('zlib');

const TABELA_CRC = (() => {
  const tabela = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabela[n] = c;
  }
  return tabela;
})();

function crc32(buffer) {
  let crc = -1;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = (crc >>> 8) ^ TABELA_CRC[(crc ^ buffer[i]) & 0xff];
  }
  return (crc ^ -1) >>> 0;
}

function zipar(arquivos) {
  const locais = [];
  const centrais = [];
  const hora = 0;
  const data = 23585; // 2026-01-01
  let offset = 0;

  for (const arquivo of arquivos) {
    const nome = Buffer.from(arquivo.nome, 'utf8');
    const dados = Buffer.isBuffer(arquivo.dados)
      ? arquivo.dados
      : Buffer.from(String(arquivo.dados), 'utf8');
    const comprimido = zlib.deflateRawSync(dados);
    const crc = crc32(dados);

    const cabecalho = Buffer.alloc(30);
    cabecalho.writeUInt32LE(0x04034b50, 0);
    cabecalho.writeUInt16LE(20, 4);
    cabecalho.writeUInt16LE(0x0800, 6);
    cabecalho.writeUInt16LE(8, 8);
    cabecalho.writeUInt16LE(hora, 10);
    cabecalho.writeUInt16LE(data, 12);
    cabecalho.writeUInt32LE(crc, 14);
    cabecalho.writeUInt32LE(comprimido.length, 18);
    cabecalho.writeUInt32LE(dados.length, 22);
    cabecalho.writeUInt16LE(nome.length, 26);
    cabecalho.writeUInt16LE(0, 28);
    locais.push(cabecalho, nome, comprimido);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(hora, 12);
    central.writeUInt16LE(data, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comprimido.length, 20);
    central.writeUInt32LE(dados.length, 24);
    central.writeUInt16LE(nome.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrais.push(central, nome);

    offset += 30 + nome.length + comprimido.length;
  }

  const tamanhoCentral = centrais.reduce((soma, parte) => soma + parte.length, 0);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(0, 4);
  fim.writeUInt16LE(0, 6);
  fim.writeUInt16LE(arquivos.length, 8);
  fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(tamanhoCentral, 12);
  fim.writeUInt32LE(offset, 16);
  fim.writeUInt16LE(0, 20);

  return Buffer.concat([...locais, ...centrais, fim]);
}

function escapar(valor) {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

function coluna(indice) {
  let nome = '';
  let numero = indice + 1;
  while (numero > 0) {
    const resto = (numero - 1) % 26;
    nome = String.fromCharCode(65 + resto) + nome;
    numero = Math.floor((numero - 1) / 26);
  }
  return nome;
}

function celula(ref, valor, negrito) {
  const estilo = negrito ? ' s="1"' : '';
  if (typeof valor === 'number' && Number.isFinite(valor)) {
    return `<c r="${ref}"${estilo}><v>${valor}</v></c>`;
  }
  if (typeof valor === 'boolean') {
    return `<c r="${ref}"${estilo} t="b"><v>${valor ? 1 : 0}</v></c>`;
  }
  return `<c r="${ref}"${estilo} t="inlineStr"><is><t xml:space="preserve">${escapar(valor)}</t></is></c>`;
}

function larguras(linhas) {
  const quantidade = linhas.reduce((maior, linha) => Math.max(maior, linha.length), 0);
  const medidas = new Array(quantidade).fill(10);
  for (const linha of linhas) {
    linha.forEach((valor, indice) => {
      const texto = String(valor ?? '');
      const maior = texto.length > 60 ? 60 : texto.length;
      if (maior + 2 > medidas[indice]) medidas[indice] = maior + 2;
    });
  }
  return medidas;
}

function nomeAbaSeguro(nome, usados) {
  let base = String(nome || 'Planilha')
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31);
  if (!base) base = 'Planilha';
  let final = base;
  let numero = 2;
  const iguais = (texto) => [...usados].some((item) => item.toLowerCase() === texto.toLowerCase());
  while (iguais(final)) {
    const sufixo = ` (${numero})`;
    final = `${base.slice(0, 31 - sufixo.length)}${sufixo}`;
    numero += 1;
  }
  usados.add(final);
  return final;
}

function folhaXml(linhas) {
  const medidas = larguras(linhas);
  const colunas = medidas
    .map((largura, indice) => `<col min="${indice + 1}" max="${indice + 1}" width="${largura}" customWidth="1"/>`)
    .join('');
  const ultimaColuna = coluna(Math.max(0, medidas.length - 1));
  const ultimaLinha = Math.max(1, linhas.length);
  const corpo = linhas
    .map((linha, indiceLinha) => {
      const numeroLinha = indiceLinha + 1;
      const celulas = linha
        .map((valor, indiceColuna) =>
          celula(`${coluna(indiceColuna)}${numeroLinha}`, valor, indiceLinha === 0)
        )
        .join('');
      return `<row r="${numeroLinha}">${celulas}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<dimension ref="A1:${ultimaColuna}${ultimaLinha}"/>
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${colunas}</cols>
<sheetData>${corpo}</sheetData>
<autoFilter ref="A1:${ultimaColuna}${ultimaLinha}"/>
</worksheet>`;
}

const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2">
<font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/></font>
</fonts>
<fills count="3">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFEEF3F9"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="2">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function construir(abas) {
  if (!Array.isArray(abas) || !abas.length) throw new Error('Nenhuma aba para gravar.');
  const usados = new Set();
  const nomes = abas.map((aba) => nomeAbaSeguro(aba.nome, usados));
  const arquivos = [];

  const declaracoes = abas
    .map(
      (_aba, indice) =>
        `<Override PartName="/xl/worksheets/sheet${indice + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');
  arquivos.push({
    nome: '[Content_Types].xml',
    dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${declaracoes}
</Types>`
  });

  arquivos.push({
    nome: '_rels/.rels',
    dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  });

  const pastas = abas
    .map((_aba, indice) => `<sheet name="${escapar(nomes[indice])}" sheetId="${indice + 1}" r:id="rId${indice + 1}"/>`)
    .join('');
  arquivos.push({
    nome: 'xl/workbook.xml',
    dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>${pastas}</sheets>
</workbook>`
  });

  const relacoes = abas
    .map(
      (_aba, indice) =>
        `<Relationship Id="rId${indice + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${indice + 1}.xml"/>`
    )
    .join('');
  arquivos.push({
    nome: 'xl/_rels/workbook.xml.rels',
    dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${relacoes}
<Relationship Id="rId${abas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  });

  arquivos.push({ nome: 'xl/styles.xml', dados: ESTILOS });

  abas.forEach((aba, indice) => {
    arquivos.push({
      nome: `xl/worksheets/sheet${indice + 1}.xml`,
      dados: folhaXml(Array.isArray(aba.linhas) ? aba.linhas : [])
    });
  });

  return zipar(arquivos);
}

function escreverXlsx(caminho, abas) {
  const conteudo = construir(abas);
  fs.writeFileSync(caminho, conteudo);
  return { arquivo: caminho, abas: abas.length, bytes: conteudo.length };
}

module.exports = { escreverXlsx };
