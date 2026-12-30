'use strict';
// Conversas simuladas do atendente do Salão Toda Bella.
// "Hoje" fixo nos testes: quarta-feira, 30/12/2026, 10h.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { Store } = require('../src/store');
const { criarAtendente } = require('../src/atendente');
const { MENU } = require('../src/regras');
const { criarServidor } = require('../src/server');

const AGORA = () => new Date(2026, 11, 30, 10, 0, 0);

function montar() {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'toda-bella-'));
  const arquivo = path.join(pasta, 'dados.json');
  const store = new Store(arquivo);
  const atendente = criarAtendente({ store, agora: AGORA });
  let n = 0;
  const cliente = () => '55119999900' + String(++n).padStart(2, '0');
  const falar = (telefone, texto, veioAudio) =>
    atendente.processar({ telefone, texto, veioAudio: !!veioAudio });
  return { store, atendente, cliente, falar, arquivo };
}

test('menu inicial é o texto combinado, com a gramática corrigida', () => {
  const { cliente, falar } = montar();
  const r = falar(cliente(), 'Oi, boa tarde!');
  assert.equal(r.texto, MENU);
  assert.match(r.texto, /1 - Agendar Horário/);
  assert.match(r.texto, /2 - Assunto Pessoal/);
  assert.match(r.texto, /3 - Dicas e Sugestões/);
  assert.match(r.texto, /01\/01\/2027 não trabalharemos com notinhas/);
  assert.match(r.texto, /não estamos disponíveis no momento/);
  assert.equal(r.responderAudio, false);
});

test('agendamento passo a passo por texto, uma coisa de cada vez', () => {
  const { store, cliente, falar } = montar();
  const tel = cliente();
  falar(tel, 'Oi');
  let r = falar(tel, '1');
  assert.match(r.texto, /qual é o seu nome/i);
  r = falar(tel, 'Maria Silva');
  assert.match(r.texto, /qual procedimento/i);
  assert.match(r.texto, /1 - Selagem/);
  assert.match(r.texto, /11 - Botox/);
  r = falar(tel, '3'); // pelo número
  assert.match(r.texto, /qual data/i);
  r = falar(tel, 'sábado');
  assert.match(r.texto, /qual horário/i);
  r = falar(tel, '2 da tarde');
  assert.match(r.texto, /forma de pagamento/i);
  r = falar(tel, 'Pix');
  assert.match(r.texto, /Confira, por favor/);
  assert.match(r.texto, /Nome: Maria Silva/);
  assert.match(r.texto, /Procedimento: Progressiva com Protocolo/);
  assert.match(r.texto, /Data: sábado, 02\/01\/2027/);
  assert.match(r.texto, /Horário: 14:00/);
  assert.match(r.texto, /Pagamento: Pix/);
  assert.match(r.texto, /1 - Confirmar/);
  assert.match(r.texto, /2 - Corrigir/);
  r = falar(tel, '1');
  assert.match(r.texto, /pedido de agendamento foi registrado/);
  // Frase de fechamento nas palavras de João (30/12/2026), sem
  // prometer horário garantido: a Eliene confirma cada pedido.
  assert.match(r.texto,
    /Assim que conferirmos a disponibilidade de data e horário, entraremos em contato para confirmação\./);
  const pedidos = store.registros('agendamento');
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].nome, 'Maria Silva');
  assert.equal(pedidos[0].procedimento, 'Progressiva com Protocolo');
  assert.equal(pedidos[0].data, '2027-01-02');
  assert.equal(pedidos[0].hora, '14:00');
  assert.equal(pedidos[0].pagamento, 'Pix');
  assert.equal(pedidos[0].status, 'novo');
  // Nasce aguardando: só entra na lista de agendamentos quando a
  // Eliene apertar "Marcado" no painel.
  assert.equal(pedidos[0].situacao, 'aguardando');
});

test('quem manda tudo de uma vez não recebe menu no meio', () => {
  const { store, cliente, falar } = montar();
  const tel = cliente();
  const r = falar(tel,
    'Oi, meu nome é Ana Paula, quero agendar uma hidratação amanhã ' +
    'às 14h, pago no Pix');
  assert.doesNotMatch(r.texto, /Como podemos ajudar/);
  assert.match(r.texto, /Confira, por favor/);
  assert.match(r.texto, /Nome: Ana Paula/);
  assert.match(r.texto, /Procedimento: Hidratação/);
  assert.match(r.texto, /Data: quinta-feira, 31\/12\/2026/);
  assert.match(r.texto, /Horário: 14:00/);
  const r2 = falar(tel, 'sim');
  assert.match(r2.texto, /foi registrado/);
  assert.equal(store.registros('agendamento').length, 1);
});

test('campo já dito nunca é reperguntado', () => {
  const { cliente, falar } = montar();
  const tel = cliente();
  // Já disse procedimento, data e hora; falta nome e pagamento.
  let r = falar(tel, 'Quero marcar um corte sábado às 9h');
  assert.match(r.texto, /qual é o seu nome/i);
  r = falar(tel, 'Joana');
  assert.match(r.texto, /forma de pagamento/i);
  assert.doesNotMatch(r.texto, /qual procedimento/i);
  assert.doesNotMatch(r.texto, /qual data/i);
  assert.doesNotMatch(r.texto, /qual horário/i);
});

test('procedimento pelo nome sem acento e progressiva ambígua', () => {
  const { cliente, falar } = montar();
  const tel = cliente();
  falar(tel, '1');
  falar(tel, 'Carla');
  let r = falar(tel, 'progressiva');
  assert.match(r.texto, /simples ou a com protocolo/i);
  r = falar(tel, 'a com protocolo');
  assert.match(r.texto, /qual data/i);

  const tel2 = cliente();
  falar(tel2, '1');
  falar(tel2, 'Beatriz');
  r = falar(tel2, 'hidratacao');
  assert.match(r.texto, /qual data/i);
  r = falar(tel2, '05/01');
  assert.match(r.texto, /qual horário/i);
  r = falar(tel2, '14h30');
  assert.match(r.texto, /forma de pagamento/i);
  r = falar(tel2, 'cartão');
  assert.match(r.texto, /crédito ou de débito/i);
  r = falar(tel2, 'débito');
  assert.match(r.texto, /Procedimento: Hidratação/);
  assert.match(r.texto, /Data: terça-feira, 05\/01\/2027/);
  assert.match(r.texto, /Horário: 14:30/);
  assert.match(r.texto, /Pagamento: Cartão de Débito/);
});

test('data inválida e data passada são recusadas com carinho', () => {
  const { cliente, falar } = montar();
  const tel = cliente();
  falar(tel, '1');
  falar(tel, 'Fernanda');
  falar(tel, 'Corte');
  let r = falar(tel, '31/02/2027');
  assert.match(r.texto, /não existe no calendário/);
  r = falar(tel, '10/12/2026');
  assert.match(r.texto, /já passou/);
  r = falar(tel, 'ontem');
  assert.match(r.texto, /já passou/);
  r = falar(tel, 'amanhã');
  assert.match(r.texto, /qual horário/i);
});

test('notinha é recusada com carinho, sem perder o agendamento', () => {
  const { store, cliente, falar } = montar();
  const tel = cliente();
  falar(tel, 'Meu nome é Rita, quero agendar escova amanhã às 10h');
  let r = falar(tel, 'pode ser na notinha?');
  assert.match(r.texto, /não trabalha mais com notinhas/);
  assert.match(r.texto, /dinheiro, Pix, cartão de crédito e débito/);
  r = falar(tel, '1'); // Dinheiro, pelo número
  assert.match(r.texto, /Pagamento: Dinheiro/);
  r = falar(tel, '1');
  assert.match(r.texto, /foi registrado/);
  assert.equal(store.registros('agendamento')[0].pagamento, 'Dinheiro');
});

test('corrigir no resumo troca só o campo pedido', () => {
  const { store, cliente, falar } = montar();
  const tel = cliente();
  let r = falar(tel,
    'Meu nome é Lúcia, quero agendar tintura sábado às 9h, no Pix');
  assert.match(r.texto, /Horário: 09:00/);
  r = falar(tel, '2');
  assert.match(r.texto, /O que você deseja corrigir/);
  r = falar(tel, 'horário');
  assert.match(r.texto, /qual horário/i);
  r = falar(tel, '15h');
  assert.match(r.texto, /Horário: 15:00/);
  assert.match(r.texto, /Procedimento: Tintura/);
  r = falar(tel, '1');
  assert.match(r.texto, /foi registrado/);
  assert.equal(store.registros('agendamento')[0].hora, '15:00');
});

test('menu 2: assunto pessoal é guardado para a Eliene', () => {
  const { store, cliente, falar } = montar();
  const tel = cliente();
  falar(tel, 'Oi');
  let r = falar(tel, '2');
  assert.match(r.texto, /pode deixar a sua mensagem/);
  assert.match(r.texto, /Eliene lê e responde pessoalmente/);
  r = falar(tel, 'Eliene, preciso falar com você sobre sábado.');
  assert.match(r.texto, /Guardei a sua mensagem para a Eliene/);
  const pessoais = store.registros('pessoal');
  assert.equal(pessoais.length, 1);
  assert.match(pessoais[0].mensagem, /preciso falar com você/);
});

test('menu 3: dica é guardada e agradecida', () => {
  const { store, cliente, falar } = montar();
  const tel = cliente();
  falar(tel, 'Oi');
  let r = falar(tel, '3');
  assert.match(r.texto, /dica ou sugestão/);
  r = falar(tel, 'Vocês podiam abrir mais cedo no sábado.');
  assert.match(r.texto, /Muito obrigada pela dica/);
  assert.equal(store.registros('dica').length, 1);

  // Direto, sem menu: já traz a sugestão na primeira mensagem.
  const tel2 = cliente();
  r = falar(tel2, 'Minha sugestão é ter um cantinho do café');
  assert.match(r.texto, /Muito obrigada pela dica/);
  assert.equal(store.registros('dica').length, 2);
  assert.match(store.registros('dica')[0].mensagem, /cantinho do café/);
});

test('grupo é ignorado por completo', () => {
  const { store, falar } = montar();
  const r = falar('120363000000000000@g.us', 'Oi, quero agendar corte');
  assert.equal(r, null);
  assert.equal(store.registros().length, 0);
});

test('áudio responde áudio (sinal para quem envia)', () => {
  const { cliente, falar } = montar();
  const tel = cliente();
  const r = falar(tel, 'Oi, quero agendar um corte', true);
  assert.equal(r.responderAudio, true);
  const r2 = falar(cliente(), 'Oi', false);
  assert.equal(r2.responderAudio, false);
});

test('pedidos sobrevivem a fechar e abrir (arquivo JSON)', () => {
  const { store, cliente, falar, arquivo } = montar();
  const tel = cliente();
  falar(tel, 'Meu nome é Paula, quero agendar botox amanhã às 11h no Pix');
  falar(tel, '1');
  assert.equal(store.registros('agendamento').length, 1);
  const relido = new Store(arquivo);
  assert.equal(relido.registros('agendamento').length, 1);
  assert.equal(relido.registros('agendamento')[0].nome, 'Paula');
  relido.marcarVisto(relido.registros('agendamento')[0].id);
  assert.equal(new Store(arquivo).registros('agendamento')[0].status,
    'visto');
});

test('painel: senha protege, lista pedidos e marca como visto', async () => {
  const { store, cliente, falar } = montar();
  const tel = cliente();
  falar(tel, 'Meu nome é Paula, quero agendar botox amanhã às 11h no Pix');
  falar(tel, '1');

  let conectou = false;
  const whatsappFalso = {
    estadoAtual: () => ({ status: 'desconectado', qrDataUrl: null,
      numero: null, erro: null }),
    iniciar: async () => { conectou = true; },
  };
  const servidor = criarServidor({
    store, whatsapp: whatsappFalso, senha: 'senha-de-teste',
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + servidor.address().port;
  try {
    // Sem senha: só a tela de entrar, sem mostrar pedido nenhum.
    let res = await fetch(base + '/painel');
    let html = await res.text();
    assert.match(html, /Senha do painel/);
    assert.doesNotMatch(html, /Paula/);

    // Senha errada: não entra.
    res = await fetch(base + '/painel/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'senha=errada', redirect: 'manual',
    });
    assert.equal(res.status, 401);

    // Senha certa: entra e vê o pedido.
    res = await fetch(base + '/painel/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'senha=senha-de-teste', redirect: 'manual',
    });
    assert.equal(res.status, 303);
    const cookie = res.headers.get('set-cookie').split(';')[0];
    res = await fetch(base + '/painel', { headers: { Cookie: cookie } });
    html = await res.text();
    assert.match(html, /Pedidos Aguardando Confirmação/);
    assert.match(html, /Lista de Agendamentos \(Marcados\)/);
    assert.match(html, /horários do salão <strong>variam<\/strong>/);
    assert.match(html, /Paula/);
    assert.match(html, /Botox/);
    assert.match(html, /✔ Marcado/);
    assert.match(html, /Não Deu \/ Recusar/);
    assert.equal(conectou, false); // abrir o painel não conecta nada

    // Página do QR avisa do risco de banimento e do número exclusivo.
    res = await fetch(base + '/painel/qr', { headers: { Cookie: cookie } });
    html = await res.text();
    assert.match(html, /pode banir o número/);
    assert.match(html, /número exclusivo do salão/);

    // Marcar como visto funciona.
    const id = store.registros('agendamento')[0].id;
    res = await fetch(base + '/painel/visto', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: cookie,
      },
      body: 'id=' + encodeURIComponent(id), redirect: 'manual',
    });
    assert.equal(res.status, 303);
    assert.equal(store.registros('agendamento')[0].status, 'visto');
  } finally {
    servidor.close();
  }
});

test('painel sem senha definida fica fechado', async () => {
  const { store } = montar();
  const servidor = criarServidor({
    store,
    whatsapp: { estadoAtual: () => ({ status: 'desconectado' }),
      iniciar: async () => {} },
    senha: '',
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  try {
    const res = await fetch(
      'http://127.0.0.1:' + servidor.address().port + '/painel');
    assert.equal(res.status, 503);
    assert.match(await res.text(), /painel está fechado/);
  } finally {
    servidor.close();
  }
});

test('fila: uma cliente demorada não trava a outra, e o limite segura', async () => {
  const { criarFila } = require('../src/fila');
  const fila = criarFila({ limite: 2, esperaEducadaMs: 30 });
  const ordem = [];
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  let avisouEspera = false;

  // A demora 120ms e B 80ms (ocupam as 2 vagas); C espera vaga
  // e recebe o aviso educado; D entra depois.
  const a = fila.executar('A', async () => { await dormir(120); ordem.push('A'); });
  const b = fila.executar('B', async () => { await dormir(80); ordem.push('B'); });
  const c = fila.executar('C', async () => { await dormir(10); ordem.push('C'); },
    { aoEsperar: () => { avisouEspera = true; } });
  const d = fila.executar('D', async () => { ordem.push('D'); });
  // Mesma conversa: segunda mensagem da A só depois da primeira.
  const a2 = fila.executar('A', async () => { ordem.push('A2'); });

  await Promise.all([a, b, c, d, a2]);
  assert.equal(ordem[0], 'B'); // B não esperou a A terminar
  assert.ok(ordem.indexOf('C') < ordem.indexOf('A')); // C também não
  assert.ok(ordem.indexOf('A') < ordem.indexOf('A2')); // ordem na conversa
  assert.equal(avisouEspera, true); // C esperou e foi avisada com educação
  assert.deepEqual(fila.estado(), { ativos: 0, esperando: 0, limite: 2 });
});

test('horário fora de qualquer expediente NÃO é recusado (horários variam)', () => {
  const { store, cliente, falar } = montar();
  const tel = cliente();
  // Domingo às 3 da manhã: sem horário fixo de funcionamento,
  // o pedido é aceito e fica aguardando a Eliene olhar.
  let r = falar(tel,
    'Meu nome é Sônia, quero agendar uma escova domingo às 3 da manhã, no Pix');
  assert.match(r.texto, /Confira, por favor/);
  assert.match(r.texto, /Horário: 03:00/);
  r = falar(tel, '1');
  assert.match(r.texto, /foi registrado/);
  const pedidos = store.agendamentos('aguardando');
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].data, '2027-01-03'); // domingo
  assert.equal(pedidos[0].hora, '03:00');
  assert.equal(store.agendamentos('marcado').length, 0);
});

// Sobe o painel com um WhatsApp falso (sem conectar nada de
// verdade) e devolve um ajudante para apertar os botões.
async function montarPainel(whatsappFalso) {
  const base = montar();
  const servidor = criarServidor({
    store: base.store, whatsapp: whatsappFalso, senha: 'senha-de-teste',
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + servidor.address().port;
  const login = await fetch(url + '/painel/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'senha=senha-de-teste', redirect: 'manual',
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const apertar = (acao, id) => fetch(url + acao, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: cookie,
    },
    body: 'id=' + encodeURIComponent(id), redirect: 'manual',
  });
  const verPainel = async () => {
    const res = await fetch(url + '/painel', { headers: { Cookie: cookie } });
    return res.text();
  };
  return { ...base, servidor, apertar, verPainel };
}

function pedir(falar, cliente, texto, veioAudio) {
  const tel = cliente();
  falar(tel, texto, veioAudio);
  falar(tel, '1', veioAudio);
  return tel;
}

test('painel: aguardando -> Marcado -> lista ordenada; desmarcar volta', async () => {
  const enviados = [];
  const whatsappFalso = {
    estadoAtual: () => ({ status: 'conectado', numero: '5534996898938' }),
    iniciar: async () => {},
    enviarAviso: async (telefone, texto, veioAudio) => {
      enviados.push({ telefone, texto, veioAudio });
      return { enviado: true };
    },
  };
  const { store, cliente, falar, servidor, apertar, verPainel } =
    await montarPainel(whatsappFalso);
  try {
    // Dois pedidos fora de ordem de data/horário.
    pedir(falar, cliente,
      'Meu nome é Paula, quero agendar botox sábado às 11h no Pix');
    pedir(falar, cliente,
      'Meu nome é Ana, quero agendar corte amanhã às 9h no Pix');
    pedir(falar, cliente,
      'Meu nome é Rita, quero agendar escova amanhã às 8h no Pix');
    assert.equal(store.agendamentos('aguardando').length, 3);
    assert.equal(store.agendamentos('marcado').length, 0);

    let html = await verPainel();
    assert.match(html, /Pedidos Aguardando Confirmação \(3\)/);
    assert.match(html, /Lista de Agendamentos \(Marcados\)/);
    assert.match(html, /Nenhum horário marcado ainda/);

    // Eliene aperta "Marcado" nos três.
    for (const r of store.agendamentos('aguardando')) {
      const res = await apertar('/painel/marcado', r.id);
      assert.equal(res.status, 303);
    }
    assert.equal(store.agendamentos('aguardando').length, 0);
    // Lista de agendamentos ordenada por data e horário.
    assert.deepEqual(
      store.agendamentos('marcado').map((r) => r.nome + ' ' + r.hora),
      ['Rita 08:00', 'Ana 09:00', 'Paula 11:00']);
    // Aviso de marcado enviado a cada cliente, por texto.
    assert.equal(enviados.length, 3);
    assert.match(enviados[0].texto, /Olá, Paula! Seu horário está confirmado: Botox, no dia sábado, 02\/01\/2027, às 11:00\. Forma de pagamento: Pix\. Muito obrigada pela preferência! Toda a Equipe Toda Bella agradece e espera por você com muito carinho\./);
    assert.equal(enviados[0].veioAudio, false);
    for (const r of store.agendamentos('marcado')) {
      assert.equal(r.aviso.situacao, 'enviado');
    }
    html = await verPainel();
    assert.match(html, /Lista de Agendamentos \(Marcados\) \(3\)/);
    assert.match(html, /Aviso à cliente enviado por texto/);
    assert.ok(html.indexOf('Rita') < html.indexOf('Ana'));
    assert.ok(html.indexOf('Ana') < html.indexOf('Paula'));

    // Desmarcar: volta para aguardando e avisa a cliente.
    const ana = store.agendamentos('marcado')
      .find((r) => r.nome === 'Ana');
    await apertar('/painel/desmarcar', ana.id);
    assert.equal(store.registro(ana.id).situacao, 'aguardando');
    assert.equal(store.agendamentos('marcado').length, 2);
    assert.equal(enviados.length, 4);
    assert.match(enviados[3].texto, /precisamos desmarcar/);
  } finally {
    servidor.close();
  }
});

test('painel sem WhatsApp conectado: aviso fica pendente, sem fingir envio', async () => {
  const whatsappFalso = {
    estadoAtual: () => ({ status: 'desconectado', numero: null }),
    iniciar: async () => {},
    enviarAviso: async () => ({ enviado: false, motivo: 'desconectado' }),
  };
  const { store, cliente, falar, servidor, apertar, verPainel } =
    await montarPainel(whatsappFalso);
  try {
    // Pedido feito por áudio: o aviso também deve ser em áudio.
    pedir(falar, cliente,
      'Meu nome é Lúcia, quero agendar tintura sábado às 9h no Pix', true);
    const pedido = store.agendamentos('aguardando')[0];
    await apertar('/painel/marcado', pedido.id);

    const marcado = store.registro(pedido.id);
    assert.equal(marcado.situacao, 'marcado');
    assert.equal(marcado.aviso.situacao, 'pendente');
    assert.equal(marcado.aviso.responderAudio, true);
    assert.match(marcado.aviso.texto, /Seu horário está confirmado: Tintura/);
    assert.match(marcado.aviso.texto, /Toda a Equipe Toda Bella agradece/);
    assert.equal(store.avisosPendentes().length, 1);

    const html = await verPainel();
    assert.match(html, /Aviso à cliente pendente<\/strong> \(em áudio\)/);
    assert.match(html, /só sai quando o WhatsApp do salão estiver conectado/);
    assert.match(html, /não foi enviado/);

    // Desmarcar com aviso pendente cancela o aviso velho.
    await apertar('/painel/desmarcar', pedido.id);
    assert.equal(store.registro(pedido.id).situacao, 'aguardando');
    assert.equal(store.registro(pedido.id).aviso, null);
    assert.equal(store.avisosPendentes().length, 0);
  } finally {
    servidor.close();
  }
});

test('recusar não apaga o registro e prepara aviso carinhoso', async () => {
  const whatsappFalso = {
    estadoAtual: () => ({ status: 'desconectado', numero: null }),
    iniciar: async () => {},
    enviarAviso: async () => ({ enviado: false, motivo: 'desconectado' }),
  };
  const { store, cliente, falar, servidor, apertar, verPainel } =
    await montarPainel(whatsappFalso);
  try {
    pedir(falar, cliente,
      'Meu nome é Carla, quero agendar luzes amanhã às 14h no Pix');
    const pedido = store.agendamentos('aguardando')[0];

    const htmlAntes = await verPainel();
    // Botão de recusar pede confirmação antes.
    assert.match(htmlAntes, /onsubmit="return confirm\('Recusar este pedido\?/);

    await apertar('/painel/recusar', pedido.id);
    const recusado = store.registro(pedido.id);
    assert.ok(recusado); // não apagou
    assert.equal(recusado.situacao, 'recusado');
    assert.equal(store.agendamentos('aguardando').length, 0);
    assert.equal(store.agendamentos('recusado').length, 1);
    assert.equal(recusado.aviso.situacao, 'pendente');
    assert.match(recusado.aviso.texto, /outra data e outro horário/);

    const html = await verPainel();
    assert.match(html, /Pedidos Recusados \(Não Deu\) \(1\)/);
    assert.match(html, /Carla/);

    // Se a Eliene mudar de ideia, volta para aguardando.
    await apertar('/painel/desmarcar', pedido.id);
    assert.equal(store.registro(pedido.id).situacao, 'aguardando');
    assert.equal(store.agendamentos('recusado').length, 0);
  } finally {
    servidor.close();
  }
});

test('Eliene assumiu a conversa: atendente para naquela cliente', async () => {
  const { atendente, cliente, falar } = montar();
  const tel = cliente();
  assert.ok(falar(tel, 'oi')); // atendente responde normalmente
  atendente.pausarConversa(tel); // Eliene respondeu pelo celular
  assert.equal(falar(tel, 'quero marcar um corte'), null);
  assert.equal(await atendente.processarInteligente(
    { telefone: tel, texto: 'oi de novo' }), null);
  // Outra cliente não é afetada pela pausa.
  assert.ok(falar(cliente(), 'oi'));
});
