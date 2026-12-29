package notas.android;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.Map;

public class MainActivity extends Activity {
    private static final String ENDERECO = "https://notas.local/";
    // light-dark() e field-sizing, usados na interface, existem a partir desta versão.
    private static final int WEBVIEW_MINIMO = 123;
    private static final int ESCOLHER_IMAGENS = 1;
    private static final int USAR_CAMERA = 2;
    static final int ESCOLHER_ARQUIVO = 3;
    private static final Map<String, String> TIPOS = Map.of("html", "text/html", "css", "text/css", "js", "text/javascript");

    private FrameLayout raiz;
    private WebView web;
    private Ponte ponte;
    private ValueCallback<Uri[]> aoEscolher;
    private PermissionRequest pedidoCamera;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        PackageInfo pacote = WebView.getCurrentWebViewPackage();
        if (pacote == null || Integer.parseInt(pacote.versionName.split("\\.")[0]) < WEBVIEW_MINIMO) {
            new AlertDialog.Builder(this)
                .setMessage("Atualize o Android System WebView e o Chrome na Play Store para abrir o Notas (versão " + WEBVIEW_MINIMO + " ou superior).")
                .setPositiveButton("Fechar", null)
                .setOnDismissListener(d -> finish())
                .show();
            return;
        }

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web = new WebView(this);
        ponte = new Ponte(this, web);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(true);
        web.addJavascriptInterface(ponte, "Android");
        web.setWebViewClient(new Paginas());
        web.setWebChromeClient(new Arquivos());

        raiz = new FrameLayout(this);
        raiz.addView(web);
        setContentView(raiz);
        // Deixa a página fora das barras do sistema e do teclado virtual.
        getWindow().setDecorFitsSystemWindows(false);
        raiz.setOnApplyWindowInsetsListener((v, margens) -> {
            Insets m = margens.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(m.left, m.top, m.right, m.bottom);
            return WindowInsets.CONSUMED;
        });
        web.loadUrl(ENDERECO + "index.html");
    }

    void pintarBarras(boolean escuro) {
        int cor = Color.parseColor(escuro ? "#1b1c1e" : "#ffffff");
        raiz.setBackgroundColor(cor);
        web.setBackgroundColor(cor);
        int claras = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        getWindow().getInsetsController().setSystemBarsAppearance(escuro ? 0 : claras, claras);
    }

    @Override
    public void onBackPressed() {
        if (web == null) {
            super.onBackPressed();
            return;
        }
        web.evaluateJavascript("aoVoltar()", tratou -> {
            if (!"true".equals(tratou)) moveTaskToBack(true);
        });
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int pedido, int resultado, Intent dados) {
        if (pedido == ESCOLHER_ARQUIVO) {
            if (ponte != null) ponte.arquivoEscolhido(resultado == RESULT_OK ? dados : null);
            return;
        }
        if (pedido != ESCOLHER_IMAGENS || aoEscolher == null) return;
        Uri[] escolhidas = null;
        if (resultado == RESULT_OK && dados != null) {
            ClipData varias = dados.getClipData();
            if (varias != null) {
                escolhidas = new Uri[varias.getItemCount()];
                for (int i = 0; i < escolhidas.length; i++) escolhidas[i] = varias.getItemAt(i).getUri();
            } else if (dados.getData() != null) {
                escolhidas = new Uri[] { dados.getData() };
            }
        }
        aoEscolher.onReceiveValue(escolhidas);
        aoEscolher = null;
    }

    @Override
    public void onRequestPermissionsResult(int pedido, String[] permissoes, int[] resultados) {
        if (pedido != USAR_CAMERA || pedidoCamera == null) return;
        if (resultados.length > 0 && resultados[0] == PackageManager.PERMISSION_GRANTED) {
            pedidoCamera.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE });
        } else pedidoCamera.deny();
        pedidoCamera = null;
    }

    private class Arquivos extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest pedido) {
            if (!Arrays.equals(pedido.getResources(), new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE })) {
                pedido.deny();
                return;
            }
            pedidoCamera = pedido;
            requestPermissions(new String[] { Manifest.permission.CAMERA }, USAR_CAMERA);
        }

        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> retorno, FileChooserParams opcoes) {
            if (aoEscolher != null) aoEscolher.onReceiveValue(null);
            aoEscolher = retorno;
            startActivityForResult(new Intent(Intent.ACTION_GET_CONTENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("image/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true), ESCOLHER_IMAGENS);
            return true;
        }
    }

    private class Paginas extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest pedido) {
            return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest pedido) {
            Uri endereco = pedido.getUrl();
            String nome = endereco.getLastPathSegment();
            try {
                if (nome == null) throw new IOException("Endereço sem arquivo");
                String extensao = nome.substring(nome.lastIndexOf('.') + 1);
                if ("nota".equals(endereco.getScheme())) {
                    return resposta(Ponte.IMAGENS.get(extensao), new FileInputStream(ponte.arquivoImagem(nome)));
                }
                return resposta(TIPOS.get(extensao), getAssets().open(nome));
            } catch (IOException erro) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, null);
            }
        }

        private WebResourceResponse resposta(String tipo, InputStream conteudo) {
            return new WebResourceResponse(tipo, tipo != null && tipo.startsWith("text/") ? "utf-8" : null, conteudo);
        }
    }
}
