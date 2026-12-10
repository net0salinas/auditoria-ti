// Teste de fumaÃ§a da interface: abre o aplicativo real (Electron), percorre as
// telas, registra erros de console e salva capturas de tela.
// Uso: npx electron scripts/testar-ui.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const saida = path.join(os.tmpdir(), 'opencode', 'smoke');
const mensagens = [];

app.on('web-contents-created', (_evento, conteudo) => {
  conteudo.on('console-message', (...args) => {
    const detalhe = args[1] && typeof args[1] === 'object' ? args[1] : { level: args[1], message: args[2] };
    mensagens.push(`[console:${detalhe.level}] ${detalhe.message}`);
  });
  conteudo.on('did-fail-load', (_e, codigo, descricao, url) => {
    mensagens.push(`[falha] ${codigo} ${descricao} ${url}`);
  });
  conteudo.on('render-process-gone', (_e, detalhes) => {
    mensagens.push(`[crash] ${JSON.stringify(detalhes)}`);
  });
});

require('../electron/main.js');

async function pausa(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

async function forcarQuadro(win) {
  win.setSize(1180, 781);
  await pausa(250);
  win.setSize(1180, 780);
  await pausa(250);
}

async function capturar(win, nome) {
  fs.mkdirSync(saida, { recursive: true });
  try {
    const imagem = await win.webContents.capturePage();
    fs.writeFileSync(path.join(saida, `${nome}.png`), imagem.toPNG());
    return 'capturePage';
  } catch {
    const depurador = win.webContents.debugger;
    if (!depurador.isAttached()) depurador.attach('1.3');
    await depurador.sendCommand('Emulation.setDeviceMetricsOverride', {
      width: 1180,
      height: 780,
      deviceScaleFactor: 1,
      mobile: false
    });
    const { data } = await depurador.sendCommand('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(saida, `${nome}.png`), Buffer.from(data, 'base64'));
    return 'debugger';
  }
}

app.whenReady().then(async () => {
  try {
    await pausa(1200);
    const win = BrowserWindow.getAllWindows()[0];
    win.setSkipTaskbar(true);
    await pausa(4000);

    const temApi = await win.webContents.executeJavaScript(
      "typeof window.fpApp === 'object' && typeof window.fpApp.startAudit === 'function'"
    );
    const titulo = await win.webContents.executeJavaScript("document.getElementById('page-title')?.textContent");
    await capturar(win, '1-dashboard');

    await win.webContents.executeJavaScript("document.querySelectorAll('.nav')[1].click()");
    await pausa(500);
    const tituloAuditoria = await win.webContents.executeJavaScript("document.getElementById('page-title')?.textContent");
    const temAuditoria = await win.webContents.executeJavaScript("!!document.getElementById('audit-page')");
    await forcarQuadro(win);
    await capturar(win, '2-auditoria');

    await win.webContents.executeJavaScript("document.querySelectorAll('.nav')[2].click()");
    await pausa(500);
    const tituloRelatorios = await win.webContents.executeJavaScript("document.getElementById('page-title')?.textContent");
    const temRelatorios = await win.webContents.executeJavaScript("!!document.getElementById('reports-page')");
    await forcarQuadro(win);
    await capturar(win, '3-relatorios');

    await win.webContents.executeJavaScript("document.querySelectorAll('.nav')[3].click()");
    await pausa(500);
    const tituloNuvem = await win.webContents.executeJavaScript("document.getElementById('page-title')?.textContent");
    const temNuvem = await win.webContents.executeJavaScript("!!document.getElementById('cloud-page')");
    const textoNuvem = await win.webContents.executeJavaScript(
      "(document.getElementById('cloud-page')?.textContent || '').slice(0, 200)"
    );
    await forcarQuadro(win);
    await capturar(win, '4-nuvem');

    const achouFerramenta = await win.webContents.executeJavaScript(`
      (() => {
        const alvo = [...document.querySelectorAll('.side-tool')].find((b) => b.textContent.includes('Firewall do Windows'));
        if (alvo) alvo.click();
        return !!alvo;
      })()
    `);
    await pausa(700);
    await capturar(win, '5-ferramenta');

    await win.webContents.executeJavaScript("document.getElementById('run-tool-check')?.click()");
    await pausa(12000);
    await capturar(win, '6-ferramenta-resultado');

    const statusFerramenta = await win.webContents.executeJavaScript("document.getElementById('tool-status')?.textContent");
    const resultadoFerramenta = await win.webContents.executeJavaScript(
      "(document.getElementById('tool-results')?.textContent || '').slice(0, 400)"
    );

    fs.mkdirSync(saida, { recursive: true });
    fs.writeFileSync(
      path.join(saida, 'resultado.json'),
      JSON.stringify(
        {
          temApi,
          titulo,
          tituloAuditoria,
          temAuditoria,
          tituloRelatorios,
          temRelatorios,
          tituloNuvem,
          temNuvem,
          textoNuvem,
          achouFerramenta,
          statusFerramenta,
          resultadoFerramenta,
          mensagens
        },
        null,
        2
      )
    );
  } catch (erro) {
    fs.mkdirSync(saida, { recursive: true });
    fs.writeFileSync(path.join(saida, 'erro.txt'), String(erro && erro.stack ? erro.stack : erro));
  } finally {
    app.exit(0);
  }
});
