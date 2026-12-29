/* Modo Arquivos: abas e editor de arquivos de texto do aparelho, sem passar pelas notas nem pela sincronização.
   O "caminho" é o do arquivo no desktop e o endereço content:// no Android. */

const LIMITE_RECENTES = 30;
const NOME_QUEBRA = { '\r\n': 'CRLF', '\n': 'LF', '\r': 'CR' };
let recentes = JSON.parse(localStorage.recentes || '[]');
// Cada aba é um arquivo aberto. As abas da última vez são lidas só quando mostradas (texto nulo até lá);
// o que não foi salvo volta do rascunho.
const abertos = new Map(JSON.parse(localStorage.abas || '[]').map((a) => [a.caminho, { ...a, texto: null, original: null }]));
JSON.parse(localStorage.rascunhos || '[]').forEach((a) => abertos.set(a.caminho, { ...a, original: null, fixa: true }));
let notasAntes = { vista: 'atividades', id: null };
let relogioRascunhos = null;
let ultimaAbertura = 0;
let tela = null;

// Ler o campo a cada tecla pesa em arquivos grandes: "digitado" indica que o texto ainda não foi lido dele.
function lerCampo(arquivo) {
  if (!arquivo.digitado) return;
  arquivo.digitado = false;
  arquivo.texto = arquivo.campo.value;
}
const mudou = (arquivo) => Boolean(arquivo.digitado) || arquivo.texto !== arquivo.original;
const naoSalvo = (caminho) => abertos.has(caminho) && mudou(abertos.get(caminho));

// Devolve false se os rascunhos não couberem no armazenamento.
function guardarRascunhos() {
  clearTimeout(relogioRascunhos);
  abertos.forEach(lerCampo);
  const lista = [...abertos.values()].filter(mudou)
    .map(({ caminho, nome, texto, codificacao, quebra, alterado }) => ({ caminho, nome, texto, codificacao, quebra, alterado }));
  try {
    localStorage.rascunhos = JSON.stringify(lista);
    return true;
  } catch {
    return false;
  }
}

function guardarAbas() {
  localStorage.abas = JSON.stringify([...abertos.values()].map(({ caminho, nome, fixa }) => ({ caminho, nome, fixa })));
  localStorage.arquivoAtivo = estado.arquivo ?? '';
}

function lembrar({ caminho, nome, pasta }) {
  recentes = [{ caminho, nome, pasta }, ...recentes.filter((r) => r.caminho !== caminho)].slice(0, LIMITE_RECENTES);
  localStorage.recentes = JSON.stringify(recentes);
}

function esquecer(caminho) {
  recentes = recentes.filter((r) => r.caminho !== caminho);
  localStorage.recentes = JSON.stringify(recentes);
  if (abertos.has(caminho)) removerAba(caminho);
  else if (estado.vista === 'arquivos') render();
}

function trocarCaminhos(trocar, renomeado) {
  const lista = [...abertos.values()];
  abertos.clear();
  lista.forEach((a) => {
    a.caminho = trocar(a.caminho);
    if (a.caminho === renomeado.caminho) a.nome = renomeado.nome;
    abertos.set(a.caminho, a);
    if (a.pagina) preencherSituacao(a);
  });
  recentes = recentes.map((r) => {
    const caminho = trocar(r.caminho);
    return { ...r, caminho, nome: caminho === renomeado.caminho ? renomeado.nome : r.nome };
  });
  localStorage.recentes = JSON.stringify(recentes);
  if (estado.arquivo) estado.arquivo = trocar(estado.arquivo);
  guardarAbas();
  guardarRascunhos();
}

function trocarModo(modo) {
  if (modo === 'arquivos') {
    if (estado.vista !== 'arquivos') {
      $('busca').value = '';
      ir('arquivos');
    }
    if (toque && !estado.arquivo && !localStorage.arquivoAtivo) abrirMenu(true);
    return;
  }
  if (estado.vista !== 'arquivos') return;
  $('busca').value = '';
  const { vista, id } = notasAntes;
  if (id && (!notas.has(id) || naLixeira(notas.get(id)))) ir('cascata');
  else ir(vista, id);
}

async function carregarArquivo(caminho) {
  const rotulo = (abertos.get(caminho) ?? recentes.find((r) => r.caminho === caminho))?.nome ?? 'o arquivo';
  let lido;
  try {
    lido = await api.lerArquivo(caminho, 0);
  } catch {
    avisar(`Não foi possível abrir ${rotulo}. Ele pode ter sido movido, excluído ou estar sem permissão.`, 'Tirar da lista', () => esquecer(caminho));
    return null;
  }
  if (lido.pasta) {
    abrirPasta({ caminho, nome: lido.nome });
    return null;
  }
  if (lido.grande) {
    avisar(`${lido.nome} é grande demais para abrir aqui.`);
    return null;
  }
  const conteudo = decodificar(lido.conteudo);
  if (!conteudo) {
    avisar(`${lido.nome} não parece ser um arquivo de texto.`);
    return null;
  }
  return { caminho, nome: lido.nome, alterado: lido.alterado, ...conteudo, original: conteudo.texto };
}

// Sem fixar, a aba é provisória: dá lugar ao próximo arquivo aberto, a menos que seja editada.
async function abrirArquivo(caminho, fixar = false) {
  const abertura = ++ultimaAbertura;
  let arquivo = abertos.get(caminho);
  const naMemoria = arquivo?.texto != null;
  if (!naMemoria) {
    const lido = await carregarArquivo(caminho);
    if (!lido || abertura !== ultimaAbertura) return;
    arquivo = Object.assign(abertos.get(caminho) ?? {}, lido);
  }
  abertos.forEach((a, c) => {
    if (c === caminho || a.fixa || mudou(a)) return;
    a.pagina?.remove();
    abertos.delete(c);
  });
  if (fixar) arquivo.fixa = true;
  abertos.set(caminho, arquivo);
  lembrar(arquivo);
  estado.arquivo = caminho;
  guardarAbas();
  if (estado.vista === 'arquivos') render();
  else ir('arquivos');
  revelar(caminho);
  if (naMemoria) conferirArquivo();
  if (!toque) arquivo.campo.focus();
}

async function abrirVarios(caminhos) {
  for (const caminho of caminhos) await abrirArquivo(caminho, true);
}

async function escolherArquivo() {
  const caminho = await api.escolherArquivo().catch(() => avisar('Não foi possível abrir o seletor de arquivos.'));
  if (caminho) abrirArquivo(caminho, true);
}

function removerAba(caminho) {
  const caminhos = [...abertos.keys()];
  const posicao = caminhos.indexOf(caminho);
  abertos.get(caminho).pagina?.remove();
  abertos.delete(caminho);
  guardarRascunhos();
  if (estado.arquivo === caminho) {
    estado.arquivo = null;
    const vizinha = caminhos[posicao + 1] ?? caminhos[posicao - 1];
    if (vizinha) abrirArquivo(vizinha);
  }
  guardarAbas();
  if (estado.vista === 'arquivos') render();
}

async function fecharAba(caminho) {
  if (naoSalvo(caminho) && !await api.confirmar(`Fechar ${abertos.get(caminho).nome}?`,
    'As alterações não salvas serão perdidas.', 'Fechar')) return;
  if (abertos.has(caminho)) removerAba(caminho);
}

function conteudoDe(arquivo) {
  const conteudo = codificar(arquivo);
  if (conteudo) return conteudo;
  arquivo.codificacao = 'UTF-8';
  avisar(`${arquivo.nome} tem caracteres que não existem em ANSI e passa a ser UTF-8.`);
  return codificar(arquivo);
}

async function salvarArquivo(arquivo, substituir = false) {
  lerCampo(arquivo);
  if (arquivo.salvando || !mudou(arquivo)) return mostrarSituacaoArquivo(arquivo);
  arquivo.salvando = true;
  const { texto } = arquivo;
  try {
    const { conflito, alterado } = await api.gravarArquivo(arquivo.caminho, conteudoDe(arquivo), substituir ? 0 : arquivo.alterado);
    if (conflito) {
      arquivo.salvando = false;
      if (await api.confirmar(`${arquivo.nome} mudou fora do app`, 'Salvar agora substitui o que o outro programa gravou.', 'Substituir')) {
        await salvarArquivo(arquivo, true);
      }
      return;
    }
    Object.assign(arquivo, { original: texto, alterado });
    guardarRascunhos();
  } catch {
    avisar(`Não foi possível salvar ${arquivo.nome}. Confira a permissão ou use Salvar como.`);
  } finally {
    arquivo.salvando = false;
    mostrarSituacaoArquivo(arquivo);
  }
}

async function salvarArquivoComo(arquivo) {
  lerCampo(arquivo);
  const { texto, caminho: anterior } = arquivo;
  try {
    const novo = await api.gravarArquivoComo(conteudoDe(arquivo), anterior, arquivo.nome);
    if (!novo) return;
    abertos.delete(anterior);
    abertos.get(novo.caminho)?.pagina?.remove();
    Object.assign(arquivo, novo, { original: texto, fixa: true });
    abertos.set(arquivo.caminho, arquivo);
    if (estado.arquivo === anterior) estado.arquivo = arquivo.caminho;
    lembrar(arquivo);
    guardarAbas();
    guardarRascunhos();
  } catch {
    avisar(`Não foi possível salvar ${arquivo.nome}.`);
  } finally {
    mostrarSituacaoArquivo(arquivo);
  }
}

function trocarConteudo(arquivo, lido) {
  const { scrollTop, selectionStart } = arquivo.campo;
  Object.assign(arquivo, {
    digitado: false, texto: lido.texto, original: lido.texto, codificacao: lido.codificacao, quebra: lido.quebra, alterado: lido.alterado,
  });
  arquivo.campo.value = lido.texto;
  arquivo.campo.setSelectionRange(selectionStart, selectionStart);
  arquivo.campo.scrollTop = scrollTop;
  guardarRascunhos();
  mostrarSituacaoArquivo(arquivo);
}

async function descartarAlteracoes(arquivo) {
  if (!await api.confirmar(`Descartar as alterações em ${arquivo.nome}?`, 'O arquivo volta ao que está gravado.', 'Descartar')) return;
  const lido = await carregarArquivo(arquivo.caminho);
  if (lido) trocarConteudo(arquivo, lido);
}

async function tirarDaLista({ caminho, nome }) {
  if (naoSalvo(caminho)
    && !await api.confirmar(`Tirar ${nome} da lista?`, 'As alterações não salvas serão perdidas.', 'Tirar')) return;
  esquecer(caminho);
}

// Mostra o que outro programa gravou no arquivo à vista, desde que não haja edição local.
async function conferirArquivo() {
  const arquivo = abertos.get(estado.arquivo);
  if (estado.vista !== 'arquivos' || !arquivo?.campo || arquivo.salvando || mudou(arquivo)) return;
  const { alterado } = arquivo;
  const lido = await api.lerArquivo(arquivo.caminho, alterado).catch(() => null);
  if (!lido?.conteudo || (lido.alterado && lido.alterado === alterado)) return;
  const conteudo = decodificar(lido.conteudo);
  if (!conteudo || arquivo.salvando || mudou(arquivo) || arquivo.alterado !== alterado) return;
  if (conteudo.texto === arquivo.texto) arquivo.alterado = lido.alterado;
  else trocarConteudo(arquivo, { ...conteudo, alterado: lido.alterado });
}

function atalhoArquivo(tecla, shift) {
  if (tecla === 'o') {
    if (shift) escolherPasta();
    else escolherArquivo();
    return true;
  }
  if (estado.vista !== 'arquivos') return false;
  const arquivo = abertos.get(estado.arquivo);
  if (tecla === 's') {
    if (arquivo && shift) salvarArquivoComo(arquivo);
    else if (arquivo) salvarArquivo(arquivo);
  } else if (tecla === 'p') {
    recolherLateral(false);
    $('busca').select();
  }
  else if (tecla === 'w') {
    if (arquivo) fecharAba(arquivo.caminho);
  } else if (tecla === 'tab') {
    const caminhos = [...abertos.keys()];
    const proxima = caminhos.at((caminhos.indexOf(estado.arquivo) + (shift ? -1 : 1)) % caminhos.length);
    if (proxima) abrirArquivo(proxima);
  } else if (tecla === 'f' && arquivo) abrirLocalizarTexto();
  else if (tecla === 'n') novoArquivo();
  // Fora do texto, Ctrl+Z desfaria uma mudança nas notas, que não estão à vista.
  else return 'zy'.includes(tecla) && !document.activeElement.matches('input, textarea');
  return true;
}

/* Telas */

function renderModo() {
  const emArquivos = estado.vista === 'arquivos';
  const botao = (modo, texto, atual) => el('button', {
    className: atual ? 'atual' : '',
    ariaPressed: String(atual),
    onclick: () => {
      if (toque && atual && modo === 'arquivos') abrirMenu(true);
      else trocarModo(modo);
    },
  }, icone(modo), texto);
  $('modo').replaceChildren(
    botao('notas', 'Notas', !emArquivos),
    botao('arquivos', [...abertos.keys()].some(naoSalvo) ? 'Arquivos •' : 'Arquivos', emArquivos),
  );
  $('menu').hidden = emArquivos;
  $('arvore').hidden = emArquivos;
  $('explorador').hidden = !emArquivos;
  $('ferramentas').hidden = !emArquivos;
  $('rotulo').textContent = emArquivos ? raizAberta?.nome ?? 'Recentes' : 'Notas';
  $('rotulo').title = emArquivos && !toque ? raizAberta?.caminho ?? '' : '';
  $('nova').hidden = emArquivos && !raizAberta;
  $('nova').textContent = emArquivos ? '×' : '+ Nova';
  $('nova').title = emArquivos ? 'Fechar a pasta' : 'Nova nota (Ctrl+N)';
  $('busca').placeholder = `${emArquivos ? 'Ir para arquivo' : 'Buscar'}${toque ? '' : emArquivos ? ' (Ctrl+P)' : ' (Ctrl+K)'}`;
  // No Android, a primeira renderização vem antes de o cabeçalho existir.
  if ($('nova-topo')) $('nova-topo').textContent = emArquivos ? 'Abrir' : '+ Nova';
}

// Fica ao lado do conteúdo das notas, só oculta: fora da página, os campos perderiam o histórico do desfazer.
function renderArquivos() {
  if (!tela) {
    tela = el('div', { className: 'tela-arquivos' }, el('div', { className: 'abas', role: 'tablist' }), barraLocalizar());
    document.querySelector('main').append(tela);
    if (raizAberta) abrirPasta(raizAberta);
    if (!estado.arquivo && abertos.has(localStorage.arquivoAtivo)) abrirArquivo(localStorage.arquivoAtivo);
  }
  const arquivo = abertos.get(estado.arquivo);
  tela.querySelector('.inicio')?.remove();
  if (arquivo && !arquivo.pagina) {
    arquivo.pagina = paginaArquivo(arquivo);
    tela.append(arquivo.pagina);
  }
  abertos.forEach((a) => { if (a.pagina) a.pagina.hidden = a !== arquivo; });
  if (!arquivo) {
    tela.append(paginaInicial());
    tela.querySelector('.localizar-texto').hidden = true;
  }
  renderAbas();
}

function renderAbas() {
  const abas = tela.querySelector('.abas');
  abas.hidden = !abertos.size;
  abas.replaceChildren(...[...abertos.values()].map((a) => el('div', {
    className: `aba${a.caminho === estado.arquivo ? ' atual' : ''}${a.fixa || mudou(a) ? '' : ' provisoria'}`,
    title: toque ? a.nome : a.caminho,
    onmousedown: (e) => { if (e.button === 1) e.preventDefault(); },
    onauxclick: (e) => { if (e.button === 1) fecharAba(a.caminho); },
  },
  el('button', {
    className: 'nome',
    role: 'tab',
    ariaSelected: String(a.caminho === estado.arquivo),
    textContent: a.nome,
    onclick: () => abrirArquivo(a.caminho),
    ondblclick: () => abrirArquivo(a.caminho, true),
  }),
  el('button', { className: 'fechar', textContent: mudou(a) ? '•' : '×', title: 'Fechar (Ctrl+W)', ariaLabel: `Fechar ${a.nome}`, onclick: () => fecharAba(a.caminho) }))));
  abas.querySelector('.atual')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function paginaInicial() {
  const recente = (r) => el('button', { title: toque ? r.nome : r.caminho, onclick: () => (r.pasta ? abrirPasta(r) : abrirArquivo(r.caminho, true)) },
    icone(r.pasta ? 'pasta' : 'arquivos'), el('span', { textContent: r.nome }), toque ? null : el('small', { textContent: r.caminho }));
  return el('div', { className: 'inicio' },
    el('h1', { textContent: 'Arquivos' }),
    el('p', { className: 'vazia', textContent: toque ? 'Abra uma pasta para navegar ou um arquivo de texto para editar.' : 'Abra uma pasta ou um arquivo de texto, ou arraste para cá.' }),
    el('button', { className: 'criar', textContent: 'Abrir pasta', onclick: escolherPasta }),
    el('button', { className: 'criar', textContent: 'Abrir arquivo', onclick: escolherArquivo }),
    recentes.length ? el('h2', { textContent: 'Recentes' }) : null,
    el('div', { className: 'lista-recentes' }, ...recentes.slice(0, 10).map(recente)));
}

function paginaArquivo(arquivo) {
  const acao = (texto, dica, aoClicar) => el('button', { textContent: texto, title: dica, onclick: aoClicar });
  arquivo.detalhe = el('span', { className: 'detalhe' });
  arquivo.situacao = el('span', { className: 'situacao' });
  arquivo.salvar = acao('Salvar', 'Salvar (Ctrl+S)', () => salvarArquivo(arquivo));
  arquivo.descartar = acao('Descartar', 'Voltar ao que está gravado', () => descartarAlteracoes(arquivo));
  arquivo.campo = el('textarea', {
    className: 'texto-arquivo',
    value: arquivo.texto,
    spellcheck: false,
    autocapitalize: 'off',
    ariaLabel: 'Conteúdo do arquivo',
    oninput: () => {
      const antes = mudou(arquivo);
      arquivo.digitado = true;
      if (!antes) {
        arquivo.fixa = true;
        guardarAbas();
        mostrarSituacaoArquivo(arquivo);
      }
      clearTimeout(relogioRascunhos);
      relogioRascunhos = setTimeout(() => {
        guardarRascunhos();
        if (!mudou(arquivo)) mostrarSituacaoArquivo(arquivo);
      }, 1000);
    },
    onkeydown: (e) => teclaNoTexto(e, arquivo.campo),
  });
  arquivo.campo.setSelectionRange(0, 0);
  const quebrar = acao('Quebrar linhas', 'Ajustar as linhas longas à largura (Alt+Z)', alternarQuebra);
  const pagina = el('div', { className: 'pagina-arquivo' },
    el('div', { className: 'barra' },
      arquivo.salvar,
      acao('Salvar como', 'Salvar em outro arquivo (Ctrl+Shift+S)', () => salvarArquivoComo(arquivo)),
      arquivo.descartar,
      acao('Localizar', 'Localizar no texto (Ctrl+F)', abrirLocalizarTexto),
      acao('Criar nota', 'Copiar o texto para uma nota nova', () => {
        lerCampo(arquivo);
        criarEAbrir(null, {
          titulo: arquivo.nome,
          html: arquivo.texto.split('\n').map((l) => (l ? el('div', { textContent: l }).outerHTML : '<div><br></div>')).join(''),
        });
      }),
      quebrar,
      botaoExcluir('Excluir', { title: 'Excluir o arquivo', onclick: () => excluirItem(arquivo) })),
    arquivo.campo,
    el('div', { className: 'rodape' }, arquivo.detalhe, arquivo.situacao));
  preencherSituacao(arquivo);
  return pagina;
}

function alternarQuebra() {
  localStorage.quebrarLinhas = localStorage.quebrarLinhas === 'nao' ? 'sim' : 'nao';
  aplicarQuebra();
}
const aplicarQuebra = () => document.body.classList.toggle('sem-quebra', localStorage.quebrarLinhas === 'nao');

function preencherSituacao(arquivo) {
  const { caminho, codificacao, quebra } = arquivo;
  arquivo.detalhe.textContent = toque ? arquivo.nome : caminho;
  arquivo.detalhe.title = arquivo.detalhe.textContent;
  arquivo.situacao.textContent = [mudou(arquivo) ? 'Não salvo' : 'Salvo', codificacao, NOME_QUEBRA[quebra]].join(' · ');
  arquivo.salvar.disabled = !mudou(arquivo);
  arquivo.descartar.disabled = !mudou(arquivo);
}

function mostrarSituacaoArquivo(arquivo) {
  if (arquivo.pagina) preencherSituacao(arquivo);
  if (tela) renderAbas();
  renderLateral();
}

/* Edição */

function teclaNoTexto(e, campo) {
  // Ler o texto a cada tecla pesaria em arquivos grandes.
  if ((e.key !== 'Enter' && e.key !== 'Tab') || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
  const { value, selectionStart, selectionEnd } = campo;
  if (e.key === 'Enter' && !e.shiftKey) {
    const linha = value.slice(value.lastIndexOf('\n', selectionStart - 1) + 1, selectionStart);
    const recuo = linha.match(/^[ \t]*/)[0];
    if (!recuo) return;
    e.preventDefault();
    document.execCommand('insertText', false, `\n${recuo}`);
  } else if (e.key === 'Tab') {
    e.preventDefault();
    const recuo = value.slice(0, 20000).match(/^( {2,8}|\t)\S/m)?.[1] ?? '\t';
    const varias = value.slice(selectionStart, selectionEnd).includes('\n');
    if (!varias && !e.shiftKey) return document.execCommand('insertText', false, recuo);
    const inicio = selectionStart ? value.lastIndexOf('\n', selectionStart - 1) + 1 : 0;
    // Uma seleção que termina no começo de uma linha não inclui essa linha.
    const fim = varias && value[selectionEnd - 1] === '\n' ? selectionEnd - 1 : selectionEnd;
    const bloco = value.slice(inicio, fim);
    const novo = bloco.split('\n').map((l) => {
      if (!e.shiftKey) return l && recuo + l;
      return l.startsWith(recuo) ? l.slice(recuo.length) : l.replace(/^[ \t]/, '');
    }).join('\n');
    if (novo === bloco) return;
    campo.setSelectionRange(inicio, fim);
    if (novo) document.execCommand('insertText', false, novo);
    else document.execCommand('delete');
    if (varias) campo.setSelectionRange(inicio, inicio + novo.length);
  }
}

function barraLocalizar() {
  const campo = el('input', {
    placeholder: 'Localizar',
    ariaLabel: 'Localizar no arquivo',
    onkeydown: (e) => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault();
      if (e.key === 'Enter') localizarTexto(e.shiftKey);
      else fecharLocalizarTexto();
    },
  });
  return el('div', { className: 'localizar-texto', hidden: true }, campo,
    el('button', { textContent: '↑', title: 'Anterior (Shift+F3)', onclick: () => localizarTexto(true) }),
    el('button', { textContent: '↓', title: 'Próximo (F3)', onclick: () => localizarTexto() }),
    el('button', { textContent: '×', title: 'Fechar (Esc)', onclick: fecharLocalizarTexto }));
}

function abrirLocalizarTexto() {
  const barra = tela.querySelector('.localizar-texto');
  const { campo } = abertos.get(estado.arquivo);
  const selecionado = campo.value.slice(campo.selectionStart, campo.selectionEnd);
  barra.hidden = false;
  if (selecionado && !selecionado.includes('\n')) barra.firstChild.value = selecionado;
  barra.firstChild.select();
}

function fecharLocalizarTexto() {
  tela.querySelector('.localizar-texto').hidden = true;
  abertos.get(estado.arquivo)?.campo.focus();
}

function localizarTexto(paraTras = false) {
  const { campo } = abertos.get(estado.arquivo) ?? {};
  const procurado = tela.querySelector('.localizar-texto input').value.toLowerCase();
  if (!campo || !procurado) return;
  const texto = campo.value.toLowerCase();
  let achado = paraTras
    ? campo.selectionStart ? texto.lastIndexOf(procurado, campo.selectionStart - 1) : -1
    : texto.indexOf(procurado, campo.selectionEnd);
  if (achado < 0) achado = paraTras ? texto.lastIndexOf(procurado) : texto.indexOf(procurado);
  if (achado < 0) return avisar('Nada encontrado.');
  campo.setSelectionRange(achado, achado + procurado.length);
  campo.focus();
  rolarAteSelecao(campo);
}

// O navegador não rola o campo ao mudar a seleção; uma cópia invisível do texto diz onde ela está.
function rolarAteSelecao(campo) {
  const ponto = el('span', { textContent: campo.value.slice(campo.selectionStart, campo.selectionEnd) });
  const copia = el('div', { className: 'texto-arquivo copia' }, campo.value.slice(0, campo.selectionStart), ponto);
  copia.style.width = `${campo.clientWidth}px`;
  tela.append(copia);
  const { offsetTop, offsetLeft, offsetHeight, offsetWidth } = ponto;
  copia.remove();
  if (offsetTop < campo.scrollTop || offsetTop + offsetHeight > campo.scrollTop + campo.clientHeight) {
    campo.scrollTop = offsetTop - campo.clientHeight / 3;
  }
  if (offsetLeft < campo.scrollLeft || offsetLeft + offsetWidth > campo.scrollLeft + campo.clientWidth) {
    campo.scrollLeft = offsetLeft - campo.clientWidth / 3;
  }
}
