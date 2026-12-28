/* Servidor MCP (stdio): dá a um LLM acesso às notas gravadas no disco. O app aberto acompanha as mudanças. */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { McpServer } = require('@modelcontextprotocol/server');
const { serveStdio } = require('@modelcontextprotocol/server/stdio');
const { z } = require('zod');

const pastaApp = process.env.NOTAS_DADOS || path.join(process.env.APPDATA, 'Notas');
const pastaNotas = path.join(pastaApp, 'dados', 'notas');
fs.mkdirSync(pastaNotas, { recursive: true });
const { salvar, carregar } = require('./armazenamento')(pastaNotas);

/* Conteúdo: cada linha da nota é um <div data-tipo data-nivel data-feita>; para o LLM ela vira Markdown. */

const escapar = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };
const semHtml = (h) => h
  .replace(/<img[^>]*src="(nota:[^"]+)"[^>]*>/g, '![]($1)')
  .replace(/<br>$/, '')
  .replace(/<br>|<div[^>]*>/g, '\n')
  .replace(/<[^>]*>/g, '')
  .replace(/&(amp|lt|gt|quot|nbsp);/g, (_, e) => ENTIDADES[e]);

function linhasDe(html) {
  const linhas = [];
  let profundidade = 0;
  let inicio = 0;
  for (const m of html.matchAll(/<(\/?)div\b[^>]*>/g)) {
    if (!m[1] && profundidade++ === 0) inicio = m.index;
    if (m[1] && --profundidade === 0) {
      const trecho = html.slice(inicio, m.index + m[0].length);
      const [abertura] = trecho.match(/^<div[^>]*>/);
      const atributo = (nome) => abertura.match(new RegExp(`data-${nome}="([^"]*)"`))?.[1];
      linhas.push({
        html: trecho,
        tipo: atributo('tipo'),
        nivel: Number(atributo('nivel')) || 0,
        feita: Number(atributo('feita')) || 0,
        interno: trecho.slice(abertura.length, -m[0].length),
      });
    }
  }
  return linhas.map((l) => ({ ...l, texto: semHtml(l.interno) }));
}

function montarLinha({ tipo, nivel, feita, interno }) {
  const atributos = [tipo && ` data-tipo="${tipo}"`, nivel && ` data-nivel="${nivel}"`, feita && ` data-feita="${feita}"`];
  return `<div${atributos.filter(Boolean).join('')}>${interno || '<br>'}</div>`;
}

function linhaParaMarkdown({ tipo, nivel, feita, texto }) {
  const marca = { titulo: '# ', lista: '- ', tarefa: feita ? '- [x] ' : '- [ ] ' }[tipo] ?? '';
  return '  '.repeat(nivel) + marca + texto;
}
const paraMarkdown = (html) => linhasDe(html).map(linhaParaMarkdown).join('\n');

function paraHtml(markdown, htmlAnterior = '') {
  // Linhas que não mudaram são reaproveitadas, para manter a formatação e a data de conclusão.
  const anteriores = new Map(linhasDe(htmlAnterior).map((l) => [linhaParaMarkdown(l), l.html]));
  return markdown.split(/\r?\n/).map((linha) => {
    if (anteriores.has(linha)) return anteriores.get(linha);
    const [, recuo, resto] = linha.replace(/\t/g, '  ').match(/^( *)(.*)$/);
    const tarefa = resto.match(/^[-*] \[([ xX])\] ?(.*)$/);
    const lista = resto.match(/^[-*] (.*)$/);
    const titulo = resto.match(/^#{1,6} (.*)$/);
    const texto = tarefa?.[2] ?? lista?.[1] ?? titulo?.[1] ?? resto;
    return montarLinha({
      tipo: tarefa ? 'tarefa' : lista ? 'lista' : titulo ? 'titulo' : null,
      nivel: Math.min(4, Math.floor(recuo.length / 2)),
      feita: tarefa && tarefa[1] !== ' ' ? Date.now() : 0,
      interno: escapar(texto).replace(/!\[[^\]]*\]\((nota:\/\/imagem\/[\w.-]+)\)/g, '<img src="$1" alt="">'),
    });
  }).join('');
}

/* Notas */

const semAcento = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const nomeDe = (n) => n.titulo.trim() || 'Sem título';

let atuais = new Map();

function ler() {
  const notas = new Map(carregar().notas.map((n) => [n.id, n]));
  atuais = notas;
  const naLixeira = (nota) => {
    for (let n = nota; n; n = notas.get(n.pai)) if (n.lixeira) return true;
    return false;
  };
  return [...notas.values()].filter((n) => !naLixeira(n));
}

// O grupo fica na nota principal e vale para as subnotas.
function grupoDe(nota) {
  let raiz = nota;
  while (atuais.has(raiz.pai)) raiz = atuais.get(raiz.pai);
  return raiz.grupo || '';
}
const gruposEmUso = (notas) => [...new Set(notas.map(grupoDe).filter(Boolean))].sort((a, b) => a.localeCompare(b));
const mesmoGrupo = (a, b) => semAcento(a.trim()) === semAcento(b.trim());

function definirGrupo(nota, grupo, notas) {
  if (nota.pai) throw new Error('Subnotas seguem o grupo da nota principal. Defina o grupo nela.');
  nota.grupo = '';
  nota.grupo = gruposEmUso(notas).find((g) => mesmoGrupo(g, grupo)) ?? grupo.trim();
}

function buscar(id, notas = ler()) {
  const nota = notas.find((n) => n.id === id);
  if (!nota) throw new Error(`Nota não encontrada: ${id}. Use listar_notas para ver os ids.`);
  return nota;
}

function gravar(nota) {
  nota.alterada = Date.now();
  salvar(nota);
  return resumo(nota);
}

function criar(titulo, pai, conteudo, grupo) {
  const notas = ler();
  if (pai) buscar(pai, notas);
  const ordens = notas.filter((n) => (n.pai ?? null) === (pai ?? null)).map((n) => n.ordem);
  const agora = Date.now();
  const nota = {
    id: crypto.randomUUID(),
    pai: pai ?? null,
    titulo,
    html: '<div><br></div>',
    ordem: pai ? Math.max(0, ...ordens) + 1 : Math.min(0, ...ordens) - 1,
    criada: agora,
    alterada: agora,
    lixeira: 0,
    ...conteudo,
  };
  if (grupo) definirGrupo(nota, grupo, notas);
  return nota;
}

// O mesmo identificador de ui/ui.js, para que as notas do dia criadas em aparelhos diferentes sejam uma só.
function idDoDia(dia, grupo) {
  const id = ['dia', dia, ...[...(grupo ?? '').trim()].map((c) => c.codePointAt(0).toString(36))].join('-');
  return fs.existsSync(path.join(pastaNotas, `${id}.json`)) ? {} : { id };
}

const tarefasDe = (nota) => linhasDe(nota.html).filter((l) => l.tipo === 'tarefa' && l.texto.trim());

function resumo(nota) {
  const tarefas = tarefasDe(nota);
  return {
    id: nota.id,
    titulo: nomeDe(nota),
    tipo: nota.diagrama ? 'diagrama' : 'nota',
    grupo: grupoDe(nota) || null,
    pai: nota.pai,
    alterada: new Date(nota.alterada).toISOString(),
    ...(tarefas.length && { tarefas: `${tarefas.filter((t) => t.feita).length}/${tarefas.length} concluídas` }),
  };
}

/* Diagramas */

function posicionar(nos, setas, antigos = []) {
  const posicoes = new Map(antigos.map((n) => [n.id, n]));
  const prontos = nos.map((n) => ({ ...n, x: n.x ?? posicoes.get(n.id)?.x, y: n.y ?? posicoes.get(n.id)?.y }));
  const semLugar = prontos.filter((n) => n.x === undefined || n.y === undefined);
  const nivel = new Map();
  const visitar = (fila) => {
    for (const id of fila) {
      setas.filter((s) => s.de === id && !nivel.has(s.para)).forEach((s) => {
        nivel.set(s.para, nivel.get(id) + 1);
        fila.push(s.para);
      });
    }
  };
  const raizes = nos.filter((n) => !setas.some((s) => s.para === n.id && s.de !== n.id)).map((n) => n.id);
  raizes.forEach((id) => nivel.set(id, 0));
  visitar(raizes);
  // Sobra só quem está em ciclo sem entrada; cada ciclo começa pelo primeiro nó informado.
  nos.forEach((n) => {
    if (nivel.has(n.id)) return;
    nivel.set(n.id, 0);
    visitar([n.id]);
  });
  const fixos = prontos.filter((n) => !semLugar.includes(n));
  const topo = fixos.length ? Math.max(...fixos.map((n) => n.y)) + 160 : 0;
  const menor = Math.min(...semLugar.map((n) => nivel.get(n.id)));
  Map.groupBy(semLugar, (n) => nivel.get(n.id)).forEach((linha, n) => linha.forEach((no, i) => {
    no.x = (i - (linha.length - 1) / 2) * 320;
    no.y = topo + (n - menor) * 160;
  }));
  return prontos;
}

function montarDiagrama({ nos, setas }, antigos) {
  const ids = new Set(nos.map((n) => n.id));
  if (ids.size !== nos.length) throw new Error('Há nós com o mesmo id.');
  setas.forEach((s) => {
    if (!ids.has(s.de) || !ids.has(s.para)) throw new Error(`A seta ${s.de} → ${s.para} aponta para um nó que não existe.`);
    if (s.de === s.para) throw new Error(`O nó ${s.de} não pode apontar para si mesmo.`);
  });
  const diagrama = {
    nos: posicionar(nos, setas, antigos).map(({ id, forma, x, y, texto }) => ({ id, forma, x, y, texto })),
    setas: setas.map(({ de, para, texto }) => ({ id: crypto.randomUUID(), de, para, texto })),
  };
  // O texto também fica em html, como no app, para a busca encontrá-lo.
  const html = [...diagrama.nos, ...diagrama.setas].map((i) => `<div>${escapar(i.texto)}</div>`).join('');
  return { diagrama, html };
}

/* Ferramentas */

const idNota = z.string().describe('Id da nota, obtido em listar_notas');
const campoGrupo = z.string().max(50).optional();
const novoGrupo = campoGrupo.describe('Grupo da nota, em texto livre. Prefira os que já existem (veja listar_notas). Não vale para subnotas');
const filtroGrupo = campoGrupo.describe('Só deste grupo. Texto vazio traz as sem grupo');
const doGrupo = (grupo) => (n) => grupo === undefined || mesmoGrupo(grupoDe(n), grupo);
const markdown = z.string().describe(
  'Uma linha por parágrafo. "# " título, "- " lista, "- [ ] " tarefa, "- [x] " tarefa concluída; dois espaços por nível de recuo (até 4). '
  + 'Negrito, links e tabelas não são interpretados. Mantenha as linhas ![](nota://...) para não perder as imagens.');
const desenho = {
  nos: z.array(z.object({
    id: z.string().min(1).describe('Id curto, usado pelas setas'),
    texto: z.string(),
    forma: z.enum(['retangulo', 'losango', 'elipse']).default('retangulo').describe('losango = decisão, elipse = início ou fim'),
    x: z.number().optional().describe('Centro do nó. Omita x e y para posicionar automaticamente'),
    y: z.number().optional(),
  })).min(1),
  setas: z.array(z.object({ de: z.string(), para: z.string(), texto: z.string().default('') })).default([]),
};
const leitura = { readOnlyHint: true, openWorldHint: false };
const escrita = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const substituicao = { ...escrita, destructiveHint: true };

function criarServidor() {
  const servidor = new McpServer({ name: 'notas', version: '1.0.0' }, {
    instructions: 'Notas, atividades e diagramas pessoais do app Notas. Leia a nota antes de atualizá-la, pois atualizar substitui o conteúdo; '
      + 'para só incluir algo no fim, use acrescentar_a_nota.',
  });
  const ferramenta = (nome, description, annotations, campos, acao) => servidor.registerTool(
    nome,
    { description, annotations, inputSchema: z.object(campos) },
    async (dados) => {
      const saida = acao(dados);
      return { content: [{ type: 'text', text: typeof saida === 'string' ? saida : JSON.stringify(saida, null, 2) }] };
    },
  );

  ferramenta('listar_notas', 'Lista ou busca notas e diagramas, dos alterados mais recentemente para os mais antigos.', leitura, {
    busca: z.string().optional().describe('Texto procurado no título e no conteúdo, sem diferenciar acentos'),
    tipo: z.enum(['nota', 'diagrama']).optional(),
    grupo: filtroGrupo,
    limite: z.number().int().min(1).max(500).default(50),
  }, ({ busca = '', tipo, grupo, limite }) => {
    const notas = ler();
    const achadas = notas
      .filter(doGrupo(grupo))
      .filter((n) => !tipo || resumo(n).tipo === tipo)
      .filter((n) => semAcento(`${n.titulo}\n${linhasDe(n.html).map((l) => l.texto).join('\n')}`).includes(semAcento(busca.trim())))
      .sort((a, b) => b.alterada - a.alterada);
    return { grupos: gruposEmUso(notas), total: achadas.length, notas: achadas.slice(0, limite).map(resumo) };
  });

  ferramenta('ler_nota', 'Lê o conteúdo de uma nota (em Markdown) ou de um diagrama (nós e setas), com a lista de subnotas.', leitura, { id: idNota }, ({ id }) => {
    const notas = ler();
    const nota = buscar(id, notas);
    return {
      ...resumo(nota),
      ...(nota.diagrama ? { diagrama: nota.diagrama } : { conteudo: paraMarkdown(nota.html) }),
      subnotas: notas.filter((n) => n.pai === id).sort((a, b) => a.ordem - b.ordem).map(resumo),
    };
  });

  ferramenta('criar_nota', 'Cria uma nota.', escrita, {
    titulo: z.string(),
    conteudo: markdown.default(''),
    pai: idNota.optional().describe('Id da nota em que esta entra como subnota'),
    grupo: novoGrupo,
  }, ({ titulo, conteudo, pai, grupo }) => gravar(criar(titulo, pai, { html: paraHtml(conteudo) }, grupo)));

  ferramenta('atualizar_nota', 'Troca o título ou o grupo de uma nota ou diagrama, ou substitui todo o conteúdo de uma nota.', substituicao, {
    id: idNota,
    titulo: z.string().optional(),
    conteudo: markdown.optional(),
    grupo: novoGrupo.describe('Novo grupo da nota. Texto vazio tira do grupo. Não vale para subnotas'),
  }, ({ id, titulo, conteudo, grupo }) => {
    const notas = ler();
    const nota = buscar(id, notas);
    if (conteudo !== undefined) {
      if (nota.diagrama) throw new Error('Esta nota é um diagrama. Use atualizar_diagrama.');
      nota.html = paraHtml(conteudo, nota.html);
    }
    if (titulo !== undefined) nota.titulo = titulo;
    if (grupo !== undefined) definirGrupo(nota, grupo, notas);
    return gravar(nota);
  });

  ferramenta('acrescentar_a_nota', 'Inclui linhas no fim de uma nota sem mexer no que já existe.', escrita, { id: idNota, conteudo: markdown }, ({ id, conteudo }) => {
    const nota = buscar(id);
    if (nota.diagrama) throw new Error('Esta nota é um diagrama. Use atualizar_diagrama.');
    nota.html = nota.html.replace(/^<div><br><\/div>$/, '') + paraHtml(conteudo);
    return gravar(nota);
  });

  ferramenta('listar_atividades', 'Lista as tarefas de todas as notas.', leitura, {
    situacao: z.enum(['pendentes', 'concluidas', 'todas']).default('pendentes'),
    grupo: filtroGrupo,
  }, ({ situacao, grupo }) => ler().filter(doGrupo(grupo)).sort((a, b) => b.alterada - a.alterada).flatMap((n) => tarefasDe(n)
    .filter((t) => situacao === 'todas' || Boolean(t.feita) === (situacao === 'concluidas'))
    .map((t) => ({
      nota_id: n.id, nota: nomeDe(n), grupo: grupoDe(n) || null, texto: t.texto.trim(), concluida_em: t.feita ? new Date(t.feita).toISOString() : null,
    }))));

  ferramenta('adicionar_atividade', 'Adiciona uma tarefa à nota do dia de hoje, criando a nota se preciso.', escrita, {
    texto: z.string().trim().min(1),
    grupo: campoGrupo.describe('Grupo da atividade; cada grupo tem a sua nota do dia'),
  }, ({ texto, grupo }) => {
    const hoje = new Date();
    const dia = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
    const titulo = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' }).format(hoje);
    const nota = ler().filter((n) => n.dia === dia).find(doGrupo(grupo ?? '')) ?? criar(titulo, null, { ...idDoDia(dia, grupo), dia, html: '' }, grupo);
    nota.html += montarLinha({ tipo: 'tarefa', interno: escapar(texto.replace(/\s*\n\s*/g, ' ')) });
    return gravar(nota);
  });

  ferramenta('concluir_atividade', 'Conclui ou reabre uma tarefa.', escrita, {
    nota_id: idNota,
    texto: z.string().describe('Texto exato da tarefa, como em listar_atividades'),
    concluida: z.boolean().default(true).describe('false reabre a tarefa'),
  }, ({ nota_id: id, texto, concluida }) => {
    const nota = buscar(id);
    const linhas = linhasDe(nota.html);
    const iguais = linhas.filter((l) => l.tipo === 'tarefa' && l.texto.trim() === texto.trim());
    if (!iguais.length) throw new Error(`Não há tarefa com o texto "${texto}" nesta nota.`);
    const alvo = iguais.find((l) => Boolean(l.feita) !== concluida);
    if (!alvo) return `A tarefa já estava ${concluida ? 'concluída' : 'pendente'}.`;
    alvo.html = montarLinha({ ...alvo, feita: concluida ? Date.now() : 0 });
    nota.html = linhas.map((l) => l.html).join('');
    return gravar(nota);
  });

  ferramenta('criar_diagrama', 'Cria um diagrama de caixas e setas.', escrita, {
    titulo: z.string(),
    ...desenho,
    pai: idNota.optional().describe('Id da nota em que o diagrama entra como subnota'),
    grupo: novoGrupo,
  }, ({ titulo, nos, setas, pai, grupo }) => gravar(criar(titulo, pai, montarDiagrama({ nos, setas }), grupo)));

  ferramenta('atualizar_diagrama', 'Substitui os nós e as setas de um diagrama. Nós com o mesmo id ficam onde estavam se x e y forem omitidos.', substituicao, {
    id: idNota,
    ...desenho,
  }, ({ id, nos, setas }) => {
    const nota = buscar(id);
    if (!nota.diagrama) throw new Error('Esta nota não é um diagrama. Use atualizar_nota.');
    return gravar(Object.assign(nota, montarDiagrama({ nos, setas }, nota.diagrama.nos)));
  });

  ferramenta('mover_para_lixeira', 'Move uma nota ou diagrama, com as subnotas, para a lixeira. A pessoa pode restaurar pelo app.', substituicao, { id: idNota }, ({ id }) => {
    const nota = buscar(id);
    nota.lixeira = Date.now();
    salvar(nota);
    return `"${nomeDe(nota)}" foi para a lixeira.`;
  });

  return servidor;
}

serveStdio(criarServidor);
