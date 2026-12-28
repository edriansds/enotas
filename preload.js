const { contextBridge, ipcRenderer } = require('electron');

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
  abrirPasta: () => ipcRenderer.invoke('abrir-pasta'),
});
