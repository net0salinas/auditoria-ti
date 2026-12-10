'use strict';
// Geração de PDF a partir de um HTML já montado, usando o próprio motor do
// Electron (mesma renderização da interface). Evita dependências externas.
const { BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

async function gerarPdf(html, destino) {
  const arquivoTemporario = path.join(
    os.tmpdir(),
    `auditoria-painel-${Date.now()}-${Math.round(Math.random() * 1e6)}.html`
  );
  fs.writeFileSync(arquivoTemporario, html, 'utf8');

  const janela = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, javascript: false }
  });

  try {
    await janela.loadFile(arquivoTemporario);
    const pdf = await janela.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 }
    });
    fs.writeFileSync(destino, pdf);
    return { arquivo: destino, bytes: pdf.length };
  } finally {
    try {
      janela.destroy();
    } catch {}
    try {
      fs.unlinkSync(arquivoTemporario);
    } catch {}
  }
}

module.exports = { gerarPdf };
