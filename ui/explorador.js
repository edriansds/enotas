/* Árvore da pasta aberta no modo Arquivos. Cada pasta é lida só ao expandir e só as linhas visíveis viram elementos. */

const LIMITE_ACHADOS = 200;
const ordenador = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
let raizAberta = JSON.parse(localStorage.pastaAberta || 'null');
const expandidas = new Set(JSON.parse(localStorage.expandidas || '[]'));
const pastasLidas = new Map();
let linhas = [];
let marcada = null;
let indice = null;
let abrirAoAchar = false;

const alturaLinha = () => (toque ? 44 : 26);
const separador = () => (toque ? '%2F' : raizAberta?.caminho.includes('/') ? '/' : '\\');
const comSeparador = (pasta) => (pasta.endsWith(separador()) ? pasta : pasta + separador());
const dentroDe = (caminho, pasta) => caminho.startsWith(comSeparador(pasta));
const paiDe = (caminho) => [...pastasLidas].find(([, itens]) => itens.some((i) => i.caminho === caminho))?.[0];

function guardarExpandidas() {
  localStorage.expandidas = JSON.stringify([...expandidas]);
}

async function lerPasta(caminho) {
  const itens = await api.listarPasta(caminho);
  itens.sort((a, b) => b.pasta - a.pasta || ordenador.compare(a.nome, b.nome));
  pastasLidas.set(caminho, itens);
  await Promise.all(itens.filter((i) => i.pasta && expandidas.has(i.caminho) && !pastasLidas.has(i.caminho))
    .map((i) => lerPasta(i.caminho).catch(() => expandidas.delete(i.caminho))));
}

async function abrirPasta(pasta) {
  if (pasta.caminho !== raizAberta?.caminho) {
    expandidas.clear();
    guardarExpandidas();
  }
  raizAberta = { caminho: pasta.caminho, nome: pasta.nome };
  localStorage.pastaAberta = JSON.stringify(raizAberta);
  pastasLidas.clear();
  indice = null;
  marcada = null;
  $('busca').value = '';
  if (estado.vista !== 'arquivos') ir('arquivos');
  try {
    await lerPasta(pasta.caminho);
    lembrar({ ...pasta, pasta: true });
    api.acompanharPasta(pasta.caminho);
  } catch {
    if (raizAberta?.caminho !== pasta.caminho) return;
    fecharPasta();
    avisar(`Não foi possível abrir a pasta ${pasta.nome}.`, 'Tirar da lista', () => esquecer(pasta.caminho));
  }
  if (estado.vista === 'arquivos') render();
}

function fecharPasta() {
  raizAberta = null;
  localStorage.removeItem('pastaAberta');
  pastasLidas.clear();
  indice = null;
  api.acompanharPasta(null);
  render();
}

async function escolherPasta() {
  const pasta = await api.escolherPasta().catch(() => avisar('Não foi possível abrir o seletor de pastas.'));
  if (pasta) abrirPasta(pasta);
}

async function alternarPasta(caminho, abrir = !expandidas.has(caminho)) {
  if (abrir) expandidas.add(caminho);
  else expandidas.delete(caminho);
  guardarExpandidas();
  if (abrir && !pastasLidas.has(caminho)) {
    try {
      await lerPasta(caminho);
    } catch {
      expandidas.delete(caminho);
      avisar('Não foi possível abrir a pasta.');
    }
  }
  renderExplorador();
}

// Relê só as pastas já abertas na árvore.
async function relerPastas(mudaram = null) {
  if (!raizAberta) return;
  const reler = [...pastasLidas.keys()].filter((c) => !mudaram || mudaram.includes(c));
  if (!mudaram || mudaram.length) indice = null;
  await Promise.all(reler.map((c) => lerPasta(c).catch(() => pastasLidas.delete(c))));
  if (reler.length && estado.vista === 'arquivos') renderExplorador();
}

// Expande até o arquivo aberto pela busca ou de fora da árvore.
async function revelar(caminho) {
  if (toque || !raizAberta || !dentroDe(caminho, raizAberta.caminho)) return;
  let pasta = raizAberta.caminho;
  const partes = caminho.slice(comSeparador(pasta).length).split(separador()).slice(0, -1);
  for (const parte of partes) {
    pasta = comSeparador(pasta) + parte;
    if (!expandidas.has(pasta)) await alternarPasta(pasta, true);
  }
  marcada = caminho;
  renderExplorador();
  mostrarLinha();
}

/* Busca por nome */

const paraBusca = (item) => ({ ...item, busca: semAcento(item.relativo), buscaNome: semAcento(item.nome) });

async function montarIndice() {
  if (toque) return [...pastasLidas.values()].flat().filter((i) => !i.pasta).map((i) => paraBusca({ ...i, relativo: i.nome }));
  const base = comSeparador(raizAberta.caminho);
  return (await api.indexarPasta(raizAberta.caminho)).map((relativo) => {
    const corte = relativo.lastIndexOf(separador());
    return paraBusca({ caminho: base + relativo, nome: relativo.slice(corte + 1), relativo, detalhe: relativo.slice(0, Math.max(corte, 0)) });
  });
}

function procurar(itens, termos) {
  const nota = (i) => (i.buscaNome.startsWith(termos[0]) ? 0 : i.buscaNome.includes(termos[0]) ? 1 : 2);
  return itens.filter((i) => termos.every((t) => i.busca.includes(t)))
    .map((i) => ({ ...i, nota: nota(i) }))
    .sort((a, b) => a.nota - b.nota || a.relativo.length - b.relativo.length)
    .slice(0, LIMITE_ACHADOS);
}

/* Desenho */

function linhasDaArvore() {
  const lista = [];
  const percorrer = (caminho, nivel) => pastasLidas.get(caminho)?.forEach((item) => {
    lista.push({ ...item, nivel });
    if (item.pasta && expandidas.has(item.caminho)) percorrer(item.caminho, nivel + 1);
  });
  percorrer(raizAberta.caminho, 0);
  return lista;
}

function renderExplorador() {
  const termos = semAcento($('busca').value.trim()).replaceAll('/', separador()).split(/\s+/).filter(Boolean);
  let vazio;
  if (!raizAberta) {
    linhas = recentes.map((r) => paraBusca({ ...r, relativo: toque ? r.nome : r.caminho, recente: true }));
    if (termos.length) linhas = procurar(linhas, termos);
    vazio = termos.length ? 'Nada encontrado.' : 'Abra uma pasta ou um arquivo para começar.';
  } else if (!termos.length) {
    linhas = linhasDaArvore();
    vazio = pastasLidas.has(raizAberta.caminho) ? 'Pasta vazia.' : 'Abrindo…';
  } else if (Array.isArray(indice)) {
    linhas = procurar(indice, termos);
    vazio = 'Nada encontrado.';
  } else {
    linhas = [];
    vazio = 'Procurando…';
    if (!indice) {
      const pedido = montarIndice();
      indice = pedido;
      pedido.catch(() => []).then((itens) => {
        if (indice !== pedido) return;
        indice = itens;
        if (estado.vista !== 'arquivos') return;
        renderExplorador();
        if (abrirAoAchar && linhas.length) abrirLinha(linhas[0], true);
        abrirAoAchar = false;
      });
    }
  }
  $('explorador').dataset.vazio = linhas.length ? '' : vazio;
  desenharLinhas();
}

function desenharLinhas() {
  const caixa = $('explorador');
  const altura = alturaLinha();
  const trilho = caixa.firstElementChild;
  trilho.style.height = `${linhas.length * altura}px`;
  const inicio = Math.max(0, Math.floor(caixa.scrollTop / altura) - 6);
  const fim = Math.ceil((caixa.scrollTop + caixa.clientHeight) / altura) + 6;
  trilho.replaceChildren(...linhas.slice(inicio, fim).map((item, i) => desenharLinha(item, inicio + i, altura)));
}

function desenharLinha(item, posicao, altura) {
  const { caminho, nome, pasta, nivel = 0, detalhe } = item;
  const aberta = pasta && !item.recente && expandidas.has(caminho);
  const linha = el('div', {
    className: `item ${pasta ? 'pasta' : 'arquivo'}${estado.arquivo === caminho ? ' atual' : ''}${marcada === caminho ? ' marcada' : ''}`,
    title: toque ? nome : caminho,
    role: 'treeitem',
  },
  el('span', { className: 'seta', textContent: pasta && !item.recente ? (aberta ? '▾' : '▸') : '' }),
  icone(pasta ? 'pasta' : 'arquivos'),
  el('span', { className: 'nome', textContent: nome }, detalhe ? el('small', { textContent: ` ${detalhe}` }) : null),
  el('span', { className: 'conta', textContent: naoSalvo(caminho) ? '•' : '' }),
  el('button', { className: 'mais', textContent: '⋯', title: 'Ações', tabIndex: -1 }));
  if (pasta) linha.ariaExpanded = String(aberta);
  linha.dataset.posicao = posicao;
  linha.style.top = `${posicao * altura}px`;
  linha.style.paddingLeft = `${Math.min(nivel, 12) * 12}px`;
  return linha;
}

function mostrarLinha() {
  const caixa = $('explorador');
  const posicao = linhas.findIndex((l) => l.caminho === marcada);
  if (posicao < 0) return;
  const altura = alturaLinha();
  const topo = posicao * altura;
  if (topo < caixa.scrollTop) caixa.scrollTop = topo;
  else if (topo + altura > caixa.scrollTop + caixa.clientHeight) caixa.scrollTop = topo + altura - caixa.clientHeight;
  desenharLinhas();
}

function abrirLinha(item, fixar = false) {
  marcada = item.caminho;
  if (item.pasta) return item.recente ? abrirPasta(item) : alternarPasta(item.caminho);
  desenharLinhas();
  return abrirArquivo(item.caminho, fixar);
}

function teclaNoExplorador(e) {
  if (e.ctrlKey || e.altKey) return;
  const posicao = linhas.findIndex((l) => l.caminho === marcada);
  const item = linhas[posicao];
  const marcar = (i) => {
    marcada = linhas[Math.max(0, Math.min(i, linhas.length - 1))]?.caminho ?? null;
    mostrarLinha();
  };
  const aberta = item?.pasta && expandidas.has(item.caminho);
  if (e.key === 'ArrowDown') marcar(posicao + 1);
  else if (e.key === 'ArrowUp') marcar(posicao - 1);
  else if (e.key === 'Home') marcar(0);
  else if (e.key === 'End') marcar(linhas.length - 1);
  else if (!item) return;
  else if (e.key === 'Enter') abrirLinha(item, true);
  else if (e.key === 'ArrowRight' && item.pasta && !item.recente) {
    if (aberta) marcar(posicao + 1);
    else alternarPasta(item.caminho, true);
  } else if (e.key === 'ArrowLeft' && !item.recente) {
    if (aberta) alternarPasta(item.caminho, false);
    else marcar(Math.max(linhas.findIndex((l) => l.caminho === paiDe(item.caminho)), 0));
  } else if (e.key === 'F2' && !item.recente) renomearItem(item);
  else if (e.key === 'Delete') {
    if (item.recente) tirarDaLista(item);
    else excluirItem(item);
  } else return;
  e.preventDefault();
}

/* Ações */

function pedirNome(titulo, valor, botao) {
  return new Promise((pronto) => {
    const campo = el('input', { value: valor, ariaLabel: 'Nome', spellcheck: false });
    const formulario = el('form', {
      className: 'pedir-nome',
      onsubmit: (e) => {
        e.preventDefault();
        dialogo.close(campo.value.trim());
      },
    }, el('strong', { textContent: titulo }), campo, el('div', { className: 'acoes' },
      el('button', { type: 'button', textContent: 'Cancelar', onclick: () => dialogo.close() }),
      el('button', { className: 'criar', textContent: botao })));
    const dialogo = abrirDialogo(formulario);
    dialogo.addEventListener('close', () => pronto(dialogo.returnValue));
    const ponto = valor.lastIndexOf('.');
    campo.focus();
    campo.setSelectionRange(0, ponto > 0 ? ponto : valor.length);
  });
}

function pastaMarcada() {
  const item = linhas.find((l) => l.caminho === marcada && !l.recente);
  if (!item) return raizAberta.caminho;
  return item.pasta ? item.caminho : paiDe(item.caminho) ?? raizAberta.caminho;
}

async function criarItem(ehPasta, pasta = pastaMarcada()) {
  const nome = await pedirNome(ehPasta ? 'Nova pasta' : 'Novo arquivo', '', 'Criar');
  if (!nome) return;
  try {
    const novo = await api.criarArquivo(pasta, nome, ehPasta);
    if (pasta !== raizAberta.caminho) expandidas.add(pasta);
    guardarExpandidas();
    await relerPastas([pasta]);
    if (!pastasLidas.has(pasta)) await alternarPasta(pasta, true);
    marcada = novo.caminho;
    renderExplorador();
    mostrarLinha();
    if (!ehPasta) abrirArquivo(novo.caminho, true);
  } catch {
    avisar(`Não foi possível criar "${nome}". Confira se o nome é válido e ainda não existe.`);
  }
}

async function novoArquivo() {
  if (raizAberta) return criarItem(false);
  const novo = await api.gravarArquivoComo(new Uint8Array(), 'novo.txt', 'novo.txt')
    .catch(() => avisar('Não foi possível criar o arquivo.'));
  if (novo) abrirArquivo(novo.caminho, true);
}

async function renomearItem(item) {
  const nome = await pedirNome(`Renomear ${item.nome}`, item.nome, 'Renomear');
  if (!nome || nome === item.nome) return;
  try {
    const novo = await api.renomearArquivo(item.caminho, nome);
    const trocar = (c) => {
      if (c === item.caminho) return novo.caminho;
      return dentroDe(c, item.caminho) ? novo.caminho + c.slice(item.caminho.length) : c;
    };
    const abertas = [...expandidas].map(trocar);
    expandidas.clear();
    abertas.forEach((c) => expandidas.add(c));
    guardarExpandidas();
    [...pastasLidas.keys()].filter((c) => trocar(c) !== c).forEach((c) => pastasLidas.delete(c));
    trocarCaminhos(trocar, novo);
    marcada = novo.caminho;
    await relerPastas([paiDe(item.caminho)]);
    render();
  } catch {
    avisar(`Não foi possível renomear ${item.nome}. Confira se o nome é válido e ainda não existe.`);
  }
}

async function excluirItem(item) {
  const detalhe = toque ? 'O arquivo será excluído do aparelho. Não dá para desfazer.' : 'Vai para a Lixeira do Windows.';
  if (!await api.confirmar(`Excluir ${item.nome}?`, detalhe, 'Excluir')) return;
  try {
    const pai = paiDe(item.caminho);
    await api.excluirArquivo(item.caminho);
    [...abertos].filter(([c, a]) => dentroDe(c, item.caminho) && !mudou(a)).forEach(([c]) => esquecer(c));
    esquecer(item.caminho);
    if (pai) await relerPastas([pai]);
  } catch {
    avisar(`Não foi possível excluir ${item.nome}.`);
  }
}

function menuDoItem(item, x, y) {
  document.querySelector('.menu-item')?.remove();
  marcada = item.caminho;
  desenharLinhas();
  const menu = el('div', { className: 'menu-item', popover: 'auto', role: 'menu' });
  const opcao = (texto, acao) => el('button', {
    textContent: texto,
    role: 'menuitem',
    onclick: () => {
      menu.remove();
      acao();
    },
  });
  const opcoes = [];
  if (item.recente) opcoes.push(opcao('Tirar da lista', () => tirarDaLista(item)));
  else {
    const pasta = item.pasta ? item.caminho : paiDe(item.caminho);
    if (pasta) opcoes.push(opcao('Novo arquivo', () => criarItem(false, pasta)), opcao('Nova pasta', () => criarItem(true, pasta)));
    // No Android, renomear pasta muda o endereço de tudo o que há nela e excluir não tem volta.
    if (!toque || !item.pasta) opcoes.push(opcao('Renomear', () => renomearItem(item)), opcao('Excluir', () => excluirItem(item)));
  }
  if (!toque) {
    opcoes.push(
      opcao('Copiar caminho', () => navigator.clipboard.writeText(item.caminho)),
      opcao('Mostrar no Explorador', () => api.mostrarArquivo(item.caminho)),
    );
  }
  menu.append(...opcoes);
  document.body.append(menu);
  menu.showPopover();
  menu.style.left = `${Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 8))}px`;
}

function iniciarExplorador() {
  const caixa = $('explorador');
  const itemEm = (e) => linhas[e.target.closest('.item')?.dataset.posicao];
  caixa.onclick = (e) => {
    const item = itemEm(e);
    if (!item) return;
    if (e.target.closest('.mais')) menuDoItem(item, e.clientX, e.clientY);
    // O segundo clique de um duplo não pode fechar a pasta que o primeiro abriu.
    else if (e.detail < 2 || !item.pasta) abrirLinha(item, e.detail > 1);
  };
  caixa.oncontextmenu = (e) => {
    const item = itemEm(e);
    e.preventDefault();
    if (item) menuDoItem(item, e.clientX, e.clientY);
  };
  caixa.onkeydown = teclaNoExplorador;
  let quadro = 0;
  caixa.onscroll = () => {
    cancelAnimationFrame(quadro);
    quadro = requestAnimationFrame(desenharLinhas);
  };
  new ResizeObserver(() => { if (estado.vista === 'arquivos') desenharLinhas(); }).observe(caixa);
  const botao = (qual, dica, acao) => el('button', { title: dica, ariaLabel: dica, onclick: acao }, icone(qual));
  $('ferramentas').append(
    botao('abrirPasta', 'Abrir pasta (Ctrl+Shift+O)', escolherPasta),
    botao('arquivos', 'Abrir arquivo (Ctrl+O)', escolherArquivo),
    botao('novoArquivo', 'Novo arquivo (Ctrl+N)', novoArquivo),
    botao('novaPasta', 'Nova pasta', () => (raizAberta ? criarItem(true) : avisar('Abra uma pasta primeiro.'))),
    botao('recolher', 'Recolher tudo', () => {
      expandidas.clear();
      guardarExpandidas();
      renderExplorador();
    }),
  );
  api.aoMudarPasta((pastas) => {
    relerPastas(pastas);
    conferirArquivo();
  });
}
