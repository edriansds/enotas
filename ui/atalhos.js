/* Atalhos de teclado do desktop: ocorrências (Ctrl+D), busca na nota (Ctrl+F), notas e janela. */

// As duas trocas mantêm o tamanho do texto, para as posições continuarem valendo no original.
const trocarLetras = (texto, troca) => texto.replace(/[^\x00-\x7f]/g, (c) => {
  const nova = c === '\u00a0' ? ' ' : troca(c);
  return nova.length === 1 ? nova : c;
}).replace(/[A-Z]+/g, (letras) => letras.toLowerCase());
const semCaixa = (texto) => trocarLetras(texto, (c) => c.toLowerCase());
const semCaixaNemAcento = (texto) => trocarLetras(texto, semAcento);
const LETRA = /[\p{L}\p{M}\p{N}_]/u;

function procurarNoEditor(termo, simplificar, palavraInteira = false) {
  const procurado = simplificar(termo);
  const achadas = [];
  if (!procurado) return achadas;
  for (const linha of editor.children) {
    const trechos = [];
    let texto = '';
    const nos = document.createTreeWalker(linha, NodeFilter.SHOW_ALL);
    while (nos.nextNode()) {
      const no = nos.currentNode;
      if (no.nodeType === Node.TEXT_NODE) {
        trechos.push({ no, inicio: texto.length, fim: texto.length + no.length });
        texto += no.data;
      } else if (['BR', 'IMG'].includes(no.nodeName)) texto += '\n';
    }
    const simples = simplificar(texto);
    for (let i = simples.indexOf(procurado); i >= 0; i = simples.indexOf(procurado, i + procurado.length)) {
      const fim = i + procurado.length;
      if (palavraInteira && (LETRA.test(texto[i - 1] ?? '') || LETRA.test(texto[fim] ?? ''))) continue;
      const primeiro = trechos.find((t) => i < t.fim);
      const ultimo = trechos.find((t) => fim <= t.fim);
      const faixa = document.createRange();
      faixa.setStart(primeiro.no, i - primeiro.inicio);
      faixa.setEnd(ultimo.no, fim - ultimo.inicio);
      achadas.push(faixa);
    }
  }
  return achadas;
}

function pintar(nomeDestaque, faixas) {
  if (faixas.length) CSS.highlights.set(nomeDestaque, new Highlight(...faixas));
  else CSS.highlights.delete(nomeDestaque);
}

function mostrarFaixa(faixa) {
  const area = $('conteudo').getBoundingClientRect();
  const r = faixa.getBoundingClientRect();
  if (!r.height || (r.top > area.top + 60 && r.bottom < area.bottom - 20)) return;
  $('conteudo').scrollTop += r.top - area.top - area.height / 2;
}

/* Ocorrências agrupadas. O navegador só tem uma seleção: ela fica na última ocorrência, e as outras são
   faixas pintadas pelo app, que repete nelas o que for digitado. */

let agrupadas = null;
let compondo = false;
const varias = () => agrupadas?.faixas.length > 1;
const comparar = (a, b) => a.compareBoundaryPoints(Range.START_TO_START, b);
const mesmaFaixa = (a, b) => !comparar(a, b) && !a.compareBoundaryPoints(Range.END_TO_END, b);
const sobrepostas = (a, b) => a.compareBoundaryPoints(Range.START_TO_END, b) > 0 && a.compareBoundaryPoints(Range.END_TO_START, b) < 0;

function desagrupar() {
  if (!agrupadas) return;
  agrupadas = null;
  compondo = false;
  pintar('ocorrencias', []);
  document.querySelector('.cursores')?.remove();
}

function mostrarAgrupadas() {
  const principal = agrupadas.faixas.at(-1);
  getSelection().setBaseAndExtent(principal.startContainer, principal.startOffset, principal.endContainer, principal.endOffset);
  mostrarFaixa(principal);
  pintar('ocorrencias', agrupadas.faixas.filter((f) => !f.collapsed));
  desenharCursores();
}

function desenharCursores() {
  document.querySelector('.cursores')?.remove();
  if (!varias()) return;
  const camada = el('div', { className: 'cursores' });
  editor.before(camada);
  const origem = camada.getBoundingClientRect();
  // Os cursores entram todos juntos: inserir entre as medições refaria o layout a cada um.
  camada.append(...agrupadas.faixas.slice(0, -1).filter((f) => f.collapsed).flatMap((f) => {
    // Em uma linha vazia, a faixa não tem retângulo.
    const r = f.getClientRects()[0] ?? f.startContainer.getBoundingClientRect?.();
    if (!r) return [];
    const cursor = el('span');
    cursor.style.left = `${r.left - origem.left + (f.startContainer.nodeType === Node.TEXT_NODE ? 0 : (parseFloat(getComputedStyle(f.startContainer).paddingLeft) || 0) * zoomTexto)}px`;
    cursor.style.top = `${r.top - origem.top}px`;
    cursor.style.height = `${Math.min(r.height, 24 * zoomTexto)}px`;
    return cursor;
  }));
}

function palavraNoCursor() {
  let { anchorNode: no, anchorOffset: inicio } = getSelection();
  if (no.nodeType !== Node.TEXT_NODE) {
    no = no.childNodes[inicio];
    inicio = 0;
  }
  if (no?.nodeType !== Node.TEXT_NODE) return null;
  let fim = inicio;
  while (inicio > 0 && LETRA.test(no.data[inicio - 1])) inicio--;
  while (fim < no.length && LETRA.test(no.data[fim])) fim++;
  if (inicio === fim) return null;
  const faixa = document.createRange();
  faixa.setStart(no, inicio);
  faixa.setEnd(no, fim);
  return faixa;
}

// Sem seleção, o primeiro Ctrl+D só seleciona a palavra do cursor.
function selecionarOcorrencia(todas) {
  const selecao = getSelection();
  const linhas = linhasSelecionadas();
  if (linhas.length !== 1) return;
  if (selecao.isCollapsed) {
    linhas[0].normalize();
    const palavra = palavraNoCursor();
    if (!palavra) return;
    agrupadas = { faixas: [palavra], palavraInteira: true };
    if (!todas) return mostrarAgrupadas();
  } else agrupadas ??= { faixas: [selecao.getRangeAt(0).cloneRange()], palavraInteira: false };

  const { faixas, palavraInteira } = agrupadas;
  const ultima = faixas.at(-1);
  if (!ultima.toString().trim()) return;
  const achadas = procurarNoEditor(ultima.toString(), semCaixa, palavraInteira);
  if (todas) {
    const principal = achadas.findIndex((f) => sobrepostas(f, ultima));
    if (principal < 0) return;
    achadas.push(...achadas.splice(principal, 1));
    agrupadas.faixas = achadas;
  } else {
    const livres = achadas.filter((f) => !faixas.some((g) => sobrepostas(f, g)));
    const proxima = livres.find((f) => comparar(f, ultima) > 0) ?? livres[0];
    if (proxima) faixas.push(proxima);
  }
  mostrarAgrupadas();
}

const partesDoTexto = {
  Content: new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }),
  Word: new Intl.Segmenter('pt-BR', { granularity: 'word' }),
};

// Estende a faixa vazia sobre o que Backspace ou Delete apagaria, sem passar da linha.
function estender(faixa, comando) {
  const [, unidade, sentido] = comando.match(/^delete(Content|Word)(Backward|Forward)$/) ?? [];
  const no = faixa.startContainer;
  if (!unidade || no.nodeType !== Node.TEXT_NODE) return;
  const posicao = faixa.startOffset;
  const paraTras = sentido === 'Backward';
  const partes = [...partesDoTexto[unidade].segment(paraTras ? no.data.slice(0, posicao) : no.data.slice(posicao))].map((p) => p.segment);
  if (paraTras) partes.reverse();
  let tamanho = 0;
  for (const parte of partes) {
    tamanho += parte.length;
    if (unidade === 'Content' || parte.trim()) break;
  }
  if (paraTras) faixa.setStart(no, posicao - tamanho);
  else faixa.setEnd(no, posicao + tamanho);
}

function trocarFaixas(faixas, texto, comando) {
  const linhas = new Set();
  // Do fim para o começo, uma troca não desloca as faixas que ainda faltam.
  [...faixas].sort((a, b) => comparar(b, a)).forEach((faixa) => {
    let linha = faixa.startContainer;
    while (linha.parentNode !== editor) linha = linha.parentNode;
    linhas.add(linha);
    if (faixa.collapsed) estender(faixa, comando);
    faixa.deleteContents();
    if (!texto) return;
    let { startContainer: no, startOffset: posicao } = faixa;
    if (no.nodeType !== Node.TEXT_NODE) {
      no = document.createTextNode('');
      posicao = 0;
      faixa.insertNode(no);
      const seguinte = no.nextSibling;
      if (seguinte?.nodeName === 'BR' && seguinte === linha.lastChild) seguinte.remove();
    }
    no.insertData(posicao, texto);
    faixa.setStart(no, posicao + texto.length);
    faixa.collapse(true);
  });
  linhas.forEach((linha) => {
    linha.normalize();
    if (!linha.textContent && !linha.querySelector('br, img')) linha.replaceChildren(el('br'));
  });
}

function concluirTroca(comando, texto) {
  // Apagar pode levar dois cursores ao mesmo lugar; fica o último, que é o da seleção.
  const ocupados = new Map();
  agrupadas.faixas = agrupadas.faixas.reverse().filter(({ startContainer: no, startOffset: posicao }) => {
    if (!ocupados.has(no)) ocupados.set(no, new Set());
    const posicoes = ocupados.get(no);
    return !posicoes.has(posicao) && posicoes.add(posicao);
  }).reverse();
  editor.sincronizar({ tipo: comando, novo: texto === ' ' });
  mostrarAgrupadas();
}

function trocarAgrupadas(texto, comando) {
  trocarFaixas(agrupadas.faixas, texto, comando);
  concluirTroca(comando, texto);
}

// Devolve true quando a edição vale para o grupo e o navegador não deve fazê-la.
function editarAgrupadas(e) {
  if (!varias() || !e.cancelable || e.isComposing) return false;
  if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') {
    getSelection().collapseToEnd();
    desagrupar();
    return true;
  }
  if (e.inputType === 'insertText') trocarAgrupadas(e.data ?? '', e.inputType);
  else if (e.inputType.startsWith('delete')) trocarAgrupadas('', e.inputType);
  else return false;
  return true;
}

function colarNasAgrupadas(texto) {
  if (!varias() || !texto.trim()) return false;
  trocarAgrupadas(texto.replace(/[\r\n]+$/, '').replace(/[\r\n]+/g, ' '), 'insertFromPaste');
  return true;
}

// A composição (acentos em alguns teclados) não pode ser impedida: o navegador a faz na seleção e o app repete nas outras.
document.addEventListener('compositionstart', (e) => { compondo = e.target === editor && varias(); });
document.addEventListener('compositionend', (e) => {
  if (!compondo) return;
  compondo = false;
  const outras = agrupadas.faixas.slice(0, -1);
  const principal = getSelection().getRangeAt(0).cloneRange();
  trocarFaixas(outras, e.data, 'insertText');
  agrupadas.faixas = [...outras, principal];
  concluirTroca('insertText', e.data);
});

// Clicar, mover o cursor, desfazer ou trocar de nota muda a seleção e encerra o grupo.
document.addEventListener('selectionchange', () => {
  if (!agrupadas || compondo) return;
  const selecao = getSelection();
  if (!selecao.rangeCount || !mesmaFaixa(selecao.getRangeAt(0), agrupadas.faixas.at(-1))) desagrupar();
});
window.addEventListener('resize', () => { if (agrupadas) desenharCursores(); });

/* Busca na nota */

let localizar = null;

function abrirLocalizar() {
  const selecao = getSelection();
  const noEditor = selecao.rangeCount && editor.contains(selecao.anchorNode);
  const cursor = noEditor ? selecao.getRangeAt(0).cloneRange() : null;
  const selecionado = noEditor && linhasSelecionadas().length === 1 ? selecao.toString().trim() : '';
  if (!localizar) {
    const botao = (texto, dica, acao) => el('button', {
      textContent: texto, title: dica, ariaLabel: dica, onmousedown: (e) => e.preventDefault(), onclick: acao,
    });
    const campo = el('input', {
      placeholder: 'Buscar nesta nota',
      ariaLabel: 'Buscar nesta nota',
      spellcheck: false,
      oninput: () => atualizarLocalizar(true),
      onkeydown: (e) => {
        if (e.isComposing || !['Enter', 'Escape'].includes(e.key)) return;
        e.preventDefault();
        if (e.key === 'Escape') fecharLocalizar(true);
        else percorrerAchadas(e.shiftKey ? -1 : 1);
      },
    });
    const conta = el('span', { className: 'conta', role: 'status' });
    const barra = el('div', { className: 'localizar', role: 'search' }, campo, conta,
      botao('↑', 'Anterior (Shift+Enter)', () => percorrerAchadas(-1)),
      botao('↓', 'Próxima (Enter)', () => percorrerAchadas(1)),
      botao('✕', 'Fechar (Esc)', () => fecharLocalizar(true)));
    localizar = { barra, campo, conta, nota: estado.id, faixas: [], atual: 0 };
    document.body.append(barra);
  }
  if (cursor) localizar.cursor = cursor;
  if (selecionado) localizar.campo.value = selecionado;
  localizar.campo.focus();
  localizar.campo.select();
  atualizarLocalizar(true);
}

// Com aPartirDoCursor, a ocorrência atual passa a ser a primeira depois de onde o cursor estava.
function atualizarLocalizar(aPartirDoCursor = false) {
  if (!localizar) return;
  if (!editor || estado.id !== localizar.nota) return fecharLocalizar();
  const { campo, cursor } = localizar;
  localizar.faixas = procurarNoEditor(campo.value, semCaixaNemAcento);
  const { faixas } = localizar;
  if (aPartirDoCursor) {
    const depois = cursor && editor.contains(cursor.startContainer) ? faixas.findIndex((f) => comparar(f, cursor) >= 0) : 0;
    localizar.atual = Math.max(0, depois);
  } else localizar.atual = Math.max(0, Math.min(localizar.atual, faixas.length - 1));
  marcarAchadas(aPartirDoCursor);
}

function marcarAchadas(rolar) {
  const { faixas, atual, campo, conta } = localizar;
  pintar('achadas', faixas.filter((_f, i) => i !== atual));
  pintar('achada-atual', faixas.slice(atual, atual + 1));
  conta.textContent = faixas.length ? `${atual + 1} de ${faixas.length}` : campo.value ? 'Nada encontrado' : '';
  if (rolar && faixas.length) mostrarFaixa(faixas[atual]);
}

function percorrerAchadas(passo) {
  const { length } = localizar.faixas;
  if (!length) return;
  localizar.atual = (localizar.atual + passo + length) % length;
  marcarAchadas(true);
}

// Ao fechar pelo teclado, a ocorrência atual fica selecionada na nota.
function fecharLocalizar(voltarAoEditor = false) {
  if (!localizar) return;
  const { barra, faixas, atual, cursor } = localizar;
  localizar = null;
  barra.remove();
  pintar('achadas', []);
  pintar('achada-atual', []);
  if (!voltarAoEditor || !editor) return;
  const faixa = faixas[atual] ?? cursor;
  editor.focus({ preventScroll: true });
  if (!faixa || !editor.contains(faixa.startContainer)) return;
  getSelection().removeAllRanges();
  getSelection().addRange(faixa);
}

/* Notas e janela */

// Depois de um clique na árvore, a nota aberta é a selecionada e nenhum elemento tem o foco.
function teclaNaNota(e, nota) {
  if (toque || !['Delete', 'F2'].includes(e.key) || e.repeat || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
  if (e.target !== e.currentTarget && e.target !== document.body) return;
  if (!nota || naLixeira(nota) || document.querySelector('dialog[open]')) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.key === 'Delete') return descartar(nota);
  if (estado.id !== nota.id) ir('nota', nota.id);
  document.querySelector('.titulo').select();
}

// Muda de lugar a linha vizinha, e não as selecionadas, para a seleção ficar como está.
function moverLinhas(linhas, paraCima, repetida) {
  const vizinha = paraCima ? linhas[0].previousElementSibling : linhas.at(-1).nextElementSibling;
  if (!vizinha) return;
  if (varias()) desagrupar();
  if (paraCima) linhas.at(-1).after(vizinha);
  else linhas[0].before(vizinha);
  editor.sincronizar({ tipo: 'moverLinhas', novo: !repetida });
  mostrarFaixa(paraCima ? linhas[0] : linhas.at(-1));
}

function recolherLateral(sim) {
  if (document.body.classList.contains('sem-lateral') === sim) return;
  document.body.classList.toggle('sem-lateral', sim);
  if (agrupadas) desenharCursores();
  if (sim) avisar('Barra lateral recolhida. Ctrl+B abre de novo.', 'Abrir', () => recolherLateral(false));
  else $('aviso').hidden = true;
}

// Devolve true quando a tecla é um atalho daqui.
function atalhoDaJanela(e) {
  if (toque || e.defaultPrevented || e.shiftKey || e.metaKey || document.querySelector('dialog[open]')) return false;
  const tecla = e.key.toLowerCase();
  if (e.altKey && !e.ctrlKey && ['arrowleft', 'arrowright'].includes(tecla)) {
    if (tecla === 'arrowleft') voltar();
    else avancar();
    return true;
  }
  if (tecla === 'f2' && !e.ctrlKey && !e.altKey && estado.vista === 'nota') {
    document.querySelector('.titulo').select();
    return true;
  }
  if (!e.ctrlKey || e.altKey) return false;
  const vista = { 1: 'atividades', 2: 'cascata', 3: 'diagramas', 4: 'lixeira' }[tecla];
  if (vista) {
    if (estado.vista !== vista) ir(vista);
    return true;
  }
  if (tecla !== 'b') return false;
  if (!e.repeat) recolherLateral(!document.body.classList.contains('sem-lateral'));
  return true;
}
