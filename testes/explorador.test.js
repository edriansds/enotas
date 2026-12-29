const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { afterEach, beforeEach, test } = require('node:test');
const { listar, indexar, criar, renomear } = require('../explorador');

let raiz;
beforeEach(() => {
  raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'notas-teste-'));
  fs.mkdirSync(path.join(raiz, 'src', 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'src', 'a.js'), 'a');
  fs.writeFileSync(path.join(raiz, 'src', 'node_modules', 'b.js'), 'b');
});
afterEach(() => fs.rmSync(raiz, { recursive: true, force: true }));

test('lista só o primeiro nível', async () => {
  assert.deepEqual(await listar(raiz), [{ caminho: path.join(raiz, 'src'), nome: 'src', pasta: true }]);
});

test('indexa os arquivos sem node_modules', async () => {
  assert.deepEqual(await indexar(raiz), [path.join('src', 'a.js')]);
});

test('criar e renomear não substituem o que já existe', async () => {
  const pasta = path.join(raiz, 'src');
  await assert.rejects(criar(pasta, 'a.js', false));
  const { caminho } = await criar(pasta, 'c.js', false);
  await assert.rejects(renomear(caminho, 'a.js'));
  assert.equal(fs.readFileSync(path.join(pasta, 'a.js'), 'utf8'), 'a');
  assert.equal((await renomear(caminho, 'C.js')).nome, 'C.js');
});

test('recusa nome que sairia da pasta', async () => {
  await assert.rejects(criar(raiz, '../x.txt', false));
  await assert.rejects(criar(raiz, '..', true));
});
