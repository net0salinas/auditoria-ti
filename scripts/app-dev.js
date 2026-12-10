// Inicia o servidor de desenvolvimento do Next.js e abre o Electron apontando para ele.
// Uso: npm run app:dev
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');

const raiz = path.join(__dirname, '..');
const porta = process.env.PORT || '3000';
const url = `http://localhost:${porta}`;
const binNext = path.join(raiz, 'node_modules', 'next', 'dist', 'bin', 'next');

let electronPath;
try {
  electronPath = require('electron');
} catch {
  console.error('Electron não instalado. Execute: npm install --save-dev electron');
  process.exit(1);
}

const servidor = spawn(process.execPath, [binNext, 'dev', '-p', porta], {
  cwd: raiz,
  stdio: 'inherit'
});

let aplicativo = null;
let encerrando = false;

function encerrar(codigo = 0) {
  if (encerrando) return;
  encerrando = true;
  if (aplicativo && !aplicativo.killed) aplicativo.kill();
  if (!servidor.killed) servidor.kill();
  process.exit(codigo);
}

function esperarServidor(tentativas = 90) {
  const requisicao = http.get(url, (resposta) => {
    resposta.resume();
    if (encerrando) return;
    abrirAplicativo();
  });
  requisicao.on('error', () => {
    if (tentativas <= 0) {
      console.error(`O servidor do Next.js não respondeu em ${url}.`);
      encerrar(1);
      return;
    }
    setTimeout(() => esperarServidor(tentativas - 1), 1000);
  });
  requisicao.setTimeout(1000, () => requisicao.destroy());
}

function abrirAplicativo() {
  aplicativo = spawn(electronPath, [path.join(raiz, 'electron')], {
    cwd: raiz,
    stdio: 'inherit',
    env: { ...process.env, FP_DEV_URL: url }
  });
  aplicativo.on('close', () => encerrar(0));
}

servidor.on('close', (codigo) => {
  if (!encerrando) encerrar(codigo ?? 0);
});

process.on('SIGINT', () => encerrar(0));
process.on('SIGTERM', () => encerrar(0));

esperarServidor();
