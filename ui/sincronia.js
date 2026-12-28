/* Sincronização por Wi-Fi. O celular conduz: compara as notas dos dois lados com a última versão sincronizada (base),
   decide o que muda em cada um e pede ao computador, que só atende. */

const LOTE_SINCRONIA = 50;
const ilegiveis = new Set();

// 64 bits (cyrb53 sem o corte final): só detecta mudanças, não é proteção.
function resumir(texto) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (b >>> 0).toString(36) + (a >>> 0).toString(36).padStart(7, '0');
}

// "conteúdo.organização", para que editar de um lado e mover do outro não seja conflito.
function assinatura(nota) {
  const conteudo = Object.keys(nota)
    .filter((c) => c !== 'alterada' && !ORGANIZACAO.includes(c) && nota[c] !== undefined)
    .sort().map((c) => [c, nota[c]]);
  return `${resumir(JSON.stringify(conteudo))}.${resumir(JSON.stringify(ORGANIZACAO.map((c) => nota[c] || null)))}`;
}
const assinaturaAtual = (id) => (notas.has(id) ? assinatura(notas.get(id)) : null);

// Só o que já está em disco pode ser dado como sincronizado.
async function gravarTudo() {
  for (let vez = 0; pendentes.size || salvando.size; vez++) {
    if (vez === 40) throw new Error('Há alterações que não puderam ser salvas neste aparelho.');
    clearTimeout(relogio);
    if (pendentes.size) await persistir();
    if (pendentes.size || salvando.size) await new Promise((pronto) => { setTimeout(pronto, 50); });
  }
}

// Aplica só o que não mudou desde a comparação e devolve os ids aceitos; o resto fica para a próxima rodada.
async function aplicarMudancas({ gravar: recebidas, excluir }) {
  const aceitas = [];
  let abertaMudou = false;
  for (const { nota, antes } of recebidas) {
    const atual = assinaturaAtual(nota.id);
    if (atual !== antes) continue;
    if (nota.id === estado.id && atual?.split('.')[0] !== assinatura(nota).split('.')[0]) abertaMudou = true;
    incorporar(nota);
    aceitas.push(nota.id);
  }
  const excluidas = excluir.filter(({ id, antes }) => assinaturaAtual(id) === antes).map(({ id }) => id);
  const certo = !excluidas.length || await apagar(excluidas.map((id) => notas.get(id)).filter(Boolean), false);
  if (aceitas.length || excluidas.length) mostrarSincronizadas(abertaMudou);
  for (const id of aceitas) {
    try {
      await api.salvar(notas.get(id));
    } catch (erro) {
      gravar(notas.get(id), false, false);
      throw erro;
    }
  }
  return certo ? [...aceitas, ...excluidas] : aceitas;
}

function mostrarSincronizadas(abertaMudou) {
  if (estado.vista !== 'nota') renderMantendo();
  else if (!notas.has(estado.id) || naLixeira(notas.get(estado.id))) ir('cascata');
  else if (abertaMudou) renderMantendo();
  else renderLateral();
}

/* Computador */

async function atenderCelular(pedido) {
  if (pedido.acao === 'listar') {
    if (pedido.versao !== 1) throw new Error('As versões do Notas são diferentes. Atualize os dois aparelhos.');
    await gravarTudo();
    return { notas: [...notas.values()].map((n) => [n.id, assinatura(n)]), ilegiveis: [...ilegiveis], agora: Date.now() };
  }
  if (pedido.acao === 'ler') return { notas: pedido.ids.map((id) => notas.get(id)).filter(Boolean) };
  if (pedido.acao === 'aplicar') return { aceitas: await aplicarMudancas(pedido) };
  throw new Error('Pedido desconhecido.');
}

/* Celular */

const pareamento = JSON.parse(localStorage.pareamento || 'null');
const sincronia = { par: pareamento, situacao: '', erro: false, rodando: false, denovo: false, relogio: null, diferenca: 0 };
const base = new Map(Object.entries(JSON.parse(localStorage.sincronizadas || '{}')));
const guardarBase = () => { localStorage.sincronizadas = JSON.stringify(Object.fromEntries(base)); };

const pedirAoComputador = (mensagem) => api.pedirAoComputador(sincronia.par, mensagem);

function emLotes(lista) {
  const lotes = [];
  for (let i = 0; i < lista.length; i += LOTE_SINCRONIA) lotes.push(lista.slice(i, i + LOTE_SINCRONIA));
  return lotes;
}

// Nas notas do dia as atividades dos dois lados são somadas, em vez de gerar uma cópia.
function juntarDia(recente, antiga) {
  const linhas = [...interpretar(recente.html).children];
  const restantes = [...linhas];
  [...interpretar(antiga.html).children].forEach((linha) => {
    const indice = restantes.findIndex((l) => l.textContent === linha.textContent);
    if (indice < 0) {
      if (linha.textContent.trim() || linha.querySelector('img')) linhas.push(linha);
      return;
    }
    const [igual] = restantes.splice(indice, 1);
    if (linha.dataset.feita && !igual.dataset.feita) igual.dataset.feita = linha.dataset.feita;
  });
  return { ...recente, html: linhas.map((l) => l.outerHTML).join('') };
}

// Junta duas versões. Quando o conteúdo mudou nos dois lados, fica a mais recente e a outra vira uma cópia.
function fundir(local, remota, anterior) {
  const [conteudoAqui, organizacaoAqui] = assinatura(local).split('.');
  const [conteudoLa, organizacaoLa] = assinatura(remota).split('.');
  const [conteudoAntes, organizacaoAntes] = anterior?.split('.') ?? [];
  const [recente, antiga] = local.alterada + sincronia.diferenca >= remota.alterada ? [local, remota] : [remota, local];
  const escolher = (aqui, la, antes) => {
    if (aqui === la || la === antes) return local;
    return aqui === antes ? remota : recente;
  };
  const conflito = conteudoAqui !== conteudoLa && conteudoAqui !== conteudoAntes && conteudoLa !== conteudoAntes;
  const organizacao = escolher(organizacaoAqui, organizacaoLa, organizacaoAntes);
  const comOrganizacao = (nota) => ({ ...nota, ...Object.fromEntries(ORGANIZACAO.map((c) => [c, organizacao[c]])) });
  if (conflito && local.dia && local.dia === remota.dia) return { nota: comOrganizacao(juntarDia(recente, antiga)) };
  const nota = comOrganizacao(escolher(conteudoAqui, conteudoLa, conteudoAntes));
  const mesmoTexto = recente.html === antiga.html && JSON.stringify(recente.diagrama) === JSON.stringify(antiga.diagrama);
  if (!conflito || mesmoTexto) return { nota };
  const { dia, ...copia } = comOrganizacao(antiga);
  copia.id = `copia-${resumir(antiga.id + assinatura(antiga))}`;
  copia.titulo = `${nome(antiga)} (cópia de conflito)`;
  return { nota, copia };
}

async function trocarImagens(recebidas, saindo, remotas) {
  const ficam = [...notas.values()].filter((n) => !saindo.has(n.id));
  const usadas = new Set([...ficam, ...recebidas].flatMap((n) => analisar(n).imagens));
  const aqui = new Set(api.imagens());
  const la = new Set(remotas);
  let faltou = false;
  for (const imagem of usadas) {
    if (aqui.has(imagem) === la.has(imagem)) continue;
    // Uma imagem com problema não impede a troca das notas; ela é tentada de novo na próxima vez.
    try {
      if (la.has(imagem)) await api.buscarImagem(sincronia.par, imagem);
      else await api.enviarImagem(sincronia.par, imagem);
    } catch {
      faltou = true;
    }
  }
  return faltou;
}

async function rodada() {
  await gravarTudo();
  const remoto = await pedirAoComputador({ acao: 'listar', versao: 1 });
  // Os relógios dos aparelhos podem divergir.
  sincronia.diferenca = remoto.agora - Date.now();
  const la = new Map(remoto.notas);
  const aqui = new Map([...notas.values()].map((n) => [n.id, assinatura(n)]));
  // Um lado totalmente vazio indica dados perdidos, não que tudo foi excluído.
  if (!la.size || !aqui.size) base.clear();
  const ignoradas = new Set([...ilegiveis, ...remoto.ilegiveis]);

  const buscar = [];
  const enviar = [];
  const excluirLa = [];
  const excluirAqui = [];
  for (const id of new Set([...base.keys(), ...la.keys(), ...aqui.keys()])) {
    if (ignoradas.has(id)) continue;
    const [local, remota, anterior] = [aqui.get(id), la.get(id), base.get(id)];
    if (local === remota) {
      if (local) base.set(id, local);
      else base.delete(id);
    } else if (!local && remota === anterior) excluirLa.push({ id, antes: remota });
    else if (!remota && local === anterior) excluirAqui.push({ id, antes: local });
    else if (!remota || remota === anterior) enviar.push(id);
    else buscar.push(id);
  }

  // Cópias, porque a pessoa pode continuar editando durante a troca.
  const saida = enviar.map((id) => ({ nota: structuredClone(notas.get(id)), antes: la.get(id) ?? null }));
  const locais = new Map(buscar.filter((id) => aqui.has(id)).map((id) => [id, structuredClone(notas.get(id))]));
  const entrada = [];
  const copias = [];
  for (const ids of emLotes(buscar)) {
    for (const remota of (await pedirAoComputador({ acao: 'ler', ids })).notas) {
      const { id } = remota;
      const antesLa = assinatura(remota);
      if (antesLa !== la.get(id)) continue;
      const local = locais.get(id);
      const { nota, copia } = local ? fundir(local, remota, base.get(id)) : { nota: remota };
      if (copia && !notas.has(copia.id)) copias.push(copia);
      const final = assinatura(nota);
      if (final !== antesLa) saida.push({ nota, antes: antesLa });
      if (final !== aqui.get(id)) entrada.push({ nota, antes: aqui.get(id) ?? null });
      else if (final === antesLa) base.set(id, final);
    }
  }
  const semImagens = await trocarImagens([...entrada.map((e) => e.nota), ...copias],
    new Set([...entrada.map((e) => e.nota.id), ...excluirAqui.map((e) => e.id)]), remoto.imagens);

  // A cópia do conflito é gravada antes de a versão perdedora ser substituída em qualquer um dos lados.
  if (copias.length) {
    await aplicarMudancas({ gravar: copias.map((nota) => ({ nota, antes: null })), excluir: [] });
    saida.unshift(...copias.map((nota) => ({ nota, antes: null })));
  }

  const recusadas = new Set();
  for (const lote of emLotes(saida)) {
    const { aceitas } = await pedirAoComputador({ acao: 'aplicar', gravar: lote, excluir: [] });
    lote.forEach(({ nota }) => { if (!aceitas.includes(nota.id)) recusadas.add(nota.id); });
  }
  if (excluirLa.length) {
    const { aceitas } = await pedirAoComputador({ acao: 'aplicar', gravar: [], excluir: excluirLa });
    aceitas.forEach((id) => base.delete(id));
  }
  const possiveis = entrada.filter(({ nota }) => !recusadas.has(nota.id));
  const aceitas = new Set(await aplicarMudancas({ gravar: possiveis, excluir: excluirAqui }));
  excluirAqui.forEach(({ id }) => { if (aceitas.has(id)) base.delete(id); });

  const entrando = new Set(entrada.map(({ nota }) => nota.id));
  [...saida, ...entrada].forEach(({ nota }) => {
    if (!recusadas.has(nota.id) && (!entrando.has(nota.id) || aceitas.has(nota.id))) base.set(nota.id, assinatura(nota));
  });

  // Subnota cuja nota principal foi excluída no outro lado volta para a raiz.
  notas.forEach((n) => {
    if (!n.pai || notas.has(n.pai)) return;
    n.pai = null;
    gravar(n, false, false);
  });
  return { mudou: saida.length + entrada.length + excluirLa.length + excluirAqui.length > 0, semImagens, copias: copias.length };
}

async function sincronizar() {
  if (!sincronia.par) return;
  if (sincronia.rodando) {
    sincronia.denovo = true;
    return;
  }
  sincronia.rodando = true;
  clearTimeout(sincronia.relogio);
  const { par } = sincronia;
  try {
    let copias = 0;
    let resultado;
    let vez = 0;
    do {
      sincronia.denovo = false;
      resultado = await rodada();
      copias += resultado.copias;
      if (sincronia.par === par) guardarBase();
    } while ((resultado.mudou || sincronia.denovo) && ++vez < 4 && sincronia.par === par);
    const hora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    mostrarSituacao(resultado.semImagens ? `Sincronizado às ${hora}, mas faltaram imagens` : `Sincronizado às ${hora}`);
    if (copias) avisar(`${copias === 1 ? 'Uma nota mudou' : `${copias} notas mudaram`} nos dois aparelhos. A versão mais antiga foi guardada como cópia.`);
  } catch (erro) {
    mostrarSituacao(erro.message, true);
  }
  sincronia.rodando = false;
  agendarSincronia(10000);
}

function mostrarSituacao(texto, erro = false) {
  if (!sincronia.par) return;
  Object.assign(sincronia, { situacao: texto, erro });
  $('situacao').textContent = erro ? 'Sem sincronizar' : texto;
  const detalhe = document.querySelector('.situacao');
  if (!detalhe) return;
  detalhe.textContent = texto;
  detalhe.classList.toggle('erro', erro);
}

// Também é chamada depois de cada gravação. No computador não faz nada, porque quem conduz é o celular.
function agendarSincronia(espera = 1500) {
  if (!toque || !sincronia.par) return;
  if (sincronia.rodando) {
    sincronia.denovo = true;
    return;
  }
  clearTimeout(sincronia.relogio);
  if (!document.hidden) sincronia.relogio = setTimeout(sincronizar, espera);
}

// Só começa com as notas já carregadas: uma lista incompleta pareceria exclusão.
function iniciarSincronia(falhas) {
  falhas.forEach((arquivo) => ilegiveis.add(arquivo.replace(/\.json$/, '')));
  if (!toque) return api.atenderSincronia(atenderCelular);
  document.addEventListener('visibilitychange', () => agendarSincronia(0));
  agendarSincronia(0);
}

function parear(par) {
  sincronia.par = par;
  base.clear();
  guardarBase();
  if (par) localStorage.pareamento = JSON.stringify(par);
  else {
    delete localStorage.pareamento;
    clearTimeout(sincronia.relogio);
    $('situacao').textContent = 'Sincronizar';
    return;
  }
  mostrarSituacao('Sincronizando…');
  sincronizar();
}

function lerPareamento(texto) {
  const [marca, codigo, porta, enderecos] = texto.split('|');
  return marca === 'NOTAS' && codigo ? { codigo, porta: Number(porta), enderecos: enderecos.split(',').filter(Boolean) } : null;
}

/* Janelas */

const abrirSincronia = () => (toque ? dialogoCelular() : dialogoComputador());

function desenharQr(linhas) {
  const lado = linhas.length + 8;
  const traco = linhas.flatMap((linha, y) => [...linha].map((c, x) => (c === '1' ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
  return interpretar(`<svg class="qr" viewBox="0 0 ${lado} ${lado}" role="img" aria-label="QR code de pareamento"><path d="${traco}"/></svg>`);
}

async function dialogoComputador() {
  const corpo = el('div', { className: 'sincronia' });
  const dialogo = abrirDialogo(el('strong', { textContent: 'Sincronizar com o celular' }), corpo,
    el('div', { className: 'acoes' }, el('button', { textContent: 'Fechar', onclick: () => dialogo.close() })));
  let mostrado = '';
  const mostrar = (dados) => {
    const texto = JSON.stringify(dados);
    if (texto === mostrado) return;
    mostrado = texto;
    const botao = (rotulo, acao) => el('button', { className: 'criar', textContent: rotulo, onclick: () => executar(acao) });
    if (!dados.ativa) {
      corpo.replaceChildren(
        el('p', { textContent: 'As notas são trocadas direto entre os aparelhos, criptografadas, quando os dois estão na mesma rede com o Notas aberto.' }),
        el('p', { textContent: 'Ao ativar, o Windows pode pedir para liberar o acesso à rede.' }),
        botao('Ativar', 'ativar'));
      return;
    }
    corpo.replaceChildren(
      dados.erro ? el('p', { className: 'erro', textContent: dados.erro }) : '',
      el('p', { textContent: 'No celular, abra o Notas, toque em Sincronizar e leia este código:' }),
      desenharQr(dados.qr),
      el('p', { className: 'codigo', textContent: dados.codigo.match(/.{4}/g).join('-') }),
      el('p', { textContent: `Endereço: ${dados.enderecos.join(', ') || 'sem rede'}` }),
      el('p', { textContent: dados.ultimoContato ? `Último contato do celular: ${formatoCurto.format(dados.ultimoContato)}` : 'Nenhum celular se conectou desde que o Notas foi aberto.' }),
      el('div', { className: 'acoes' }, botao('Desativar', 'desativar'), botao('Trocar código', 'novo-codigo')));
  };
  const executar = async (acao) => {
    if (acao === 'novo-codigo' && !await api.confirmar('Trocar o código?', 'Os celulares já conectados param de sincronizar até lerem o código novo.', 'Trocar')) return;
    mostrar(await api.sincronia(acao));
  };
  await executar();
  const atualizar = setInterval(executar, 2000);
  dialogo.addEventListener('close', () => clearInterval(atualizar));
}

function dialogoCelular() {
  const corpo = el('div', { className: 'sincronia' });
  const dialogo = abrirDialogo(el('strong', { textContent: 'Sincronizar com o computador' }), corpo,
    el('div', { className: 'acoes' }, el('button', { textContent: 'Fechar', onclick: () => dialogo.close() })));
  const mostrar = () => {
    if (sincronia.par) {
      corpo.replaceChildren(
        el('p', { className: `situacao${sincronia.erro ? ' erro' : ''}`, textContent: sincronia.situacao || 'Sincronizando…' }),
        el('p', { textContent: 'A troca acontece sozinha quando os dois aparelhos estão na mesma rede com o Notas aberto.' }),
        el('div', { className: 'acoes' },
          el('button', { textContent: 'Desconectar', onclick: () => { parear(null); mostrar(); } }),
          el('button', { className: 'criar', textContent: 'Sincronizar agora', onclick: () => { mostrarSituacao('Sincronizando…'); sincronizar(); } })));
      return;
    }
    const conectar = (par) => {
      parear(par);
      mostrar();
    };
    const codigo = el('input', { placeholder: 'Código', ariaLabel: 'Código mostrado no computador', autocapitalize: 'characters', autocomplete: 'off' });
    const endereco = el('input', { placeholder: 'Endereço (opcional)', ariaLabel: 'Endereço do computador', inputMode: 'decimal', autocomplete: 'off' });
    const aviso = el('p', { className: 'erro' });
    corpo.replaceChildren(
      el('p', { textContent: 'No computador, abra o Notas e clique em Sincronizar para ver o código.' }),
      el('button', { className: 'criar', textContent: 'Ler QR code', onclick: () => lerComCamera(dialogo, corpo, conectar, mostrar) }),
      el('p', { textContent: 'Ou digite o código:' }), codigo, endereco, aviso,
      el('button', {
        className: 'criar',
        textContent: 'Conectar',
        onclick: () => {
          const limpo = codigo.value.toUpperCase().replace(/[^A-Z2-9]/g, '');
          const [ip, porta] = endereco.value.trim().split(':');
          if (limpo.length !== 20) aviso.textContent = 'O código tem 20 letras e números.';
          else conectar({ codigo: limpo, porta: Number(porta) || 47615, enderecos: ip ? [ip] : [] });
        },
      }));
  };
  mostrar();
}

async function lerComCamera(dialogo, corpo, aoLer, aoDesistir) {
  let camera;
  try {
    camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } });
  } catch {
    return avisar('Sem acesso à câmera. Permita o uso nas configurações do app ou digite o código.');
  }
  const video = el('video', { srcObject: camera, muted: true, playsInline: true });
  let lendo = true;
  const parar = () => {
    lendo = false;
    camera.getTracks().forEach((faixa) => faixa.stop());
  };
  dialogo.addEventListener('close', parar);
  if (!dialogo.isConnected) return parar();
  corpo.replaceChildren(el('p', { textContent: 'Aponte para o código na tela do computador.' }), video,
    el('button', { textContent: 'Cancelar', onclick: () => { parar(); aoDesistir(); } }));
  await video.play();
  while (lendo) {
    const par = lerPareamento(lerQuadro(video, video.videoWidth, video.videoHeight));
    if (par) {
      parar();
      return aoLer(par);
    }
    await new Promise((pronto) => { setTimeout(pronto, 200); });
  }
}

function lerQuadro(imagem, largura, altura) {
  if (!largura) return '';
  const escala = Math.min(1, 800 / Math.max(largura, altura));
  const quadro = el('canvas', { width: Math.round(largura * escala), height: Math.round(altura * escala) });
  const contexto = quadro.getContext('2d');
  contexto.drawImage(imagem, 0, 0, quadro.width, quadro.height);
  const { data } = contexto.getImageData(0, 0, quadro.width, quadro.height);
  let cinza = '';
  for (let i = 0; i < data.length; i += 4) cinza += String.fromCharCode((data[i] + 2 * data[i + 1] + data[i + 2]) >> 2);
  return api.lerQr(btoa(cinza), quadro.width, quadro.height);
}
