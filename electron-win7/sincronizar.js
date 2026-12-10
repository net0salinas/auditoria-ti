// Sincronizacao de relatorios locais -> pasta de rede (somente adiciona; nunca exclui nem substitui).
// Modulo independente do Electron para facilitar testes.
const fs = require('fs');
const path = require('path');
const fsp = fs.promises;

const IGNORED_FILES = new Set(['desktop.ini', 'thumbs.db']);
const MAX_CONSECUTIVE_FAILURES = 5;

// Le recursivamente as pastas Relatorios informadas e devolve os arquivos com o caminho relativo
// (SETOR\COMPUTADOR_DATA\arquivo). Pastas iniciadas por "_" na raiz (ex.: _AcoesLocais, logs locais)
// e arquivos soltos na raiz nao fazem parte da arvore de auditoria e sao ignorados.
// Se o mesmo caminho relativo existir em mais de uma origem (pendrive e Area de Trabalho), a primeira origem prevalece.
function collectLocalReports(roots) {
  const found = new Map();
  const usedRoots = [];
  const walk = (base, dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth === 0 && entry.name.startsWith('_')) continue;
        walk(base, full, depth + 1);
      } else if (entry.isFile() && depth > 0 && !IGNORED_FILES.has(entry.name.toLowerCase())) {
        const rel = path.relative(base, full);
        const key = rel.toLowerCase();
        if (!found.has(key)) found.set(key, { rel, src: full });
      }
    }
  };
  for (const root of roots) {
    if (root && fs.existsSync(root)) { usedRoots.push(root); walk(root, root, 0); }
  }
  return { roots: usedRoots, files: [...found.values()] };
}

function isInside(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// Separa o que ja existe no destino do que precisa ser enviado (comparacao pelo nome/caminho).
async function planSync(files, dest, onProgress) {
  const pending = [];
  let existing = 0;
  const CHUNK = 20;
  for (let i = 0; i < files.length; i += CHUNK) {
    const slice = files.slice(i, i + CHUNK);
    await Promise.all(slice.map(async (file) => {
      try { await fsp.access(path.join(dest, file.rel)); existing++; }
      catch (err) {
        if (err.code === 'ENOENT' || err.code === 'ENOTDIR') pending.push(file);
        else throw err;
      }
    }));
    if (onProgress) onProgress({ phase: 'scan', done: Math.min(i + CHUNK, files.length), total: files.length });
  }
  pending.sort((a, b) => a.rel.localeCompare(b.rel));
  return { pending, existing };
}

// Copia somente arquivos novos. COPYFILE_EXCL garante que nenhum arquivo existente seja sobrescrito.
async function copyPending(pending, dest, onProgress) {
  const copied = [], skipped = [], failed = [];
  const madeDirs = new Set();
  let consecutive = 0, aborted = false;
  for (let i = 0; i < pending.length; i++) {
    const { rel, src } = pending[i];
    const target = path.join(dest, rel);
    try {
      const dir = path.dirname(target);
      if (!madeDirs.has(dir)) { await fsp.mkdir(dir, { recursive: true }); madeDirs.add(dir); }
      await fsp.copyFile(src, target, fs.constants.COPYFILE_EXCL);
      copied.push(rel);
      consecutive = 0;
    } catch (err) {
      if (err.code === 'EEXIST') { skipped.push(rel); consecutive = 0; }
      else {
        failed.push({ rel, code: err.code || '', message: err.message });
        if (++consecutive >= MAX_CONSECUTIVE_FAILURES) { aborted = true; if (onProgress) onProgress({ phase: 'copy', done: i + 1, total: pending.length }); break; }
      }
    }
    if (onProgress) onProgress({ phase: 'copy', done: i + 1, total: pending.length });
  }
  return { copied, skipped, failed, aborted };
}

module.exports = { collectLocalReports, isInside, planSync, copyPending };
