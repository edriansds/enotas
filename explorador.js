const fs = require('node:fs');
const path = require('node:path');

const FORA_DO_INDICE = new Set(['.git', 'node_modules']);
const LIMITE_INDICE = 100_000;

async function listar(pasta) {
  const itens = await fs.promises.readdir(pasta, { withFileTypes: true });
  return Promise.all(itens.filter((i) => i.name !== '.git').map(async (item) => {
    const caminho = path.join(pasta, item.name);
    const alvo = item.isSymbolicLink() ? await fs.promises.stat(caminho).catch(() => item) : item;
    return { caminho, nome: item.name, pasta: alvo.isDirectory() };
  }));
}

// Caminhos relativos de todos os arquivos. Não segue atalhos de pasta, que podem formar ciclos.
async function indexar(raiz) {
  const achados = [];
  let nivel = [''];
  while (nivel.length && achados.length < LIMITE_INDICE) {
    const proximas = [];
    const lote = nivel.splice(0, 64);
    await Promise.all(lote.map(async (relativa) => {
      const itens = await fs.promises.readdir(path.join(raiz, relativa), { withFileTypes: true }).catch(() => []);
      for (const item of itens) {
        if (item.isDirectory()) {
          if (!FORA_DO_INDICE.has(item.name)) proximas.push(path.join(relativa, item.name));
        } else achados.push(path.join(relativa, item.name));
      }
    }));
    nivel = nivel.concat(proximas);
  }
  return achados.slice(0, LIMITE_INDICE);
}

function destinoValido(pasta, nome) {
  if (!nome || nome === '.' || nome === '..' || /[<>:"/\\|?*\x00-\x1f]/.test(nome)) throw new Error('Nome inválido');
  return path.join(pasta, nome);
}

async function criar(pasta, nome, ehPasta) {
  const caminho = destinoValido(pasta, nome);
  if (ehPasta) await fs.promises.mkdir(caminho);
  else await fs.promises.writeFile(caminho, '', { flag: 'wx' });
  return { caminho, nome };
}

async function renomear(atual, nome) {
  const caminho = destinoValido(path.dirname(atual), nome);
  // rename substituiria um arquivo existente; mudar só maiúsculas aponta para o mesmo arquivo.
  if (caminho.toLowerCase() !== atual.toLowerCase() && fs.existsSync(caminho)) throw new Error('Já existe');
  await fs.promises.rename(atual, caminho);
  return { caminho, nome };
}

let vigia = null;
// aoMudar recebe as pastas cujo conteúdo mudou, ou null se não der para saber quais.
function acompanhar(raiz, aoMudar) {
  vigia?.close();
  vigia = null;
  if (!raiz) return;
  let pastas = new Set();
  let espera = null;
  try {
    vigia = fs.watch(raiz, { recursive: true }, (evento, nome) => {
      if (!nome) pastas = null;
      else if (evento === 'rename') pastas?.add(path.dirname(path.join(raiz, nome)));
      espera ??= setTimeout(() => {
        aoMudar(pastas && [...pastas]);
        pastas = new Set();
        espera = null;
      }, 250);
    });
    vigia.on('error', () => {});
  } catch {
    // Alguns locais de rede não avisam mudanças; a árvore continua funcionando sem isso.
  }
}

module.exports = { listar, indexar, criar, renomear, acompanhar };
