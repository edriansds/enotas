const fs = require('node:fs');
const path = require('node:path');

const esperar = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// No Windows o antivírus, ou o app e o servidor MCP entre si, podem travar o arquivo por um instante.
function insistir(acao) {
  for (let tentativa = 1; ; tentativa++) {
    try {
      return acao();
    } catch (erro) {
      if (tentativa === 5) throw erro;
      esperar(20);
    }
  }
}

// Como insistir, mas sem parar o processo durante a espera.
async function insistirSemTravar(acao) {
  for (let tentativa = 1; ; tentativa++) {
    try {
      return await acao();
    } catch (erro) {
      if (tentativa === 5) throw erro;
      await new Promise((pronto) => { setTimeout(pronto, 20); });
    }
  }
}

// Se os arquivos disserem que uma nota está abaixo dela mesma, ela volta para a raiz.
function desfazerCiclos(notas) {
  const porId = new Map(notas.map((n) => [n.id, n]));
  notas.forEach((nota) => {
    const vistas = new Set();
    for (let n = nota; n; n = porId.get(n.pai)) {
      vistas.add(n);
      if (vistas.has(porId.get(n.pai))) n.pai = null;
    }
  });
}

module.exports = (pastaNotas) => {
  function arquivoNota(id) {
    if (!/^[\w-]+$/.test(id)) throw new Error('Identificador inválido');
    return path.join(pastaNotas, `${id}.json`);
  }

  function salvar(nota) {
    const destino = arquivoNota(nota.id);
    const temporario = `${destino}.tmp`;
    const texto = JSON.stringify(nota, null, 2);
    fs.writeFileSync(temporario, texto);
    try {
      insistir(() => fs.renameSync(temporario, destino));
    } catch {
      fs.writeFileSync(destino, texto);
      fs.rmSync(temporario, { force: true });
    }
    return texto;
  }

  // Devolve false se, enquanto gravava, a nota já tiver sido gravada por outro caminho.
  async function salvarSemTravar(nota, superada) {
    const destino = arquivoNota(nota.id);
    const temporario = `${destino}.novo.tmp`;
    const texto = JSON.stringify(nota, null, 2);
    await fs.promises.writeFile(temporario, texto);
    try {
      await insistirSemTravar(() => { if (!superada()) fs.renameSync(temporario, destino); });
    } catch {
      if (!superada()) fs.writeFileSync(destino, texto);
    }
    await fs.promises.rm(temporario, { force: true });
    return !superada() && texto;
  }

  function ler(nome) {
    const texto = fs.readFileSync(path.join(pastaNotas, nome), 'utf8');
    return { texto, nota: JSON.parse(texto) };
  }
  const lerSemTravar = (nome) => insistirSemTravar(() => ler(nome));

  const lidos = new Map();
  function lerSeMudou(nome) {
    const { mtimeMs, size } = fs.statSync(path.join(pastaNotas, nome));
    const guardado = lidos.get(nome);
    if (guardado?.mtimeMs === mtimeMs && guardado.size === size) return JSON.parse(guardado.texto);
    const { texto, nota } = ler(nome);
    lidos.set(nome, { mtimeMs, size, texto });
    return nota;
  }

  function carregar() {
    const notas = [];
    const falhas = [];
    for (const nome of fs.readdirSync(pastaNotas).filter((n) => n.endsWith('.json'))) {
      try {
        notas.push(insistir(() => lerSeMudou(nome)));
      } catch {
        falhas.push(nome);
      }
    }
    desfazerCiclos(notas);
    return { notas, falhas };
  }

  async function carregarSemTravar() {
    const nomes = (await fs.promises.readdir(pastaNotas)).filter((n) => n.endsWith('.json'));
    const falhas = [];
    const lidas = await Promise.all(nomes.map((nome) => insistirSemTravar(
      async () => JSON.parse(await fs.promises.readFile(path.join(pastaNotas, nome), 'utf8')),
    ).catch(() => { falhas.push(nome); })));
    const notas = lidas.filter(Boolean);
    desfazerCiclos(notas);
    return { notas, falhas };
  }

  return { arquivoNota, salvar, salvarSemTravar, lerSemTravar, carregar, carregarSemTravar };
};
