'use strict';
// Cérebro IA do Salão Toda Bella (pedido de João, 30/12/2026:
// "atendimento inteligente e dinâmico, pensante e humanizado").
//
// A atendente não é robô de menu lendo frase decorada: com a chave
// Gemini PRÓPRIA do salão (SALAO_GEMINI_API_KEY, só por ambiente —
// nunca a chave da rádio/Locutor, para a cota de um não travar o
// outro), ela entende a intenção livre da cliente, lembra da
// conversa e responde como gente, com carinho.
//
// O cérebro só PENSA e sugere: quem manda no fluxo é o sistema
// (src/atendente.js), que valida cada campo e cada resposta antes
// de enviar/registrar. As travas (procedimentos da lista, sem
// notinha, horários variam, nunca prometer horário/preço, Eliene
// confirma no "Marcado"...) valem mesmo se o cérebro tentar
// quebrá-las. Sem chave, sem cota ou com erro, devolve null e o
// atendimento cai para o modo direto já testado, sem travar.
const regras = require('./regras');

const MODELO = () =>
  process.env.SALAO_GEMINI_MODEL ||
  process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
// Tempo-limite anti-gargalo: passou do prazo, cai para o modo
// direto em vez de deixar a cliente no vácuo.
const TIMEOUT_MS = () => Number(process.env.CEREBRO_TIMEOUT_MS || 12000);

const INTENCOES = ['agendamento', 'pessoal', 'dica', 'duvida',
  'conversa', 'agradecimento', 'cancelar', 'menu'];

function instrucoes(contexto) {
  const procedimentos = regras.PROCEDIMENTOS.map((p) => p.nome).join(', ');
  const pagamentos = regras.PAGAMENTOS.join(', ');
  const historico = (contexto.historico || [])
    .map((h) => (h.de === 'cliente' ? 'Cliente: ' : 'Você: ') + h.texto)
    .join('\n');
  const dados = contexto.dados && Object.keys(contexto.dados).length
    ? JSON.stringify(contexto.dados) : '(nada coletado ainda)';
  return [
    'Você é a atendente do Salão Toda Bella, no WhatsApp. Você é',
    'mulher, brasileira, carinhosa e atenciosa. Você conversa como',
    'gente de verdade: entende o que a cliente quis dizer, lembra',
    'do que já foi falado e responde com frases naturais e',
    'variadas — nunca frase decorada, nunca formalidade seca,',
    'nunca risada escrita (nada de kkkk, haha, rsrs). Use o nome da',
    'cliente quando souber. Uma pergunta de cada vez.',
    '',
    'Hoje é ' + contexto.hojeRotulo + ' (' + contexto.hojeIso + ').',
    'Etapa atual da conversa: ' + contexto.etapa +
      (contexto.campoAtual
        ? ' (aguardando: ' + contexto.campoAtual + ')' : '') + '.',
    'Dados já coletados do agendamento: ' + dados,
    '',
    'Conversa até aqui:',
    historico || '(primeira mensagem)',
    '',
    'A cliente acabou de mandar' +
      (contexto.veioAudio ? ' (por áudio, já transcrito)' : '') + ':',
    '"' + contexto.mensagem + '"',
    '',
    'TRAVAS QUE VOCÊ NUNCA QUEBRA, mesmo que a cliente peça:',
    '- Procedimentos do salão, só estes: ' + procedimentos + '.',
    '  Se pedirem outro serviço, diga com carinho que vai',
    '  confirmar com a Eliene e registre como dúvida.',
    '- Pagamento só: ' + pagamentos + '. A partir de 01/01/2027 o',
    '  salão não trabalha com notinhas: se pedirem notinha/fiado,',
    '  recuse com carinho citando essa regra e ofereça as formas',
    '  aceitas.',
    '- Os horários do salão VARIAM (a Eliene concilia 3 trabalhos):',
    '  nunca invente horário de funcionamento nem diga que está',
    '  aberto/fechado em tal dia ou hora.',
    '- Nunca invente preço, endereço, promoção ou disponibilidade.',
    '  Se não souber, diga com carinho que vai confirmar com a',
    '  Eliene/equipe e registre a dúvida.',
    '- Nunca prometa horário garantido, confirmado ou marcado:',
    '  quem confirma é a Eliene, depois de conferir a',
    '  disponibilidade. Você só anota o pedido.',
    '- Assunto pessoal é guardado para a Eliene responder',
    '  pessoalmente: acolha, não se meta e não interrogue.',
    '- Direcionamento da primeira mensagem (igual ao Locutor):',
    '  cliente que já manda logo a mensagem marcando, um assunto',
    '  pessoal ou uma dica é reconhecida e direcionada na hora,',
    '  sem exigir cumprimento nem apertar 1/2/3. Agenda vai para',
    '  agenda, pessoal para pessoal, dica para dicas. Só',
    '  cumprimento puro ("oi", "bom dia") recebe a saudação com',
    '  o menu. Mensagem misturada (agenda + dica, pessoal +',
    '  agenda): trate a principal e informe a outra em',
    '  "intencaoSecundaria" com o trecho dela em',
    '  "conteudoSecundario", para registrar no lugar certo sem',
    '  perder nada. Se ficar realmente ambíguo, pergunte com',
    '  carinho de um jeito natural, sem jogar o menu inteiro.',
    '- Se a cliente só agradecer, agradeça de volta com carinho,',
    '  sem mostrar o menu de novo.',
    '- Campo já informado nunca é perguntado de novo: pergunte só',
    '  o que falta. Se ela mudar de ideia (outra data, outro',
    '  procedimento), aceite a mudança com naturalidade.',
    '',
    'Responda SOMENTE com um objeto JSON, sem texto fora dele:',
    '{',
    '  "intencao": uma de ' + INTENCOES.join(' | ') + ',',
    '  "campos": { // só o que a cliente disse NESTA mensagem ou',
    '              // corrigiu agora; omita o resto',
    '    "nome": "...", "procedimento": "nome exato da lista",',
    '    "data": "como ela falou: amanhã, sábado, 05/01...",',
    '    "hora": "como ela falou: 14h, 2 da tarde...",',
    '    "pagamento": "nome exato da lista de pagamentos"',
    '  },',
    '  "conteudo": "se a intenção é pessoal/dica e a mensagem já',
    '               traz o conteúdo, o trecho dela; senão null",',
    '  "intencaoSecundaria": "outra intenção na mesma mensagem',
    '               (agendamento|pessoal|dica) ou null",',
    '  "conteudoSecundario": "o trecho da intenção secundária,',
    '               ou null",',
    '  "duvida": "a dúvida para a Eliene ver no painel, ou null",',
    '  "resposta": "sua resposta para a cliente, natural e',
    '               carinhosa, uma pergunta de cada vez"',
    '}',
  ].join('\n');
}

function criarCerebro(opcoes) {
  const opts = opcoes || {};
  const chave = opts.chave != null
    ? opts.chave : (process.env.SALAO_GEMINI_API_KEY || '');
  const modelo = opts.modelo || MODELO();
  const timeoutMs = opts.timeoutMs || TIMEOUT_MS();
  const fetchImpl = opts.fetchImpl || fetch;

  function disponivel() {
    return !!chave;
  }

  // Devolve o pensamento já lido do JSON, ou null para cair no
  // modo direto (sem chave/cota, erro, demora ou resposta torta).
  async function pensar(contexto) {
    if (!chave) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(
        'https://generativelanguage.googleapis.com/v1beta/models/' +
          modelo + ':generateContent',
        {
          method: 'POST',
          signal: ctrl.signal,
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': chave,
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: instrucoes(contexto) }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.7,
            },
          }),
        });
      if (!res.ok) {
        console.error('Toda Bella: cérebro Gemini falhou', res.status);
        return null;
      }
      const dados = await res.json();
      const partes = dados.candidates && dados.candidates[0] &&
        dados.candidates[0].content && dados.candidates[0].content.parts;
      const texto = partes &&
        partes.map((p) => p.text || '').join('').trim();
      if (!texto) return null;
      const limpo = texto.replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '');
      const pensamento = JSON.parse(limpo);
      if (!pensamento || typeof pensamento !== 'object') return null;
      if (!INTENCOES.includes(pensamento.intencao)) return null;
      if (typeof pensamento.resposta !== 'string' ||
          !pensamento.resposta.trim()) return null;
      pensamento.campos = (pensamento.campos &&
        typeof pensamento.campos === 'object') ? pensamento.campos : {};
      pensamento.duvida = typeof pensamento.duvida === 'string' &&
        pensamento.duvida.trim() ? pensamento.duvida.trim() : null;
      pensamento.conteudo = typeof pensamento.conteudo === 'string' &&
        pensamento.conteudo.trim()
        ? pensamento.conteudo.trim().slice(0, 1000) : null;
      pensamento.intencaoSecundaria =
        ['agendamento', 'pessoal', 'dica']
          .includes(pensamento.intencaoSecundaria)
          ? pensamento.intencaoSecundaria : null;
      pensamento.conteudoSecundario =
        typeof pensamento.conteudoSecundario === 'string' &&
        pensamento.conteudoSecundario.trim()
          ? pensamento.conteudoSecundario.trim().slice(0, 1000) : null;
      pensamento.resposta = pensamento.resposta.trim().slice(0, 1200);
      return pensamento;
    } catch (e) {
      console.error('Toda Bella: erro no cérebro Gemini -',
        e && e.message);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return { disponivel, pensar, instrucoes };
}

module.exports = { criarCerebro, INTENCOES };
