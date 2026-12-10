// Gera o PDF ABNT a partir de impressao.html usando Paged.js + Edge headless.
// Requer: puppeteer-core (instalado nesta pasta) e Microsoft Edge.
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'Documentacao_Auditoria_TI_v1.11.0.pdf');
const IMPRESSAO = 'file:///' + path.join(ROOT, 'impressao.html').replace(/\\/g, '/');

function edgePath() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error('Microsoft Edge ou Google Chrome não encontrado.');
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: edgePath(),
    headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--force-color-profile=srgb', '--font-render-hinting=none', '--allow-file-access-from-files']
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto(IMPRESSAO, { waitUntil: 'networkidle0', timeout: 60000 });

  // Aguarda o Paged.js concluir a paginação.
  await page.waitForFunction(() => window.__pagedDone === true, { timeout: 120000 });
  await page.waitForFunction(() => document.querySelectorAll('.pagedjs_page').length > 0, { timeout: 30000 });

  const info = await page.evaluate(() => ({
    pages: document.querySelectorAll('.pagedjs_page').length,
    ready: window.__pagedDone === true
  }));
  console.log('Páginas paginadas pelo Paged.js:', info.pages);

  await page.pdf({
    path: OUT,
    format: 'A4',
    preferCSSPageSize: true,
    printBackground: true,
    margin: { top: '0', right: '0', bottom: '0', left: '0' }
  });

  await browser.close();

  const size = fs.statSync(OUT).size;
  console.log('PDF gerado:', OUT);
  console.log('Tamanho:', (size / 1024 / 1024).toFixed(2), 'MB');

  if (errors.length) {
    console.log('Avisos do console:');
    for (const e of errors.slice(0, 10)) console.log('-', e);
  } else {
    console.log('Sem erros de console.');
  }
})().catch((e) => { console.error(e); process.exit(1); });
