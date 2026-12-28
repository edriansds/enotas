# Notas

Aplicativo de notas, atividades e diagramas para Windows e Android, local e offline.

## Stack

| Camada | Tecnologia |
| --- | --- |
| Desktop | Electron 45 |
| Android | Java e WebView, sem bibliotecas externas |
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

- As notas do celular são independentes das do computador e ficam na área privada do app, sem backup. **Desinstalar o app ou limpar os dados dele apaga as notas.**
- O APK é assinado com `%USERPROFILE%\.android\debug.keystore`. Guarde uma cópia desse arquivo: sem ele, uma nova versão só instala depois de desinstalar a anterior.
- Se o Gradle falhar com `PKIX path building failed` por causa do firewall corporativo, faça o Java usar os certificados confiáveis do Windows antes de gerar. O JDK do Android Studio não tem esse suporte; o Temurin tem.

```powershell
$env:JAVA_TOOL_OPTIONS = "-Djavax.net.ssl.trustStore=NUL -Djavax.net.ssl.trustStoreType=Windows-ROOT"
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
| `ui/android.js` | Ponte e adaptações da interface no Android; não faz nada no desktop |
| `android/` | Projeto Android, que lê a interface direto de `ui/` |

## Dados

No Windows, as notas ficam em `%APPDATA%\Notas\dados`. Para usar outra pasta, defina a variável de ambiente `NOTAS_DADOS`; os dados ficam na subpasta `dados` dela.
