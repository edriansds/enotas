const { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, protocol, shell } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const explorador = require('./explorador');

const TIPOS = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml', avif: 'image/avif',
};

if (process.env.NOTAS_DADOS) app.setPath('userData', process.env.NOTAS_DADOS);
const dados = path.join(app.getPath('userData'), 'dados');
const pastaNotas = path.join(dados, 'notas');
const pastaImagens = path.join(dados, 'imagens');
const arquivoTema = path.join(app.getPath('userData'), 'tema');
let janela;

protocol.registerSchemesAsPrivileged([{ scheme: 'nota', privileges: { standard: true, secure: true } }]);

const { arquivoNota, salvar: salvarNoDisco, salvarSemTravar, lerSemTravar, carregarSemTravar } = require('./armazenamento')(pastaNotas);

// Último texto de cada nota que o app gravou ou já repassou à janela.
const gravadas = new Map();
const salvasAoFechar = new Set();

// Gravações e exclusões rodam uma por vez, na ordem em que foram pedidas.
let fila = Promise.resolve();
function enfileirar(acao) {
  const resultado = fila.then(acao);
  fila = resultado.catch(() => {});
  return resultado;
}

// Repassa à janela o que outro programa (o servidor MCP) gravou; o que o próprio app gravou é ignorado.
function acompanharPasta() {
  const conferir = async (nome) => {
    if (!fs.existsSync(path.join(pastaNotas, nome))) return;
    try {
      const { texto, nota } = await lerSemTravar(nome);
      if (gravadas.get(nota.id) === texto || janela.isDestroyed()) return;
      gravadas.set(nota.id, texto);
      janela.webContents.send('mudou', nota);
    } catch {
      // Arquivo inválido: o app continua com a versão que já tinha.
    }
  };

  let ultimaVarredura = Date.now();
  const varrer = async () => {
    const desde = ultimaVarredura - 1000;
    ultimaVarredura = Date.now();
    for (const nome of await fs.promises.readdir(pastaNotas)) {
      if (!nome.endsWith('.json')) continue;
      const dados = await fs.promises.stat(path.join(pastaNotas, nome)).catch(() => null);
      if (dados?.ctimeMs >= desde) await conferir(nome);
    }
  };

  const esperas = new Map();
  fs.watch(pastaNotas, (_evento, nome) => {
    if (nome && !nome.endsWith('.json')) return;
    clearTimeout(esperas.get(nome));
    esperas.set(nome, setTimeout(() => {
      esperas.delete(nome);
      // Em rajadas o Windows descarta avisos e manda um sem nome; aí é preciso conferir a pasta.
      if (nome) conferir(nome);
      else varrer();
    }, 100));
  });
}

// As regras da sincronização ficam na janela, que tem as notas com as edições ainda não gravadas.
const consultas = new Map();
let ultimaConsulta = 0;
const sincronia = require('./sincronia')({
  arquivo: path.join(app.getPath('userData'), 'sincronia.json'),
  pastaImagens,
  tipos: TIPOS,
  consultarJanela: (pedido) => new Promise((certo, falha) => {
    const id = ++ultimaConsulta;
    const limite = setTimeout(() => {
      consultas.delete(id);
      falha(new Error('O computador demorou a responder.'));
    }, 25000);
    consultas.set(id, { certo, falha, limite });
    janela.webContents.send('consulta', id, pedido);
  }),
});
ipcMain.on('resposta', (_e, id, erro, resposta) => {
  const consulta = consultas.get(id);
  if (!consulta) return;
  consultas.delete(id);
  clearTimeout(consulta.limite);
  if (erro) consulta.falha(new Error(erro));
  else consulta.certo(resposta);
});
ipcMain.on('janela-pronta', () => {
  sincronia.iniciar();
  abrirDoArgumento(process.argv, process.cwd());
});
ipcMain.handle('sincronia', (_e, acao) => sincronia.comandar(acao));

ipcMain.handle('carregar', carregarSemTravar);
ipcMain.handle('salvar', (_e, nota) => enfileirar(async () => {
  const texto = await salvarSemTravar(nota, () => salvasAoFechar.has(nota.id));
  if (texto) gravadas.set(nota.id, texto);
}));
ipcMain.on('salvar-agora', (e, notas) => {
  try {
    notas.forEach((nota) => {
      gravadas.set(nota.id, salvarNoDisco(nota));
      salvasAoFechar.add(nota.id);
    });
    e.returnValue = true;
  } catch (erro) {
    dialog.showErrorBox('Notas', `Não foi possível salvar as últimas alterações.\n\n${erro.message}`);
    e.returnValue = false;
  }
});
ipcMain.handle('confirmar', async (_e, mensagem, detalhe, acao) => {
  const { response } = await dialog.showMessageBox(janela, {
    type: 'warning', message: mensagem, detail: detalhe, buttons: [acao, 'Cancelar'], defaultId: 1, cancelId: 1,
  });
  return response === 0;
});
ipcMain.handle('excluir', (_e, ids, imagens) => enfileirar(async () => {
  for (const id of ids) await fs.promises.rm(arquivoNota(id), { force: true });
  for (const nome of imagens) await fs.promises.rm(path.join(pastaImagens, path.basename(nome)), { force: true });
}));
ipcMain.handle('imagem', async (_e, conteudo, extensao) => {
  if (!TIPOS[extensao]) throw new Error('Formato de imagem não aceito');
  const nome = `${crypto.randomUUID()}.${extensao}`;
  await fs.promises.writeFile(path.join(pastaImagens, nome), Buffer.from(conteudo));
  return nome;
});
ipcMain.handle('exportar', async (_e, conteudo, titulo) => {
  const arquivo = `${titulo.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').slice(0, 100)}.png`;
  const { filePath } = await dialog.showSaveDialog(janela, {
    title: 'Exportar diagrama',
    defaultPath: path.join(app.getPath('pictures'), arquivo),
    filters: [{ name: 'Imagem PNG', extensions: ['png'] }],
  });
  if (filePath) await fs.promises.writeFile(filePath, Buffer.from(conteudo));
  return Boolean(filePath);
});
ipcMain.handle('alternar-tema', () => {
  nativeTheme.themeSource = nativeTheme.shouldUseDarkColors ? 'light' : 'dark';
  fs.writeFileSync(arquivoTema, nativeTheme.themeSource);
});
ipcMain.handle('abrir-pasta', () => shell.openPath(dados));

const LIMITE_ARQUIVO = 10 * 1024 * 1024;
ipcMain.handle('escolher-arquivo', async () => {
  const { filePaths } = await dialog.showOpenDialog(janela, { title: 'Abrir arquivo', properties: ['openFile'] });
  return filePaths[0];
});
// conhecido: data da versão que a janela já tem; se for a mesma, o conteúdo não é lido de novo.
ipcMain.handle('ler-arquivo', async (_e, caminho, conhecido) => {
  const dadosArquivo = await fs.promises.stat(caminho);
  const { size, mtimeMs } = dadosArquivo;
  const nome = path.basename(caminho) || caminho;
  if (dadosArquivo.isDirectory()) return { nome, pasta: true };
  if (mtimeMs === conhecido) return { nome, alterado: mtimeMs };
  if (size > LIMITE_ARQUIVO) return { nome, grande: true };
  return { nome, conteudo: await fs.promises.readFile(caminho), alterado: mtimeMs };
});
async function gravarArquivo(caminho, conteudo) {
  await fs.promises.writeFile(caminho, conteudo);
  return { caminho, nome: path.basename(caminho), alterado: (await fs.promises.stat(caminho)).mtimeMs };
}
// alterado: data do arquivo quando foi aberto; 0 grava sem conferir.
ipcMain.handle('gravar-arquivo', async (_e, caminho, conteudo, alterado) => {
  const atual = alterado && await fs.promises.stat(caminho).catch(() => null);
  if (atual && atual.mtimeMs !== alterado) return { conflito: true };
  return gravarArquivo(caminho, conteudo);
});
ipcMain.handle('gravar-arquivo-como', async (_e, conteudo, caminho) => {
  const { filePath } = await dialog.showSaveDialog(janela, { title: 'Salvar como', defaultPath: caminho });
  return filePath ? gravarArquivo(filePath, conteudo) : null;
});
ipcMain.handle('escolher-pasta', async () => {
  const { filePaths: [caminho] } = await dialog.showOpenDialog(janela, { title: 'Abrir pasta', properties: ['openDirectory'] });
  return caminho ? { caminho, nome: path.basename(caminho) || caminho } : null;
});
ipcMain.handle('listar-pasta', (_e, pasta) => explorador.listar(pasta));
ipcMain.handle('indexar-pasta', (_e, pasta) => explorador.indexar(pasta));
ipcMain.on('acompanhar-pasta', (_e, pasta) => explorador.acompanhar(pasta, (pastas) => {
  if (!janela.isDestroyed()) janela.webContents.send('pasta-mudou', pastas);
}));
ipcMain.handle('criar-arquivo', (_e, pasta, nome, ehPasta) => explorador.criar(pasta, nome, ehPasta));
ipcMain.handle('renomear-arquivo', (_e, caminho, nome) => explorador.renomear(caminho, nome));
ipcMain.handle('excluir-arquivo', (_e, caminho) => shell.trashItem(caminho));
ipcMain.handle('mostrar-arquivo', (_e, caminho) => shell.showItemInFolder(caminho));

// O "Abrir com" do Windows passa o caminho do arquivo como argumento.
function abrirDoArgumento(argumentos, pasta) {
  const caminho = argumentos.slice(1).filter((a) => !a.startsWith('-')).map((a) => path.resolve(pasta, a))
    .findLast((c) => fs.statSync(c, { throwIfNoEntry: false })?.isFile());
  if (caminho) janela.webContents.send('abrir-arquivo', caminho);
}

function coresDaBarra() {
  return nativeTheme.shouldUseDarkColors
    ? { color: '#1b1c1e', symbolColor: '#a3a6ab', height: 40 }
    : { color: '#ffffff', symbolColor: '#63676e', height: 40 };
}

function abrirJanela() {
  janela = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 720,
    minHeight: 480,
    show: false,
    icon: path.join(__dirname, 'icone.ico'),
    backgroundColor: coresDaBarra().color,
    titleBarStyle: 'hidden',
    titleBarOverlay: coresDaBarra(),
    // Sem backgroundThrottling: false, a janela oculta demora a salvar e pode sobrescrever o que o servidor MCP gravou.
    webPreferences: { preload: path.join(__dirname, 'preload.js'), spellcheck: false, backgroundThrottling: false },
  });
  janela.once('ready-to-show', () => janela.show());
  janela.webContents.on('will-navigate', (e) => e.preventDefault());
  janela.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  janela.loadFile(path.join(__dirname, 'ui', 'index.html'));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argumentos, pasta) => {
    if (janela.isMinimized()) janela.restore();
    // O Windows pode negar o foco e só piscar a barra de tarefas; ficar no topo por um instante traz a janela à frente.
    janela.setAlwaysOnTop(true);
    janela.focus();
    janela.setAlwaysOnTop(false);
    abrirDoArgumento(argumentos, pasta);
  });
  app.on('window-all-closed', () => fila.then(() => app.quit()));
  app.whenReady().then(() => {
    fs.mkdirSync(pastaNotas, { recursive: true });
    fs.mkdirSync(pastaImagens, { recursive: true });
    Menu.setApplicationMenu(null);
    const tema = fs.existsSync(arquivoTema) && fs.readFileSync(arquivoTema, 'utf8');
    if (tema === 'light' || tema === 'dark') nativeTheme.themeSource = tema;
    protocol.handle('nota', async (req) => {
      const nome = path.basename(new URL(req.url).pathname);
      try {
        const conteudo = await fs.promises.readFile(path.join(pastaImagens, nome));
        return new Response(conteudo, { headers: { 'content-type': TIPOS[path.extname(nome).slice(1)] } });
      } catch {
        return new Response(null, { status: 404 });
      }
    });
    nativeTheme.on('updated', () => janela.setTitleBarOverlay(coresDaBarra()));
    abrirJanela();
    acompanharPasta();
  });
}
