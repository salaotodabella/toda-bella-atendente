'use strict';
// Direcionamento da PRIMEIRA mensagem (regra de João, 30/12/2026,
// igual ao Locutor): cliente que já manda logo a mensagem
// marcando ou em áudio é reconhecida e direcionada sem apertar
// 1/2/3 — agenda vai para agenda, pessoal para pessoal, dica
// para dicas. Só cumprimento puro recebe a saudação com o menu.
// Vale no modo direto e com o cérebro IA (Gemini simulado).
// "Hoje" fixo: quarta-feira, 30/12/2026, 10h.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { Store } = require('../src/store');
const { criarAtendente } = require('../src/atendente');

const AGORA = () => new Date(2026, 11, 30, 10, 0, 0);

function montar(cerebro) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'toda-bella-dir-'));
  const store = new Store(path.join(pasta, 'dados.json'));
  const atendente = criarAtendente({ store, agora: AGORA, cerebro });
  let n = 0;
  const cliente = () => '55119999920' + String(++n).padStart(2, '0');
  const falar = (telefone, texto, veioAudio) =>
    atendente.processar({ telefone, texto, veioAudio: !!veioAudio });
  const falarIA = (telefone, texto, veioAudio) =>
    atendente.processarInteligente(
      { telefone, texto, veioAudio: !!veioAudio });
  return { store, atendente, cliente, falar, falarIA };
}

function cerebroFalso(pensamentos) {
  const fila = pensamentos.slice();
  return {
    disponivel: () => true,
    pensar: async () => fila.shift() || null,
  };
}

test('direto: já marcando na primeira mensagem vai para agenda, sem menu', () => {
  const { cliente, falar } = montar();
  // Tudo de uma vez, do jeitinho que a cliente manda.
  let r = falar(cliente(),
    'quero hidratação sábado 14h, sou Maria, pago Pix');
  assert.doesNotMatch(r.texto, /Como podemos ajudar/);
  assert.match(r.texto, /Confira, por favor/);
  assert.match(r.texto, /Nome: Maria/);
  assert.match(r.texto, /Procedimento: Hidratação/);
  assert.match(r.texto, /Data: sábado, 02\/01\/2027/);
  assert.match(r.texto, /Horário: 14:00/);
  assert.match(r.texto, /Pagamento: Pix/);
  assert.equal(r.responderAudio, false);

  // Só perguntando se tem horário: entra na agenda e pergunta
  // só o que falta, sem menu no meio.
  r = falar(cliente(), 'tem horário amanhã para corte?');
  assert.doesNotMatch(r.texto, /Como podemos ajudar/);
  assert.match(r.texto, /qual é o seu nome/i);

  r = falar(cliente(), 'tem vaga sábado?');
  assert.doesNotMatch(r.texto, /Como podemos ajudar/);
  assert.match(r.texto, /qual é o seu nome/i);

  r = falar(cliente(), 'quero fazer o cabelo');
  assert.doesNotMatch(r.texto, /Como podemos ajudar/);
  assert.match(r.texto, /qual é o seu nome/i);
});

test('direto em áudio: já marcando vai para agenda e responde áudio', () => {
  const { cliente, falar } = montar();
  const r = falar(cliente(),
    'oi, sou a Ana, queria marcar um corte sábado às 9h, pago no Pix',
    true);
  assert.equal(r.responderAudio, true);
  assert.doesNotMatch(r.texto, /Como podemos ajudar/);
  assert.match(r.texto, /Confira, por favor/);
  assert.match(r.texto, /Procedimento: Corte/);
});

test('direto: assunto pessoal vai para pessoal, sem menu e sem misturar', () => {
  const { store, cliente, falar } = montar();
  // Só pedindo para falar: pede a mensagem, sem menu.
  const tel = cliente();
  let r = falar(tel,
    'preciso falar com a Eliene sobre um assunto particular');
  assert.doesNotMatch(r.texto, /Como podemos ajudar/);
  assert.match(r.texto, /pode deixar a sua mensagem/);
  r = falar(tel, 'Eliene, é sobre a minha mãe, me liga quando puder');
  assert.match(r.texto, /Guardei a sua mensagem para a Eliene/);
  assert.equal(store.registros('pessoal').length, 1);
  assert.equal(store.registros('agendamento').length, 0);

  // Desabafo já com conteúdo: guarda na hora, sem pedir de novo.
  r = falar(cliente(),
    'Eliene, estou passando por um momento difícil e queria ' +
    'conversar com você');
  assert.doesNotMatch(r.texto, /Como podemos ajudar/);
  assert.match(r.texto, /Guardei a sua mensagem para a Eliene/);
  assert.equal(store.registros('pessoal').length, 2);
  assert.match(store.registros('pessoal')[0].mensagem,
    /momento difícil/);

  // Recado pessoal em áudio: pessoal, respondendo em áudio.
  r = falar(cliente(), 'tenho um recado pessoal para a Eliene', true);
  assert.equal(r.responderAudio, true);
  assert.match(r.texto, /pode deixar a sua mensagem/);
});

test('direto: dica vai para dicas, sem menu no meio', () => {
  const { store, cliente, falar } = montar();
  let r = falar(cliente(), 'vocês podiam abrir domingo');
  assert.doesNotMatch(r.texto, /Como podemos ajudar/);
  assert.match(r.texto, /Muito obrigada pela dica/);
  assert.equal(store.registros('dica').length, 1);
  assert.match(store.registros('dica')[0].mensagem, /abrir domingo/);

  r = falar(cliente(),
    'adorei o atendimento, só uma sugestão: colocar um cantinho ' +
    'do café', true);
  assert.equal(r.responderAudio, true);
  assert.match(r.texto, /Muito obrigada pela dica/);
  assert.equal(store.registros('dica').length, 2);
  assert.match(store.registros('dica')[0].mensagem, /cantinho do café/);

  r = falar(cliente(), 'seria ótimo se tivesse estacionamento');
  assert.match(r.texto, /Muito obrigada pela dica/);
  assert.equal(store.registros('dica').length, 3);
});

test('direto: só cumprimento recebe a saudação com o menu', () => {
  const { cliente, falar } = montar();
  for (const cumprimento of ['oi', 'bom dia', 'Oi, boa tarde!']) {
    const r = falar(cliente(), cumprimento);
    assert.match(r.texto, /Salão Toda Bella agradece o seu contato!/);
    assert.match(r.texto, /1 - Agendar Horário/);
    assert.match(r.texto, /2 - Assunto Pessoal/);
    assert.match(r.texto, /3 - Dicas e Sugestões/);
    assert.match(r.texto, /não trabalharemos com notinhas/);
  }
});

test('direto: misturada agenda + dica trata a agenda e guarda a dica', () => {
  const { store, cliente, falar } = montar();
  const tel = cliente();
  const r = falar(tel,
    'quero hidratação sábado 14h, sou Maria, pago Pix. ' +
    'E uma sugestão: abrir domingo');
  assert.match(r.texto, /Guardei também sua dica/);
  assert.match(r.texto, /Confira, por favor/);
  // A data é a da marcação (sábado), não a da dica (domingo).
  assert.match(r.texto, /Data: sábado, 02\/01\/2027/);
  assert.equal(store.registros('dica').length, 1);
  assert.match(store.registros('dica')[0].mensagem, /abrir domingo/);
  const r2 = falar(tel, '1');
  assert.match(r2.texto, /foi registrado/);
  assert.equal(store.registros('agendamento').length, 1);
  assert.equal(store.registros('agendamento')[0].data, '2027-01-02');
});

test('direto: misturada pessoal + agenda não perde nenhum dos dois', () => {
  const { store, cliente, falar } = montar();
  const tel = cliente();
  let r = falar(tel,
    'preciso falar com a Eliene sobre um assunto particular, ' +
    'e também quero marcar corte sábado às 9h, sou Ana, pago Pix');
  assert.doesNotMatch(r.texto, /Como podemos ajudar/);
  assert.match(r.texto, /Confira, por favor/);
  assert.match(r.texto, /Procedimento: Corte/);
  // Confirmou o horário: aí pede a mensagem pessoal que faltava.
  r = falar(tel, '1');
  assert.match(r.texto, /foi registrado/);
  assert.match(r.texto, /assunto pessoal: pode deixar a sua mensagem/);
  r = falar(tel, 'Eliene, é sobre a minha mãe, me liga quando puder');
  assert.match(r.texto, /Guardei a sua mensagem para a Eliene/);
  assert.equal(store.registros('agendamento').length, 1);
  assert.equal(store.registros('pessoal').length, 1);
});

test('direto: ambíguo pergunta com carinho, sem jogar o menu inteiro', () => {
  const { store, cliente, falar } = montar();
  const tel = cliente();
  let r = falar(tel, 'preciso de uma coisa sábado');
  assert.doesNotMatch(r.texto, /1 - Agendar Horário/);
  assert.doesNotMatch(r.texto, /notinhas/);
  assert.match(r.texto, /agendar um horário, um assunto pessoal/);
  // Ela esclarece do jeito dela e vai para o lugar certo.
  r = falar(tel, 'é uma dica: abrir domingo');
  assert.match(r.texto, /Muito obrigada pela dica/);
  assert.equal(store.registros('dica').length, 1);
});

test('cérebro: pessoal e dica diretos na primeira mensagem, sem menu', async () => {
  const cerebro = cerebroFalso([
    {
      intencao: 'pessoal', campos: {}, duvida: null,
      conteudo: 'Eliene, estou passando por um momento difícil ' +
        'e queria conversar com você',
      resposta: 'Recebido, querida. Guardei para a Eliene.',
    },
    {
      intencao: 'dica', campos: {}, duvida: null,
      conteudo: 'vocês podiam abrir domingo',
      resposta: 'Que ideia boa, obrigada!',
    },
  ]);
  const { store, cliente, falarIA } = montar(cerebro);
  let r = await falarIA(cliente(),
    'Eliene, estou passando por um momento difícil e queria ' +
    'conversar com você', true);
  assert.equal(r.responderAudio, true);
  assert.doesNotMatch(r.texto, /Como podemos ajudar/);
  assert.match(r.texto, /Guardei a sua mensagem para a Eliene/);
  assert.equal(store.registros('pessoal').length, 1);
  assert.equal(store.registros('pessoal')[0].veioAudio, true);

  r = await falarIA(cliente(), 'vocês podiam abrir domingo');
  assert.doesNotMatch(r.texto, /Como podemos ajudar/);
  assert.match(r.texto, /Muito obrigada pela dica/);
  assert.equal(store.registros('dica').length, 1);
});

test('cérebro: mesmo dizendo conversa, o direcionamento manda', async () => {
  // Cérebro distraído classifica como conversa; o sistema
  // reconhece a marcação e direciona para a agenda.
  const cerebro = cerebroFalso([{
    intencao: 'conversa', campos: {}, duvida: null,
    resposta: 'Oi! Como posso ajudar?',
  }]);
  const { cliente, falarIA } = montar(cerebro);
  const r = await falarIA(cliente(),
    'tem horário amanhã para corte? sou a Bia, pago no Pix');
  assert.doesNotMatch(r.texto, /Como podemos ajudar/);
  assert.match(r.texto, /qual horário/i);
});

test('cérebro: misturada agenda + dica guarda a dica e segue a agenda', async () => {
  const cerebro = cerebroFalso([{
    intencao: 'agendamento',
    campos: {
      nome: 'Maria', procedimento: 'Hidratação',
      data: 'sábado', hora: '14h', pagamento: 'Pix',
    },
    duvida: null,
    intencaoSecundaria: 'dica',
    conteudoSecundario: 'abrir domingo',
    resposta: 'Maria, hidratação no sábado às 14h, anotado! ' +
      'Confere para mim?',
  }]);
  const { store, cliente, falarIA } = montar(cerebro);
  const r = await falarIA(cliente(),
    'quero hidratação sábado 14h, sou Maria, pago Pix. ' +
    'E uma sugestão: abrir domingo');
  assert.match(r.texto, /Guardei também sua dica/);
  assert.match(r.texto, /Confira, por favor/);
  assert.match(r.texto, /Data: sábado, 02\/01\/2027/);
  assert.equal(store.registros('dica').length, 1);
});

test('cérebro: ambíguo pergunta com carinho, sem menu inteiro', async () => {
  const cerebro = cerebroFalso([{
    intencao: 'conversa', campos: {}, duvida: null,
    resposta: 'Oi, que bom te ver por aqui!',
  }]);
  const { cliente, falarIA } = montar(cerebro);
  const r = await falarIA(cliente(), 'preciso de uma coisa sábado');
  assert.doesNotMatch(r.texto, /1 - Agendar Horário/);
  assert.doesNotMatch(r.texto, /notinhas/);
  assert.match(r.texto, /agendar um horário, um assunto pessoal/);
});
