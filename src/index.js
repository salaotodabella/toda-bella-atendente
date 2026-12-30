'use strict';
// Sobe o painel do Salão Toda Bella. NÃO conecta o WhatsApp
// sozinho: a conexão só começa pelo botão no painel (com senha)
// ou se WHATSAPP_ATIVADO=sim estiver no ambiente — ou seja, só
// quando João autorizar.
const fs = require('fs');
const path = require('path');

// Lê um .env simples ao lado do projeto, se existir (sem sobrescrever
// o que já veio do ambiente da hospedagem).
(function carregarEnv() {
  const arquivo = path.join(__dirname, '..', '.env');
  try {
    for (const linha of fs.readFileSync(arquivo, 'utf8').split(/\r?\n/)) {
      const m = linha.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
      if (m && process.env[m[1]] == null) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
      }
    }
  } catch (e) { /* sem .env: vale o ambiente */ }
})();

const { Store } = require('./store');
const { criarBanco } = require('./banco');
const { criarAtendente } = require('./atendente');
const { criarCerebro } = require('./cerebro');
const { criarWhatsApp } = require('./whatsapp');
const { criarServidor } = require('./server');

const pastaDados = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'dados');

// Guarda externa própria do salão (banco da Eliene), igual à
// receita do Locutor IA: Render gratuita separada + dados e
// sessão do QR guardados fora, para acordar do sono sem perder
// nada nem pedir QR de novo. Sem as variáveis SALAO_SUPABASE_*,
// vale só o guardado local (modo de teste).
const banco = criarBanco();
const store = new Store(path.join(pastaDados, 'dados.json'), { banco });
// Cérebro IA próprio do salão (chave SALAO_GEMINI_API_KEY): com
// ela, atendimento inteligente/humanizado; sem ela, modo direto.
const cerebro = criarCerebro();
const atendente = criarAtendente({ store, cerebro });
const whatsapp = criarWhatsApp({
  atendente,
  store,
  banco,
  pastaSessao: path.join(pastaDados, 'whatsapp-auth'),
});
const servidor = criarServidor({ store, whatsapp });

const porta = Number(process.env.PORT || 3000);
// Na Render (RENDER=true) precisa escutar em 0.0.0.0; local, só
// neste computador, como sempre.
const host = process.env.HOST ||
  (process.env.RENDER ? '0.0.0.0' : '127.0.0.1');

// Restaura a guarda externa antes de abrir o painel (se o banco
// estiver fora do ar, abre mesmo assim com o local e tenta de
// novo sozinho — nada trava).
store.inicializar().catch(() => {}).finally(() => {
servidor.listen(porta, host, () => {
  console.log('Salão Toda Bella — painel em http://' + host + ':' + porta +
    '/painel');
  if (!process.env.PAINEL_SENHA) {
    console.log('Aviso: PAINEL_SENHA não definida; painel fechado.');
  }
  console.log(cerebro.disponivel()
    ? 'Cérebro IA do salão ligado (atendimento inteligente/humanizado).'
    : 'Sem chave Gemini do salão: atendimento no modo direto ' +
      '(menu e perguntas).');
  if (String(process.env.WHATSAPP_ATIVADO || '').toLowerCase() === 'sim') {
    console.log('WHATSAPP_ATIVADO=sim: conectando o WhatsApp do salão...');
    whatsapp.iniciar().catch(() => {});
  } else {
    console.log('WhatsApp NÃO conectado (aguardando autorização ' +
      'pelo painel).');
  }
  console.log(banco.ativo
    ? 'Guarda externa do salão ligada (banco da Eliene): pedidos, ' +
      'conversas e sessão do QR sobrevivem ao sono/reinício.'
    : 'Sem guarda externa (SALAO_SUPABASE_*): dados só no local ' +
      '(modo de teste).');
});
});
