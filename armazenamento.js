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

  const ler = (nome) => insistir(() => {
    const texto = fs.readFileSync(path.join(pastaNotas, nome), 'utf8');
    return { texto, nota: JSON.parse(texto) };
  });

  function carregar() {
    const notas = [];
    const falhas = [];
    for (const nome of fs.readdirSync(pastaNotas).filter((n) => n.endsWith('.json'))) {
      try {
        notas.push(ler(nome).nota);
      } catch {
        falhas.push(nome);
      }
    }
    return { notas, falhas };
  }

  return { arquivoNota, salvar, ler, carregar };
};
