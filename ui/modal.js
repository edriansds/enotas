/* Janela modal única do app: título, conteúdo e ações no rodapé. Fecha pelo ×, por Esc, pelo clique fora e pelo voltar do Android. */

const modalAberto = () => [...document.querySelectorAll('dialog[open]')].at(-1);

const acaoModal = (texto, aoClicar, tipo = '') => el('button', { className: `acao ${tipo}`, textContent: texto, onclick: aoClicar });

function abrirDialogo({ titulo, conteudo = [], acoes = [], classe = '' }) {
  const corpo = el('div', { className: 'dialogo-corpo' }, ...conteudo);
  const rodape = el('footer', {}, ...acoes);
  const dialogo = el('dialog', { className: `dialogo ${classe}`, ariaLabel: titulo, onclose: () => dialogo.remove() },
    el('header', {}, el('strong', { textContent: titulo }),
      el('button', { className: 'fechar', textContent: '×', title: 'Fechar (Esc)', ariaLabel: 'Fechar', onclick: () => dialogo.close() })),
    corpo, rodape);
  // Só vale o clique que começa fora: selecionar um texto e soltar fora da janela não deve fechá-la.
  let comecouFora = false;
  dialogo.onpointerdown = (e) => { comecouFora = e.target === dialogo; };
  dialogo.onclick = (e) => { if (comecouFora && e.target === dialogo) dialogo.close(); };
  document.body.append(dialogo);
  dialogo.showModal();
  return Object.assign(dialogo, { corpo, rodape });
}

function confirmar(titulo, detalhe, acao) {
  return new Promise((pronto) => {
    const cancelar = acaoModal('Cancelar', () => dialogo.close());
    const dialogo = abrirDialogo({
      titulo,
      conteudo: [el('p', { textContent: detalhe })],
      acoes: [cancelar, acaoModal(acao, () => dialogo.close('sim'), 'perigo')],
    });
    cancelar.focus();
    dialogo.addEventListener('close', () => pronto(dialogo.returnValue === 'sim'));
  });
}

// Devolve '' se a pessoa desistir.
function pedirNome(titulo, valor, acao) {
  return new Promise((pronto) => {
    const concluir = () => dialogo.close(campo.value.trim());
    const campo = el('input', {
      value: valor,
      ariaLabel: 'Nome',
      spellcheck: false,
      onkeydown: (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        concluir();
      },
    });
    const dialogo = abrirDialogo({
      titulo,
      conteudo: [campo],
      acoes: [acaoModal('Cancelar', () => dialogo.close()), acaoModal(acao, concluir, 'principal')],
    });
    dialogo.addEventListener('close', () => pronto(dialogo.returnValue));
    const ponto = valor.lastIndexOf('.');
    campo.focus();
    campo.setSelectionRange(0, ponto > 0 ? ponto : valor.length);
  });
}
