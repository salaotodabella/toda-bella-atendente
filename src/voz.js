'use strict';
// Voz e ouvido do atendente do Salão Toda Bella.
// - Ouvir: transcrição do áudio da cliente via Gemini, com a chave
//   PRÓPRIA do salão (SALAO_GEMINI_API_KEY, só por variável de
//   ambiente — nunca a chave da rádio/Locutor, para a cota de um
//   não travar o outro). Sem chave, devolve null e
//   quem chama pede com carinho para a cliente escrever.
// - Falar: atendente mulher, voz feminina brasileira, sem sotaque
//   — Gemini TTS (GEMINI_TTS_VOICE, padrão Aoede). Nunca voz
//   masculina nem reserva robotizada: se a voz boa falhar,
//   devolve null e a resposta cai para texto com carinho.
//   Nenhuma chave fica no código.

const MODELO_TEXTO = () => process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const MODELO_TTS = () =>
  process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts';
const VOZ_GEMINI = () => process.env.GEMINI_TTS_VOICE || 'Aoede';
// Tempos-limite (anti-gargalo): passou do prazo, cai para texto
// com carinho em vez de travar a conversa e as outras clientes.
const TIMEOUT_TRANSCRICAO_MS = () =>
  Number(process.env.TRANSCRICAO_TIMEOUT_MS || 20000);
const TIMEOUT_VOZ_MS = () => Number(process.env.VOZ_TIMEOUT_MS || 25000);

const MESES_FALADOS = ['janeiro', 'fevereiro', 'março', 'abril',
  'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro',
  'novembro', 'dezembro'];

// Texto pronto para ser falado: sem emoji/símbolo, data e hora por
// extenso, opções numeradas lidas como "Opção 1: ...".
function textoFaladoLimpo(texto) {
  let t = String(texto || '');
  t = t.replace(/(\d{2})\/(\d{2})\/(\d{4})/g, (m, d, mes, ano) =>
    Number(d) + ' de ' + MESES_FALADOS[Number(mes) - 1] + ' de ' + ano);
  t = t.replace(/\b(\d{1,2}):(\d{2})\b/g, (m, h, min) =>
    Number(h) + (min === '00' ? ' horas' : ' e ' + Number(min)));
  t = t.replace(/^\s*(\d{1,2})\s*-\s*/gm, 'Opção $1: ');
  t = t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}️]/gu, '');
  t = t.replace(/[*_#`>]/g, '');
  return t.replace(/\s+/g, ' ').trim();
}

async function transcreverAudio(buffer, mimetype) {
  const chave = process.env.SALAO_GEMINI_API_KEY;
  if (!chave || !buffer || buffer.length < 100) return null;
  let tipo = String(mimetype || 'audio/ogg').split(';')[0].trim().toLowerCase();
  if (!/^audio\/(ogg|mp3|mpeg|wav|aac|flac|aiff|m4a|mp4)$/.test(tipo)) {
    tipo = 'audio/ogg';
  }
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_TRANSCRICAO_MS());
      const res = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/' +
          MODELO_TEXTO() + ':generateContent',
        {
          method: 'POST',
          signal: ctrl.signal,
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': chave,
          },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: 'Transcreva este áudio em português, só o ' +
                        'texto falado, sem comentários.' },
                { inline_data: {
                    mime_type: tipo,
                    data: buffer.toString('base64'),
                } },
              ],
            }],
          }),
        }).finally(() => clearTimeout(timer));
      if (!res.ok) {
        console.error('Toda Bella: transcrição Gemini falhou', res.status);
        if ((res.status === 429 || res.status >= 500) && tentativa === 1) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        return null;
      }
      const dados = await res.json();
      const partes = dados.candidates && dados.candidates[0] &&
        dados.candidates[0].content &&
        dados.candidates[0].content.parts;
      const texto = partes && partes.map((p) => p.text || '').join('').trim();
      if (texto) return texto;
      return null;
    } catch (e) {
      console.error('Toda Bella: erro na transcrição -', e && e.message);
      // Estourou o tempo-limite: não insiste, cai para pedir texto.
      if (e && e.name === 'AbortError') return null;
      if (tentativa === 1) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      return null;
    }
  }
  return null;
}

async function amostrasParaOggOpus(amostras, sampleRate) {
  const opus = (await import('@audio/encode-opus')).default;
  const enc = await opus({
    sampleRate: sampleRate || 24000, channels: 1,
    bitrate: 32, application: 'voip',
  });
  try {
    return Buffer.concat([
      Buffer.from(enc.encode([amostras])),
      Buffer.from(enc.flush()),
    ]);
  } finally {
    if (enc.free) enc.free();
  }
}

function promptTtsGemini(texto) {
  return 'Synthesize speech in Brazilian Portuguese for the ' +
    'performance defined below. The profile, scene and director ' +
    'notes are direction only: do NOT speak them. Speak ONLY the ' +
    'lines under #### TRANSCRIPT, exactly as written.\n\n' +
    '# AUDIO PROFILE: Atendente de salão de beleza\n' +
    'A warm, friendly female Brazilian salon attendant speaking ' +
    'with affection and care, like a real person.\n\n' +
    '## SCENE: WhatsApp do Salão Toda Bella\n' +
    'Answering a client with care, attention and kindness.\n\n' +
    "### DIRECTOR'S NOTES\n" +
    'Style: warm, affectionate, natural, never formal.\n' +
    'Accent: Brazilian Portuguese, no foreign accent.\n' +
    'Pacing: natural and unhurried, clear pauses at punctuation.\n\n' +
    '#### TRANSCRIPT\n' + textoFaladoLimpo(texto);
}

async function gerarAudioGemini(texto) {
  const chave = process.env.SALAO_GEMINI_API_KEY;
  if (!chave) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_VOZ_MS());
  try {
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' +
        MODELO_TTS() + ':generateContent',
      {
        method: 'POST',
        signal: ctrl.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': chave,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptTtsGemini(texto) }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: VOZ_GEMINI() },
              },
            },
          },
        }),
      });
    if (!res.ok) {
      console.error('Toda Bella: TTS Gemini falhou', res.status,
        (await res.text()).slice(0, 200));
      return null;
    }
    const dados = await res.json();
    const partes = dados.candidates && dados.candidates[0] &&
      dados.candidates[0].content && dados.candidates[0].content.parts;
    const audio = partes && partes.find((p) => p.inlineData && p.inlineData.data);
    if (!audio) return null;
    const pcm = Buffer.from(audio.inlineData.data, 'base64');
    if (pcm.length < 1000) return null;
    const amostras = new Float32Array(Math.floor(pcm.length / 2));
    for (let i = 0; i < amostras.length; i++) {
      amostras[i] = pcm.readInt16LE(i * 2) / 32768;
    }
    const buffer = await amostrasParaOggOpus(amostras, 24000);
    return {
      buffer, mimetype: 'audio/ogg; codecs=opus', ptt: true,
      segundos: Math.max(1, Math.round(amostras.length / 24000)),
    };
  } catch (e) {
    console.error('Toda Bella: erro no TTS Gemini -', e && e.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Só a voz boa (feminina brasileira, sem sotaque — decisão de
// João em 30/12/2026): nada de voz masculina nem de reserva
// robotizada. Se a voz boa falhar ou não houver chave, devolve
// null e a resposta sai em texto, com carinho.
async function gerarAudio(texto) {
  return gerarAudioGemini(texto);
}

module.exports = {
  transcreverAudio, gerarAudio, textoFaladoLimpo, promptTtsGemini,
};
