'use strict';
// Leitura de uma pasta com relatórios antigos, para importar para a nuvem.
// Não altera nada na origem: apenas lê os arquivos.
const fs = require('fs');
const path = require('path');

const LIMITE_PADRAO = 5000;

function listarArquivos(dir, saida = []) {
  let entradas;
  try {
    entradas = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return saida;
  }
  for (const entrada of entradas) {
    const caminho = path.join(dir, entrada.name);
    if (entrada.isDirectory()) listarArquivos(caminho, saida);
    else if (entrada.isFile() && entrada.name.toLowerCase().endsWith('.json')) saida.push(caminho);
  }
  return saida;
}

// Um relatório válido é um JSON com a lista "Resultados", no formato gerado
// pela auditoria. Qualquer outro JSON é apenas contado como ignorado.
function escanear(raiz, limite = LIMITE_PADRAO) {
  const encontrados = listarArquivos(raiz);
  const arquivos = [];
  const invalidos = [];

  for (const arquivo of encontrados) {
    if (arquivos.length >= limite) {
      invalidos.push(`${path.relative(raiz, arquivo)} (limite de ${limite} arquivos atingido)`);
      continue;
    }
    try {
      const texto = fs.readFileSync(arquivo, 'utf8').replace(/^\uFEFF/, '');
      const documento = JSON.parse(texto);
      if (documento && Array.isArray(documento.Resultados)) {
        arquivos.push({ rel: path.relative(raiz, arquivo), src: arquivo });
      } else {
        invalidos.push(path.relative(raiz, arquivo));
      }
    } catch {
      invalidos.push(path.relative(raiz, arquivo));
    }
  }

  return {
    raiz,
    totalEncontrados: encontrados.length,
    arquivos,
    invalidos,
    truncado: encontrados.length > limite
  };
}

module.exports = { escanear };
