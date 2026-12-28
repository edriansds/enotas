package notas.android;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.Set;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** Conversa com o Notas do computador; o formato das mensagens está em sincronia.js. */
class Computador {
    private static final int LIMITE = 128 * 1024 * 1024;
    private static String ultimoEndereco;

    private final int porta;
    private final JSONArray enderecos;
    private final byte[] identificacao;
    private final SecretKeySpec chave;

    Computador(String pareamento) throws JSONException, GeneralSecurityException {
        JSONObject par = new JSONObject(pareamento);
        String codigo = par.getString("codigo");
        porta = par.getInt("porta");
        enderecos = par.getJSONArray("enderecos");
        identificacao = Arrays.copyOf(resumo("notas-id:" + codigo), 8);
        chave = new SecretKeySpec(resumo("notas-chave:" + codigo), "AES");
    }

    String pedir(String mensagem) throws Exception {
        byte[] sorteio = new byte[16];
        try (Socket conexao = conectar(sorteio)) {
            conexao.setSoTimeout(30000);
            byte[] iv = new byte[12];
            new SecureRandom().nextBytes(iv);
            byte[] cifrada = cifra(Cipher.ENCRYPT_MODE, iv, sorteio).doFinal(mensagem.getBytes(StandardCharsets.UTF_8));
            DataOutputStream saida = new DataOutputStream(conexao.getOutputStream());
            saida.writeInt(iv.length + cifrada.length);
            saida.write(iv);
            saida.write(cifrada);
            saida.flush();

            DataInputStream entrada = new DataInputStream(conexao.getInputStream());
            int tamanho = entrada.readInt();
            if (tamanho < 28 || tamanho > LIMITE) throw new IOException("Resposta inválida");
            byte[] corpo = new byte[tamanho];
            entrada.readFully(corpo);
            byte[] texto = cifra(Cipher.DECRYPT_MODE, Arrays.copyOf(corpo, 12), sorteio, iv).doFinal(corpo, 12, tamanho - 12);
            return new String(texto, StandardCharsets.UTF_8);
        } catch (EOFException erro) {
            throw new IOException("O computador encerrou a conexão.");
        }
    }

    private static byte[] resumo(String texto) throws GeneralSecurityException {
        return MessageDigest.getInstance("SHA-256").digest(texto.getBytes(StandardCharsets.UTF_8));
    }

    private Cipher cifra(int modo, byte[] iv, byte[]... contexto) throws GeneralSecurityException {
        Cipher cifra = Cipher.getInstance("AES/GCM/NoPadding");
        cifra.init(modo, chave, new GCMParameterSpec(128, iv));
        for (byte[] parte : contexto) cifra.updateAAD(parte);
        return cifra;
    }

    private Socket conectar(byte[] sorteio) throws IOException {
        if (ultimoEndereco != null) {
            Socket conexao = tentar(ultimoEndereco, sorteio);
            if (conexao != null) return conexao;
        }
        Set<String> candidatos = new LinkedHashSet<>();
        String descoberto = descobrir();
        if (descoberto != null) candidatos.add(descoberto);
        for (int i = 0; i < enderecos.length(); i++) candidatos.add(enderecos.optString(i));
        for (String endereco : candidatos) {
            Socket conexao = tentar(endereco, sorteio);
            if (conexao == null) continue;
            ultimoEndereco = endereco;
            return conexao;
        }
        throw new IOException("Computador não encontrado. Confira se o Notas está aberto nele, na mesma rede. Se o código foi trocado, desconecte e leia o novo.");
    }

    /** Devolve nulo se ninguém atender ou se quem atender não for o computador pareado. */
    private Socket tentar(String endereco, byte[] sorteio) {
        Socket conexao = new Socket();
        try {
            conexao.connect(new InetSocketAddress(endereco, porta), 1500);
            conexao.setSoTimeout(3000);
            DataInputStream entrada = new DataInputStream(conexao.getInputStream());
            entrada.readFully(sorteio);
            byte[] dele = new byte[identificacao.length];
            entrada.readFully(dele);
            if (Arrays.equals(dele, identificacao)) return conexao;
        } catch (IOException | IllegalArgumentException erro) {
            // Tenta o próximo endereço.
        }
        try {
            conexao.close();
        } catch (IOException erro) {
            // Já estava fechada.
        }
        return null;
    }

    private String descobrir() {
        StringBuilder pergunta = new StringBuilder("notas?");
        for (byte b : identificacao) pergunta.append(String.format("%02x", b));
        byte[] dados = pergunta.toString().getBytes(StandardCharsets.UTF_8);
        try (DatagramSocket rede = new DatagramSocket()) {
            rede.setBroadcast(true);
            rede.setSoTimeout(1000);
            for (NetworkInterface placa : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                for (InterfaceAddress endereco : placa.getInterfaceAddresses()) {
                    InetAddress todos = endereco.getBroadcast();
                    if (todos == null) continue;
                    try {
                        rede.send(new DatagramPacket(dados, dados.length, todos, porta));
                    } catch (IOException erro) {
                        // Placa sem rede no momento.
                    }
                }
            }
            DatagramPacket resposta = new DatagramPacket(new byte[16], 16);
            rede.receive(resposta);
            return resposta.getAddress().getHostAddress();
        } catch (IOException erro) {
            return null;
        }
    }
}
