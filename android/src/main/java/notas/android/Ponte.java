package notas.android;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.AtomicFile;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.ReaderException;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Lado nativo de ui/android.js. As notas usam os mesmos arquivos do desktop. */
class Ponte {
    static final Map<String, String> IMAGENS = Map.of(
        "png", "image/png", "jpg", "image/jpeg", "jpeg", "image/jpeg", "gif", "image/gif",
        "webp", "image/webp", "bmp", "image/bmp", "svg", "image/svg+xml", "avif", "image/avif");

    private final MainActivity tela;
    private final WebView web;
    private final File pastaNotas;
    private final File pastaImagens;
    // Gravações e exclusões rodam uma por vez, na ordem em que foram pedidas.
    private final ExecutorService fila = Executors.newSingleThreadExecutor();
    // Separada da fila, para a espera da rede não segurar as gravações.
    private final ExecutorService rede = Executors.newSingleThreadExecutor();

    Ponte(MainActivity tela, WebView web) {
        this.tela = tela;
        this.web = web;
        File dados = new File(tela.getFilesDir(), "dados");
        pastaNotas = new File(dados, "notas");
        pastaImagens = new File(dados, "imagens");
        pastaNotas.mkdirs();
        pastaImagens.mkdirs();
    }

    File arquivoImagem(String nome) throws IOException {
        if (!nome.matches("[\\w-]+\\.\\w+")) throw new IOException("Nome de imagem inválido");
        return new File(pastaImagens, nome);
    }

    private AtomicFile arquivoNota(String id) throws IOException {
        if (!id.matches("[\\w-]+")) throw new IOException("Identificador inválido");
        return new AtomicFile(new File(pastaNotas, id + ".json"));
    }

    private void gravar(AtomicFile arquivo, byte[] conteudo) throws IOException {
        FileOutputStream saida = arquivo.startWrite();
        try {
            saida.write(conteudo);
            arquivo.finishWrite(saida);
        } catch (IOException erro) {
            arquivo.failWrite(saida);
            throw erro;
        }
    }

    private void gravarNota(String id, String texto) throws IOException {
        gravar(arquivoNota(id), texto.getBytes(StandardCharsets.UTF_8));
    }

    private void enfileirar(int pedido, Callable<?> acao) {
        executar(fila, pedido, () -> {
            acao.call();
            return null;
        });
    }

    private void executar(ExecutorService onde, int pedido, Callable<String> acao) {
        onde.execute(() -> {
            boolean certo = true;
            String texto;
            try {
                texto = acao.call();
            } catch (Exception erro) {
                Log.e("Notas", "Falha no pedido", erro);
                certo = false;
                texto = onde == rede ? erro.getMessage() : null;
            }
            String resposta = "responder(" + pedido + "," + certo + "," + (texto == null ? "null" : JSONObject.quote(texto)) + ")";
            tela.runOnUiThread(() -> {
                if (!tela.isDestroyed()) web.evaluateJavascript(resposta, null);
            });
        });
    }

    /** Lista de [arquivo, texto]; o texto é nulo se a leitura falhar. */
    @JavascriptInterface
    public String carregar() throws Exception {
        return fila.submit(() -> {
            JSONArray lista = new JSONArray();
            for (String nome : pastaNotas.list((pasta, n) -> n.endsWith(".json"))) {
                String texto = null;
                try {
                    texto = new String(new AtomicFile(new File(pastaNotas, nome)).readFully(), StandardCharsets.UTF_8);
                } catch (IOException erro) {
                    Log.e("Notas", "Falha ao ler " + nome, erro);
                }
                lista.put(new JSONArray().put(nome).put(texto));
            }
            return lista.toString();
        }).get();
    }

    @JavascriptInterface
    public void salvar(int pedido, String id, String texto) {
        enfileirar(pedido, () -> {
            gravarNota(id, texto);
            return null;
        });
    }

    /** Espera a gravação terminar: ao sair, o Android pode encerrar o app em seguida. */
    @JavascriptInterface
    public boolean salvarAgora(String notas) {
        try {
            fila.submit(() -> {
                JSONArray lista = new JSONArray(notas);
                for (int i = 0; i < lista.length(); i++) {
                    gravarNota(lista.getJSONArray(i).getString(0), lista.getJSONArray(i).getString(1));
                }
                return null;
            }).get();
            return true;
        } catch (Exception erro) {
            Log.e("Notas", "Falha ao gravar ao sair", erro);
            return false;
        }
    }

    @JavascriptInterface
    public void excluir(int pedido, String ids, String imagens) {
        enfileirar(pedido, () -> {
            JSONArray notas = new JSONArray(ids);
            for (int i = 0; i < notas.length(); i++) arquivoNota(notas.getString(i)).delete();
            JSONArray nomes = new JSONArray(imagens);
            for (int i = 0; i < nomes.length(); i++) arquivoImagem(nomes.getString(i)).delete();
            return null;
        });
    }

    @JavascriptInterface
    public void imagem(int pedido, String nome, String base64) {
        enfileirar(pedido, () -> {
            if (!IMAGENS.containsKey(nome.substring(nome.lastIndexOf('.') + 1))) throw new IOException("Formato de imagem não aceito");
            gravar(new AtomicFile(arquivoImagem(nome)), Base64.decode(base64, Base64.DEFAULT));
            return null;
        });
    }

    @JavascriptInterface
    public void exportar(int pedido, String titulo, String base64) {
        enfileirar(pedido, () -> {
            ContentValues dados = new ContentValues();
            dados.put(MediaStore.Images.Media.DISPLAY_NAME, titulo + ".png");
            dados.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
            dados.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Notas");
            ContentResolver galeria = tela.getContentResolver();
            Uri destino = galeria.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, dados);
            try (OutputStream saida = galeria.openOutputStream(destino)) {
                saida.write(Base64.decode(base64, Base64.DEFAULT));
            }
            return null;
        });
    }

    @JavascriptInterface
    public void pedirAoComputador(int pedido, String pareamento, String mensagem) {
        executar(rede, pedido, () -> new Computador(pareamento).pedir(mensagem));
    }

    @JavascriptInterface
    public void buscarImagem(int pedido, String pareamento, String nome) {
        executar(rede, pedido, () -> {
            JSONObject mensagem = new JSONObject().put("acao", "ler-imagem").put("nome", nome);
            JSONObject resposta = new JSONObject(new Computador(pareamento).pedir(mensagem.toString()));
            gravar(new AtomicFile(arquivoImagem(nome)), Base64.decode(resposta.getString("base64"), Base64.DEFAULT));
            return null;
        });
    }

    @JavascriptInterface
    public void enviarImagem(int pedido, String pareamento, String nome) {
        executar(rede, pedido, () -> {
            String base64 = Base64.encodeToString(new AtomicFile(arquivoImagem(nome)).readFully(), Base64.NO_WRAP);
            JSONObject mensagem = new JSONObject().put("acao", "gravar-imagem").put("nome", nome).put("base64", base64);
            JSONObject resposta = new JSONObject(new Computador(pareamento).pedir(mensagem.toString()));
            if (resposta.has("erro")) throw new IOException(resposta.getString("erro"));
            return null;
        });
    }

    @JavascriptInterface
    public String imagens() {
        return new JSONArray(Arrays.asList(pastaImagens.list())).toString();
    }

    /** Recebe a imagem em tons de cinza, um byte por ponto; devolve vazio se não houver código nela. */
    @JavascriptInterface
    public String lerQr(String cinza, int largura, int altura) {
        byte[] pontos = Base64.decode(cinza, Base64.DEFAULT);
        PlanarYUVLuminanceSource imagem = new PlanarYUVLuminanceSource(pontos, largura, altura, 0, 0, largura, altura, false);
        try {
            return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(imagem)), Map.of(DecodeHintType.TRY_HARDER, true)).getText();
        } catch (ReaderException erro) {
            return "";
        }
    }

    @JavascriptInterface
    public void tema(boolean escuro) {
        tela.runOnUiThread(() -> tela.pintarBarras(escuro));
    }
}
