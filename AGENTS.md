# Instruções para agentes

App de notas, atividades e diagramas para desktop, em Electron, e Android, em WebView. A stack, os comandos e a estrutura dos arquivos estão no [README.md](README.md).

## Convenções

- JavaScript puro em CommonJS, sem TypeScript, framework ou etapa de build. Não adicione dependências sem necessidade concreta.
- Nomes de funções, variáveis, classes CSS e textos da interface em português.
- Comente só o que o código não deixa claro, como o motivo de um contorno.
- Na interface, crie elementos com `el()` e `svg()` e use os ícones de `ICONES`, em `ui/ui.js`.
- Para modais, use `abrirDialogo()`, `confirmar()` e `pedirNome()`, de `ui/modal.js`, nos dois sistemas.
- Cores vêm das variáveis de `ui/estilo.css`, definidas com `light-dark()`. Toda tela deve funcionar nos dois temas.
- A CSP bloqueia scripts e estilos embutidos no HTML. Para estilo dinâmico, use classes ou `elemento.style`.
- A interface é a mesma no desktop e no Android. No Android, `<html>` tem a classe `android`: use-a no CSS e a constante `toque` no JavaScript.
- Ao mudar `window.api`, ajuste `preload.js` e `main.js` no desktop e `ui/android.js` e `Ponte.java` no Android.

## Dados

- Cada nota é um JSON com `id`, `pai`, `titulo`, `html`, `ordem`, `criada`, `alterada` e `lixeira`. A nota de atividades do dia também tem `dia`.
- Em `html`, cada linha é um `<div>` com `data-tipo` (`titulo`, `lista` ou `tarefa`), `data-nivel` e `data-feita` (data de conclusão).
- Diagrama é uma nota com o campo `diagrama`, com `nos` e `setas`. O `html` dela guarda só os textos, para a busca.
- O app e o servidor MCP gravam os mesmos arquivos. Use sempre `armazenamento.js`; no Android, quem grava é `Ponte.java`, no mesmo formato. O app aberto percebe gravações externas com `fs.watch` e atualiza a interface.
- Ao mudar o formato dos dados, ajuste a interface e o `mcp.js`, e mantenha legíveis as notas existentes.
- Na sincronização, o celular decide o que muda nos dois lados (`rodada`, em `ui/sincronia.js`) e o computador só atende. Mudanças no formato das mensagens exigem ajustar `sincronia.js` e `Computador.java` e aumentar `versao` no pedido `listar`.
- A nota do dia tem identificador fixo por dia e grupo (`idDoDia`), igual em `ui/ui.js` e `mcp.js`, para os aparelhos não criarem duas.
- O modo Arquivos não usa `armazenamento.js`: grava direto no arquivo escolhido, só quando a pessoa salva. Pasta aberta, abas, recentes e rascunhos ficam no `localStorage`.
- No `mcp.js`, não escreva em `stdout` (`console.log`): ele é o canal do protocolo.

## Verificação

- Rode `npm run lint` e `npm test`, que só cobre `armazenamento.js`, `explorador.js` e `ui/codificacao.js`, e teste a mudança no app.
- Nunca teste com as notas reais. Defina `NOTAS_DADOS` com uma pasta temporária antes de abrir o app ou o servidor MCP:

```powershell
$env:NOTAS_DADOS = "$env:TEMP\notas-teste"; npm start
```

- O app tem instância única por pasta de dados: com a mesma pasta, a segunda abertura só traz a janela existente para a frente.
