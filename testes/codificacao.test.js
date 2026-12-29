const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const codigo = fs.readFileSync(path.join(__dirname, '../ui/codificacao.js'), 'utf8');
const { decodificar, codificar } = vm.runInThisContext(`(() => { ${codigo}; return { decodificar, codificar }; })()`);

const casos = {
  'UTF-8': [Buffer.from('ação 😀\nfim\n'), '\n'],
  'UTF-8 com BOM': [Buffer.from('\ufeffação\r\nfim'), '\r\n'],
  'UTF-16': [Buffer.from('\ufeffação 😀\r\nfim', 'utf16le'), '\r\n'],
  ANSI: [Buffer.from('a\xe7\xe3o\r\nfim\r\n', 'latin1'), '\r\n'],
};
for (const [codificacao, [bytes, quebra]] of Object.entries(casos)) {
  test(`abre e salva ${codificacao} sem mudar nenhum byte`, () => {
    const arquivo = decodificar(bytes);
    assert.equal(arquivo.codificacao, codificacao);
    assert.equal(arquivo.quebra, quebra);
    assert.ok(arquivo.texto.startsWith('ação'));
    assert.ok(!arquivo.texto.includes('\r'));
    assert.deepEqual(Buffer.from(codificar(arquivo)), bytes);
  });
}

test('arquivo vazio continua vazio', () => {
  assert.equal(codificar(decodificar(new Uint8Array())).length, 0);
});

test('recusa conteúdo binário', () => {
  assert.equal(decodificar(Uint8Array.from([0x89, 0x50, 0, 1])), null);
});

test('avisa quando o texto não cabe em ANSI', () => {
  assert.equal(codificar({ texto: '😀', codificacao: 'ANSI', quebra: '\n' }), null);
});
