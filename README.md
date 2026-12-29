# Notas

Aplicativo de notas, atividades e diagramas para Windows e Android, local e offline.

## Stack

| Camada | Tecnologia |
| --- | --- |
| Desktop | Electron 45 |
| Android | Java e WebView; ZXing só para ler o QR code do pareamento |
| Interface | HTML, CSS e JavaScript puros, sem framework nem etapa de build |
| Diagramas | SVG, com exportação em PNG via canvas |
| Dados | Arquivos JSON e imagens em disco, sem banco de dados |
| Sincronização | TCP na rede local com AES-256-GCM; `qrcode-generator` para o QR code |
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

## Atalhos no computador

| Atalho | Ação |
| --- | --- |
| Ctrl+N | Nova nota |
| Ctrl+Shift+N | Nova subnota da nota aberta |
| Ctrl+K | Buscar em todas as notas |
| Ctrl+F | Buscar na nota aberta. Enter ou F3 avança, com Shift volta, Esc fecha. Fora de uma nota de texto, busca em todas |
| Ctrl+D | Selecionar a palavra do cursor e, a cada vez, juntar a próxima ocorrência. Digitar, apagar e colar vale para todas; Enter ou Esc encerra |
| Ctrl+Shift+D | Selecionar todas as ocorrências de uma vez |
| Delete | Mover para a lixeira a nota selecionada na lista ou nos cartões, fora da edição de texto. No diagrama, remove o item selecionado |
| F2 | Renomear a nota aberta ou selecionada. No diagrama, edita o item selecionado |
| Alt+← e Alt+→ | Voltar e avançar entre as telas visitadas |
| Ctrl+1 a Ctrl+4 | Abrir Atividades, Cascata, Diagramas e Lixeira |
| Ctrl+B | Recolher ou abrir a barra lateral |
| Alt+↑ e Alt+↓ | Mover as linhas selecionadas |
| Ctrl+Z, Ctrl+Y ou Ctrl+Shift+Z | Desfazer e refazer |
| Ctrl+L, Ctrl+Shift+L, Ctrl+H | Checklist, lista e título |
| Ctrl+Enter | Concluir ou reabrir a tarefa |
| Tab, Shift+Tab | Aumentar e diminuir o recuo |

## Android

Requer Android 11 ou superior, com o Android System WebView na versão 123 ou superior (atualizado pela Play Store).

Para gerar o APK são necessários um JDK 21 e o Android SDK com `platforms;android-36` e `build-tools;35.0.0`, que podem ser instalados pelo SDK Manager do Android Studio. Ajuste o caminho do JDK:

```powershell
$env:JAVA_HOME = "$env:USERPROFILE\.jdks\temurin-21.0.12.1"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
.\android\gradlew.bat -p android assembleRelease
```

O arquivo gerado é `android\build\outputs\apk\release\notas-release.apk`. Para instalar, copie-o para o celular, abra-o e permita a instalação de apps dessa origem. Com a depuração USB ativada, também dá para instalar pelo computador:

```powershell
& "$env:ANDROID_HOME\platform-tools\adb.exe" install -r android\build\outputs\apk\release\notas-release.apk
```

- As notas do celular ficam na área privada do app, sem backup, e só chegam ao computador pela sincronização. **Desinstalar o app ou limpar os dados dele apaga as notas.**
- O APK é assinado com `%USERPROFILE%\.android\debug.keystore`. Guarde uma cópia desse arquivo: sem ele, uma nova versão só instala depois de desinstalar a anterior.
- Se o Gradle falhar com `PKIX path building failed` por causa do firewall corporativo, faça o Java usar os certificados confiáveis do Windows antes de gerar. O JDK do Android Studio não tem esse suporte; o Temurin tem.

```powershell
$env:JAVA_TOOL_OPTIONS = "-Djavax.net.ssl.trustStore=NUL -Djavax.net.ssl.trustStoreType=Windows-ROOT"
```

## GitHub Actions

| Workflow | Quando roda | O que faz |
| --- | --- | --- |
| Verificar | A cada push na `main` | Lint e testes do JavaScript; build e lint do Android |
| Gerar APK | Manual | Gera o `notas-release.apk` |
| Gerar EXE | Manual | Gera o instalador do Windows, sem assinatura digital |

Para gerar, abra **Actions**, escolha o workflow e clique em **Run workflow** na `main`. O arquivo fica em **Artifacts**, na página da execução.

O APK exige o segredo `ANDROID_KEYSTORE_BASE64` (em **Settings > Secrets and variables > Actions**), com a mesma chave usada no computador, para atualizar o app já instalado. Este comando copia o valor:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:USERPROFILE\.android\debug.keystore")) | Set-Clipboard
```

No computador, use `npm run lint`, `npm test` e `npm run gerar-exe` (o instalador sai em `dist\`).

## Sincronização por Wi-Fi

1. No computador, clique em **Sincronizar** e em **Ativar**. Se o Windows perguntar, permita o acesso à rede.
2. No celular, abra o menu, toque em **Sincronizar** e leia o QR code, ou digite o código mostrado.

Depois disso, as notas são trocadas sozinhas enquanto os dois apps estiverem abertos na mesma rede. A conexão usa a porta 47615 (TCP, e UDP para reencontrar o computador se o endereço dele mudar).

- Quando a mesma nota muda nos dois aparelhos, fica a versão mais recente e a outra é guardada como "(cópia de conflito)". Nas notas de atividades do dia, as atividades são somadas.
- Uma nota excluída de vez em um aparelho é excluída no outro, a menos que tenha sido alterada nele.
- Redes corporativas e de visitantes podem bloquear a conexão entre aparelhos. Nesse caso, use o roteador do celular.
- O código fica em `sincronia.json`, ao lado da pasta `dados`. Quem o tiver, na mesma rede, acessa as notas; **Trocar código** desconecta os celulares.

## Estrutura

| Arquivo | Função |
| --- | --- |
| `main.js` | Processo principal: janela, tema, arquivos e IPC |
| `preload.js` | Ponte entre a interface e o processo principal |
| `armazenamento.js` | Leitura e gravação das notas, usada pelo app e pelo servidor MCP |
| `sincronia.js` | Servidor da sincronização e formato das mensagens |
| `mcp.js` | Servidor MCP |
| `ui/ui.js` | Navegação, notas e atividades |
| `ui/atalhos.js` | Atalhos de teclado do desktop |
| `ui/diagrama.js` | Editor e exportação de diagramas |
| `ui/sincronia.js` | Regras da sincronização e telas de pareamento |
| `ui/android.js` | Ponte e adaptações da interface no Android; não faz nada no desktop |
| `testes/` | Testes automatizados, com o `node:test` |
| `android/` | Projeto Android, que lê a interface direto de `ui/` |

## Dados

No Windows, as notas ficam em `%APPDATA%\Notas\dados`. Para usar outra pasta, defina a variável de ambiente `NOTAS_DADOS`; os dados ficam na subpasta `dados` dela.
