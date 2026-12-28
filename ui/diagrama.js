/* Diagrama: nota com o campo "diagrama" = { nos: [{ id, forma, x, y, texto }], setas: [{ id, de, para, texto }] }.
   x e y são o centro do nó; o tamanho é calculado a partir do texto. */

const LARGURA_TEXTO = 220;
const ALTURA_LINHA = 20;
const medidor = document.createElement('canvas').getContext('2d');
medidor.font = '14px "Segoe UI", system-ui, sans-serif';

function svg(tag, atributos = {}, ...filhos) {
  const no = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(atributos).forEach(([chave, valor]) => no.setAttribute(chave, valor));
  no.append(...filhos.filter((f) => f != null));
  return no;
}

function quebrarTexto(texto) {
  return texto.split('\n').flatMap((paragrafo) => {
    const linhas = [''];
    paragrafo.split(' ').forEach((palavra) => {
      const junto = linhas.at(-1) ? `${linhas.at(-1)} ${palavra}` : palavra;
      if (linhas.at(-1) && medidor.measureText(junto).width > LARGURA_TEXTO) linhas.push(palavra);
      else linhas[linhas.length - 1] = junto;
    });
    return linhas;
  });
}

const medidas = new WeakMap();
function medir(no) {
  const guardada = medidas.get(no);
  if (guardada?.texto === no.texto && guardada.forma === no.forma) return guardada.medida;
  const medida = calcularMedida(no);
  medidas.set(no, { texto: no.texto, forma: no.forma, medida });
  return medida;
}

function calcularMedida(no) {
  const linhas = quebrarTexto(no.texto);
  const l = Math.max(...linhas.map((t) => medidor.measureText(t).width));
  const a = linhas.length * ALTURA_LINHA;
  if (no.forma === 'losango') return { linhas, l: Math.max(140, l * 1.7 + 50), a: Math.max(80, a * 2.4 + 40) };
  if (no.forma === 'elipse') return { linhas, l: Math.max(120, l * 1.3 + 30), a: Math.max(50, a * 1.6 + 20) };
  return { linhas, l: Math.max(120, l + 32), a: Math.max(50, a + 24) };
}

function contem(no, { l, a }, x, y) {
  const dx = Math.abs(x - no.x) / (l / 2);
  const dy = Math.abs(y - no.y) / (a / 2);
  if (no.forma === 'losango') return dx + dy <= 1;
  if (no.forma === 'elipse') return dx * dx + dy * dy <= 1;
  return dx <= 1 && dy <= 1;
}

function borda(no, tamanho, de, para) {
  let dentro = 0;
  let fora = 1;
  for (let i = 0; i < 20; i++) {
    const t = (dentro + fora) / 2;
    if (contem(no, tamanho, de.x + (para.x - de.x) * t, de.y + (para.y - de.y) * t)) dentro = t;
    else fora = t;
  }
  return { x: de.x + (para.x - de.x) * fora, y: de.y + (para.y - de.y) * fora };
}

function textoSvg(linhas, x, y) {
  const topo = y - ((linhas.length - 1) * ALTURA_LINHA) / 2;
  return svg('text', {}, ...linhas.map((linha, i) => {
    const t = svg('tspan', { x, y: topo + i * ALTURA_LINHA });
    t.textContent = linha;
    return t;
  }));
}

function linhaComPonta(a, b) {
  const angulo = Math.atan2(b.y - a.y, b.x - a.x);
  const canto = (giro) => `${b.x - 11 * Math.cos(angulo + giro)} ${b.y - 11 * Math.sin(angulo + giro)}`;
  return [
    svg('path', { class: 'traco', d: `M${a.x} ${a.y}L${b.x} ${b.y}` }),
    svg('path', { class: 'ponta', d: `M${b.x} ${b.y}L${canto(0.45)}L${canto(-0.45)}Z` }),
  ];
}

function pontosDaSeta(diagrama, seta) {
  const de = diagrama.nos.find((n) => n.id === seta.de);
  const para = diagrama.nos.find((n) => n.id === seta.para);
  // Ida e volta entre os mesmos nós correm lado a lado em vez de se sobrepor.
  const volta = diagrama.setas.some((s) => s.de === seta.para && s.para === seta.de);
  const distancia = Math.hypot(para.x - de.x, para.y - de.y) || 1;
  const dx = volta ? (-(para.y - de.y) / distancia) * 12 : 0;
  const dy = volta ? ((para.x - de.x) / distancia) * 12 : 0;
  const p = { x: de.x + dx, y: de.y + dy };
  const q = { x: para.x + dx, y: para.y + dy };
  return [borda(de, medir(de), p, q), borda(para, medir(para), q, p)];
}

const classeItem = (tipo, item, selecionado) => `${tipo}${item.id === selecionado ? ' selecionado' : ''}`;

function desenharSeta(diagrama, s, selecionado) {
  const [a, b] = pontosDaSeta(diagrama, s);
  return svg('g', { class: classeItem('seta-diagrama', s, selecionado), 'data-id': s.id },
    svg('path', { class: 'alvo', d: `M${a.x} ${a.y}L${b.x} ${b.y}` }),
    ...linhaComPonta(a, b),
    s.texto ? textoSvg(quebrarTexto(s.texto), (a.x + b.x) / 2, (a.y + b.y) / 2) : null);
}

function desenharNo(n, selecionado) {
  const { linhas, l, a } = medir(n);
  let forma;
  if (n.forma === 'losango') {
    forma = svg('path', { d: `M${n.x} ${n.y - a / 2}L${n.x + l / 2} ${n.y}L${n.x} ${n.y + a / 2}L${n.x - l / 2} ${n.y}Z` });
  } else if (n.forma === 'elipse') {
    forma = svg('ellipse', { cx: n.x, cy: n.y, rx: l / 2, ry: a / 2 });
  } else {
    forma = svg('rect', { x: n.x - l / 2, y: n.y - a / 2, width: l, height: a, rx: 6 });
  }
  return svg('g', { class: classeItem('no', n, selecionado), 'data-id': n.id }, forma, textoSvg(linhas, n.x, n.y));
}

const desenharDiagrama = (diagrama, selecionado) => [
  ...diagrama.setas.map((s) => desenharSeta(diagrama, s, selecionado)),
  ...diagrama.nos.map((n) => desenharNo(n, selecionado)),
];

function limites(diagrama) {
  const rotulos = diagrama.setas.filter((s) => s.texto).map((s) => {
    const [a, b] = pontosDaSeta(diagrama, s);
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, texto: s.texto };
  });
  const caixas = [...diagrama.nos, ...rotulos].map((n) => ({ ...n, ...medir(n) }));
  const x = Math.min(...caixas.map((c) => c.x - c.l / 2)) - 20;
  const y = Math.min(...caixas.map((c) => c.y - c.a / 2)) - 20;
  return {
    x,
    y,
    l: Math.max(...caixas.map((c) => c.x + c.l / 2)) + 20 - x,
    a: Math.max(...caixas.map((c) => c.y + c.a / 2)) + 20 - y,
  };
}

function miniatura(diagrama) {
  if (!diagrama.nos.length) return null;
  const { x, y, l, a } = limites(diagrama);
  return svg('svg', { class: 'diagrama miniatura', viewBox: `${x} ${y} ${l} ${a}`, width: l, 'aria-hidden': 'true' },
    ...desenharDiagrama(diagrama));
}

const ESTILOS = ['fill', 'stroke', 'stroke-width', 'stroke-linejoin', 'paint-order', 'font-family', 'font-size', 'text-anchor', 'dominant-baseline'];

async function exportarDiagrama(nota) {
  if (!nota.diagrama.nos.length) return avisar('O diagrama está vazio.');
  const { l, a } = limites(nota.diagrama);
  const escala = Math.min(2, 8000 / Math.max(l, a));
  const desenho = miniatura(nota.diagrama);
  desenho.setAttribute('width', l * escala);
  desenho.setAttribute('height', a * escala);
  // Sempre em cores claras, para a imagem servir em documentos. Fora da página o CSS não vale, então vai embutido.
  desenho.style.colorScheme = 'light';
  document.body.append(desenho);
  desenho.querySelectorAll('*').forEach((no) => {
    const estilo = getComputedStyle(no);
    ESTILOS.forEach((e) => no.setAttribute(e, estilo.getPropertyValue(e)));
  });
  desenho.remove();
  desenho.removeAttribute('style');
  try {
    const imagem = new Image();
    imagem.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(desenho))}`;
    await imagem.decode();
    const tela = el('canvas', { width: Math.ceil(l * escala), height: Math.ceil(a * escala) });
    const pincel = tela.getContext('2d');
    pincel.fillStyle = '#ffffff';
    pincel.fillRect(0, 0, tela.width, tela.height);
    pincel.drawImage(imagem, 0, 0);
    const png = await new Promise((pronto) => { tela.toBlob(pronto, 'image/png'); });
    if (await api.exportar(await png.arrayBuffer(), nome(nota))) avisar('Diagrama exportado.');
  } catch {
    avisar('Não foi possível exportar o diagrama. Tente salvar em outra pasta.');
  }
}

function criarQuadro(nota) {
  let d = nota.diagrama;
  let selecionado = null;
  let gesto = null;
  let clique = null;
  const dedos = new Map();
  let salvo = JSON.stringify(d);
  const camera = { x: 0, y: 0, z: 1 };

  const camada = svg('g');
  const tela = svg('svg', {
    class: 'diagrama', tabindex: 0, role: 'application', 'aria-label': 'Área do diagrama',
  }, camada);
  const dica = el('p', {
    className: 'dica',
    textContent: `${toque ? 'Toque' : 'Clique'} duas vezes para criar uma caixa. Arraste os pontos em volta dela para ligar a outra.`,
  });
  const quadro = el('div', { className: 'quadro' }, tela, dica);

  const noDe = (id) => d.nos.find((n) => n.id === id);
  const itemDe = (id) => noDe(id) ?? d.setas.find((s) => s.id === id);
  const grade = (v) => Math.round(v / 10) * 10;
  const noMundo = (e) => {
    const r = tela.getBoundingClientRect();
    return { x: (e.clientX - r.left - camera.x) / camera.z, y: (e.clientY - r.top - camera.y) / camera.z };
  };
  const idSob = (e) => {
    const alvo = document.elementFromPoint(e.clientX, e.clientY);
    return tela.contains(alvo) ? alvo.closest('[data-id]')?.dataset.id : undefined;
  };

  const posicionarCamera = () => camada.setAttribute('transform', `translate(${camera.x} ${camera.y}) scale(${camera.z})`);
  let desenhoPedido = 0;
  const pedirDesenho = () => { desenhoPedido ||= requestAnimationFrame(desenharGesto); };

  function desenhar() {
    cancelAnimationFrame(desenhoPedido);
    desenhoPedido = 0;
    posicionarCamera();
    camada.replaceChildren(...desenharDiagrama(d, selecionado));
    dica.hidden = d.nos.length > 0;
    desenharApoio();
  }

  // Durante o arraste só muda o nó movido, com as setas dele, ou a prévia da ligação.
  function desenharGesto() {
    desenhoPedido = 0;
    if (gesto?.moveu) {
      const { no } = gesto;
      const trocar = (id, novo) => camada.querySelector(`[data-id="${CSS.escape(id)}"]`)?.replaceWith(novo);
      d.setas.filter((s) => s.de === no.id || s.para === no.id).forEach((s) => trocar(s.id, desenharSeta(d, s, selecionado)));
      trocar(no.id, desenharNo(no, selecionado));
    }
    desenharApoio();
  }

  function desenharApoio() {
    camada.querySelectorAll('.previa, .alca').forEach((item) => item.remove());
    const no = noDe(selecionado);
    if (gesto?.tipo === 'ligar') {
      camada.append(svg('g', { class: 'previa' }, ...linhaComPonta(borda(no, medir(no), no, gesto.ponto), gesto.ponto)));
    } else if (no) {
      const { l, a } = medir(no);
      [[0, -a / 2 - 14], [l / 2 + 14, 0], [0, a / 2 + 14], [-l / 2 - 14, 0]].forEach(([x, y]) => camada.append(
        svg('circle', { class: 'alca', 'data-alca': '', cx: no.x + x, cy: no.y + y, r: 6 })));
    }
  }

  function aproximar(z, { x, y }) {
    const novo = Math.max(0.2, Math.min(3, z));
    camera.x += x * (camera.z - novo);
    camera.y += y * (camera.z - novo);
    camera.z = novo;
  }

  // Dois dedos movem a tela e mudam o zoom.
  const pinca = () => {
    const [a, b] = [...dedos.values()];
    return { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2, abertura: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1 };
  };

  function guardar(registra) {
    nota.diagrama = d;
    // O texto dos itens também fica em html para a busca encontrá-lo.
    nota.html = [...d.nos, ...d.setas].map((i) => el('div', { textContent: i.texto }).outerHTML).join('');
    gravar(nota, true, registra ? null : false);
  }

  function confirmar() {
    const agora = JSON.stringify(d);
    if (agora !== salvo) {
      salvo = agora;
      guardar(true);
    }
    desenhar();
  }

  function recarregar() {
    d = nota.diagrama;
    salvo = JSON.stringify(d);
    selecionado = null;
    desenhar();
  }

  function adicionar(forma, x, y, origem) {
    const no = { id: crypto.randomUUID(), forma, x: grade(x), y: grade(y), texto: '' };
    while (d.nos.some((n) => n.x === no.x && n.y === no.y)) {
      no.x += 20;
      no.y += 20;
    }
    d.nos.push(no);
    if (origem) d.setas.push({ id: crypto.randomUUID(), de: origem, para: no.id, texto: '' });
    selecionado = no.id;
    confirmar();
    editar(no.id);
  }

  function remover() {
    if (!selecionado) return;
    d.nos = d.nos.filter((n) => n.id !== selecionado);
    d.setas = d.setas.filter((s) => ![s.id, s.de, s.para].includes(selecionado));
    selecionado = null;
    confirmar();
  }

  function editar(id) {
    const item = itemDe(id);
    const original = item.texto;
    let centro = item;
    if (item.de) {
      const [a, b] = pontosDaSeta(d, item);
      centro = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
    const campo = el('textarea', { value: original, rows: 1, ariaLabel: 'Texto do item', spellcheck: false });
    campo.style.left = `${centro.x * camera.z + camera.x}px`;
    campo.style.top = `${centro.y * camera.z + camera.y}px`;
    campo.style.fontSize = `${14 * camera.z}px`;
    campo.style.maxWidth = `${(LARGURA_TEXTO + 20) * camera.z}px`;
    let aberto = true;
    // O teclado virtual encolhe a área e cobriria um item na parte de baixo; o desenho sobe enquanto o texto está aberto.
    let subiu = 0;
    const teclado = toque && new ResizeObserver(() => {
      const passou = centro.y * camera.z + camera.y - quadro.clientHeight + 40;
      if (passou <= 0) return;
      subiu += passou;
      camera.y -= passou;
      campo.style.top = `${centro.y * camera.z + camera.y}px`;
      posicionarCamera();
    });
    if (teclado) teclado.observe(quadro);
    const fechar = () => {
      if (!aberto) return;
      aberto = false;
      if (teclado) teclado.disconnect();
      camera.y += subiu;
      campo.remove();
      confirmar();
    };
    campo.oninput = () => {
      item.texto = campo.value;
      guardar(false);
      desenhar();
    };
    campo.onblur = fechar;
    campo.onkeydown = (e) => {
      if (e.isComposing || !(e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey))) return;
      e.preventDefault();
      if (e.key === 'Escape' && item.texto !== original) {
        item.texto = original;
        guardar(false);
      }
      fechar();
      tela.focus();
    };
    quadro.append(campo);
    campo.focus();
    campo.select();
  }

  function enquadrar() {
    const r = tela.getBoundingClientRect();
    if (d.nos.length) {
      const { x, y, l, a } = limites(d);
      camera.z = Math.min(1, r.width / l, r.height / a);
      camera.x = r.width / 2 - (x + l / 2) * camera.z;
      camera.y = r.height / 2 - (y + a / 2) * camera.z;
    } else Object.assign(camera, { x: r.width / 2, y: r.height / 2, z: 1 });
    desenhar();
  }

  tela.addEventListener('pointerdown', (e) => {
    if (e.button > 1) return;
    tela.focus();
    tela.setPointerCapture(e.pointerId);
    if (e.pointerType === 'touch') dedos.set(e.pointerId, e);
    if (dedos.size > 1) {
      if (gesto?.moveu) confirmar();
      gesto = dedos.size === 2 ? { tipo: 'pinca', anterior: pinca() } : null;
      return desenhar();
    }
    const ponto = noMundo(e);
    const id = e.target.closest('[data-id]')?.dataset.id;
    if (e.button === 0 && 'alca' in e.target.dataset) {
      gesto = { tipo: 'ligar', inicio: ponto, ponto };
      return;
    }
    if (e.button === 0) selecionado = id ?? null;
    const no = e.button === 0 && noDe(id);
    if (no) gesto = { tipo: 'mover', no, dx: no.x - ponto.x, dy: no.y - ponto.y, inicio: ponto };
    else if (!id || e.button === 1) gesto = { tipo: 'tela', x: camera.x - e.clientX, y: camera.y - e.clientY };
    desenhar();
  });
  tela.addEventListener('pointermove', (e) => {
    if (dedos.has(e.pointerId)) dedos.set(e.pointerId, e);
    if (!gesto) return;
    if (gesto.tipo === 'pinca') {
      const { anterior } = gesto;
      const atual = gesto.anterior = pinca();
      camera.x += atual.clientX - anterior.clientX;
      camera.y += atual.clientY - anterior.clientY;
      aproximar(camera.z * (atual.abertura / anterior.abertura), noMundo(atual));
      return posicionarCamera();
    }
    const ponto = noMundo(e);
    if (gesto.tipo === 'tela') {
      Object.assign(camera, { x: gesto.x + e.clientX, y: gesto.y + e.clientY });
      return posicionarCamera();
    }
    if (gesto.tipo === 'ligar') gesto.ponto = ponto;
    else if (gesto.moveu || Math.hypot(ponto.x - gesto.inicio.x, ponto.y - gesto.inicio.y) > 4) {
      gesto.moveu = true;
      gesto.no.x = grade(ponto.x + gesto.dx);
      gesto.no.y = grade(ponto.y + gesto.dy);
    }
    pedirDesenho();
  });
  tela.addEventListener('pointerup', (e) => {
    const feito = gesto;
    const varios = dedos.size > 1 || feito?.tipo === 'pinca';
    dedos.delete(e.pointerId);
    gesto = null;
    if (varios) {
      clique = null;
      return;
    }
    if (feito?.tipo === 'ligar') {
      const ponto = noMundo(e);
      const destino = noDe(idSob(e));
      const arrastou = Math.hypot(ponto.x - feito.inicio.x, ponto.y - feito.inicio.y) > 20;
      if (!destino && arrastou) return adicionar('retangulo', ponto.x, ponto.y, selecionado);
      if (destino && destino.id !== selecionado && !d.setas.some((s) => s.de === selecionado && s.para === destino.id)) {
        d.setas.push({ id: crypto.randomUUID(), de: selecionado, para: destino.id, texto: '' });
      }
    }
    confirmar();
    // O redesenho troca os elementos entre os cliques, e aí o navegador não dispara dblclick.
    const anterior = clique;
    clique = e.button === 0 && feito?.tipo !== 'ligar' && !feito?.moveu ? e : null;
    if (!clique || !anterior || e.timeStamp - anterior.timeStamp > 450
      || Math.hypot(e.clientX - anterior.clientX, e.clientY - anterior.clientY) > (toque ? 24 : 6)) return;
    clique = null;
    const { x, y } = noMundo(e);
    if (selecionado) editar(selecionado);
    else adicionar('retangulo', x, y);
  });
  tela.addEventListener('pointercancel', (e) => {
    dedos.delete(e.pointerId);
    gesto = null;
    confirmar();
  });
  tela.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (quadro.querySelector('textarea')) tela.focus();
    if (e.ctrlKey) {
      aproximar(camera.z * Math.exp(-e.deltaY / 500), noMundo(e));
    } else {
      camera.x -= e.shiftKey ? e.deltaY : e.deltaX;
      camera.y -= e.shiftKey ? 0 : e.deltaY;
    }
    posicionarCamera();
  }, { passive: false });
  tela.addEventListener('keydown', (e) => {
    const tecla = e.key.toLowerCase();
    const passo = { arrowup: [0, -10], arrowdown: [0, 10], arrowleft: [-10, 0], arrowright: [10, 0] }[tecla];
    const no = noDe(selecionado);
    if (gesto) return e.stopPropagation();
    if (e.ctrlKey || e.altKey) return;
    else if (tecla === 'delete' || tecla === 'backspace') remover();
    else if ((tecla === 'enter' || tecla === 'f2') && selecionado) editar(selecionado);
    else if (tecla === 'escape') {
      selecionado = null;
      desenhar();
    } else if (passo && no) {
      no.x += passo[0];
      no.y += passo[1];
      confirmar();
    } else return;
    e.preventDefault();
  });

  const observador = new ResizeObserver(() => {
    observador.disconnect();
    enquadrar();
  });
  observador.observe(tela);

  // O foco na área fecha antes um texto em edição.
  const naTela = (acao) => () => {
    tela.focus();
    acao();
  };
  return {
    quadro,
    enquadrar: naTela(enquadrar),
    remover: naTela(remover),
    exportar: naTela(() => exportarDiagrama(nota)),
    recarregar,
    desfazerItem: naTela(desfazer),
    refazerItem: naTela(refazer),
    adicionar: (forma) => {
      const r = tela.getBoundingClientRect();
      adicionar(forma, (r.width / 2 - camera.x) / camera.z, (r.height / 2 - camera.y) / camera.z);
    },
  };
}
