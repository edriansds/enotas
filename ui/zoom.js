/* Zoom: o do app inteiro, só no desktop, e o do texto do editor de notas e de arquivos. O diagrama tem o próprio. */

const NIVEIS_APP = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const NIVEIS_TEXTO = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const nivelValido = (guardado, niveis) => (niveis.includes(Number(guardado)) ? Number(guardado) : 1);
const porcentagem = (nivel) => `${Math.round(nivel * 100)}%`;
let zoomApp = nivelValido(localStorage.zoomApp, NIVEIS_APP);
let zoomTexto = nivelValido(localStorage.zoomTexto, NIVEIS_TEXTO);

function vizinho(niveis, atual, passo) {
  return passo ? niveis[Math.max(0, Math.min(niveis.indexOf(atual) + passo, niveis.length - 1))] : 1;
}

function aplicarZoomApp() {
  api.zoom(zoomApp);
  document.documentElement.style.setProperty('--zoom-app', zoomApp);
}

// passo: 1 aumenta, -1 diminui e 0 volta a 100%.
function mudarZoomApp(passo) {
  zoomApp = vizinho(NIVEIS_APP, zoomApp, passo);
  localStorage.zoomApp = zoomApp;
  aplicarZoomApp();
  if (zoomApp === 1) avisar('Zoom do app: 100%');
  else avisar(`Zoom do app: ${porcentagem(zoomApp)}`, 'Restaurar', () => mudarZoomApp(0));
}

function aplicarZoomTexto() {
  document.documentElement.style.setProperty('--zoom-texto', zoomTexto);
  document.querySelectorAll('.zoom-valor').forEach((b) => { b.textContent = porcentagem(zoomTexto); });
}

function mudarZoomTexto(passo) {
  zoomTexto = vizinho(NIVEIS_TEXTO, zoomTexto, passo);
  localStorage.zoomTexto = zoomTexto;
  aplicarZoomTexto();
  if (agrupadas) desenharCursores();
}

function controleZoom() {
  const botao = (texto, dica, passo, className = '') => el('button', {
    className, textContent: texto, title: dica, ariaLabel: dica, onmousedown: (e) => e.preventDefault(), onclick: () => mudarZoomTexto(passo),
  });
  return el('span', { className: 'zoom', role: 'group', ariaLabel: 'Tamanho do texto' },
    botao('A−', 'Diminuir o texto (Ctrl+Shift+< ou Ctrl+roda do mouse)', -1),
    botao(porcentagem(zoomTexto), 'Voltar o texto a 100%', 0, 'zoom-valor'),
    botao('A+', 'Aumentar o texto (Ctrl+Shift+> ou Ctrl+roda do mouse)', 1));
}

// Devolve true quando a tecla é de zoom.
function atalhoZoom(e) {
  if (!api.zoom || !e.ctrlKey || e.altKey || e.metaKey) return false;
  if (e.shiftKey && (e.code === 'Period' || e.code === 'Comma')) mudarZoomTexto(e.code === 'Period' ? 1 : -1);
  else if (e.key === '+' || e.key === '=') mudarZoomApp(1);
  else if (e.key === '-') mudarZoomApp(-1);
  else if (e.key === '0') mudarZoomApp(0);
  else return false;
  return true;
}

if (api.zoom) {
  aplicarZoomApp();
  // O touchpad manda muitos passos pequenos; a roda do mouse, um de cerca de 100.
  let acumulado = 0;
  document.addEventListener('wheel', (e) => {
    if (!e.ctrlKey || e.defaultPrevented) return;
    e.preventDefault();
    acumulado += e.deltaY;
    if (Math.abs(acumulado) < 50) return;
    const passo = acumulado < 0 ? 1 : -1;
    acumulado = 0;
    if (e.target.closest('.editor, .texto-arquivo')) mudarZoomTexto(passo);
    else mudarZoomApp(passo);
  }, { passive: false });
}
aplicarZoomTexto();
