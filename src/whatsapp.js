'use strict';
// Ligação com o WhatsApp do Salão Toda Bella pelo método QR Code
// (igual ao WhatsApp Web, não oficial): sem cobrança por mensagem,
// mas o número pode ser banido pelo WhatsApp — por isso o salão
// usa um número exclusivo, separado do pessoal da Eliene, e a
// conexão só começa quando João autorizar (botão no painel com
// senha, ou WHATSAPP_ATIVADO=sim no ambiente). Subir o servidor,
// sozinho, NÃO conecta nada.
//
// Sessão própria deste projeto, sem nenhuma ligação com a
// sessão/número/chave de outro sistema. Com a guarda externa
// configurada (banco da Eliene), as credenciais do QR ficam
// guardadas fora e a conexão volta sozinha ao acordar do sono
// da hospedagem gratuita, sem QR novo — igual ao Locutor IA.
// Sem banco, usa a pasta local dados/whatsapp-auth, como antes.
// Grupo é ignorado por completo; texto responde texto e áudio
// responde áudio, com "digitando..."/"gravando áudio..." visível
// até a resposta chegar.
const path = require('path');
const voz = require('./voz');
const { criarAuthStateBanco } = require('./whatsapp-auth');
const { ehGrupo } = require('./atendente');
const { criarFila } = require('./fila');

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

function criarWhatsApp(opcoes) {
  const atendente = opcoes.atendente;
  const store = opcoes.store || null;
  const banco = (opcoes.banco && opcoes.banco.ativo)
    ? opcoes.banco : null;
  const pastaSessao = opcoes.pastaSessao ||
    path.join(__dirname, '..', 'dados', 'whatsapp-auth');
  const estado = {
    status: 'desconectado', // desconectado | conectando | aguardando-qr | conectado
    qrDataUrl: null,
    numero: null,
    erro: null,
  };
  // Anti-gargalo: fila por conversa + limite de atendimentos
  // simultâneos, tudo próprio do salão (nada compartilhado com a
  // rádio). Quem espera demais recebe um aviso educado.
  const fila = criarFila({
    limite: Number(process.env.MAX_ATENDIMENTOS_SIMULTANEOS || 5),
    esperaEducadaMs: Number(process.env.ESPERA_EDUCADA_MS || 15000),
  });
  let sock = null;
  let ligando = false;
  let querLigado = false;
  let tentativas = 0;
  const mensagensVistas = new Set();
  const enviadasPelaAtendente = new Set();

  // Devolve true só se a mensagem saiu de verdade.
  async function enviarComPresenca(jid, resposta, veioAudio) {
    const atual = sock;
    if (ehGrupo(jid) || !atual) return false;
    const tipo = veioAudio ? 'recording' : 'composing';
    let ativo = true;
    const renovar = (async () => {
      while (ativo) {
        try { await atual.sendPresenceUpdate(tipo, jid); } catch (e) {}
        await espera(1500);
      }
    })();
    try {
      // Tempo natural de "digitar"/"gravar" conforme o tamanho.
      const ms = Math.min(5000, Math.max(1500, resposta.length * 35));
      if (veioAudio) {
        const [audio] = await Promise.all([
          voz.gerarAudio(resposta).catch(() => null),
          espera(ms),
        ]);
        if (audio && audio.buffer) {
          const enviada = await atual.sendMessage(jid, {
            audio: audio.buffer,
            mimetype: 'audio/ogg; codecs=opus',
            ptt: true,
            seconds: audio.segundos,
          });
          if (enviada && enviada.key && enviada.key.id) {
            enviadasPelaAtendente.add(enviada.key.id);
          }
          return true;
        }
        // Sem voz disponível: cai para texto avisando com carinho.
        const enviadaTexto = await atual.sendMessage(jid, {
          text: 'Desculpe, no momento não consegui responder em ' +
            'áudio, então escrevi aqui:\n\n' + resposta,
        });
        if (enviadaTexto && enviadaTexto.key && enviadaTexto.key.id) {
          enviadasPelaAtendente.add(enviadaTexto.key.id);
        }
        return true;
      }
      await espera(ms);
      const enviada = await atual.sendMessage(jid, { text: resposta });
      if (enviada && enviada.key && enviada.key.id) {
        enviadasPelaAtendente.add(enviada.key.id);
      }
      return true;
    } catch (e) {
      console.error('Toda Bella: enviar mensagem falhou -', e && e.message);
      return false;
    } finally {
      ativo = false;
      renovar.catch(() => {});
      try { await atual.sendPresenceUpdate('paused', jid); } catch (e) {}
    }
  }

  // Aviso à cliente quando a Eliene aperta "Marcado" (ou recusa)
  // no painel. Respeita a conversa: áudio↔áudio, texto↔texto.
  // Sem conexão, NÃO finge que enviou: devolve enviado:false e o
  // aviso fica guardado como pendente no painel.
  async function enviarAviso(telefone, texto, veioAudio) {
    if (!sock || estado.status !== 'conectado') {
      return { enviado: false, motivo: 'desconectado' };
    }
    const jid = String(telefone).replace(/\D/g, '') + '@s.whatsapp.net';
    const saiu = await enviarComPresenca(jid, texto, !!veioAudio);
    return saiu
      ? { enviado: true }
      : { enviado: false, motivo: 'falha-no-envio' };
  }

  // Ao conectar, manda os avisos que ficaram pendentes (Marcado /
  // recusado apertados com o WhatsApp desligado), um de cada vez.
  async function enviarAvisosPendentes() {
    if (!store || estado.status !== 'conectado') return 0;
    let enviados = 0;
    for (const r of store.avisosPendentes()) {
      const resultado = await enviarAviso(
        r.telefone, r.aviso.texto, r.aviso.responderAudio);
      if (resultado.enviado) {
        store.marcarAvisoEnviado(r.id);
        enviados += 1;
      }
    }
    if (enviados) {
      console.log('Toda Bella:', enviados, 'aviso(s) pendente(s) enviado(s).');
    }
    return enviados;
  }

  function textoDaMensagem(msg) {
    const m = (msg && msg.message) || {};
    const dentro = (m.ephemeralMessage && m.ephemeralMessage.message) ||
      (m.viewOnceMessage && m.viewOnceMessage.message) || m;
    return {
      texto: String(
        dentro.conversation ||
        (dentro.extendedTextMessage && dentro.extendedTextMessage.text) ||
        '').trim(),
      audio: dentro.audioMessage || null,
      temMidia: !!(dentro.imageMessage || dentro.videoMessage ||
        dentro.stickerMessage || dentro.documentMessage),
    };
  }

  async function tratarMensagem(baileys, msg) {
    const jid = msg.key && msg.key.remoteJid;
    if (!jid) return;
    if (msg.key && msg.key.fromMe) {
      // Mensagem que a própria atendente mandou: ignora.
      // Mensagem manual do número do salão = Eliene assumiu a
      // conversa: pausa o atendimento naquela conversa.
      const idProprio = msg.key.id;
      if (idProprio && enviadasPelaAtendente.has(idProprio)) {
        enviadasPelaAtendente.delete(idProprio);
        return;
      }
      if (!ehGrupo(jid) && jid !== 'status@broadcast' &&
          atendente.pausarConversa) {
        atendente.pausarConversa(jid.split('@')[0]);
        console.log('Toda Bella: Eliene assumiu uma conversa; ' +
          'atendente pausada nela.');
      }
      return;
    }
    if (jid === 'status@broadcast' || ehGrupo(jid)) return;
    const id = msg.key && msg.key.id;
    if (id) {
      if (mensagensVistas.has(id)) return;
      mensagensVistas.add(id);
      if (mensagensVistas.size > 500) {
        mensagensVistas.delete(mensagensVistas.values().next().value);
      }
    }
    const { texto, audio, temMidia } = textoDaMensagem(msg);
    console.log('Toda Bella: tratando mensagem (texto:',
      !!texto, '| áudio:', !!audio, '| mídia:', temMidia, ')');
    const telefone = jid.split('@')[0];

    if (audio) {
      let transcricao = null;
      try {
        const buffer = await baileys.downloadMediaMessage(
          msg, 'buffer', {},
          { logger: undefined,
            reuploadRequest: sock && sock.updateMediaMessage });
        transcricao = await voz.transcreverAudio(
          buffer, audio.mimetype || 'audio/ogg');
      } catch (e) {
        console.error('Toda Bella: baixar/transcrever áudio falhou -',
          e && e.message);
      }
      if (!transcricao) {
        // Sem chave de transcrição (ou falha): pede com carinho
        // para escrever, sem travar a conversa.
        await enviarComPresenca(jid,
          'Recebi o seu áudio, obrigada! No momento não consegui ' +
          'ouvir por aqui. Você pode escrever a sua mensagem, por ' +
          'favor? Assim eu te atendo direitinho.', true);
        return;
      }
      // Cérebro IA do salão quando houver chave; sem ela (ou com
      // erro), o próprio atendente cai para o modo direto.
      const resposta = await atendente.processarInteligente({
        telefone, texto: transcricao, veioAudio: true,
      });
      if (resposta) {
        await enviarComPresenca(jid, resposta.texto, true);
      }
      return;
    }

    if (texto) {
      const resposta = await atendente.processarInteligente({
        telefone, texto, veioAudio: false,
      });
      if (resposta) {
        await enviarComPresenca(jid, resposta.texto, false);
      }
      return;
    }

    if (temMidia) {
      await enviarComPresenca(jid,
        'Recebi a sua mensagem, obrigada! Por aqui eu atendo por ' +
        'texto ou por áudio. Como posso ajudar?', false);
    }
  }

  async function iniciar() {
    // Uma conexão só: clicar de novo no painel (ou atualizar a
    // página do QR) NÃO pode criar outra ligação com a mesma
    // sessão — duas ligações brigam, o WhatsApp desloga uma
    // (401) e a sessão guardada era apagada no meio.
    if (ligando || sock) return estado;
    querLigado = true;
    ligando = true;
    estado.status = 'conectando';
    estado.erro = null;
    try {
      const baileys = await import('@whiskeysockets/baileys');
      const { state, saveCreds } = banco
        ? await criarAuthStateBanco(banco, baileys)
        : await baileys.useMultiFileAuthState(pastaSessao);
      const meuSock = baileys.default({
        auth: state,
        printQRInTerminal: false,
        browser: ['Salão Toda Bella', 'Chrome', '1.0'],
        keepAliveIntervalMs: 20000,
        syncFullHistory: false,
        markOnlineOnConnect: false,
      });
      sock = meuSock;
      meuSock.ev.on('creds.update', () => {
        if (sock === meuSock) saveCreds();
      });
      meuSock.ev.on('connection.update', async (u) => {
        if (sock !== meuSock) return; // ligação velha: ignora
        if (u.qr) {
          estado.status = 'aguardando-qr';
          try {
            estado.qrDataUrl =
              await require('qrcode').toDataURL(u.qr);
          } catch (e) {
            estado.qrDataUrl = null;
          }
        }
        if (u.connection === 'open') {
          estado.status = 'conectado';
          estado.qrDataUrl = null;
          estado.numero = meuSock.user && meuSock.user.id
            ? meuSock.user.id.split(':')[0].split('@')[0] : null;
          tentativas = 0;
          console.log('Toda Bella: WhatsApp conectado.');
          enviarAvisosPendentes().catch(() => {});
        }
        if (u.connection === 'close') {
          const codigo = u.lastDisconnect && u.lastDisconnect.error &&
            u.lastDisconnect.error.output &&
            u.lastDisconnect.error.output.statusCode;
          const saiu = codigo === 401 || codigo === 403;
          estado.status = 'desconectado';
          estado.qrDataUrl = null;
          estado.numero = null;
          sock = null;
          ligando = false;
          if (saiu) {
            // Desconexão definitiva: só conecta de novo com QR novo,
            // quando alguém autorizar pelo painel. A sessão
            // guardada fora é apagada para o QR novo nascer limpo.
            querLigado = false;
            if (banco) banco.limparAuth().catch(() => {});
            estado.erro = 'O WhatsApp desconectou este aparelho. ' +
              'Para voltar, conecte de novo pelo QR Code.';
            console.log('Toda Bella: WhatsApp desconectado (', codigo,
              '), aguardando novo QR.');
          } else if (querLigado) {
            tentativas += 1;
            const esperaMs = Math.min(60000, 2000 * 2 ** tentativas);
            console.log('Toda Bella: reconectando em',
              Math.round(esperaMs / 1000) + 's');
            setTimeout(() => { iniciar().catch(() => {}); }, esperaMs)
              .unref();
          }
        }
      });
      meuSock.ev.on('messages.upsert', ({ messages, type }) => {
        if (sock !== meuSock) return;
        // Registro de diagnóstico (sem conteúdo, sem número
        // inteiro): ajuda a ver onde uma mensagem para.
        for (const m of messages || []) {
          const j = (m.key && m.key.remoteJid) || '';
          console.log('Toda Bella: mensagem chegou (tipo', type,
            '| de mim:', !!(m.key && m.key.fromMe),
            '| conversa:', j.split('@')[1] || '?', ')');
        }
        if (type !== 'notify') return;
        for (const msg of messages || []) {
          const jid = msg.key && msg.key.remoteJid;
          if (!jid || ehGrupo(jid) || jid === 'status@broadcast') {
            continue; // grupo/status: nem entra na fila
          }
          if (msg.key && msg.key.fromMe) {
            // Pode ser a Eliene assumindo: trata na hora, sem fila.
            tratarMensagem(baileys, msg).catch(() => {});
            continue;
          }
          // Cada conversa na sua fila, sem uma cliente travar a
          // outra; o limite simultâneo segura o gargalo.
          fila.executar(jid,
            () => tratarMensagem(baileys, msg),
            { aoEsperar: async () => {
                if (sock === meuSock) {
                  await meuSock.sendMessage(jid, {
                    text: 'Um momentinho, por favor, já te atendo.',
                  }).catch(() => {});
                }
              } })
            .catch((e) => {
              console.error('Toda Bella: erro ao tratar mensagem -',
                e && e.message);
            });
        }
      });
    } catch (e) {
      estado.status = 'desconectado';
      estado.erro = 'Não consegui iniciar a conexão: ' + e.message;
      console.error('Toda Bella: iniciar WhatsApp falhou -', e.message);
    } finally {
      ligando = false;
    }
    return estado;
  }

  function estadoAtual() {
    return { ...estado };
  }

  return { iniciar, estadoAtual, enviarAviso, enviarAvisosPendentes };
}

module.exports = { criarWhatsApp };
