package notas.android;

import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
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
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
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
    // Os arquivos podem estar em um serviço de nuvem, que também demora.
    private final ExecutorService arquivos = Executors.newSingleThreadExecutor();
    private static final int LIMITE_ARQUIVO = 2 * 1024 * 1024;
    private int pedidoArquivo;
    private byte[] conteudoNovo;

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
            responder(pedido, certo, texto);
        });
    }

    private void responder(int pedido, boolean certo, String texto) {
        String resposta = "responder(" + pedido + "," + certo + "," + (texto == null ? "null" : JSONObject.quote(texto)) + ")";
        tela.runOnUiThread(() -> {
            if (!tela.isDestroyed()) web.evaluateJavascript(resposta, null);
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
    public void escolherArquivo(int pedido) {
        abrirSeletor(pedido, new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE), null);
    }

    @JavascriptInterface
    public void escolherPasta(int pedido) {
        abrirSeletor(pedido, new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), null);
    }

    @JavascriptInterface
    public void gravarArquivoComo(int pedido, String nome, String base64) {
        // Com um tipo de texto, o Android poderia acrescentar .txt ao nome.
        Intent seletor = new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/octet-stream")
            .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE, nome);
        abrirSeletor(pedido, seletor, Base64.decode(base64, Base64.DEFAULT));
    }

    private void abrirSeletor(int pedido, Intent seletor, byte[] conteudo) {
        tela.runOnUiThread(() -> {
            if (pedidoArquivo != 0) responder(pedidoArquivo, true, "null");
            pedidoArquivo = pedido;
            conteudoNovo = conteudo;
            try {
                tela.startActivityForResult(seletor, MainActivity.ESCOLHER_ARQUIVO);
            } catch (ActivityNotFoundException erro) {
                pedidoArquivo = 0;
                conteudoNovo = null;
                responder(pedido, false, null);
            }
        });
    }

    /** Recebe nulo se a pessoa desistir. */
    void arquivoEscolhido(Intent dados) {
        int pedido = pedidoArquivo;
        byte[] conteudo = conteudoNovo;
        pedidoArquivo = 0;
        conteudoNovo = null;
        if (pedido == 0) return;
        if (dados == null || dados.getData() == null) {
            responder(pedido, true, "null");
            return;
        }
        Uri arquivo = dados.getData();
        manterPermissao(arquivo, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        manterPermissao(arquivo, Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        executar(arquivos, pedido, () -> {
            if (DocumentsContract.isTreeUri(arquivo)) {
                Uri pasta = DocumentsContract.buildDocumentUriUsingTree(arquivo, DocumentsContract.getTreeDocumentId(arquivo));
                return localizado(pasta).toString();
            }
            if (conteudo == null) return JSONObject.quote(arquivo.toString());
            escreverArquivo(arquivo, conteudo);
            return localizado(arquivo).toString();
        });
    }

    /** Sem isso, o arquivo não abriria pela lista de recentes depois de fechar o app. */
    private void manterPermissao(Uri arquivo, int permissao) {
        try {
            tela.getContentResolver().takePersistableUriPermission(arquivo, permissao);
        } catch (SecurityException erro) {
            Log.w("Notas", "Permissão só até fechar o app", erro);
        }
    }

    private JSONObject localizado(Uri arquivo) throws IOException, JSONException {
        return descrever(arquivo).put("caminho", arquivo.toString());
    }

    @JavascriptInterface
    public void listarPasta(int pedido, String caminho) {
        executar(arquivos, pedido, () -> {
            Uri pasta = Uri.parse(caminho);
            Uri itens = DocumentsContract.buildChildDocumentsUriUsingTree(pasta, DocumentsContract.getDocumentId(pasta));
            String[] colunas = { Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE };
            JSONArray lista = new JSONArray();
            try (Cursor linha = tela.getContentResolver().query(itens, colunas, null, null, null)) {
                if (linha == null) throw new IOException("Pasta indisponível");
                while (linha.moveToNext()) {
                    lista.put(new JSONObject()
                        .put("caminho", DocumentsContract.buildDocumentUriUsingTree(pasta, linha.getString(0)).toString())
                        .put("nome", linha.getString(1))
                        .put("pasta", Document.MIME_TYPE_DIR.equals(linha.getString(2))));
                }
            }
            return lista.toString();
        });
    }

    @JavascriptInterface
    public void criarArquivo(int pedido, String pasta, String nome, boolean ehPasta) {
        executar(arquivos, pedido, () -> {
            String tipo = ehPasta ? Document.MIME_TYPE_DIR : "application/octet-stream";
            Uri novo = DocumentsContract.createDocument(tela.getContentResolver(), Uri.parse(pasta), tipo, nome);
            if (novo == null) throw new IOException("Arquivo não criado");
            return localizado(novo).toString();
        });
    }

    @JavascriptInterface
    public void renomearArquivo(int pedido, String caminho, String nome) {
        executar(arquivos, pedido, () -> {
            Uri atual = Uri.parse(caminho);
            Uri novo = DocumentsContract.renameDocument(tela.getContentResolver(), atual, nome);
            return localizado(novo == null ? atual : novo).toString();
        });
    }

    /** A data fica 0 se o serviço que guarda o arquivo não a informar. */
    private JSONObject descrever(Uri arquivo) throws IOException, JSONException {
        try (Cursor linha = tela.getContentResolver().query(arquivo, null, null, null, null)) {
            if (linha == null || !linha.moveToFirst()) throw new IOException("Arquivo não encontrado");
            int nome = linha.getColumnIndex(Document.COLUMN_DISPLAY_NAME);
            int data = linha.getColumnIndex(Document.COLUMN_LAST_MODIFIED);
            return new JSONObject()
                .put("nome", nome < 0 || linha.isNull(nome) ? "arquivo" : linha.getString(nome))
                .put("alterado", data < 0 ? 0 : linha.getLong(data));
        }
    }

    private void escreverArquivo(Uri arquivo, byte[] conteudo) throws IOException {
        try (OutputStream saida = tela.getContentResolver().openOutputStream(arquivo, "wt")) {
            if (saida == null) throw new IOException("Arquivo indisponível");
            saida.write(conteudo);
        }
    }

    /** conhecido: data da versão que a página já tem; se for a mesma, o conteúdo não é lido de novo. */
    @JavascriptInterface
    public void lerArquivo(int pedido, String caminho, String conhecido) {
        executar(arquivos, pedido, () -> {
            Uri arquivo = Uri.parse(caminho);
            JSONObject lido = descrever(arquivo);
            long data = lido.getLong("alterado");
            if (data != 0 && conhecido.equals(String.valueOf(data))) return lido.toString();
            ByteArrayOutputStream conteudo = new ByteArrayOutputStream();
            try (InputStream entrada = tela.getContentResolver().openInputStream(arquivo)) {
                if (entrada == null) throw new IOException("Arquivo indisponível");
                byte[] parte = new byte[65536];
                for (int n = entrada.read(parte); n >= 0; n = entrada.read(parte)) {
                    conteudo.write(parte, 0, n);
                    if (conteudo.size() > LIMITE_ARQUIVO) return lido.put("grande", true).toString();
                }
            }
            return lido.put("base64", Base64.encodeToString(conteudo.toByteArray(), Base64.NO_WRAP)).toString();
        });
    }

    /** alterado: data do arquivo quando foi aberto; 0 grava sem conferir. */
    @JavascriptInterface
    public void gravarArquivo(int pedido, String caminho, String base64, String alterado) {
        executar(arquivos, pedido, () -> {
            Uri arquivo = Uri.parse(caminho);
            long esperada = Long.parseLong(alterado);
            if (esperada != 0 && descrever(arquivo).getLong("alterado") != esperada) {
                return new JSONObject().put("conflito", true).toString();
            }
            escreverArquivo(arquivo, Base64.decode(base64, Base64.DEFAULT));
            return descrever(arquivo).toString();
        });
    }

    @JavascriptInterface
    public void excluirArquivo(int pedido, String caminho) {
        executar(arquivos, pedido, () -> {
            if (!DocumentsContract.deleteDocument(tela.getContentResolver(), Uri.parse(caminho))) throw new IOException("Arquivo não excluído");
            return null;
        });
    }

    @JavascriptInterface
    public void tema(boolean escuro) {
        tela.runOnUiThread(() -> tela.pintarBarras(escuro));
    }
}
