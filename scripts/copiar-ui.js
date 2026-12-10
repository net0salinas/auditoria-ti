// Copia a interface exportada pelo Next.js (out/) para electron/ui/,
// que é a pasta carregada pelo aplicativo.
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const origem = path.join(raiz, 'out');
const destino = path.join(raiz, 'electron', 'ui');

if (!fs.existsSync(path.join(origem, 'index.html'))) {
  console.error('Pasta out/ não encontrada. Execute "npm run build" antes de copiar a interface.');
  process.exit(1);
}

function contar(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).reduce((total, entrada) => {
    const caminho = path.join(dir, entrada.name);
    return total + (entrada.isDirectory() ? contar(caminho) : 1);
  }, 0);
}

fs.rmSync(destino, { recursive: true, force: true });
fs.cpSync(origem, destino, { recursive: true });

console.log(`Interface copiada para electron/ui (${contar(destino)} arquivos).`);
