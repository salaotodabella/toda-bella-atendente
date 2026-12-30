'use strict';
// Sessão do WhatsApp guardada FORA (banco Supabase da Eliene),
// igual à guarda permanente do QR no Locutor IA: a hospedagem
// gratuita pode dormir/reiniciar e apagar o disco, mas as
// credenciais e chaves da conexão ficam no banco; ao acordar, a
// atendente restaura a sessão e volta conectada sozinha, sem
// escanear QR Code de novo.
//
// É o mesmo formato que o Baileys usa nos arquivos locais
// (useMultiFileAuthState), só que cada "arquivo" vira um
// pedacinho chave/valor no banco. Sem banco configurado, o
// whatsapp.js continua usando a pasta local de sempre.
//
// Se o banco falhar na hora de guardar, registramos no log e
// seguimos atendendo (a conexão viva não cai por isso); a
// próxima atualização tenta guardar de novo.

function serializar(valor, BufferJSON) {
  return JSON.parse(JSON.stringify(valor, BufferJSON.replacer));
}
function desserializar(valor, BufferJSON) {
  return JSON.parse(JSON.stringify(valor), BufferJSON.reviver);
}

async function criarAuthStateBanco(banco, baileys) {
  const BufferJSON = baileys.BufferJSON;
  const initAuthCreds = baileys.initAuthCreds;
  const proto = baileys.proto;

  let creds = null;
  // Tenta algumas vezes: banco lento na subida não pode custar
  // um QR novo para a Eliene.
  for (let tentativa = 1; tentativa <= 3 && !creds; tentativa += 1) {
    try {
      const guardado = await banco.lerAuth('creds');
      if (guardado) creds = desserializar(guardado, BufferJSON);
      else break; // sem sessão guardada: QR novo mesmo
    } catch (e) {
      console.error('Toda Bella: restaurar sessão do banco, ' +
        'tentativa ' + tentativa + ' falhou -', e && e.message);
      if (tentativa < 3) {
        await new Promise((r) => setTimeout(r, 2000 * tentativa));
      }
    }
  }
  if (!creds) creds = initAuthCreds();

  const nomeChave = (tipo, id) => tipo + '-' + id;

  async function guardar(chave, valor) {
    try {
      await banco.guardarAuth(chave,
        valor == null ? null : serializar(valor, BufferJSON));
    } catch (e) {
      console.error('Toda Bella: guardar sessão do WhatsApp no ' +
        'banco falhou (segue atendendo, tenta de novo depois) -',
        e && e.message);
    }
  }

  const state = {
    creds,
    keys: {
      async get(tipo, ids) {
        const resultado = {};
        let mapa = {};
        try {
          mapa = await banco.lerAuthVarias(
            ids.map((id) => nomeChave(tipo, id)));
        } catch (e) {
          console.error('Toda Bella: ler chaves da sessão no ' +
            'banco falhou -', e && e.message);
        }
        for (const id of ids) {
          let valor = mapa[nomeChave(tipo, id)];
          if (valor != null) {
            valor = desserializar(valor, BufferJSON);
            if (tipo === 'app-state-sync-key' && proto &&
                proto.Message && proto.Message.AppStateSyncKeyData) {
              valor = proto.Message.AppStateSyncKeyData.fromObject(valor);
            }
            resultado[id] = valor;
          }
        }
        return resultado;
      },
      async set(dados) {
        const tarefas = [];
        for (const tipo of Object.keys(dados || {})) {
          for (const id of Object.keys(dados[tipo] || {})) {
            tarefas.push(guardar(nomeChave(tipo, id), dados[tipo][id]));
          }
        }
        // Em lotes: centenas de gravações simultâneas no banco
        // travam a conexão bem na hora de parear o QR.
        for (let i = 0; i < tarefas.length; i += 10) {
          await Promise.all(tarefas.slice(i, i + 10));
        }
      },
    },
  };

  async function saveCreds() {
    await guardar('creds', state.creds);
  }

  return { state, saveCreds };
}

module.exports = { criarAuthStateBanco, serializar, desserializar };
