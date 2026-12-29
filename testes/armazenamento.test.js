const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { afterEach, beforeEach, test } = require('node:test');
const armazenamento = require('../armazenamento');

let pasta;
let notas;
beforeEach(() => {
  pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'notas-teste-'));
  notas = armazenamento(pasta);
});
afterEach(() => fs.rmSync(pasta, { recursive: true, force: true }));

test('salva e carrega uma nota, sem deixar arquivo temporário', async () => {
  const nota = { id: 'a', pai: null, titulo: 'Olá' };
  notas.salvar(nota);
  assert.deepEqual(notas.carregar(), { notas: [nota], falhas: [] });
  assert.deepEqual(await notas.carregarSemTravar(), { notas: [nota], falhas: [] });
  assert.deepEqual(fs.readdirSync(pasta), ['a.json']);
});

test('não grava por cima quando a gravação foi superada', async () => {
  notas.salvar({ id: 'a', pai: null, titulo: 'nova' });
  assert.equal(await notas.salvarSemTravar({ id: 'a', pai: null, titulo: 'velha' }, () => true), false);
  assert.equal(notas.carregar().notas[0].titulo, 'nova');
});

test('informa arquivos inválidos sem perder as outras notas', () => {
  notas.salvar({ id: 'a', pai: null });
  fs.writeFileSync(path.join(pasta, 'b.json'), '{');
  assert.deepEqual(notas.carregar(), { notas: [{ id: 'a', pai: null }], falhas: ['b.json'] });
});

test('desfaz ciclos entre notas', () => {
  notas.salvar({ id: 'a', pai: 'b' });
  notas.salvar({ id: 'b', pai: 'a' });
  assert.equal(notas.carregar().notas.filter((n) => n.pai === null).length, 1);
});

test('recusa identificador que sairia da pasta', () => {
  assert.throws(() => notas.arquivoNota('../a'), /Identificador inválido/);
});
