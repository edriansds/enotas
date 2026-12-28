const crypto = require('node:crypto');
const dgram = require('node:dgram');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const qrcode = require('qrcode-generator');

/* Servidor da sincronização por Wi-Fi. Cada conexão TCP leva um pedido e uma resposta:
   saudação do servidor (sorteio de 16 bytes + identificação de 8), pedido e resposta.
   Pedido e resposta são [tamanho: 4 bytes][iv: 12][JSON em AES-256-GCM]. O sorteio e o iv do pedido entram na
   autenticação, para que mensagens gravadas na rede não possam ser reenviadas depois. */

const PORTA = 47615;
const LIMITE = 128 * 1024 * 1024;
const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const IMAGEM = /^[\w-]+\.(\w+)$/;

const resumo = (texto) => crypto.createHash('sha256').update(texto).digest();
const gerarCodigo = () => [...crypto.randomBytes(20)].map((b) => LETRAS[b % 32]).join('');

function cifrar(chave, texto, contexto) {
  const iv = crypto.randomBytes(12);
  const cifra = crypto.createCipheriv('aes-256-gcm', chave, iv).setAAD(contexto);
  const corpo = Buffer.concat([iv, cifra.update(texto, 'utf8'), cifra.final(), cifra.getAuthTag()]);
  const tamanho = Buffer.alloc(4);
  tamanho.writeUInt32BE(corpo.length);
  return Buffer.concat([tamanho, corpo]);
}

function decifrar(chave, corpo, contexto) {
  const cifra = crypto.createDecipheriv('aes-256-gcm', chave, corpo.subarray(0, 12), { authTagLength: 16 }).setAAD(contexto);
  cifra.setAuthTag(corpo.subarray(-16));
  return Buffer.concat([cifra.update(corpo.subarray(12, -16)), cifra.final()]).toString('utf8');
}

module.exports = ({ arquivo, pastaImagens, tipos, consultarJanela }) => {
  let config = { ativa: false, codigo: gerarCodigo(), porta: PORTA };
  try {
    config = { ...config, ...JSON.parse(fs.readFileSync(arquivo, 'utf8')) };
  } catch {
    // Primeira vez: valem os valores acima.
  }
  let servidor = null;
  let descoberta = null;
  let erro = '';
  let ultimoContato = 0;

  const guardar = () => fs.writeFileSync(arquivo, JSON.stringify(config, null, 2));
  const identificacao = () => resumo(`notas-id:${config.codigo}`).subarray(0, 8);
  const arquivoImagem = (nome) => {
    if (!tipos[IMAGEM.exec(nome)?.[1]]) throw new Error('Nome de imagem inválido');
    return path.join(pastaImagens, nome);
  };

  async function atender(pedido) {
    if (pedido.acao === 'ler-imagem') {
      return { base64: await fs.promises.readFile(arquivoImagem(pedido.nome), 'base64') };
    }
    if (pedido.acao === 'gravar-imagem') {
      const destino = arquivoImagem(pedido.nome);
      await fs.promises.writeFile(`${destino}.tmp`, Buffer.from(pedido.base64, 'base64'));
      await fs.promises.rename(`${destino}.tmp`, destino);
      return {};
    }
    const resposta = await consultarJanela(pedido);
    if (pedido.acao === 'listar') resposta.imagens = await fs.promises.readdir(pastaImagens);
    return resposta;
  }

  function conversar(conexao) {
    const chave = resumo(`notas-chave:${config.codigo}`);
    const sorteio = crypto.randomBytes(16);
    const partes = [];
    let recebido = 0;
    let esperado = 0;
    conexao.setTimeout(30000, () => conexao.destroy());
    conexao.on('error', () => {});
    conexao.write(Buffer.concat([sorteio, identificacao()]));
    conexao.on('data', async (parte) => {
      partes.push(parte);
      recebido += parte.length;
      if (!esperado && recebido >= 4) {
        esperado = 4 + Buffer.concat(partes).readUInt32BE();
        if (esperado < 32 || esperado > LIMITE) return conexao.destroy();
      }
      if (!esperado || recebido < esperado) return;
      conexao.removeAllListeners('data');
      const corpo = Buffer.concat(partes).subarray(4, esperado);
      let pedido;
      try {
        pedido = JSON.parse(decifrar(chave, corpo, sorteio));
      } catch {
        return conexao.destroy();
      }
      ultimoContato = Date.now();
      const resposta = await atender(pedido).catch((falha) => ({ erro: falha.message }));
      conexao.end(cifrar(chave, JSON.stringify(resposta), Buffer.concat([sorteio, corpo.subarray(0, 12)])));
    });
  }

  function desligar() {
    servidor?.close();
    descoberta?.close();
    servidor = null;
    descoberta = null;
  }

  function ligar() {
    desligar();
    erro = '';
    servidor = net.createServer(conversar);
    servidor.maxConnections = 8;
    servidor.on('error', (falha) => {
      erro = falha.code === 'EADDRINUSE' ? `A porta ${config.porta} já está em uso neste computador.` : falha.message;
    });
    servidor.listen(config.porta, '0.0.0.0');
    // Quando o endereço do computador muda, o celular pergunta à rede quem tem a identificação do pareamento.
    const escuta = dgram.createSocket('udp4');
    descoberta = escuta;
    escuta.on('error', () => {});
    escuta.on('message', (mensagem, origem) => {
      if (mensagem.toString() === `notas?${identificacao().toString('hex')}`) escuta.send('notas!', origem.port, origem.address);
    });
    escuta.bind(config.porta);
  }

  function estado() {
    const enderecos = Object.values(os.networkInterfaces()).flat()
      .filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address);
    if (!config.ativa) return { ativa: false };
    const qr = qrcode(0, 'M');
    qr.addData(['NOTAS', config.codigo, config.porta, enderecos.join(',')].join('|'));
    qr.make();
    const lado = qr.getModuleCount();
    const linhas = Array.from({ length: lado }, (_, l) => Array.from({ length: lado }, (_c, c) => (qr.isDark(l, c) ? 1 : 0)).join(''));
    return { ativa: true, codigo: config.codigo, porta: config.porta, enderecos, qr: linhas, erro, ultimoContato };
  }

  return {
    iniciar: () => { if (config.ativa) ligar(); },
    comandar(acao) {
      if (acao === 'ativar' || acao === 'desativar') config.ativa = acao === 'ativar';
      if (acao === 'novo-codigo') {
        config.codigo = gerarCodigo();
        ultimoContato = 0;
      }
      if (acao) {
        guardar();
        if (config.ativa) ligar();
        else desligar();
      }
      return estado();
    },
  };
};
