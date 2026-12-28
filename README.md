# Notas

Aplicativo desktop para Windows de notas, atividades e diagramas, local e offline.

## Stack

| Camada | Tecnologia |
| --- | --- |
| Desktop | Electron 45 |
| Interface | HTML, CSS e JavaScript puros, sem framework nem etapa de build |
| Diagramas | SVG, com exportação em PNG via canvas |
| Dados | Arquivos JSON e imagens em disco, sem banco de dados |
| Servidor MCP | Node.js, `@modelcontextprotocol/server` 2.6 e `zod` 4 |
| Pacotes | npm |

## Como executar

Requer Node.js 22.12 ou superior.

```powershell
npm install
npm start
```

O servidor MCP usa stdio e normalmente é iniciado pelo cliente de LLM. Para iniciá-lo manualmente:

```powershell
npm run mcp
```

## Estrutura

| Arquivo | Função |
| --- | --- |
| `main.js` | Processo principal: janela, tema, arquivos e IPC |
| `preload.js` | Ponte entre a interface e o processo principal |
| `armazenamento.js` | Leitura e gravação das notas, usada pelo app e pelo servidor MCP |
| `mcp.js` | Servidor MCP |
| `ui/ui.js` | Navegação, notas e atividades |
| `ui/diagrama.js` | Editor e exportação de diagramas |

## Dados

As notas ficam em `%APPDATA%\Notas\dados`. Para usar outra pasta, defina a variável de ambiente `NOTAS_DADOS`; os dados ficam na subpasta `dados` dela.
