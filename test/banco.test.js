'use strict';
// Guarda externa (Supabase da Eliene) — testes simulados, sem
// banco de verdade e sem WhatsApp real:
//  - reinício simulado (disco apagado) restaura pedidos,
//    agendamentos, pessoal, dica, dúvida, aviso pendente e
//    memória da conversa a partir do banco falso;
//  - sessão do WhatsApp (credenciais/chaves do QR) guardada
//    fora e restaurada, sem QR novo;
//  - sem as variáveis SALAO_SUPABASE_*, comportamento local de
//    sempre (banco desligado);
//  - banco fora do ar não trava nem perde: fica pendente, o
//    painel sabe, e quando volta, sobe tudo.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../src/store');
const { criarBanco } = require('../src/banco');
const { criarAuthStateBanco } = require('../src/whatsapp-auth');
const { montarAviso } = require('../src/avisos');

// Supabase falso: entende só o REST que src/banco.js usa.
function supabaseFalso() {
  const tabelas = {
    salao_registros: new Map(),
    salao_sessoes_conversa: new Map(),
    salao_whatsapp_auth: new Map(),
  };
  const estado = { foraDoAr: false, chamadas: 0 };
  const pk = {
    salao_registros: 'id',
    salao_sessoes_conversa: 'telefone',
    salao_whatsapp_auth: 'chave',
  };
  async function fetchFalso(url, opcoes) {
    estado.chamadas += 1;
    if (estado.foraDoAr) throw new Error('rede caiu (simulado)');
    const u = new URL(url);
    const tabela = u.pathname.split('/').pop();
    const mapa = tabelas[tabela];
    assert.ok(mapa, 'tabela inesperada: ' + tabela);
    const metodo = (opcoes && opcoes.method) || 'GET';
    const corpo = opcoes && opcoes.body ? JSON.parse(opcoes.body) : null;
    const responder = (dados) => ({
      ok: true, status: 200,
      text: async () => (dados == null ? '' : JSON.stringify(dados)),
    });
    if (metodo === 'POST') { // upsert
      mapa.set(corpo[pk[tabela]], corpo);
      return responder(null);
    }
    if (metodo === 'DELETE') {
      const filtro = [...u.searchParams.entries()]
        .find(([k]) => k === pk[tabela]);
      if (filtro && filtro[1].startsWith('eq.')) {
        mapa.delete(decodeURIComponent(filtro[1].slice(3)));
      } else {
        mapa.clear(); // chave=not.is.null (limparAuth)
      }
      return responder(null);
    }
    // GET com filtros eq./in.(...) simples
    let linhas = [...mapa.values()];
    for (const [k, v] of u.searchParams.entries()) {
      if (k === 'select' || k === 'order') continue;
      if (v.startsWith('eq.')) {
        const alvo = decodeURIComponent(v.slice(3));
        linhas = linhas.filter((l) => String(l[k]) === alvo);
      } else if (v.startsWith('in.(')) {
        const alvos = decodeURIComponent(v.slice(4, -1))
          .split(',').map((x) => x.replace(/^"|"$/g, ''));
        linhas = linhas.filter((l) => alvos.includes(String(l[k])));
      }
    }
    return responder(linhas);
  }
  return { tabelas, estado, fetchFalso };
}

function bancoDeTeste(falso) {
  return criarBanco({
    url: 'https://projeto-da-eliene.supabase.co',
    chave: 'chave-secreta-de-teste',
    fetch: falso.fetchFalso,
  });
}

function arquivoTemporario() {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-banco-'));
  return path.join(pasta, 'dados.json');
}

test('reinício com disco apagado restaura tudo da guarda externa', async () => {
  const falso = supabaseFalso();
  const banco = bancoDeTeste(falso);
  const store1 = new Store(arquivoTemporario(), { banco });
  await store1.inicializar();

  const pedido = store1.adicionarRegistro({
    tipo: 'agendamento', telefone: '5534999990001', nome: 'Maria',
    procedimento: 'Hidratação', data: '2027-01-05',
    dataRotulo: '05/01', hora: '14:00', pagamento: 'Pix',
    veioAudio: true,
  });
  store1.adicionarRegistro({
    tipo: 'pessoal', telefone: '5534999990002', nome: 'Ana',
    mensagem: 'Assunto particular para a Eliene',
  });
  store1.adicionarRegistro({
    tipo: 'dica', telefone: '5534999990003',
    mensagem: 'Vocês podiam abrir domingo',
  });
  store1.adicionarRegistro({
    tipo: 'duvida', telefone: '5534999990004',
    mensagem: 'Quanto custa a selagem?',
  });
  // Eliene marca: aviso fica pendente (WhatsApp desligado).
  const marcado = store1.mudarSituacao(pedido.id, 'marcado');
  store1.mudarSituacao(pedido.id, 'marcado', montarAviso('marcado', marcado));
  store1.guardarSessao('5534999990001', {
    etapa: 'inicio', dados: { nome: 'Maria' },
    historico: [{ de: 'cliente', texto: 'oi' }],
    atualizadoEm: Date.now(),
  });
  assert.equal(await store1.sincronizar(), true);
  assert.equal(store1.estadoBanco().pendentes, 0);

  // Reinício/sono da Render gratuita: disco novo, vazio.
  const store2 = new Store(arquivoTemporario(), { banco });
  const resultado = await store2.inicializar();
  assert.equal(resultado.ok, true);
  assert.equal(store2.agendamentos('marcado').length, 1);
  assert.equal(store2.agendamentos('marcado')[0].nome, 'Maria');
  assert.equal(store2.registros('pessoal').length, 1);
  assert.equal(store2.registros('dica').length, 1);
  assert.equal(store2.registros('duvida').length, 1);
  // Aviso pendente sobreviveu (sai quando conectar).
  assert.equal(store2.avisosPendentes().length, 1);
  assert.equal(store2.avisosPendentes()[0].aviso.responderAudio, true);
  // Memória da conversa restaurada.
  assert.equal(store2.sessao('5534999990001').dados.nome, 'Maria');
  assert.equal(store2.sessao('5534999990001').historico.length, 1);
});

test('sessão do WhatsApp guardada fora volta sem QR novo', async () => {
  const falso = supabaseFalso();
  const banco = bancoDeTeste(falso);
  // Baileys falso, só o que whatsapp-auth usa.
  const baileys = {
    BufferJSON: {
      replacer: (k, v) => (v && v.type === 'Buffer'
        ? { type: 'Buffer', data: Buffer.from(v.data).toString('base64') }
        : v),
      reviver: (k, v) => (v && v.type === 'Buffer'
        ? Buffer.from(v.data, 'base64') : v),
    },
    initAuthCreds: () => ({ registrationId: 123, me: null }),
    proto: null,
  };
  const primeira = await criarAuthStateBanco(banco, baileys);
  primeira.state.creds.me = { id: '5534996898938:1@s.whatsapp.net' };
  await primeira.saveCreds();
  await primeira.state.keys.set({
    'pre-key': { 1: { public: Buffer.from([1, 2, 3]) } },
    session: { abc: null },
  });

  // Reinício: restaura as mesmas credenciais e chaves.
  const segunda = await criarAuthStateBanco(banco, baileys);
  assert.equal(segunda.state.creds.registrationId, 123);
  assert.equal(segunda.state.creds.me.id, '5534996898938:1@s.whatsapp.net');
  const chaves = await segunda.state.keys.get('pre-key', ['1', '2']);
  assert.deepEqual([...chaves['1'].public], [1, 2, 3]);
  assert.equal(chaves['2'], undefined);

  // Deslogou de verdade: limpar apaga a sessão guardada.
  await banco.limparAuth();
  const terceira = await criarAuthStateBanco(banco, baileys);
  assert.equal(terceira.state.creds.me, null);
});

test('sem variáveis do banco, vale o guardado local de sempre', async () => {
  const banco = criarBanco({ url: '', chave: '' });
  assert.equal(banco.ativo, false);
  const arquivo = arquivoTemporario();
  const store = new Store(arquivo, { banco });
  assert.deepEqual(await store.inicializar(), { bancoAtivo: false });
  store.adicionarRegistro({
    tipo: 'dica', telefone: '5534999990005', mensagem: 'Adorei!',
  });
  assert.equal(store.estadoBanco().ativo, false);
  const relido = new Store(arquivo);
  assert.equal(relido.registros('dica').length, 1);
});

test('banco fora do ar não trava nem perde: pendente e depois sobe', async () => {
  const falso = supabaseFalso();
  const banco = bancoDeTeste(falso);
  const store = new Store(arquivoTemporario(), { banco });
  await store.inicializar();

  falso.estado.foraDoAr = true;
  const pedido = store.adicionarRegistro({
    tipo: 'agendamento', telefone: '5534999990006', nome: 'Joana',
    procedimento: 'Corte', data: '2027-01-06', dataRotulo: '06/01',
    hora: '10:00', pagamento: 'Dinheiro',
  });
  // Atendimento segue: pedido está no painel, guardado local.
  assert.equal(store.agendamentos('aguardando').length, 1);
  assert.equal(await store.sincronizar(), false);
  assert.equal(store.estadoBanco().ok, false);
  assert.ok(store.estadoBanco().pendentes >= 1);
  assert.ok(store.estadoBanco().ultimoErro);

  // Banco voltou: sobe o pendente e o reinício restaura.
  falso.estado.foraDoAr = false;
  assert.equal(await store.sincronizar(), true);
  assert.equal(store.estadoBanco().pendentes, 0);
  const store2 = new Store(arquivoTemporario(), { banco });
  await store2.inicializar();
  assert.equal(store2.registro(pedido.id).nome, 'Joana');
});

test('banco fora do ar na subida: painel abre com o local', async () => {
  const falso = supabaseFalso();
  falso.estado.foraDoAr = true;
  const banco = bancoDeTeste(falso);
  const arquivo = arquivoTemporario();
  const antes = new Store(arquivo);
  antes.adicionarRegistro({
    tipo: 'pessoal', telefone: '5534999990007', mensagem: 'Oi, Eliene',
  });
  const store = new Store(arquivo, { banco });
  const resultado = await store.inicializar(); // não lança
  assert.equal(resultado.ok, false);
  assert.equal(store.registros('pessoal').length, 1);
});

test('ler muitas chaves da sessão vai em pedacinhos, sem estourar', async () => {
  // Regressão 30/12/2026: centenas de pre-keys numa consulta só
  // davam "Request headers too large" no banco e a atendente
  // conectava mas não lia mensagem nenhuma.
  const falso = supabaseFalso();
  const urls = [];
  const banco = criarBanco({
    url: 'https://projeto-da-eliene.supabase.co',
    chave: 'chave-secreta-de-teste',
    fetch: async (url, opcoes) => {
      urls.push(String(url));
      return falso.fetchFalso(url, opcoes);
    },
  });
  const chaves = [];
  for (let i = 0; i < 250; i += 1) {
    const chave = 'pre-key-' + i;
    chaves.push(chave);
    await banco.guardarAuth(chave, { valor: i });
  }
  urls.length = 0;
  const mapa = await banco.lerAuthVarias(chaves);
  assert.equal(Object.keys(mapa).length, 250);
  assert.equal(mapa['pre-key-249'].valor, 249);
  assert.ok(urls.length > 1, 'deve dividir em várias consultas');
  for (const url of urls) {
    assert.ok(url.length < 2000, 'consulta curta: ' + url.length);
  }
});
