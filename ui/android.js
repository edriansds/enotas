/* Só no Android: window.api sobre a ponte nativa (Ponte.java), menu lateral recolhível, botão voltar e gravação ao sair. */

if (window.Android) {
  const raiz = document.documentElement;
  raiz.classList.add('android');

  const pedidos = new Map();
  let ultimoPedido = 0;
  const pedir = (acao, ...dados) => new Promise((certo, falha) => {
    pedidos.set(++ultimoPedido, { certo, falha });
    Android[acao](ultimoPedido, ...dados);
  });
  window.responder = (pedido, certo, resposta) => {
    const { certo: resolver, falha } = pedidos.get(pedido);
    pedidos.delete(pedido);
    if (certo) resolver(resposta);
    else falha(new Error(resposta || 'Falha ao gravar'));
  };

  const emBase64 = (conteudo) => new Promise((certo, falha) => {
    const leitor = new FileReader();
    leitor.onload = () => certo(leitor.result.slice(leitor.result.indexOf(',') + 1));
    leitor.onerror = () => falha(leitor.error);
    leitor.readAsDataURL(new Blob([conteudo]));
  });

  const temaEscuro = matchMedia('(prefers-color-scheme: dark)');
  const aplicarTema = () => {
    raiz.style.colorScheme = localStorage.tema ?? '';
    Android.tema(localStorage.tema ? localStorage.tema === 'dark' : temaEscuro.matches);
  };
  temaEscuro.addEventListener('change', aplicarTema);
  aplicarTema();

  window.api = {
    carregar: async () => {
      const notas = [];
      const falhas = [];
      JSON.parse(Android.carregar()).forEach(([arquivo, texto]) => {
        try {
          const nota = JSON.parse(texto);
          if (nota) notas.push(nota);
          else falhas.push(arquivo);
        } catch {
          falhas.push(arquivo);
        }
      });
      return { notas, falhas };
    },
    salvar: (nota) => pedir('salvar', nota.id, JSON.stringify(nota, null, 2)),
    salvarAgora: (notas) => Android.salvarAgora(JSON.stringify(notas.map((n) => [n.id, JSON.stringify(n, null, 2)]))),
    confirmar: (mensagem, detalhe, acao) => new Promise((pronto) => {
      const dialogo = abrirDialogo(
        el('strong', { textContent: mensagem }),
        el('p', { textContent: detalhe }),
        el('div', { className: 'acoes' },
          el('button', { textContent: 'Cancelar', onclick: () => dialogo.close() }),
          el('button', { className: 'excluir', textContent: acao, onclick: () => dialogo.close('sim') })),
      );
      dialogo.addEventListener('close', () => pronto(dialogo.returnValue === 'sim'));
    }),
    excluir: (ids, imagens) => pedir('excluir', JSON.stringify(ids), JSON.stringify(imagens)),
    imagem: async (conteudo, extensao) => {
      const nome = `${crypto.randomUUID()}.${extensao}`;
      await pedir('imagem', nome, await emBase64(conteudo));
      return nome;
    },
    aoMudar: () => {},
    // Devolve false porque o aviso, que aqui diz onde a imagem ficou, já foi dado.
    exportar: async (conteudo, titulo) => {
      await pedir('exportar', titulo.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').slice(0, 100), await emBase64(conteudo));
      avisar('Diagrama salvo na galeria, em Pictures/Notas.');
      return false;
    },
    imagens: () => JSON.parse(Android.imagens()),
    pedirAoComputador: async (par, mensagem) => {
      const resposta = JSON.parse(await pedir('pedirAoComputador', JSON.stringify(par), JSON.stringify(mensagem)));
      if (resposta.erro) throw new Error(resposta.erro);
      return resposta;
    },
    buscarImagem: (par, nome) => pedir('buscarImagem', JSON.stringify(par), nome),
    enviarImagem: (par, nome) => pedir('enviarImagem', JSON.stringify(par), nome),
    lerQr: (cinza, largura, altura) => Android.lerQr(cinza, largura, altura),
    escolherArquivo: async () => JSON.parse(await pedir('escolherArquivo')),
    lerArquivo: async (caminho, conhecido) => {
      const { base64, ...lido } = JSON.parse(await pedir('lerArquivo', caminho, String(conhecido)));
      return base64 == null ? lido : { ...lido, conteudo: Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)) };
    },
    gravarArquivo: async (caminho, conteudo, alterado) => JSON.parse(
      await pedir('gravarArquivo', caminho, await emBase64(conteudo), String(alterado))),
    gravarArquivoComo: async (conteudo, _caminho, nome) => JSON.parse(await pedir('gravarArquivoComo', nome, await emBase64(conteudo))),
    excluirArquivo: (caminho) => pedir('excluirArquivo', caminho),
    escolherPasta: async () => JSON.parse(await pedir('escolherPasta')),
    listarPasta: async (pasta) => JSON.parse(await pedir('listarPasta', pasta)),
    acompanharPasta: () => {},
    aoMudarPasta: () => {},
    criarArquivo: async (pasta, nome, ehPasta) => JSON.parse(await pedir('criarArquivo', pasta, nome, ehPasta)),
    renomearArquivo: async (caminho, nome) => JSON.parse(await pedir('renomearArquivo', caminho, nome)),
    aoAbrirArquivo: () => {},
    alternarTema: () => {
      localStorage.tema = escuro() ? 'light' : 'dark';
      aplicarTema();
      renderTema();
    },
  };

  // O Android pode encerrar o app em segundo plano sem disparar beforeunload.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      relerPastas();
      return conferirArquivo();
    }
    guardarRascunhos();
    salvarPendentes();
  });

  window.abrirMenu = (sim) => {
    document.activeElement.blur();
    document.body.classList.toggle('menu-aberto', sim);
  };

  window.aoVoltar = () => {
    const dialogo = document.querySelector('dialog[open]');
    const menuItem = document.querySelector('.menu-item');
    if (menuItem) menuItem.remove();
    else if (dialogo) dialogo.close();
    else if (document.body.classList.contains('menu-aberto')) abrirMenu(false);
    else return voltar();
    return true;
  };

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelector('main').prepend(el('header', { id: 'topo' },
      el('button', { textContent: '☰', ariaLabel: 'Abrir menu', onclick: () => abrirMenu(true) }),
      el('button', { id: 'nova-topo', textContent: estado.vista === 'arquivos' ? 'Abrir' : '+ Nova', onclick: () => (estado.vista === 'arquivos' ? escolherArquivo() : criarEAbrir(null)) })));
    document.body.append($('modo'));
    // O WebView não avisa quando o teclado abre; dá para perceber pela altura que sobra.
    const alturas = {};
    const conferirTeclado = () => {
      alturas[innerWidth] = Math.max(alturas[innerWidth] ?? 0, innerHeight);
      document.body.classList.toggle('teclado', innerHeight < alturas[innerWidth] * 0.75);
    };
    addEventListener('resize', conferirTeclado);
    conferirTeclado();
    document.body.append(el('div', { id: 'cortina', onclick: () => abrirMenu(false) }));
    // Na captura, porque o clique troca os itens da árvore.
    $('lateral').addEventListener('click', (e) => {
      if (e.target.closest('#menu button, #nova, #sincronia, #arvore .item, #explorador .arquivo')
        && !e.target.closest('button.seta, #explorador .mais')) {
        document.body.classList.remove('menu-aberto');
      }
    }, true);
  });
}

function abrirDialogo(...conteudo) {
  const dialogo = el('dialog', { className: 'dialogo', onclose: () => dialogo.remove() }, ...conteudo);
  document.body.append(dialogo);
  dialogo.showModal();
  return dialogo;
}

// Faz pelo toque o que no desktop é arrastar a nota na árvore.
function dialogoMover(nota) {
  const irmas = () => filhas(nota.pai).filter((n) => nota.pai || grupoDe(n) === grupoDe(nota));
  const trocar = (passo) => {
    const lista = irmas();
    const vizinha = lista[lista.indexOf(nota) + passo];
    if (!vizinha) return;
    mover(nota, nota.pai, filhas(nota.pai).filter((n) => n !== nota).indexOf(vizinha) + (passo > 0 ? 1 : 0), nota.grupo);
    mostrarPosicao();
  };
  const posicao = el('span', { className: 'posicao' });
  const mostrarPosicao = () => {
    const lista = irmas();
    posicao.textContent = `Posição ${lista.indexOf(nota) + 1} de ${lista.length}`;
  };
  mostrarPosicao();
  const levar = (pai) => {
    dialogo.close();
    mover(nota, pai, undefined, grupoDe(nota));
  };
  const proibidas = new Set(ramo(nota));
  const destinos = [];
  const percorrer = (pai, nivel) => filhas(pai).filter((n) => !proibidas.has(n)).forEach((n) => {
    if (n.id !== nota.pai) destinos.push(el('button', { className: `n${Math.min(nivel, 5)}`, textContent: nome(n), onclick: () => levar(n.id) }));
    percorrer(n.id, nivel + 1);
  });
  percorrer(null, 1);
  const dialogo = abrirDialogo(
    el('strong', { textContent: `Mover "${nome(nota)}"` }),
    el('div', { className: 'acoes' }, posicao,
      el('button', { textContent: '↑ Subir', onclick: () => trocar(-1) }),
      el('button', { textContent: '↓ Descer', onclick: () => trocar(1) })),
    el('div', { className: 'destinos' },
      nota.pai ? el('button', { textContent: 'Tornar nota principal', onclick: () => levar(null) }) : null,
      destinos.length ? el('p', { textContent: 'Colocar dentro de:' }) : null,
      ...destinos),
    el('div', { className: 'acoes' }, el('button', { textContent: 'Fechar', onclick: () => dialogo.close() })),
  );
}
