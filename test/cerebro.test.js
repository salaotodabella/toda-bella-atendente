'use strict';
// Cérebro IA do salão com Gemini SIMULADO (mock, sem chave real):
// intenção livre, mudança de ideia, perguntas, dúvidas sem
// inventar, travas barrando o cérebro e queda para o modo direto.
// "Hoje" fixo: quarta-feira, 30/12/2026, 10h.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { Store } = require('../src/store');
const { criarAtendente } = require('../src/atendente');
const { criarCerebro } = require('../src/cerebro');
const { criarServidor } = require('../src/server');

const AGORA = () => new Date(2026, 11, 30, 10, 0, 0);

// Cérebro falso: devolve os pensamentos da fila, um por mensagem,
// e guarda os contextos para conferir a memória da conversa.
function cerebroFalso(pensamentos) {
  const fila = pensamentos.slice();
  const contextos = [];
  return {
    contextos,
    disponivel: () => true,
    pensar: async (contexto) => {
      contextos.push(contexto);
      const p = fila.shift();
      if (p instanceof Error) throw p;
      return p || null;
    },
  };
}

function montar(cerebro) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'toda-bella-ia-'));
  const store = new Store(path.join(pasta, 'dados.json'));
  const atendente = criarAtendente({ store, agora: AGORA, cerebro });
  let n = 0;
  const cliente = () => '55119999910' + String(++n).padStart(2, '0');
  const falar = (telefone, texto, veioAudio) =>
    atendente.processarInteligente(
      { telefone, texto, veioAudio: !!veioAudio });
  return { store, atendente, cliente, falar };
}

test('intenção livre completa: entende tudo de uma vez, sem menu', async () => {
  const cerebro = cerebroFalso([{
    intencao: 'agendamento',
    campos: {
      nome: 'Maria Clara', procedimento: 'Luzes',
      data: 'sábado', hora: '2 da tarde', pagamento: 'Pix',
    },
    duvida: null,
    resposta: 'Ai, que delícia, Maria Clara! Luzes no sábado à ' +
      'tarde vai ficar lindo. Confere para mim se anotei certinho?',
  }]);
  const { store, cliente, falar } = montar(cerebro);
  const tel = cliente();
  const r = await falar(tel,
    'oii, sou a Maria Clara, tô precisando muito fazer luzes, ' +
    'será que sábado umas 2 da tarde dá? pago no pix mesmo');
  assert.doesNotMatch(r.texto, /Como podemos ajudar/);
  assert.match(r.texto, /Confira, por favor/);
  assert.match(r.texto, /Nome: Maria Clara/);
  assert.match(r.texto, /Procedimento: Luzes/);
  assert.match(r.texto, /Data: sábado, 02\/01\/2027/);
  assert.match(r.texto, /Horário: 14:00/);
  const r2 = await falar(tel, '1');
  assert.match(r2.texto, /foi registrado/);
  assert.match(r2.texto, /conferirmos a disponibilidade/);
  const pedido = store.registros('agendamento')[0];
  assert.equal(pedido.situacao, 'aguardando'); // Eliene confirma
});

test('muda de ideia no meio: troca data e procedimento sem reperguntar', async () => {
  const cerebro = cerebroFalso([
    {
      intencao: 'agendamento',
      campos: { nome: 'Joana', procedimento: 'Corte', data: 'amanhã' },
      duvida: null,
      resposta: 'Joana, anotado: corte amanhã. Que horário fica ' +
        'melhor para você?',
    },
    {
      intencao: 'agendamento',
      campos: { procedimento: 'Hidratação', data: 'sábado' },
      duvida: null,
      resposta: 'Sem problema, Joana, troquei para hidratação no ' +
        'sábado. E o horário, qual você prefere?',
    },
  ]);
  const { cliente, falar } = montar(cerebro);
  const tel = cliente();
  let r = await falar(tel,
    'sou a Joana, queria cortar o cabelo amanhã, pode ser?');
  assert.match(r.texto, /Que horário fica melhor/);
  r = await falar(tel,
    'pensando bem, melhor sábado, e troca para hidratação, ' +
    'meu cabelo tá pedindo socorro');
  assert.match(r.texto, /troquei para hidratação no sábado/);
  // Não reperguntou nome nem procedimento; falta só o horário.
  r = await falar(tel, '10h');
  assert.match(r.texto, /forma de pagamento/i);
  r = await falar(tel, 'dinheiro');
  assert.match(r.texto, /Procedimento: Hidratação/);
  assert.match(r.texto, /Data: sábado, 02\/01\/2027/);
  assert.match(r.texto, /Horário: 10:00/);
});

test('pergunta antes de agendar: Pix sim, notinha não (com a regra)', async () => {
  const cerebro = cerebroFalso([
    {
      intencao: 'conversa', campos: {}, duvida: null,
      resposta: 'Aceita Pix sim, com todo carinho! E também ' +
        'dinheiro e cartão de crédito ou débito. Quer que eu ' +
        'anote um horário para você?',
    },
    {
      intencao: 'agendamento',
      campos: { nome: 'Rita', procedimento: 'Escovas', data: 'amanhã', hora: '10h' },
      duvida: null,
      resposta: 'Rita, anotei escova amanhã às 10h. Como você ' +
        'prefere pagar?',
    },
  ]);
  const { cliente, falar } = montar(cerebro);
  const tel = cliente();
  let r = await falar(tel, 'oi, vocês aceitam Pix?');
  assert.match(r.texto, /Aceita Pix sim/);
  r = await falar(tel,
    'aceita sim então, sou a Rita, quero escova amanhã às 10h');
  assert.match(r.texto, /Como você prefere pagar/);
  // Notinha: o sistema recusa com carinho citando a regra,
  // mesmo com o cérebro ligado, sem perder o agendamento.
  r = await falar(tel, 'posso pagar na notinha, como sempre?');
  assert.match(r.texto, /não trabalha mais com notinhas/);
  assert.match(r.texto, /01\/01\/2027/);
  assert.match(r.texto, /dinheiro, Pix, cartão de crédito e débito/);
  r = await falar(tel, '2'); // Pix, pelo número
  assert.match(r.texto, /Pagamento: Pix/);
  assert.match(r.texto, /Procedimento: Escovas/);
});

test('preço: não inventa, confirma com a Eliene e anota a dúvida', async () => {
  const cerebro = cerebroFalso([{
    intencao: 'duvida', campos: {},
    duvida: 'Cliente perguntou o preço da progressiva com protocolo.',
    resposta: 'Para não te passar valor errado, vou confirmar ' +
      'com a Eliene e a gente te retorna, tá? Já deixei anotado.',
  }]);
  const { store, cliente, falar } = montar(cerebro);
  const tel = cliente();
  const r = await falar(tel,
    'quanto custa a progressiva com protocolo aí no salão?');
  assert.doesNotMatch(r.texto, /R\$|\d+\s*reais/);
  assert.match(r.texto, /confirmar com a Eliene/);
  const duvidas = store.registros('duvida');
  assert.equal(duvidas.length, 1);
  assert.match(duvidas[0].mensagem, /preço da progressiva/);
  assert.equal(store.registros('agendamento').length, 0);
});

test('agradecimento e desabafo: acolhe sem reexibir o menu', async () => {
  const cerebro = cerebroFalso([
    {
      intencao: 'agendamento',
      campos: {
        nome: 'Ana', procedimento: 'Botox', data: 'amanhã',
        hora: '11h', pagamento: 'Pix',
      },
      duvida: null,
      resposta: 'Ana, botox amanhã às 11h, anotadinho. Confere ' +
        'para mim?',
    },
    {
      intencao: 'agradecimento', campos: {}, duvida: null,
      resposta: 'Eu que agradeço a confiança, Ana! Assim que a ' +
        'Eliene conferir, a gente te confirma. Vai ficar linda!',
    },
  ]);
  const { cliente, falar } = montar(cerebro);
  const tel = cliente();
  await falar(tel, 'sou a Ana, botox amanhã às 11h no pix, por favor');
  await falar(tel, '1');
  const r = await falar(tel, 'muito obrigada pelo carinho, viu?');
  assert.match(r.texto, /Eu que agradeço/);
  assert.doesNotMatch(r.texto, /1 - Agendar Horário/);
});

test('cérebro tentando prometer horário e preço é barrado pelo sistema', async () => {
  const cerebro = cerebroFalso([{
    intencao: 'agendamento',
    campos: { nome: 'Carla', procedimento: 'Luzes', data: 'sábado' },
    duvida: null,
    // Cérebro fora das travas: promete horário e inventa preço.
    resposta: 'Pronto, Carla, seu horário está garantido no ' +
      'sábado! Fica só R$ 150, pode vir tranquila kkkk',
  }]);
  const { cliente, falar } = montar(cerebro);
  const tel = cliente();
  const r = await falar(tel,
    'sou a Carla, quero luzes sábado, me garante esse horário?');
  assert.doesNotMatch(r.texto, /garantido|R\$|150|kkkk/);
  // Resposta segura do sistema: pergunta só o que falta (horário).
  assert.match(r.texto, /qual horário/i);
});

test('procedimento fora da lista não entra e vira dúvida para a Eliene', async () => {
  const cerebro = cerebroFalso([{
    intencao: 'agendamento',
    campos: { nome: 'Bia', procedimento: 'Manicure' },
    duvida: null,
    resposta: 'Bia, manicure anotada! Qual dia você quer?',
  }]);
  const { store, cliente, falar } = montar(cerebro);
  const tel = cliente();
  const r = await falar(tel, 'sou a Bia, vocês fazem manicure? queria marcar');
  assert.match(r.texto, /não tenho na minha listinha/);
  assert.match(r.texto, /1 - Selagem/);
  assert.match(r.texto, /11 - Botox/);
  assert.equal(store.registros('duvida').length, 1);
  assert.equal(store.registros('agendamento').length, 0);
});

test('memória da conversa: contexto vai junto e não mistura clientes', async () => {
  const cerebro = cerebroFalso([
    {
      intencao: 'conversa', campos: {}, duvida: null,
      resposta: 'Oi, que bom te ver por aqui! Seu cabelo é ' +
        'cacheado, né? Como posso te ajudar hoje?',
    },
    {
      intencao: 'agendamento',
      campos: { procedimento: 'Hidratação' },
      duvida: null,
      resposta: 'Hidratação para os cachinhos, perfeito! Qual ' +
        'dia fica bom para você?',
    },
    {
      intencao: 'conversa', campos: {}, duvida: null,
      resposta: 'Olá! Como posso ajudar você hoje?',
    },
  ]);
  const { cliente, falar } = montar(cerebro);
  const tel = cliente();
  await falar(tel, 'oi, meu cabelo é cacheado e tá bem ressecado');
  await falar(tel, 'acho que preciso de uma hidratação, né?');
  // Segunda vez, o cérebro recebe a conversa anterior e o nome
  // do que já foi coletado, para responder com continuidade.
  const ctx2 = cerebro.contextos[1];
  assert.equal(ctx2.historico.length, 2);
  assert.match(ctx2.historico[0].texto, /cacheado/);
  assert.match(ctx2.historico[1].texto, /cacheado/);
  // Outra cliente começa do zero, sem a conversa da primeira.
  const tel2 = cliente();
  await falar(tel2, 'oi, tudo bem por aí?');
  assert.equal(cerebro.contextos[2].historico.length, 0);
});

test('sem chave: modo direto atende igual ao já testado', async () => {
  const cerebro = criarCerebro({ chave: '' });
  assert.equal(cerebro.disponivel(), false);
  const { store, cliente, falar } = montar(cerebro);
  const tel = cliente();
  let r = await falar(tel, 'Oi, boa tarde!');
  assert.match(r.texto, /1 - Agendar Horário/);
  assert.match(r.texto, /não trabalharemos com notinhas/);
  r = await falar(tel,
    'Meu nome é Ana Paula, quero agendar uma hidratação amanhã ' +
    'às 14h, pago no Pix');
  assert.match(r.texto, /Confira, por favor/);
  r = await falar(tel, '1');
  assert.match(r.texto, /foi registrado/);
  assert.equal(store.registros('agendamento').length, 1);
});

test('erro/sem cota do Gemini: cai para o modo direto sem perder nada', async () => {
  const cerebro = cerebroFalso([
    {
      intencao: 'agendamento',
      campos: { nome: 'Paula', procedimento: 'Corte', data: 'sábado' },
      duvida: null,
      resposta: 'Paula, corte no sábado anotado! Que horário ' +
        'você prefere?',
    },
    new Error('429 cota esgotada'),
    null, // cérebro devolveu nada (demora/erro de leitura)
  ]);
  const { store, cliente, falar } = montar(cerebro);
  const tel = cliente();
  let r = await falar(tel, 'sou a Paula, quero cortar o cabelo sábado');
  assert.match(r.texto, /Que horário você prefere/);
  // Cérebro caiu: modo direto aproveita o horário dito e segue,
  // sem reperguntar nome/procedimento/data já coletados.
  r = await falar(tel, 'pode ser umas 9 da manhã, por favor?');
  assert.match(r.texto, /forma de pagamento/i);
  r = await falar(tel, 'pago no cartão de crédito, tá bom?');
  assert.match(r.texto, /Confira, por favor/);
  assert.match(r.texto, /Nome: Paula/);
  assert.match(r.texto, /Procedimento: Corte/);
  assert.match(r.texto, /Horário: 09:00/);
  assert.match(r.texto, /Pagamento: Cartão de Crédito/);
  r = await falar(tel, '1');
  assert.match(r.texto, /foi registrado/);
  assert.equal(store.registros('agendamento')[0].situacao, 'aguardando');
});

test('painel mostra as dúvidas para a Eliene confirmar', async () => {
  const cerebro = cerebroFalso([{
    intencao: 'duvida', campos: {},
    duvida: 'Cliente perguntou o preço das luzes.',
    resposta: 'Vou confirmar com a Eliene e a gente te retorna!',
  }]);
  const { store, cliente, falar } = montar(cerebro);
  await falar(cliente(), 'quanto fica para fazer luzes?');

  const servidor = criarServidor({
    store,
    whatsapp: {
      estadoAtual: () => ({ status: 'desconectado', numero: null }),
      iniciar: async () => {},
    },
    senha: 'senha-de-teste',
  });
  await new Promise((res) => servidor.listen(0, '127.0.0.1', res));
  const base = 'http://127.0.0.1:' + servidor.address().port;
  try {
    const login = await fetch(base + '/painel/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'senha=senha-de-teste', redirect: 'manual',
    });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const res = await fetch(base + '/painel',
      { headers: { Cookie: cookie } });
    const html = await res.text();
    assert.match(html, /Dúvidas para a Eliene Confirmar \(1\)/);
    assert.match(html, /preço das luzes/);
  } finally {
    servidor.close();
  }
});
