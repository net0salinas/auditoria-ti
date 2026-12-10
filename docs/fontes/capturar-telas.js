// Captura as telas da interface e os diagramas usados na documentação.
// Requer: npm install puppeteer-core (já instalado nesta pasta) e Microsoft Edge.
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'imagens');
const PREVIEW = toUrl(path.join(__dirname, 'preview', 'index.html'));
const REPORT = toUrl(path.join(__dirname, 'demo', 'Relatorio_Demo.html'));
const DASHBOARD = toUrl(path.join(__dirname, 'demo', 'Dashboard.html'));
const DIAGRAMS = toUrl(path.join(__dirname, 'diagramas'));

function toUrl(p) { return 'file:///' + p.replace(/\\/g, '/'); }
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
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: edgePath(),
    headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--force-color-profile=srgb', '--font-render-hinting=none']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 2 });

  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));

  async function open(url) {
    await page.goto(url, { waitUntil: 'networkidle0' });
    await delay(400);
  }
  async function shot(name, opts = {}) {
    const file = path.join(OUT, name + '.png');
    await page.screenshot({ path: file, ...opts });
    console.log('ok:', name);
  }
  async function go(pageName) {
    await page.evaluate((p) => {
      const nav = document.querySelector(`.nav[data-page="${p}"]`);
      if (nav) { nav.click(); return; }
      const button = document.getElementById('open-' + p);
      if (button) button.click();
    }, pageName);
    await delay(350);
  }

  // ---------- Aplicativo: dashboard ----------
  await open(PREVIEW);
  await page.evaluate(() => document.getElementById('dashboard-sector').value = '');
  await page.evaluate(() => document.getElementById('dashboard-sector').dispatchEvent(new Event('change')));
  await page.waitForFunction(() => document.getElementById('metric-machines').textContent.trim() !== '—', { timeout: 10000 });
  await delay(500);
  await shot('fig-03-dashboard');

  await page.evaluate(() => {
    const s = document.getElementById('dashboard-sector');
    s.value = 'FINANCEIRO';
    s.dispatchEvent(new Event('change'));
  });
  await delay(500);
  await shot('fig-04-dashboard-setor');

  // ---------- Nova auditoria ----------
  await page.evaluate(() => {
    const s = document.getElementById('dashboard-sector');
    s.value = '';
    s.dispatchEvent(new Event('change'));
  });
  await go('audit');
  await page.evaluate(() => { document.getElementById('sector').value = '8'; });
  await shot('fig-05-auditoria');

  await page.evaluate(() => {
    document.getElementById('audit-status').textContent = 'EM EXECUÇÃO';
    document.getElementById('progress-bar').style.width = '64%';
    document.getElementById('percent').textContent = '64%';
    document.getElementById('progress-status').textContent = 'Etapa 6/9: verificando configuração de rede';
    const b = document.getElementById('start-audit');
    b.disabled = true;
    b.textContent = 'Auditoria iniciada...';
  });
  await delay(250);
  await shot('fig-06-auditoria-execucao');

  // ---------- Relatórios ----------
  await go('reports');
  await shot('fig-07-relatorios');

  // ---------- Ferramentas ----------
  await page.evaluate(() => document.querySelector('[data-tool="disks"]').click());
  await delay(300);
  await shot('fig-08-ferramentas');

  await page.evaluate(() => document.getElementById('run-tool-check').click());
  await delay(700);
  await shot('fig-09-ferramenta-discos');

  await page.evaluate(() => document.querySelector('[data-tool="antivirus"]').click());
  await delay(250);
  await page.evaluate(() => document.getElementById('run-tool-check').click());
  await delay(700);
  await shot('fig-10-ferramenta-antivirus');

  // ---------- Office ----------
  await go('office');
  await page.evaluate(() => document.getElementById('run-office-check').click());
  await delay(800);
  await shot('fig-11-office');

  // ---------- Menu lateral ----------
  await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
  await delay(250);
  await shot('fig-12-menu-lateral', { clip: { x: 0, y: 250, width: 290, height: 620 } });

  // ---------- Relatório individual ----------
  await open(REPORT);
  await page.evaluate(() => { window.scrollTo(0, 0); });
  await delay(300);
  await shot('fig-13-relatorio');

  await page.evaluate(() => {
    document.getElementById('status').value = 'REPROVADO';
    document.getElementById('status').dispatchEvent(new Event('change'));
    document.getElementById('status').scrollIntoView({ block: 'center' });
  });
  await delay(400);
  await shot('fig-14-relatorio-filtros');

  // ---------- Dashboard consolidado ----------
  await open(DASHBOARD);
  await page.evaluate(() => window.scrollTo(0, 0));
  await delay(300);
  await shot('fig-15-dashboard-consolidado');

  const findings = await page.evaluateHandle(() =>
    [...document.querySelectorAll('section.panel')].find((s) => s.querySelector('h2')?.textContent.includes('Reprovações'))
  );
  const findingsEl = findings.asElement();
  if (findingsEl) {
    await findingsEl.screenshot({ path: path.join(OUT, 'fig-16-dashboard-reprovacoes.png') });
    console.log('ok: fig-16-dashboard-reprovacoes');
  } else {
    await shot('fig-16-dashboard-reprovacoes');
  }

  // ---------- Diagramas ----------
  const diagrams = [
    ['arquitetura.html', 'fig-01-arquitetura', { width: 1400, height: 820 }],
    ['fluxo-auditoria.html', 'fig-02-fluxo-auditoria', { width: 1400, height: 900 }],
    ['sincronizacao.html', 'fig-17-sincronizacao', { width: 1400, height: 780 }],
    ['pastas.html', 'fig-18-estrutura-pastas', { width: 1400, height: 900 }],
    ['ipc.html', 'fig-19-ipc', { width: 1400, height: 760 }],
    ['modelo-dados.html', 'fig-20-modelo-dados', { width: 1400, height: 760 }]
  ];
  for (const [file, name, size] of diagrams) {
    await page.setViewport({ width: size.width, height: size.height, deviceScaleFactor: 2 });
    await open(`${DIAGRAMS}/${file}`);
    await shot(name);
  }

  await browser.close();
  if (errors.length) {
    console.log('Avisos do console:');
    for (const e of errors.slice(0, 10)) console.log('-', e);
  } else {
    console.log('Sem erros de console.');
  }
})().catch((e) => { console.error(e); process.exit(1); });
