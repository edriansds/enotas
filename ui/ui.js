const $ = (id) => document.getElementById(id);
const notas = new Map();
const pendentes = new Set();
const salvando = new Set();
const recolhidas = new Set(JSON.parse(localStorage.recolhidas || '[]'));
const estado = { vista: 'atividades', id: null, arquivo: null, dias: 7, grupo: null, grupoNovo: '', cartoes: 0 };
const LOTE = 30;
let editor = null;
let recarregarQuadro = null;
let relogio = null;
let relogioAviso = null;
// Sem teclado físico nem mouse, atalhos, Tab e arrastar viram botões.
const toque = document.documentElement.classList.contains('android');

function el(tag, props = {}, ...filhos) {
  const no = Object.assign(document.createElement(tag), props);
  no.append(...filhos.filter((f) => f != null));
  return no;
}

function interpretar(html) {
  const modelo = document.createElement('template');
  modelo.innerHTML = html;
  return modelo.content;
}

const ICONES = {
  atividades: '<rect x="2" y="2" width="12" height="12" rx="3"/><path d="m5 8.2 2.1 2.1L11 6"/>',
  cascata: '<rect x="2" y="2" width="5" height="7" rx="1"/><rect x="9" y="2" width="5" height="4" rx="1"/><rect x="2" y="11" width="5" height="3" rx="1"/><rect x="9" y="8" width="5" height="6" rx="1"/>',
  diagramas: '<rect x="5" y="1.5" width="6" height="4" rx="1"/><rect x="1.5" y="10.5" width="5" height="4" rx="1"/><rect x="9.5" y="10.5" width="5" height="4" rx="1"/><path d="M8 5.5V8M4 10.5V8h8v2.5"/>',
  lixeira: '<path d="M2.5 4h11M6 4V2h4v2M4 4l.6 10h6.8L12 4M6.7 7v4M9.3 7v4"/>',
  claro: '<circle cx="8" cy="8" r="3"/><path d="M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1.1 1.1M11.9 11.9 13 13M3 13l1.1-1.1M11.9 4.1 13 3"/>',
  escuro: '<path d="M13.5 9.6A6 6 0 0 1 6.4 2.5a6 6 0 1 0 7.1 7.1z"/>',
  grupo: '<path d="M8.6 2H14v5.4l-6.3 6.3a1 1 0 0 1-1.4 0L2.3 9.7a1 1 0 0 1 0-1.4z"/><path d="M11.2 4.8h.01"/>',
  sincronia: '<path d="M13.5 6.5A5.7 5.7 0 0 0 3 5M2.5 9.5A5.7 5.7 0 0 0 13 11M3 2v3h3M13 14v-3h-3"/>',
  notas: '<path d="M3 2h10v12H3zM5.5 5.5h5M5.5 8h5M5.5 10.5h3"/>',
  arquivos: '<path d="M9.5 1.5H3.5v13h9v-10zM9.5 1.5v3h3"/>',
  novoArquivo: '<path d="M9 1.5H3.5v13H8M9 1.5l3.5 3v3M9 1.5v3h3.5M12 10v5M9.5 12.5h5"/>',
  novaPasta: '<path d="M8 13H1.5V3h4.7l1.5 2h6.8v3.5M12 10v5M9.5 12.5h5"/>',
  abrirPasta: '<path d="M1.5 13V3h4.7l1.5 2h5.3v2.5M1.5 13l2.3-5.5h11.2L12.8 13z"/>',
  recolher: '<path d="M5 2.5h8.5V11M2.5 5H11v8.5H2.5zM4.8 9.2h4"/>',
  pasta: '<path d="M1.5 13V3h4.7l1.5 2h6.8v8z"/>',
};
const icone = (qual) => interpretar(`<svg class="icone" viewBox="0 0 16 16" aria-hidden="true">${ICONES[qual]}</svg>`);

const botaoExcluir = (texto, props) => el('button', { className: 'excluir', ...props }, icone('lixeira'), texto);

const semAcento = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const nome = (n) => n.titulo.trim() || 'Sem título';
const porOrdem = (a, b) => a.ordem - b.ordem;
const formatoDia = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
const formatoCurto = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function chaveDia(data) {
  const d = new Date(data);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const analises = new WeakMap();
function analisar(nota) {
  const guardada = analises.get(nota);
  if (guardada?.html === nota.html) return guardada;
  const raiz = interpretar(nota.html);
  const analise = {
    html: nota.html,
    texto: [...raiz.children].map((l) => l.textContent).join('\n').trim(),
    imagens: [...raiz.querySelectorAll('img')].map((i) => i.getAttribute('src').split('/').pop()),
    tarefas: [...raiz.querySelectorAll('[data-tipo="tarefa"]')]
      .map((l, indice) => ({ nota, indice, texto: l.textContent.trim(), feita: Number(l.dataset.feita) || 0 }))
      .filter((t) => t.texto),
  };
  analises.set(nota, analise);
  return analise;
}
function textoBusca(nota) {
  const analise = analisar(nota);
  return analise.busca ??= semAcento(analise.texto);
}

function naLixeira(nota) {
  for (let n = nota; n; n = notas.get(n.pai)) if (n.lixeira) return true;
  return false;
}
const ativas = () => [...notas.values()].filter((n) => !naLixeira(n));
const filhas = (pai) => [...notas.values()].filter((n) => n.pai === pai && !n.lixeira).sort(porOrdem);
const ramo = (nota) => [nota, ...[...notas.values()].filter((n) => n.pai === nota.id).flatMap(ramo)];

function ancestrais(nota) {
  const lista = [];
  for (let n = notas.get(nota.pai); n; n = notas.get(n.pai)) lista.unshift(n);
  return lista;
}

// O grupo fica na nota principal e vale para todas as subnotas. '' é "sem grupo".
const grupoDe = (nota) => (ancestrais(nota)[0] ?? nota).grupo || '';
const gruposEmUso = () => [...new Set(filhas(null).map(grupoDe).filter(Boolean))].sort((a, b) => a.localeCompare(b));
const visiveis = () => ativas().filter((n) => estado.grupo === null || grupoDe(n) === estado.grupo);

/* Gravação */

function marcarEstado(texto, erro = false) {
  const alvo = document.querySelector('.estado');
  if (!alvo) return;
  alvo.textContent = texto;
  alvo.classList.toggle('erro', erro);
}

// digitado: { tipo, novo } junta a digitação seguida em um só passo do histórico; false não registra.
function gravar(nota, conteudoMudou = true, digitado = null) {
  if (digitado !== false) registrar(nota, digitado);
  if (conteudoMudou) nota.alterada = Date.now();
  pendentes.add(nota.id);
  marcarEstado('Salvando…');
  clearTimeout(relogio);
  relogio = setTimeout(persistir, 400);
}

async function persistir() {
  const ids = [...pendentes];
  pendentes.clear();
  ids.forEach((id) => salvando.add(id));
  renderLateral();
  let falhou = false;
  for (const id of ids) {
    const nota = notas.get(id);
    try {
      if (nota) await api.salvar(nota);
    } catch {
      pendentes.add(id);
      falhou = true;
    }
    salvando.delete(id);
  }
  if (falhou) {
    marcarEstado('Não foi possível salvar. Tentando de novo…', true);
    clearTimeout(relogio);
    relogio = setTimeout(persistir, 3000);
  } else if (!pendentes.size) {
    marcarEstado('Salvo');
    agendarSincronia();
  }
}

function salvarPendentes() {
  const lista = [...new Set([...pendentes, ...salvando])].map((id) => notas.get(id)).filter(Boolean);
  if (lista.length) api.salvarAgora(lista);
}
window.addEventListener('beforeunload', (e) => {
  if (!guardarRascunhos()) {
    e.preventDefault();
    avisar('Há um arquivo grande com alterações não salvas. Salve ou descarte antes de fechar.');
    return;
  }
  salvarPendentes();
});

// Mudança feita fora do app. Uma edição local ainda não gravada tem prioridade.
function receberMudanca(recebida) {
  if (pendentes.has(recebida.id) || salvando.has(recebida.id)) return;
  const nota = incorporar(recebida);
  if (estado.vista === 'nota' && estado.id === nota.id && !naLixeira(nota)) return renderMantendo();
  relogioMudancas ??= setTimeout(mostrarMudancas, 100);
}

function incorporar(recebida) {
  const nota = notas.get(recebida.id) ?? {};
  Object.keys(nota).forEach((campo) => { if (!(campo in recebida)) delete nota[campo]; });
  Object.assign(nota, recebida);
  notas.set(nota.id, nota);
  // Uma nota não pode ficar abaixo dela mesma.
  for (let n = notas.get(nota.pai); n; n = notas.get(n.pai)) if (n === nota) nota.pai = null;
  registrar(nota);
  return nota;
}

// Várias mudanças seguidas são mostradas de uma vez.
let relogioMudancas = null;
function mostrarMudancas() {
  relogioMudancas = null;
  if (estado.vista !== 'nota') return renderMantendo();
  if (naLixeira(notas.get(estado.id))) ir('cascata');
  else renderLateral();
}

// Redesenha sem perder a rolagem nem a atividade que está sendo digitada.
function renderMantendo() {
  const rolagem = $('conteudo').scrollTop;
  const digitado = document.querySelector('.rapida')?.value;
  const comFoco = document.activeElement.ariaLabel;
  const noDiagrama = document.activeElement.matches('.quadro .diagrama');
  const cursor = document.activeElement === editor && lerCursor();
  render();
  if (noDiagrama) document.querySelector('.quadro .diagrama')?.focus();
  if (cursor && editor) {
    editor.focus({ preventScroll: true });
    porCursor(editor.children[Math.min(cursor.indice, editor.children.length - 1)], cursor.posicao);
  }
  $('conteudo').scrollTop = rolagem;
  const rapida = document.querySelector('.rapida');
  if (digitado) rapida.value = digitado;
  if (comFoco) [...$('conteudo').querySelectorAll('input')].find((i) => i.ariaLabel === comFoco)?.focus();
}

/* Histórico: cada passo guarda só os campos alterados. Passos de conteúdo pertencem a uma nota;
   os de organização (mover, agrupar, lixeira) têm nota nula. */

const feitos = [];
let desfeitos = [];
const versoes = new Map();
const CONTEUDO = ['titulo', 'html', 'diagrama'];
const ORGANIZACAO = ['pai', 'grupo', 'ordem', 'lixeira'];
const LIMITE_PASSOS = 300;
const LIMITE_TEXTO = 30_000_000;
let mesmoInstante = false;

const fotografar = (n) => ({
  titulo: n.titulo,
  html: n.html,
  diagrama: n.diagrama && JSON.stringify(n.diagrama),
  pai: n.pai,
  grupo: n.grupo || '',
  ordem: n.ordem,
  lixeira: n.lixeira,
});

function registrar(nota, digitado = null) {
  const antes = versoes.get(nota.id);
  const depois = fotografar(nota);
  versoes.set(nota.id, depois);
  if (!antes) return;
  [[CONTEUDO, nota.id], [ORGANIZACAO, null]].forEach(([campos, dono]) => {
    const mudados = campos.filter((c) => antes[c] !== depois[c]);
    if (!mudados.length) return;
    const recorte = (foto) => Object.fromEntries(mudados.map((c) => [c, foto[c]]));
    desfeitos = desfeitos.filter((p) => p.dono !== dono);
    const agora = Date.now();
    let passo = feitos.at(-1);
    const continua = digitado && !digitado.novo && passo?.tipo === digitado.tipo && agora - passo.quando < 800;
    if (!passo || passo.dono !== dono || !(mesmoInstante || continua)) {
      passo = { dono, mudancas: new Map() };
      feitos.push(passo);
    }
    const mudanca = passo.mudancas.get(nota.id);
    passo.mudancas.set(nota.id, {
      antes: { ...recorte(antes), ...mudanca?.antes },
      depois: { ...mudanca?.depois, ...recorte(depois) },
    });
    passo.tipo = digitado?.tipo;
    passo.quando = agora;
    mesmoInstante = true;
    queueMicrotask(() => { mesmoInstante = false; });
  });
  limitarHistorico();
}

function limitarHistorico() {
  const tamanho = (passo) => [...passo.mudancas.values()]
    .reduce((soma, { depois }) => soma + (depois.html?.length ?? 0) + (depois.diagrama?.length ?? 0), 0);
  let total = feitos.reduce((soma, passo) => soma + tamanho(passo), 0);
  while (feitos.length > LIMITE_PASSOS || (total > LIMITE_TEXTO && feitos.length > 1)) total -= tamanho(feitos.shift());
}

// Com uma nota aberta, alterações no conteúdo de outras notas ficam de fora.
function percorrerHistorico(origem, destino, lado) {
  const indice = origem.findLastIndex((p) => [...p.mudancas.keys()].some((id) => notas.has(id))
    && (!p.dono || estado.vista !== 'nota' || p.dono === estado.id));
  if (indice < 0) return;
  const [passo] = origem.splice(indice, 1);
  passo.tipo = null;
  destino.push(passo);
  const htmlAntes = notas.get(passo.dono)?.html;
  passo.mudancas.forEach((mudanca, id) => {
    const nota = notas.get(id);
    if (!nota) return;
    const campos = { ...mudanca[lado] };
    if (campos.diagrama) campos.diagrama = JSON.parse(campos.diagrama);
    if (campos.pai && !notas.has(campos.pai)) campos.pai = null;
    Object.assign(nota, campos);
    versoes.set(id, fotografar(nota));
    gravar(nota, Boolean(passo.dono));
  });
  if (passo.dono && estado.vista === 'nota') return restaurarAberta(passo.mudancas.get(passo.dono)[lado], htmlAntes);
  if (estado.vista === 'nota' && naLixeira(notas.get(estado.id))) ir('cascata');
  else renderMantendo();
  const acao = lado === 'antes' ? 'desfeita' : 'refeita';
  avisar(passo.dono ? `Alteração ${acao} em "${nome(notas.get(passo.dono))}".` : `Alteração ${acao}.`);
}
const desfazer = () => percorrerHistorico(feitos, desfeitos, 'antes');
const refazer = () => percorrerHistorico(desfeitos, feitos, 'depois');

function restaurarAberta(campos, htmlAntes) {
  const nota = notas.get(estado.id);
  if ('titulo' in campos) {
    const titulo = document.querySelector('.titulo');
    titulo.value = nota.titulo;
    titulo.focus();
  }
  if (recarregarQuadro) recarregarQuadro();
  else if ('html' in campos) editor.restaurar(htmlAntes);
  renderLateral();
}

// Quantos itens iguais há no começo e no fim das duas listas.
function iguaisNasPontas(a, b) {
  const menor = Math.min(a.length, b.length);
  let comeco = 0;
  let fim = 0;
  while (comeco < menor && a[comeco] === b[comeco]) comeco++;
  while (fim < menor - comeco && a.at(-1 - fim) === b.at(-1 - fim)) fim++;
  return { comeco, fim };
}

/* Operações */

function criar(pai = null, dadosIniciais = {}) {
  const irmas = filhas(pai);
  const agora = Date.now();
  const nota = {
    id: crypto.randomUUID(),
    pai,
    titulo: '',
    html: '<div><br></div>',
    ordem: pai ? (irmas.at(-1)?.ordem ?? 0) + 1 : (irmas[0]?.ordem ?? 0) - 1,
    criada: agora,
    alterada: agora,
    lixeira: 0,
    ...dadosIniciais,
  };
  notas.set(nota.id, nota);
  if (pai) recolher(pai, false);
  gravar(nota);
  return nota;
}

function criarEAbrir(pai, dadosIniciais) {
  const nota = criar(pai, dadosIniciais);
  ir('nota', nota.id);
  document.querySelector('.titulo').focus();
}

const criarDiagrama = (pai, grupo = '') => criarEAbrir(pai, { grupo, html: '', diagrama: { nos: [], setas: [] } });

function recolher(id, sim) {
  recolhidas[sim ? 'add' : 'delete'](id);
  localStorage.recolhidas = JSON.stringify([...recolhidas]);
}

// Reaproveita o nome já usado que só difere em acentos ou maiúsculas.
function nomeGrupo(texto) {
  const grupo = texto.trim();
  return gruposEmUso().find((g) => semAcento(g) === semAcento(grupo)) ?? grupo;
}

function definirGrupo(nota, texto) {
  nota.grupo = '';
  nota.grupo = nomeGrupo(texto);
  recolher(`grupo:${nota.grupo}`, false);
  gravar(nota, false);
  aoSoltar(() => {
    if (estado.vista === 'atividades') renderMantendo();
    else renderLateral();
  });
}

// Se o campo perdeu o foco por um clique, redesenhar antes de o botão ser solto anularia esse clique.
let apertado = false;
document.addEventListener('pointerdown', () => { apertado = true; }, true);
document.addEventListener('pointerup', () => { apertado = false; }, true);
document.addEventListener('pointercancel', () => { apertado = false; }, true);
function aoSoltar(acao) {
  if (apertado) document.addEventListener('pointerup', () => setTimeout(acao), { once: true });
  else setTimeout(acao);
}

function mover(nota, pai, indice, grupo = '') {
  const irmas = filhas(pai).filter((n) => n !== nota);
  const posicao = indice ?? irmas.length;
  const antes = irmas[posicao - 1]?.ordem ?? -Infinity;
  const depois = irmas[posicao]?.ordem ?? Infinity;
  nota.pai = pai;
  nota.grupo = pai ? '' : grupo;
  if (antes === -Infinity) nota.ordem = depois === Infinity ? 0 : depois - 1;
  else nota.ordem = depois === Infinity ? antes + 1 : (antes + depois) / 2;
  // Sem número livre entre as vizinhas, renumera todas.
  if (!(antes < nota.ordem && nota.ordem < depois)) {
    irmas.splice(posicao, 0, nota);
    irmas.forEach((n, i) => {
      if (n.ordem === i) return;
      n.ordem = i;
      gravar(n, false);
    });
  }
  gravar(nota, false);
  if (pai) recolher(pai, false);
  render();
}

function descartar(nota) {
  nota.lixeira = Date.now();
  gravar(nota, false);
  if (estado.vista === 'nota' && naLixeira(notas.get(estado.id))) {
    if (nota.pai) ir('nota', nota.pai);
    else ir('cascata');
  } else render();
  // Ao sair de uma nota vazia, ela é apagada de vez.
  if (!notas.has(nota.id)) return;
  avisar('Nota movida para a lixeira.', 'Desfazer', () => {
    restaurar(nota);
    ir('nota', nota.id);
  });
}

function restaurar(nota) {
  nota.lixeira = 0;
  const pai = notas.get(nota.pai);
  if (!pai || naLixeira(pai)) {
    nota.grupo = grupoDe(nota);
    nota.pai = null;
  }
  gravar(nota, false);
}

async function apagar(lista, comSubnotas = true) {
  const todas = comSubnotas ? [...new Set(lista.flatMap(ramo))] : lista;
  const imagens = new Set(todas.flatMap((n) => analisar(n).imagens));
  todas.forEach((n) => {
    notas.delete(n.id);
    pendentes.delete(n.id);
  });
  notas.forEach((n) => analisar(n).imagens.forEach((i) => imagens.delete(i)));
  try {
    await api.excluir(todas.map((n) => n.id), [...imagens]);
    agendarSincronia();
    return true;
  } catch {
    todas.forEach((n) => notas.set(n.id, n));
    avisar('Não foi possível excluir. Tente de novo.');
    return false;
  }
}

function alternarTarefa({ nota, indice }) {
  const raiz = el('template');
  raiz.innerHTML = nota.html;
  alternarLinha(raiz.content.querySelectorAll('[data-tipo="tarefa"]')[indice]);
  nota.html = raiz.innerHTML;
  gravar(nota);
  render();
}

// O mesmo dia e grupo dão o mesmo identificador em todos os aparelhos, e a sincronização junta as atividades.
function idDoDia(dia, grupo) {
  const id = ['dia', dia, ...[...grupo].map((c) => c.codePointAt(0).toString(36))].join('-');
  return notas.has(id) ? crypto.randomUUID() : id;
}

function anotarHoje(texto, grupo = '') {
  const dia = chaveDia(Date.now());
  const nota = ativas().find((n) => n.dia === dia && grupoDe(n) === grupo)
    ?? criar(null, { id: idDoDia(dia, grupo), dia, titulo: formatoDia.format(new Date()), html: '', grupo });
  nota.html += el('div', { textContent: texto }).outerHTML.replace('<div', '<div data-tipo="tarefa"');
  gravar(nota);
  render();
}

function avisar(texto, acao, aoClicar) {
  clearTimeout(relogioAviso);
  $('aviso').replaceChildren(texto, ' ', acao ? el('button', {
    textContent: acao,
    onclick: () => {
      $('aviso').hidden = true;
      aoClicar();
    },
  }) : '');
  $('aviso').hidden = false;
  relogioAviso = setTimeout(() => { $('aviso').hidden = true; }, 7000);
}

/* Navegação */

const percurso = [];
const adiante = [];
function percorrerVistas(origem, destino) {
  while (origem.length) {
    const { vista, id } = origem.pop();
    if (id ? id === estado.id || !notas.has(id) || naLixeira(notas.get(id)) : vista === estado.vista) continue;
    destino.push({ vista: estado.vista, id: estado.id });
    mostrarVista(vista, id);
    return true;
  }
  return false;
}
const voltar = () => percorrerVistas(percurso, adiante);
const avancar = () => percorrerVistas(adiante, percurso);

function ir(vista, id = null) {
  if (estado.vista !== vista || estado.id !== id) {
    percurso.push({ vista: estado.vista, id: estado.id });
    adiante.length = 0;
  }
  mostrarVista(vista, id);
}

function mostrarVista(vista, id) {
  const anterior = notas.get(estado.id);
  if (anterior && anterior.id !== id && !anterior.titulo.trim() && !analisar(anterior).texto
    && !analisar(anterior).imagens.length && !anterior.diagrama?.nos.length && ramo(anterior).length === 1) apagar([anterior]);
  if (vista === 'arquivos' && estado.vista !== 'arquivos') notasAntes = { vista: estado.vista, id: estado.id };
  localStorage.modo = vista === 'arquivos' ? 'arquivos' : 'notas';
  estado.vista = vista;
  estado.cartoes = 0;
  estado.id = id;
  if (id) {
    ancestrais(notas.get(id)).forEach((n) => recolher(n.id, false));
    recolher(`grupo:${grupoDe(notas.get(id))}`, false);
  }
  render();
  $('conteudo').scrollTop = 0;
}

function render() {
  $('sugestoes').hidden = true;
  desagrupar();
  if (estado.grupo && !gruposEmUso().includes(estado.grupo)) estado.grupo = null;
  renderLateral();
  editor = null;
  recarregarQuadro = null;
  const vistas = {
    nota: vistaNota, atividades: vistaAtividades, cascata: vistaCascata, diagramas: vistaDiagramas, lixeira: vistaLixeira,
  };
  const emArquivos = estado.vista === 'arquivos';
  $('conteudo').hidden = emArquivos;
  if (tela) tela.hidden = !emArquivos;
  $('conteudo').replaceChildren(emArquivos ? '' : vistas[estado.vista]());
  if (emArquivos) renderArquivos();
  atualizarLocalizar();
}

// Recriar a lista tiraria o foco do item, e o Delete passaria a valer para a nota aberta.
function renderLateral() {
  const comFoco = document.activeElement.matches('.item') && document.activeElement.dataset.id;
  desenharLateral();
  if (comFoco) $('arvore').querySelector(`[data-id="${CSS.escape(comFoco)}"]`)?.focus({ preventScroll: true });
}

function desenharLateral() {
  renderModo();
  if (estado.vista === 'arquivos') return renderExplorador();
  const abertas = ativas().flatMap((n) => analisar(n).tarefas).filter((t) => !t.feita).length;
  const excluidas = [...notas.values()].filter((n) => n.lixeira).length;
  const secao = (vista, texto, conta) => el('button', {
    className: estado.vista === vista ? 'atual' : '',
    onclick: () => ir(vista),
  }, icone(vista), texto, el('span', { className: 'conta', textContent: conta || '' }));
  $('menu').replaceChildren(
    secao('atividades', 'Atividades', abertas),
    secao('cascata', 'Cascata'),
    secao('diagramas', 'Diagramas'),
    secao('lixeira', 'Lixeira', excluidas),
  );

  const busca = semAcento($('busca').value.trim());
  if (busca) {
    const achadas = ativas()
      .filter((n) => semAcento(n.titulo).includes(busca) || textoBusca(n).includes(busca))
      .sort((a, b) => b.alterada - a.alterada);
    $('arvore').replaceChildren(...(achadas.length
      ? achadas.map((n) => itemArvore(n, 0, false))
      : [el('p', { className: 'vazia', textContent: 'Nenhuma nota encontrada.' })]));
    return;
  }
  const itens = [];
  const porPai = Map.groupBy([...notas.values()].filter((n) => !n.lixeira).sort(porOrdem), (n) => n.pai);
  const principais = porPai.get(null) ?? [];
  const percorrer = (lista, nivel) => lista.forEach((n) => {
    const subnotas = porPai.get(n.id);
    itens.push(itemArvore(n, nivel, true, Boolean(subnotas)));
    if (subnotas && !recolhidas.has(n.id)) percorrer(subnotas, nivel + 1);
  });
  const grupos = gruposEmUso();
  if (grupos.length) {
    const porGrupo = Map.groupBy(principais, grupoDe);
    [...grupos, ''].forEach((grupo) => {
      const lista = porGrupo.get(grupo) ?? [];
      itens.push(cabecalhoGrupo(grupo, lista.length));
      if (!recolhidas.has(`grupo:${grupo}`)) percorrer(lista, 0);
    });
  } else percorrer(principais, 0);
  $('arvore').replaceChildren(...itens);
}

function progresso(nota) {
  const { tarefas } = analisar(nota);
  return tarefas.length ? `${tarefas.filter((t) => t.feita).length}/${tarefas.length}` : '';
}

let arrastada = null;
function cabecalhoGrupo(grupo, quantidade) {
  const chave = `grupo:${grupo}`;
  const fechado = recolhidas.has(chave);
  const texto = grupo || 'Sem grupo';
  const cabecalho = el('div', { className: 'grupo' },
    el('button', {
      className: 'abrir',
      title: fechado ? 'Expandir' : 'Recolher',
      ariaExpanded: String(!fechado),
      onclick: () => {
        recolher(chave, !fechado);
        renderLateral();
      },
    }, el('span', { className: 'seta', textContent: fechado ? '▸' : '▾' }), el('span', { className: 'nome', textContent: texto })),
    el('span', { className: 'conta', textContent: quantidade || '' }),
    el('button', { className: 'mais', textContent: '+', title: `Nova nota em ${texto}`, onclick: () => criarEAbrir(null, { grupo }) }));
  cabecalho.ondragover = (e) => {
    if (!arrastada) return;
    e.preventDefault();
    cabecalho.classList.add('dentro');
  };
  cabecalho.ondragleave = () => cabecalho.classList.remove('dentro');
  cabecalho.ondrop = (e) => {
    e.preventDefault();
    if (!arrastada) return;
    recolher(chave, false);
    mover(arrastada, null, undefined, grupo);
  };
  return cabecalho;
}

function itemArvore(nota, nivel, naArvore, temFilhas = false) {
  const fechada = recolhidas.has(nota.id);
  const item = el('div', {
    className: `item n${Math.min(nivel, 5)}${estado.id === nota.id ? ' atual' : ''}`,
    tabIndex: 0,
    title: nome(nota),
    draggable: naArvore && !toque,
    onclick: () => ir('nota', nota.id),
    onkeydown: (e) => {
      if (e.target === item && e.key === 'Enter') ir('nota', nota.id);
      else teclaNaNota(e, nota);
    },
  },
  temFilhas ? el('button', {
    className: 'seta',
    textContent: fechada ? '▸' : '▾',
    ariaLabel: fechada ? 'Expandir' : 'Recolher',
    onclick: (e) => {
      e.stopPropagation();
      recolher(nota.id, !fechada);
      renderLateral();
    },
  }) : el('span', { className: 'seta' }),
  nota.diagrama ? icone('diagramas') : null,
  el('span', { className: 'nome', textContent: nome(nota) }),
  el('span', { className: 'conta', textContent: progresso(nota) }),
  el('button', {
    className: 'mais',
    textContent: '+',
    title: 'Criar subnota',
    onclick: (e) => {
      e.stopPropagation();
      criarEAbrir(nota.id);
    },
  }));
  item.dataset.id = nota.id;
  if (!naArvore) return item;

  const zona = (e) => {
    const r = item.getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    return y < 0.25 ? 'antes' : y > 0.75 ? 'depois' : 'dentro';
  };
  const limpar = () => item.classList.remove('antes', 'depois', 'dentro');
  item.ondragstart = (e) => {
    arrastada = nota;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', nome(nota));
  };
  item.ondragend = () => { arrastada = null; };
  item.ondragover = (e) => {
    if (!arrastada || ramo(arrastada).includes(nota)) return;
    e.preventDefault();
    limpar();
    item.classList.add(zona(e));
  };
  item.ondragleave = limpar;
  item.ondrop = (e) => {
    e.preventDefault();
    if (!arrastada || ramo(arrastada).includes(nota)) return;
    const onde = zona(e);
    if (onde === 'dentro') return mover(arrastada, nota.id);
    const irmas = filhas(nota.pai).filter((n) => n !== arrastada);
    mover(arrastada, nota.pai, irmas.indexOf(nota) + (onde === 'depois' ? 1 : 0), nota.grupo);
  };
  return item;
}

/* Vistas */

function filtroGrupos() {
  const grupos = gruposEmUso();
  if (!grupos.length) return null;
  const opcao = (grupo, texto) => el('button', {
    className: estado.grupo === grupo ? 'atual' : '',
    ariaPressed: String(estado.grupo === grupo),
    textContent: texto,
    onclick: () => {
      estado.grupo = grupo;
      estado.grupoNovo = grupo ?? '';
      render();
    },
  });
  return el('div', { className: 'filtro', role: 'group', ariaLabel: 'Filtrar por grupo' },
    opcao(null, 'Todas'), ...grupos.map((g) => opcao(g, g)), opcao('', 'Sem grupo'));
}

// Campo de texto livre que sugere os grupos já usados. aoConfirmar roda quando o campo perde o foco.
function entradaGrupo({ aoConfirmar, aoEscolher, onkeydown, ...props }) {
  const lista = $('sugestoes');
  let marcada = -1;
  const fechar = () => {
    lista.hidden = true;
    campo.ariaExpanded = 'false';
  };
  const escolher = (grupo) => {
    campo.value = grupo;
    campo.blur();
    aoEscolher?.();
  };
  const marcar = (indice) => {
    marcada = indice;
    [...lista.children].forEach((o, i) => { o.ariaSelected = String(i === indice); });
    lista.children[indice]?.scrollIntoView({ block: 'nearest' });
  };
  const abrir = (filtro) => {
    const grupos = gruposEmUso().filter((g) => semAcento(g).includes(semAcento(filtro.trim())));
    if (!grupos.length) return fechar();
    lista.replaceChildren(...grupos.map((g) => {
      const opcao = el('div', { textContent: g, onclick: () => escolher(g) });
      opcao.setAttribute('role', 'option');
      return opcao;
    }));
    lista.hidden = false;
    campo.ariaExpanded = 'true';
    const r = (campo.closest('.etiqueta') ?? campo).getBoundingClientRect();
    lista.style.minWidth = `${Math.max(r.width, 180)}px`;
    lista.style.left = `${Math.min(r.left, innerWidth - lista.offsetWidth - 8)}px`;
    const abaixo = r.bottom + 4;
    lista.style.top = `${abaixo + lista.offsetHeight > innerHeight ? r.top - 4 - lista.offsetHeight : abaixo}px`;
    marcar(-1);
  };
  const campo = el('input', {
    placeholder: 'Adicionar grupo',
    maxLength: 50,
    autocomplete: 'off',
    role: 'combobox',
    ariaExpanded: 'false',
    ...props,
    onfocus: () => abrir(''),
    onclick: () => { if (lista.hidden) abrir(''); },
    oninput: () => abrir(campo.value),
    onblur: () => {
      fechar();
      aoConfirmar();
    },
    onkeydown: (e) => {
      if (e.isComposing) return;
      const passo = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (passo) {
        e.preventDefault();
        if (lista.hidden) abrir('');
        const total = lista.children.length;
        if (!lista.hidden) marcar(marcada < 0 && passo < 0 ? total - 1 : (marcada + passo + total) % total);
      } else if (e.key === 'Enter' && !lista.hidden && marcada >= 0) escolher(lista.children[marcada].textContent);
      else onkeydown(e);
    },
  });
  campo.setAttribute('aria-controls', 'sugestoes');
  return campo;
}

function campoGrupo(nota) {
  if (nota.pai) {
    return grupoDe(nota) && el('span', { className: 'etiqueta', title: 'Grupo da nota principal' }, icone('grupo'), grupoDe(nota));
  }
  const campo = entradaGrupo({
    value: grupoDe(nota),
    ariaLabel: `Grupo de ${nome(nota)}`,
    aoConfirmar: () => {
      if (campo.value.trim() !== grupoDe(nota)) definirGrupo(nota, campo.value);
      campo.value = grupoDe(nota);
    },
    onkeydown: (e) => {
      if (!['Enter', 'Escape'].includes(e.key)) return;
      if (e.key === 'Escape') campo.value = grupoDe(nota);
      campo.blur();
    },
  });
  return el('label', { className: 'etiqueta', title: 'Grupo da nota' }, icone('grupo'), campo);
}

function cartao(nota, mostrarPai) {
  const corpo = el('div', { className: 'corpo' });
  if (nota.diagrama) corpo.append(miniatura(nota.diagrama) ?? '');
  else {
    for (const l of interpretar(nota.html).children) {
      if (l.textContent.trim() || l.querySelector('img')) corpo.append(document.importNode(l, true));
      if (corpo.children.length === 8) break;
    }
  }
  const pai = mostrarPai && notas.get(nota.pai);
  const rodape = [mostrarPai && grupoDe(nota), pai && `em ${nome(pai)}`, progresso(nota), formatoCurto.format(nota.alterada)];
  return el('div', {
    className: 'cartao',
    tabIndex: 0,
    role: 'button',
    onclick: () => ir('nota', nota.id),
    onkeydown: (e) => {
      if (e.key === 'Enter') ir('nota', nota.id);
      else teclaNaNota(e, nota);
    },
  }, el('strong', { textContent: nome(nota) }), corpo,
  el('footer', { textContent: rodape.filter(Boolean).join(' · ') }));
}

// Os cartões entram em lotes conforme a rolagem. Cada lote tem as próprias colunas, para os anteriores não mudarem de lugar.
function cascata(lista) {
  const caixa = el('div');
  const fim = el('div');
  let prontos = 0;
  const acrescentar = () => {
    fim.before(el('div', { className: 'cascata' }, ...lista.slice(prontos, prontos + LOTE).map((n) => cartao(n, true))));
    prontos += LOTE;
  };
  caixa.append(fim);
  do acrescentar(); while (prontos < Math.min(estado.cartoes, lista.length));
  const observador = new IntersectionObserver((entradas) => {
    if (!entradas.at(-1).isIntersecting) return;
    observador.disconnect();
    if (prontos >= lista.length) return;
    acrescentar();
    estado.cartoes = prontos;
    observador.observe(fim);
  }, { root: $('conteudo'), rootMargin: '1000px' });
  observador.observe(fim);
  return caixa;
}

function vistaCascata() {
  const lista = visiveis().sort((a, b) => b.alterada - a.alterada);
  return el('div', { className: 'larga' },
    el('h1', { textContent: 'Cascata' }),
    filtroGrupos(),
    lista.length
      ? cascata(lista)
      : el('p', { className: 'vazia', textContent: estado.grupo === null ? `Nenhuma nota ainda. Crie a primeira com ${toque ? '+ Nova' : 'Ctrl+N'}.` : 'Nenhuma nota neste grupo.' }));
}

function vistaDiagramas() {
  const lista = visiveis().filter((n) => n.diagrama).sort((a, b) => b.alterada - a.alterada);
  return el('div', { className: 'larga' },
    el('h1', { textContent: 'Diagramas' }),
    filtroGrupos(),
    lista.length
      ? cascata(lista)
      : el('p', { className: 'vazia', textContent: estado.grupo === null ? 'Nenhum diagrama ainda.' : 'Nenhum diagrama neste grupo.' }),
    el('button', { className: 'criar', textContent: '+ Novo diagrama', onclick: () => criarDiagrama(null, estado.grupo ?? '') }));
}

function linhaTarefa(tarefa, comOrigem) {
  return el('div', { className: 'linha' },
    el('button', {
      className: `caixa${tarefa.feita ? ' feita' : ''}`,
      textContent: tarefa.feita ? '✓' : '',
      ariaLabel: `${tarefa.feita ? 'Reabrir' : 'Concluir'}: ${tarefa.texto}`,
      onclick: () => alternarTarefa(tarefa),
    }),
    el('span', { className: 'texto', textContent: tarefa.texto }),
    comOrigem ? el('button', {
      className: 'origem',
      textContent: nome(tarefa.nota),
      onclick: () => ir('nota', tarefa.nota.id),
    }) : null);
}

function vistaAtividades() {
  const comAbertas = visiveis()
    .map((n) => [n, analisar(n).tarefas.filter((t) => !t.feita)])
    .filter(([, t]) => t.length)
    .sort(([a], [b]) => b.alterada - a.alterada);
  const feitas = visiveis().flatMap((n) => analisar(n).tarefas).filter((t) => t.feita)
    .sort((a, b) => b.feita - a.feita);
  const dias = Map.groupBy(feitas, (t) => chaveDia(t.feita));
  const hoje = chaveDia(Date.now());

  const rapida = el('input', {
    className: 'rapida',
    placeholder: `Nova atividade para hoje${toque ? '' : '. Enter para adicionar'}`,
    enterKeyHint: 'done',
    ariaLabel: 'Nova atividade para hoje',
    onkeydown: (e) => {
      if (e.key === 'Enter') adicionar();
    },
  });
  const grupoRapida = entradaGrupo({
    className: 'grupo-rapida',
    placeholder: 'Grupo (opcional)',
    ariaLabel: 'Grupo da nova atividade',
    value: estado.grupoNovo,
    aoConfirmar: () => { estado.grupoNovo = grupoRapida.value; },
    aoEscolher: () => rapida.focus(),
    onkeydown: (e) => {
      if (e.key === 'Enter') adicionar();
    },
  });
  const adicionar = () => {
    if (!rapida.value.trim()) return rapida.focus();
    const texto = rapida.value.trim();
    rapida.value = '';
    estado.grupoNovo = nomeGrupo(grupoRapida.value);
    if (estado.grupo !== null) estado.grupo = estado.grupoNovo;
    anotarHoje(texto, estado.grupoNovo);
    document.querySelector('.rapida').focus();
  };
  const pagina = el('div', { className: 'pagina' }, el('h1', { textContent: 'Atividades' }), filtroGrupos() ?? '',
    el('div', { className: 'nova-atividade' }, rapida, grupoRapida),
    el('h2', { textContent: 'Pendentes' }));
  if (!comAbertas.length) {
    pagina.append(el('p', { className: 'vazia', textContent: estado.grupo === null ? 'Nada pendente. As tarefas de todas as notas aparecem aqui.' : 'Nada pendente neste grupo.' }));
  }
  comAbertas.forEach(([n, tarefas]) => pagina.append(
    el('div', { className: 'origem-nota' },
      el('h3', {}, el('button', { textContent: nome(n), onclick: () => ir('nota', n.id) })), campoGrupo(n)),
    ...tarefas.map((t) => linhaTarefa(t, false)),
  ));
  if (dias.size) pagina.append(el('h2', { textContent: 'Concluídas' }));
  [...dias].slice(0, estado.dias).forEach(([dia, tarefas]) => pagina.append(
    el('h3', { textContent: `${dia === hoje ? 'Hoje' : formatoDia.format(tarefas[0].feita)} (${tarefas.length})` }),
    ...tarefas.map((t) => linhaTarefa(t, true)),
  ));
  if (dias.size > estado.dias) {
    pagina.append(el('button', {
      textContent: 'Mostrar dias anteriores',
      onclick: () => {
        estado.dias += 30;
        render();
      },
    }));
  }
  return pagina;
}

function vistaLixeira() {
  const lista = [...notas.values()].filter((n) => n.lixeira).sort((a, b) => b.lixeira - a.lixeira);
  const excluir = async (alvos, mensagem) => {
    if (!await confirmar(mensagem, 'As subnotas e as imagens vão junto. Não é possível desfazer.', 'Excluir')) return;
    await apagar(alvos);
    render();
  };
  return el('div', { className: 'pagina' },
    el('h1', { textContent: 'Lixeira' }),
    lista.length
      ? botaoExcluir('Esvaziar lixeira', { onclick: () => excluir(lista, 'Excluir tudo que está na lixeira?') })
      : el('p', { className: 'vazia', textContent: 'A lixeira está vazia.' }),
    ...lista.map((n) => el('div', { className: 'linha' },
      el('span', { className: 'texto', textContent: nome(n) }),
      el('button', {
        textContent: 'Restaurar',
        onclick: () => {
          restaurar(n);
          render();
        },
      }),
      botaoExcluir('Excluir', { onclick: () => excluir([n], `Excluir "${nome(n)}" definitivamente?`) }))));
}

function vistaNota() {
  const nota = notas.get(estado.id);
  const titulo = el('input', {
    className: 'titulo',
    value: nota.titulo,
    placeholder: 'Sem título',
    ariaLabel: 'Título',
    oninput: (e) => {
      nota.titulo = titulo.value;
      gravar(nota, true, digitacao(e));
    },
    onkeydown: (e) => {
      if (e.key !== 'Enter' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      if (editor) cursorNoInicio(editor.firstElementChild);
      else document.querySelector('.quadro .diagrama').focus();
    },
  });

  const ferramenta = (texto, dica, acao) => el('button', {
    textContent: texto,
    title: dica,
    onmousedown: (e) => e.preventDefault(),
    onclick: acao,
  });
  const trilha = el('div', { className: 'trilha' }, ...ancestrais(nota).flatMap((n) => [
    el('button', { textContent: nome(n), onclick: () => ir('nota', n.id) }), '/']));
  const situacao = el('span', { className: 'estado', textContent: pendentes.has(nota.id) ? 'Salvando…' : 'Salvo' });
  const excluir = botaoExcluir('Excluir', {
    title: 'Mover para a lixeira',
    onmousedown: (e) => e.preventDefault(),
    onclick: () => descartar(nota),
  });

  const moverNota = toque ? ferramenta('Mover', 'Mudar a posição ou a nota principal', () => dialogoMover(nota)) : null;

  if (nota.diagrama) {
    const { quadro, adicionar, remover, desfazerItem, refazerItem, recarregar, enquadrar, exportar } = criarQuadro(nota);
    recarregarQuadro = recarregar;
    return el('div', { className: 'pagina-diagrama' }, trilha, titulo, campoGrupo(nota), el('div', { className: 'barra' },
      ferramenta('+ Caixa', 'Adicionar caixa. Também dá para clicar duas vezes na área', () => adicionar('retangulo')),
      ferramenta('+ Decisão', 'Adicionar losango de decisão', () => adicionar('losango')),
      ferramenta('+ Início/fim', 'Adicionar elipse de início ou fim', () => adicionar('elipse')),
      ferramenta('Remover item', 'Remover o item selecionado (Delete)', remover),
      ferramenta('Desfazer', 'Desfazer (Ctrl+Z). Ctrl+Shift+Z refaz', desfazerItem),
      toque ? ferramenta('Refazer', 'Refazer', refazerItem) : null,
      ferramenta('Enquadrar', 'Mostrar o diagrama inteiro. Ctrl+roda do mouse muda o zoom', enquadrar),
      ferramenta('Exportar', 'Salvar o diagrama como imagem PNG', exportar),
      moverNota, situacao, excluir), quadro);
  }

  editor = criarEditor(nota);
  const barra = el('div', { className: 'barra' },
    ferramenta('Checklist', 'Transformar as linhas em checklist (Ctrl+L)', () => aplicarTipo('tarefa')),
    ferramenta('Lista', 'Lista simples (Ctrl+Shift+L)', () => aplicarTipo('lista')),
    ferramenta('Título', 'Título de seção (Ctrl+H)', () => aplicarTipo('titulo')),
    ferramenta('Imagem', 'Inserir imagem. Também dá para colar ou arrastar', escolherImagem),
    ...(toque ? [
      ferramenta('⇤', 'Diminuir o recuo', () => recuar(linhasSelecionadas(), -1)),
      ferramenta('⇥', 'Aumentar o recuo', () => recuar(linhasSelecionadas(), 1)),
      ferramenta('Desfazer', 'Desfazer', desfazer),
      ferramenta('Refazer', 'Refazer', refazer),
    ] : []),
    controleZoom(), moverNota, situacao, excluir);

  const sub = filhas(nota.id);
  return el('div', { className: 'pagina' },
    trilha, titulo, campoGrupo(nota), barra, editor,
    el('h2', { textContent: 'Subnotas' }),
    el('div', { className: 'cascata' }, ...sub.map((n) => cartao(n, false))),
    el('button', { className: 'criar', textContent: '+ Subnota', title: 'Ctrl+Shift+N', onclick: () => criarEAbrir(nota.id) }),
    el('button', { className: 'criar', textContent: '+ Diagrama', onclick: () => criarDiagrama(nota.id) }));
}

/* Editor: cada linha é um <div>; o tipo, o nível e a conclusão ficam em atributos data-*. */

const digitacao = (e) => ({ tipo: e.inputType, novo: e.data === ' ' || e.inputType === 'insertParagraph' });

function criarEditor(nota) {
  const ed = el('div', { className: 'corpo editor', contentEditable: 'true', innerHTML: nota.html, spellcheck: false });
  ed.setAttribute('role', 'textbox');
  ed.setAttribute('aria-multiline', 'true');
  ed.setAttribute('aria-label', 'Conteúdo da nota');
  let feitasAntes = new Set();

  const sincronizar = () => {
    ed.classList.toggle('vazio', ed.children.length === 1 && !ed.textContent && !ed.querySelector('img, [data-tipo]'));
    nota.html = ed.innerHTML;
    if (ed === editor) atualizarLocalizar();
  };
  ed.sincronizar = (digitado) => {
    sincronizar();
    gravar(nota, true, digitado);
  };
  // Repõe o conteúdo e deixa o cursor onde ele mudou.
  ed.restaurar = (htmlAntes) => {
    const antigas = [...interpretar(htmlAntes).children];
    ed.innerHTML = nota.html;
    normalizar(ed);
    sincronizar();
    const linhas = [...ed.children];
    const { comeco, fim } = iguaisNasPontas(linhas.map((l) => l.outerHTML), antigas.map((l) => l.outerHTML));
    const trecho = (lista) => lista.slice(comeco, lista.length - fim).map((l) => l.textContent).join('\n');
    const novo = trecho(linhas);
    const ultima = linhas.length - fim - 1;
    let indice = Math.max(0, Math.min(comeco, ultima));
    let resto = comeco > ultima ? Infinity : novo.length - iguaisNasPontas(novo, trecho(antigas)).fim;
    while (indice < ultima && resto > linhas[indice].textContent.length) resto -= linhas[indice++].textContent.length + 1;
    const linha = linhas[indice];
    ed.focus();
    porCursor(linha, resto);
    linha.scrollIntoView({ block: 'nearest' });
  };
  normalizar(ed);
  sincronizar();

  ed.addEventListener('beforeinput', (e) => {
    if (editarAgrupadas(e)) return e.preventDefault();
    feitasAntes = new Set(ed.querySelectorAll('[data-feita]'));
    // O teclado virtual nem sempre informa a tecla no keydown.
    if (!toque || !e.cancelable || e.isComposing || !['insertParagraph', 'deleteContentBackward'].includes(e.inputType)) return;
    if (sairDoTipo(linhasSelecionadas()[0], e.inputType === 'insertParagraph')) e.preventDefault();
  });
  ed.addEventListener('input', (e) => {
    normalizar(ed);
    let converteu = false;
    if (!e.inputType.startsWith('history')) {
      // O navegador copia os atributos ao dividir a linha; a nova não nasce concluída.
      ed.querySelectorAll('[data-feita]').forEach((l) => { if (!feitasAntes.has(l)) delete l.dataset.feita; });
      ed.querySelectorAll('[style]').forEach((n) => n.removeAttribute('style'));
      const linha = linhasSelecionadas()[0];
      if (e.inputType === 'insertParagraph' && linha?.dataset.tipo === 'titulo') delete linha.dataset.tipo;
      if (e.data === ' ' && linha && !linha.dataset.tipo) converteu = atalhoDigitado(linha);
    }
    ed.sincronizar(converteu ? null : digitacao(e));
  });
  ed.addEventListener('keydown', teclaNoEditor);
  // O espaço da caixa de marcação é o recuo do texto da linha.
  const tarefaMarcada = (e) => {
    const linha = e.target.closest('[data-tipo="tarefa"]');
    return linha && e.clientX - linha.getBoundingClientRect().left <= (parseFloat(getComputedStyle(linha).paddingLeft) - 4) * (linha.currentCSSZoom ?? 1) ? linha : null;
  };
  // Concluir uma tarefa ou ampliar uma imagem não deve abrir o teclado virtual.
  if (toque) ed.addEventListener('mousedown', (e) => { if (e.target.tagName === 'IMG' || tarefaMarcada(e)) e.preventDefault(); });
  ed.addEventListener('click', (e) => {
    if (e.target.tagName === 'IMG') return ampliar(e.target.src);
    const linha = tarefaMarcada(e);
    if (!linha) return;
    alternarLinha(linha);
    ed.sincronizar();
  });
  ed.addEventListener('paste', (e) => {
    e.preventDefault();
    const arquivos = imagensDe(e.clipboardData);
    const texto = e.clipboardData.getData('text/plain');
    if (colarNasAgrupadas(texto)) return;
    const proprias = [...interpretar(e.clipboardData.getData('text/html')).querySelectorAll('img[src^="nota://"]')];
    if (texto.trim()) document.execCommand('insertText', false, texto.replace(/\r\n?/g, '\n'));
    else if (proprias.length) proprias.forEach((i) => inserirImagem(i.getAttribute('src').split('/').pop()));
    else if (arquivos.length) guardarImagens(arquivos);
  });
  ed.addEventListener('drop', (e) => {
    e.preventDefault();
    const arquivos = imagensDe(e.dataTransfer);
    const texto = e.dataTransfer.getData('text/plain');
    const ponto = document.caretPositionFromPoint(e.clientX, e.clientY);
    if (ponto && ed.contains(ponto.offsetNode)) getSelection().collapse(ponto.offsetNode, ponto.offset);
    if (arquivos.length) guardarImagens(arquivos);
    else if (texto && !arrastada) {
      ed.focus();
      document.execCommand('insertText', false, texto);
    }
  });
  // Arrastar conteúdo de dentro do editor o duplicaria, já que o drop é tratado aqui.
  ed.addEventListener('dragstart', (e) => e.preventDefault());
  return ed;
}

function normalizar(ed) {
  if (!ed.childNodes.length || (ed.childNodes.length === 1 && ed.firstChild.nodeName === 'BR')) {
    ed.innerHTML = '<div><br></div>';
    if (ed.isConnected) cursorNoInicio(ed.firstElementChild);
    return;
  }
  [...ed.childNodes].filter((n) => n.nodeName !== 'DIV').forEach((n) => {
    const selecao = getSelection();
    const { anchorNode, anchorOffset } = selecao;
    const linha = el('div');
    n.replaceWith(linha);
    linha.append(n);
    if (anchorNode && linha.contains(anchorNode)) selecao.collapse(anchorNode, anchorOffset);
  });
}

function cursorNoInicio(linha) {
  editor?.focus();
  getSelection().collapse(linha, 0);
}

// Posição do cursor em número da linha e em caracteres dentro dela, para repô-lo depois de redesenhar.
function lerCursor() {
  const linha = linhasSelecionadas()[0];
  if (!linha) return null;
  const { startContainer, startOffset } = getSelection().getRangeAt(0);
  const faixa = document.createRange();
  faixa.setStart(linha, 0);
  if (linha.contains(startContainer)) faixa.setEnd(startContainer, startOffset);
  return { indice: [...editor.children].indexOf(linha), posicao: faixa.toString().length };
}

function porCursor(linha, posicao) {
  getSelection().selectAllChildren(linha);
  getSelection().collapseToEnd();
  const textos = document.createTreeWalker(linha, NodeFilter.SHOW_TEXT);
  while (textos.nextNode()) {
    const no = textos.currentNode;
    if (posicao <= no.length) return getSelection().collapse(no, posicao);
    posicao -= no.length;
  }
}

function linhasSelecionadas() {
  const selecao = getSelection();
  if (!editor || !selecao.rangeCount || !editor.contains(selecao.anchorNode)) return [];
  const faixa = selecao.getRangeAt(0);
  const linhaDe = (no, posicao) => {
    if (no === editor) return editor.childNodes[Math.min(posicao, editor.childNodes.length - 1)];
    let linha = no;
    while (linha && linha.parentNode !== editor) linha = linha.parentNode;
    return linha;
  };
  const ultima = linhaDe(faixa.endContainer, faixa.endOffset);
  const linhas = [];
  for (let l = linhaDe(faixa.startContainer, faixa.startOffset) ?? editor.firstChild; l; l = l.nextSibling) {
    if (l.nodeType === Node.ELEMENT_NODE) linhas.push(l);
    if (l === ultima) break;
  }
  // intersectsNode é lento em notas longas; só as pontas podem ficar fora da seleção.
  return linhas.filter((l, i) => (i > 0 && i < linhas.length - 1) || faixa.intersectsNode(l));
}

function alternarLinha(linha) {
  if (linha.dataset.feita) delete linha.dataset.feita;
  else linha.dataset.feita = Date.now();
}

function definirTipo(linha, tipo) {
  if (tipo !== 'tarefa') delete linha.dataset.feita;
  if (tipo) linha.dataset.tipo = tipo;
  else delete linha.dataset.tipo;
}

function aplicarTipo(tipo) {
  if (!linhasSelecionadas().length) cursorNoInicio(editor.lastElementChild);
  const linhas = linhasSelecionadas();
  const remover = linhas.every((l) => l.dataset.tipo === tipo);
  linhas.forEach((l) => definirTipo(l, remover ? null : tipo));
  editor.sincronizar();
}

function atalhoDigitado(linha) {
  const selecao = getSelection();
  const faixa = document.createRange();
  faixa.setStart(linha, 0);
  faixa.setEnd(selecao.anchorNode, selecao.anchorOffset);
  const prefixo = faixa.toString().replace(/\u00a0/g, ' ');
  const tipo = /^\[ ?\] $/.test(prefixo) ? 'tarefa' : /^[-*] $/.test(prefixo) ? 'lista' : prefixo === '# ' ? 'titulo' : null;
  if (!tipo) return false;
  selecao.removeAllRanges();
  selecao.addRange(faixa);
  document.execCommand('delete');
  const atual = linhasSelecionadas()[0];
  if (atual) definirTipo(atual, tipo);
  return true;
}

function noInicioDaLinha(linha) {
  const selecao = getSelection();
  if (!selecao.isCollapsed) return false;
  const faixa = document.createRange();
  faixa.setStart(linha, 0);
  faixa.setEnd(selecao.anchorNode, selecao.anchorOffset);
  return !faixa.toString() && !faixa.cloneContents().querySelector('img');
}

function definirNivel(linha, nivel) {
  if (nivel) linha.dataset.nivel = nivel;
  else delete linha.dataset.nivel;
}

function recuar(linhas, passo) {
  linhas.forEach((l) => definirNivel(l, Math.max(0, Math.min(4, (Number(l.dataset.nivel) || 0) + passo))));
  if (linhas.length) editor.sincronizar();
}

// Enter na linha vazia, ou Backspace no começo dela, tira primeiro o recuo e depois o tipo.
function sairDoTipo(linha, enter) {
  const nivel = Number(linha?.dataset.nivel) || 0;
  if (!nivel && !linha?.dataset.tipo) return false;
  if (enter ? linha.textContent || linha.querySelector('img') : !noInicioDaLinha(linha)) return false;
  if (nivel) definirNivel(linha, nivel - 1);
  else definirTipo(linha, null);
  editor.sincronizar();
  return true;
}

function teclaNoEditor(e) {
  const linhas = linhasSelecionadas();
  const linha = linhas[0];
  if (!linha || e.isComposing) return;
  const ctrl = e.ctrlKey && !e.altKey;
  const tecla = e.key.toLowerCase();

  if (!toque && ctrl && tecla === 'd') {
    e.preventDefault();
    return selecionarOcorrencia(e.shiftKey);
  }
  if (!toque && e.altKey && !e.ctrlKey && !e.shiftKey && ['arrowup', 'arrowdown'].includes(tecla)) {
    e.preventDefault();
    return moverLinhas(linhas, tecla === 'arrowup', e.repeat);
  }
  if (tecla === 'escape') {
    if (varias()) {
      getSelection().collapseToEnd();
      desagrupar();
    } else fecharLocalizar();
    return;
  }
  // Com várias ocorrências, quem trata essas teclas é o beforeinput.
  if (varias() && !ctrl && ['enter', 'backspace'].includes(tecla)) return;
  if (ctrl && tecla === 'enter') {
    linhas.filter((l) => l.dataset.tipo === 'tarefa').forEach(alternarLinha);
  } else if (ctrl && tecla === 'l') {
    aplicarTipo(e.shiftKey ? 'lista' : 'tarefa');
  } else if (ctrl && tecla === 'h') {
    aplicarTipo('titulo');
  } else if (tecla === 'tab') {
    e.preventDefault();
    return recuar(linhas, e.shiftKey ? -1 : 1);
  } else if ((tecla === 'enter' && !e.shiftKey) || tecla === 'backspace') {
    if (sairDoTipo(linha, tecla === 'enter')) e.preventDefault();
    return;
  } else return;
  e.preventDefault();
  editor.sincronizar();
}

/* Imagens */

const extensaoDe = (arquivo) => (arquivo.name.includes('.') ? arquivo.name.split('.').pop() : arquivo.type.split('/')[1]).toLowerCase();
const imagensDe = (transferencia) => [...transferencia.files].filter((f) => f.type.startsWith('image/'));

async function guardarImagens(arquivos) {
  const alvo = editor;
  const selecao = getSelection();
  const faixa = alvo.contains(selecao.anchorNode) ? selecao.getRangeAt(0).cloneRange() : null;
  const nomes = [];
  for (const arquivo of arquivos) {
    try {
      nomes.push(await api.imagem(await arquivo.arrayBuffer(), extensaoDe(arquivo)));
    } catch {
      avisar(`Não foi possível inserir "${arquivo.name}". Use PNG, JPG, GIF, WebP, BMP, SVG ou AVIF.`);
    }
  }
  if (!nomes.length || editor !== alvo) return;
  alvo.focus();
  if (faixa) {
    selecao.removeAllRanges();
    selecao.addRange(faixa);
  } else {
    selecao.selectAllChildren(alvo.lastElementChild);
    selecao.collapseToEnd();
  }
  nomes.forEach(inserirImagem);
}

function inserirImagem(nomeArquivo) {
  document.execCommand('insertHTML', false, `<img src="nota://imagem/${nomeArquivo}" alt="">`);
  document.execCommand('insertParagraph');
}

function escolherImagem() {
  $('arquivo').value = '';
  $('arquivo').click();
}
$('arquivo').onchange = () => guardarImagens([...$('arquivo').files]);

const ampliar = (src) => abrirDialogo({ titulo: 'Imagem', conteudo: [el('img', { src, alt: '' })], classe: 'imagem' });

/* Janela */

$('sugestoes').onmousedown = (e) => e.preventDefault();
$('conteudo').addEventListener('scroll', () => { $('sugestoes').hidden = true; });

document.addEventListener('dragover', (e) => {
  if (e.dataTransfer.types.includes('Files')) e.preventDefault();
});
document.addEventListener('drop', (e) => {
  e.preventDefault();
  if (!toque && estado.vista === 'arquivos' && e.dataTransfer.files.length) {
    abrirVarios([...e.dataTransfer.files].map(api.caminhoDe));
  }
});
window.addEventListener('focus', conferirArquivo);
document.addEventListener('keydown', (e) => {
  if (atalhoZoom(e)) return e.preventDefault();
  // Com um modal aberto, os atalhos agiriam no que está atrás dele.
  if (modalAberto()) return;
  if (estado.vista === 'arquivos') {
    if (e.key === 'F3') {
      e.preventDefault();
      return localizarTexto(e.shiftKey);
    }
    if (e.altKey && !e.ctrlKey && e.key.toLowerCase() === 'z') return alternarQuebra();
  }
  if (e.key === 'F3' && localizar) {
    e.preventDefault();
    return percorrerAchadas(e.shiftKey ? -1 : 1);
  }
  if (e.target === document.body && estado.vista === 'nota') teclaNaNota(e, notas.get(estado.id));
  if (atalhoDaJanela(e)) return e.preventDefault();
  if (!e.ctrlKey || e.altKey) return;
  const tecla = e.key.toLowerCase();
  if (atalhoArquivo(tecla, e.shiftKey)) return e.preventDefault();
  if (tecla === 'n') criarEAbrir(e.shiftKey && estado.vista === 'nota' ? estado.id : null);
  else if (tecla === 'f' && !e.shiftKey && editor && !toque) abrirLocalizar();
  else if (tecla === 'k' || tecla === 'f') {
    recolherLateral(false);
    $('busca').select();
  }
  else if (tecla === 'z' || tecla === 'y') {
    // Os outros campos de texto usam o desfazer do próprio navegador.
    const campo = document.activeElement;
    if (campo.matches('input:not(.titulo), textarea') && (campo.value || !campo.matches('.rapida'))) return;
    if (tecla === 'y' || e.shiftKey) refazer();
    else desfazer();
  }
  else return;
  e.preventDefault();
});

const LARGURA_MINIMA = 200;
function definirLargura(largura) {
  const nova = Math.round(Math.max(LARGURA_MINIMA, Math.min(largura, innerWidth / 2)));
  document.body.style.setProperty('--largura-lateral', `${nova}px`);
  localStorage.larguraLateral = nova;
  if (agrupadas) desenharCursores();
}

function iniciarDivisor() {
  const divisor = $('divisor');
  if (localStorage.larguraLateral) document.body.style.setProperty('--largura-lateral', `${localStorage.larguraLateral}px`);
  // Sem isso, o clique tiraria o foco do texto e o arraste selecionaria a página.
  divisor.onmousedown = (e) => e.preventDefault();
  divisor.onpointerdown = (e) => {
    if (e.button !== 0) return;
    const folga = $('lateral').offsetWidth - e.clientX;
    divisor.setPointerCapture(e.pointerId);
    divisor.onpointermove = (m) => definirLargura(m.clientX + folga);
  };
  divisor.onlostpointercapture = () => { divisor.onpointermove = null; };
  divisor.ondblclick = () => {
    document.body.style.removeProperty('--largura-lateral');
    localStorage.removeItem('larguraLateral');
    if (agrupadas) desenharCursores();
  };
  divisor.onkeydown = (e) => {
    if (e.ctrlKey || e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    definirLargura($('lateral').offsetWidth + (e.key === 'ArrowLeft' ? -16 : 16));
  };
}
if (!toque) iniciarDivisor();

$('nova').onclick = () => (estado.vista === 'arquivos' ? fecharPasta() : criarEAbrir(null));
const temaEscuro = matchMedia('(prefers-color-scheme: dark)');
const escuro = () => (document.documentElement.style.colorScheme || (temaEscuro.matches ? 'dark' : 'light')) === 'dark';
function renderTema() {
  const proximo = escuro() ? 'claro' : 'escuro';
  $('tema').replaceChildren(icone(proximo), `Modo ${proximo}`);
}
temaEscuro.onchange = renderTema;
renderTema();
$('tema').onclick = () => api.alternarTema();
$('sincronia').prepend(icone('sincronia'));
$('sincronia').onclick = abrirSincronia;
$('pasta').prepend(icone('pasta'));
$('pasta').onclick = () => api.abrirPasta();
let relogioBusca = null;
$('busca').oninput = () => {
  clearTimeout(relogioBusca);
  relogioBusca = setTimeout(renderLateral, 150);
};
$('busca').onkeydown = (e) => {
  if (e.key === 'Enter') {
    renderLateral();
    if (estado.vista !== 'arquivos') document.querySelector('#arvore .item')?.click();
    else if (linhas.length) abrirLinha(linhas[0], true);
    else abrirAoAchar = true;
  }
  if (e.key === 'Escape') {
    $('busca').value = '';
    renderLateral();
  }
};

document.execCommand('defaultParagraphSeparator', false, 'div');
api.aoMudar(receberMudanca);
api.aoAbrirArquivo((caminho) => abrirArquivo(caminho, true));
iniciarExplorador();
aplicarQuebra();
api.carregar().then(({ notas: lista, falhas }) => {
  lista.forEach((n) => notas.set(n.id, n));
  // Uma nota cujo pai não pôde ser lido volta para a raiz em vez de sumir da lista.
  notas.forEach((n) => { if (n.pai && !notas.has(n.pai)) n.pai = null; });
  notas.forEach((n) => registrar(n));
  if (localStorage.modo === 'arquivos') estado.vista = 'arquivos';
  render();
  if (falhas.length) avisar(`Não foi possível ler: ${falhas.join(', ')}. Os arquivos continuam na pasta dos dados.`);
  iniciarSincronia(falhas);
});
