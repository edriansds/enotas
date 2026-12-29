/* Conversão entre os bytes de um arquivo e o texto do editor, para salvar na mesma codificação e quebra de linha. */

// Devolve null se o conteúdo não for texto.
function decodificar(bytes) {
  let texto;
  let codificacao = 'UTF-8';
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      codificacao = 'UTF-16';
      texto = new TextDecoder('utf-16le', { fatal: true }).decode(bytes);
    } else if (bytes.includes(0)) return null;
    else {
      texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) codificacao = 'UTF-8 com BOM';
    }
  } catch {
    if (codificacao === 'UTF-16') return null;
    codificacao = 'ANSI';
    texto = new TextDecoder('windows-1252').decode(bytes);
  }
  const linhas = texto.split('\n');
  const comRetorno = linhas.filter((l, i) => i < linhas.length - 1 && l.endsWith('\r')).length;
  let quebra = comRetorno * 2 > linhas.length - 1 ? '\r\n' : '\n';
  if (linhas.length === 1 && texto.includes('\r')) quebra = '\r';
  return { texto: texto.replace(/\r\n?/g, '\n'), codificacao, quebra };
}

// Devolve null se o texto tiver caracteres que não existem na codificação.
function codificar({ texto, codificacao, quebra }) {
  const completo = texto.replaceAll('\n', quebra);
  if (codificacao === 'ANSI') {
    const caracteres = new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 256 }, (_, i) => i));
    const tabela = new Map([...caracteres].map((c, i) => [c, i]));
    const bytes = Uint8Array.from(completo, (c) => tabela.get(c) ?? 0);
    return [...completo].every((c) => tabela.has(c)) ? bytes : null;
  }
  if (codificacao === 'UTF-16') {
    const bytes = new Uint8Array(2 + completo.length * 2);
    const vista = new DataView(bytes.buffer);
    vista.setUint16(0, 0xfeff, true);
    for (let i = 0; i < completo.length; i++) vista.setUint16(2 + i * 2, completo.charCodeAt(i), true);
    return bytes;
  }
  return new TextEncoder().encode(codificacao === 'UTF-8 com BOM' ? `\ufeff${completo}` : completo);
}
