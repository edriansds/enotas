const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  carregar: () => ipcRenderer.invoke('carregar'),
  salvar: (nota) => ipcRenderer.invoke('salvar', nota),
  salvarAgora: (notas) => ipcRenderer.sendSync('salvar-agora', notas),
  confirmar: (mensagem, detalhe, acao) => ipcRenderer.invoke('confirmar', mensagem, detalhe, acao),
  excluir: (ids, imagens) => ipcRenderer.invoke('excluir', ids, imagens),
  imagem: (conteudo, extensao) => ipcRenderer.invoke('imagem', conteudo, extensao),
  aoMudar: (acao) => ipcRenderer.on('mudou', (_e, nota) => acao(nota)),
  exportar: (conteudo, titulo) => ipcRenderer.invoke('exportar', conteudo, titulo),
  alternarTema: () => ipcRenderer.invoke('alternar-tema'),
  sincronia: (acao) => ipcRenderer.invoke('sincronia', acao),
  atenderSincronia: (atender) => {
    ipcRenderer.on('consulta', async (_e, id, pedido) => {
      try {
        ipcRenderer.send('resposta', id, '', await atender(pedido));
      } catch (erro) {
        ipcRenderer.send('resposta', id, erro.message || 'Falha ao sincronizar', null);
      }
    });
    ipcRenderer.send('janela-pronta');
  },
  escolherArquivo: () => ipcRenderer.invoke('escolher-arquivo'),
  lerArquivo: (caminho, conhecido) => ipcRenderer.invoke('ler-arquivo', caminho, conhecido),
  gravarArquivo: (caminho, conteudo, alterado) => ipcRenderer.invoke('gravar-arquivo', caminho, conteudo, alterado),
  gravarArquivoComo: (conteudo, caminho) => ipcRenderer.invoke('gravar-arquivo-como', conteudo, caminho),
  escolherPasta: () => ipcRenderer.invoke('escolher-pasta'),
  listarPasta: (pasta) => ipcRenderer.invoke('listar-pasta', pasta),
  indexarPasta: (pasta) => ipcRenderer.invoke('indexar-pasta', pasta),
  acompanharPasta: (pasta) => ipcRenderer.send('acompanhar-pasta', pasta),
  aoMudarPasta: (acao) => ipcRenderer.on('pasta-mudou', (_e, pastas) => acao(pastas)),
  criarArquivo: (pasta, nome, ehPasta) => ipcRenderer.invoke('criar-arquivo', pasta, nome, ehPasta),
  renomearArquivo: (caminho, nome) => ipcRenderer.invoke('renomear-arquivo', caminho, nome),
  excluirArquivo: (caminho) => ipcRenderer.invoke('excluir-arquivo', caminho),
  mostrarArquivo: (caminho) => ipcRenderer.invoke('mostrar-arquivo', caminho),
  caminhoDe: (arquivo) => webUtils.getPathForFile(arquivo),
  aoAbrirArquivo: (acao) => ipcRenderer.on('abrir-arquivo', (_e, caminho) => acao(caminho)),
  abrirPasta: () => ipcRenderer.invoke('abrir-pasta'),
});
