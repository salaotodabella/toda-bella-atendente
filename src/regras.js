'use strict';
// Regras e leitura das mensagens do Salão Toda Bella.
// Projeto novo e separado: nada aqui vem da rádio/Locutor IA,
// só o padrão de atendimento (menu 1/2/3, texto↔texto, áudio↔áudio).

const MENU = [
  'Salão Toda Bella agradece o seu contato!',
  '',
  'Como podemos ajudar?',
  '',
  '1 - Agendar Horário',
  '2 - Assunto Pessoal',
  '3 - Dicas e Sugestões',
  '',
  '*Informações Importantes:*',
  'A partir do dia 01/01/2027 não trabalharemos com notinhas, somente com pagamento em dinheiro, Pix, cartão de crédito e débito.',
  '',
  'Agradecemos sua mensagem, não estamos disponíveis no momento, mas entraremos em contato assim que possível.',
].join('\n');

const MENU_CURTO = [
  'Como podemos ajudar?',
  '',
  '1 - Agendar Horário',
  '2 - Assunto Pessoal',
  '3 - Dicas e Sugestões',
].join('\n');

const PROCEDIMENTOS = [
  { nome: 'Selagem', apelidos: ['selagem'] },
  { nome: 'Progressiva Simples', apelidos: ['progressiva simples'] },
  { nome: 'Progressiva com Protocolo', apelidos: [
    'progressiva com protocolo', 'protocolo premium',
    'liso com protocolo', 'progressiva protocolo', 'com protocolo'] },
  { nome: 'Hidratação', apelidos: ['hidratacao', 'hidratar'] },
  { nome: 'Corte', apelidos: ['corte', 'cortar o cabelo', 'cortar'] },
  { nome: 'Cronograma Capilar', apelidos: [
    'cronograma capilar', 'cronograma'] },
  { nome: 'Luzes', apelidos: ['luzes'] },
  { nome: 'Tintura', apelidos: [
    'tintura', 'coloracao', 'pintar o cabelo', 'tingir'] },
  { nome: 'Escovas', apelidos: ['escovas', 'escova'] },
  { nome: 'Sobrancelhas', apelidos: [
    'sobrancelhas', 'sobrancelha', 'sombrancelhas', 'sombrancelha'] },
  { nome: 'Botox', apelidos: ['botox'] },
];

const PAGAMENTOS = ['Dinheiro', 'Pix', 'Cartão de Crédito', 'Cartão de Débito'];

function normalizar(texto) {
  return String(texto || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

function listaProcedimentos() {
  return PROCEDIMENTOS.map((p, i) => (i + 1) + ' - ' + p.nome).join('\n');
}

function listaPagamentos() {
  return PAGAMENTOS.map((p, i) => (i + 1) + ' - ' + p).join('\n');
}

// Aceita número (só quando a pergunta atual é o procedimento) ou
// nome escrito/falado, com ou sem acento. "Progressiva" sozinha é
// ambígua: pergunta se é a simples ou a com protocolo.
function extrairProcedimento(texto, opcoes) {
  const t = normalizar(texto);
  if (opcoes && opcoes.aceitarNumero && /^\d{1,2}$/.test(t)) {
    const n = Number(t);
    if (n >= 1 && n <= PROCEDIMENTOS.length) {
      return { procedimento: PROCEDIMENTOS[n - 1].nome };
    }
    return { erro: 'numero' };
  }
  // Apelidos mais longos primeiro (protocolo antes de simples).
  const pares = [];
  for (const p of PROCEDIMENTOS) {
    for (const a of p.apelidos) pares.push([a, p.nome]);
  }
  pares.sort((a, b) => b[0].length - a[0].length);
  for (const [apelido, nome] of pares) {
    if (new RegExp('(^|[^a-z])' + apelido + '([^a-z]|$)').test(t)) {
      return { procedimento: nome };
    }
  }
  if (/(^|[^a-z])progressiva([^a-z]|$)/.test(t)) {
    return { ambiguo: 'progressiva' };
  }
  return null;
}

const DIAS_SEMANA = ['domingo', 'segunda-feira', 'terça-feira',
  'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio',
  'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro',
  'dezembro'];

function soData(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function rotuloData(d) {
  const p2 = (n) => String(n).padStart(2, '0');
  return DIAS_SEMANA[d.getDay()] + ', ' + p2(d.getDate()) + '/' +
    p2(d.getMonth() + 1) + '/' + d.getFullYear();
}
function isoData(d) {
  const p2 = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
}
function montarData(ano, mes, dia) {
  const d = new Date(ano, mes - 1, dia);
  if (d.getFullYear() !== ano || d.getMonth() !== mes - 1 ||
      d.getDate() !== dia) return null; // ex.: 31/02 não existe
  return d;
}

// Aceita: hoje, amanhã, depois de amanhã, dia da semana (sábado),
// dd/mm, dd/mm/aaaa, "dia 5", "5 de janeiro". Data que já passou
// (com ano dito, ou "ontem") é recusada com carinho por quem chama.
function extrairData(texto, agora, opcoes) {
  const t = normalizar(texto);
  const hoje = soData(agora || new Date());
  const resultado = (d) => ({ data: isoData(d), rotulo: rotuloData(d) });

  if (/(^|[^a-z])ontem([^a-z]|$)/.test(t)) return { erro: 'passada' };
  if (/depois de amanha/.test(t)) {
    const d = new Date(hoje); d.setDate(d.getDate() + 2);
    return resultado(d);
  }
  if (/(^|[^a-z])amanha([^a-z]|$)/.test(t)) {
    const d = new Date(hoje); d.setDate(d.getDate() + 1);
    return resultado(d);
  }
  if (/(^|[^a-z])hoje([^a-z]|$)/.test(t)) return resultado(hoje);

  let m = t.match(/\b(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?\b/);
  if (m) {
    const dia = Number(m[1]); const mes = Number(m[2]);
    if (m[3]) {
      let ano = Number(m[3]);
      if (ano < 100) ano += 2000;
      const d = montarData(ano, mes, dia);
      if (!d) return { erro: 'invalida' };
      if (d < hoje) return { erro: 'passada' };
      return resultado(d);
    }
    let d = montarData(hoje.getFullYear(), mes, dia);
    if (!d) return { erro: 'invalida' };
    if (d < hoje) d = montarData(hoje.getFullYear() + 1, mes, dia);
    return resultado(d); // o resumo mostra o ano para conferir
  }

  m = t.match(/\b(\d{1,2})\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/);
  if (m) {
    const mes = MESES.map(normalizar).indexOf(m[2]) + 1;
    let d = montarData(hoje.getFullYear(), mes, Number(m[1]));
    if (!d) return { erro: 'invalida' };
    if (d < hoje) d = montarData(hoje.getFullYear() + 1, mes, Number(m[1]));
    return resultado(d);
  }

  const nomesDia = ['domingo', 'segunda', 'terca', 'quarta',
    'quinta', 'sexta', 'sabado'];
  // Dia da semana que aparece primeiro na frase (numa mensagem
  // misturada, "sábado... sugestão: abrir domingo" é sábado).
  let melhorDia = null;
  for (let i = 0; i < nomesDia.length; i++) {
    const mDia = t.match(
      new RegExp('(^|[^a-z])' + nomesDia[i] + '([^a-z]|$)'));
    if (mDia && (!melhorDia || mDia.index < melhorDia.posicao)) {
      melhorDia = { dia: i, posicao: mDia.index };
    }
  }
  if (melhorDia) {
    let faltam = (melhorDia.dia - hoje.getDay() + 7) % 7;
    if (faltam === 0 && /(proxim[oa]|semana que vem)/.test(t)) faltam = 7;
    const d = new Date(hoje); d.setDate(d.getDate() + faltam);
    return resultado(d);
  }

  m = t.match(/\bdia\s+(\d{1,2})\b/) ||
    (opcoes && opcoes.aceitarDiaSolto ? t.match(/^(\d{1,2})$/) : null);
  if (m) {
    const dia = Number(m[1]);
    let d = montarData(hoje.getFullYear(), hoje.getMonth() + 1, dia);
    if (!d || d < hoje) {
      const prox = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 1);
      d = montarData(prox.getFullYear(), prox.getMonth() + 1, dia);
    }
    if (!d) return { erro: 'invalida' };
    return resultado(d);
  }
  return null;
}

// Aceita: 14h, 14h30, 14:30, às 9, 9 da manhã, 2 da tarde,
// 7 da noite, meio-dia. Número solto só quando a pergunta é o horário.
function extrairHora(texto, opcoes) {
  const t = normalizar(texto);
  if (/meio[-\s]?dia/.test(t)) return { hora: '12:00' };
  let m = t.match(/\b(\d{1,2})(?:[:h](\d{2})?|h)\b/);
  if (!m) m = t.match(/\bas\s+(\d{1,2})(?:[:h](\d{2}))?\b/);
  if (!m && opcoes && opcoes.aceitarNumeroSolto) {
    m = t.match(/^(\d{1,2})(?:[:.](\d{2}))?$/);
  }
  if (!m) {
    const periodo = t.match(/\b(\d{1,2})\s+da\s+(manha|tarde|noite)\b/);
    if (periodo) m = periodo;
  }
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] && /^\d{2}$/.test(m[2]) ? Number(m[2]) : 0;
  const periodo = (t.match(/\bda\s+(manha|tarde|noite)\b/) || [])[1];
  if ((periodo === 'tarde' || periodo === 'noite') && h < 12) h += 12;
  if (h > 23 || min > 59) return { erro: 'invalida' };
  const p2 = (n) => String(n).padStart(2, '0');
  return { hora: p2(h) + ':' + p2(min) };
}

function extrairPagamento(texto, opcoes) {
  const t = normalizar(texto);
  if (/(notinha|fiado|fiada|depois eu pago|pago depois|anota ai|anotar)/.test(t)) {
    return { notinha: true };
  }
  if (opcoes && opcoes.aceitarNumero && /^[1-4]$/.test(t)) {
    return { pagamento: PAGAMENTOS[Number(t) - 1] };
  }
  if (/(cartao de credito|no credito|credito)/.test(t)) {
    return { pagamento: 'Cartão de Crédito' };
  }
  if (/(cartao de debito|no debito|debito)/.test(t)) {
    return { pagamento: 'Cartão de Débito' };
  }
  if (/(^|[^a-z])pix([^a-z]|$)/.test(t)) return { pagamento: 'Pix' };
  if (/dinheiro|em especie/.test(t)) return { pagamento: 'Dinheiro' };
  if (/cartao/.test(t)) return { ambiguoCartao: true };
  return null;
}

// Nome dito na frase: "meu nome é Maria Silva", "sou a Maria",
// "me chamo Maria". Corta antes de "quero/para/vou..." etc.
function extrairNome(texto) {
  const m = String(texto || '').match(
    /(?:meu nome (?:é|eh|e)|me chamo|sou a|sou o|sou|nome\s*:)\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' ]{1,40})/i);
  if (!m) return null;
  let nome = m[1].split(/\b(?:quero|queria|para|pra|vou|gostaria|preciso|e quero)\b/i)[0];
  nome = nome.replace(/[.,!?;]+$/g, '').trim();
  const palavras = nome.split(/\s+/).slice(0, 4);
  if (/^(cliente|nova|novo|de|do|da|muito|bem)$/i.test(palavras[0])) {
    return null; // "sou cliente", "sou nova aqui": não é nome
  }
  nome = palavras.join(' ');
  if (nome.length < 2) return null;
  return nome.replace(/\b\w/g, (c) => c.toUpperCase());
}

// Resposta curta só com o nome (quando a pergunta atual é o nome).
function pareceNome(texto) {
  const limpo = String(texto || '').trim().replace(/[.!]+$/g, '');
  if (!/^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' ]{1,40}$/.test(limpo)) return null;
  const palavras = limpo.split(/\s+/);
  if (palavras.length > 4) return null;
  const t = normalizar(limpo);
  if (/^(oi|ola|bom dia|boa tarde|boa noite|sim|nao|obrigada|obrigado)$/.test(t)) {
    return null;
  }
  return limpo.replace(/\b\w/g, (c) => c.toUpperCase());
}

// Direcionamento da PRIMEIRA mensagem (regra de João, 30/12/2026,
// igual ao Locutor): cliente que já manda logo a mensagem marcando
// ou em áudio é reconhecida e direcionada sem apertar 1/2/3 —
// agenda vai para agenda, assunto pessoal para pessoal, dica para
// dicas. Só cumprimento puro recebe a saudação com o menu.
// Funciona no modo direto (palavras/estrutura) e serve de trava/
// reforço para o cérebro IA. Mensagem misturada traz mais de uma
// intenção: a principal comanda a resposta e a outra é registrada
// no lugar certo, sem perder nada.
const SINAIS = {
  agendamento: [
    [/\b(agendar|agenda|marcar|remarcar|reservar|encaixe)\b/, 3],
    [/\b(tem|teria|consegue|da pra|dá pra)\b[^.?!]{0,30}\b(horario|vaga)\b/, 3],
    [/\b(quero|queria|preciso|gostaria de|vou)\b[^.?!]{0,40}\b(fazer|arrumar|cuidar)\b[^.?!]{0,20}\b(cabelo|unha|sobrancelha)/, 3],
    [/\b(quero|queria|preciso|gostaria)\b/, 1],
  ],
  pessoal: [
    [/\bassunto (pessoal|particular|privado)\b/, 4],
    [/\b(falar|conversar|conversa)\b[^.?!]{0,30}\b(com a eliene|com eliene|com voce|particular|pessoal)\b/, 4],
    [/\b(recado|mensagem|assunto)\b[^.?!]{0,25}\b(pessoal|particular|para a eliene|pra eliene|para eliene)\b/, 4],
    [/\b(desabafo|desabafar|confidencial|segredo|particular)\b/, 3],
    [/\b(momento dificil|passando por|precisando conversar|quero conversar|pedir oracao|orar por mim)\b/, 3],
    [/^eliene\b[^.?!]{0,60}\b(doente|triste|dificil|problema|ajuda|conversar)\b/, 3],
  ],
  dica: [
    [/\b(dica|dicas|sugestao|sugestoes|sugiro|feedback)\b/, 4],
    [/\b(voces|vc|o salao)\b[^.?!]{0,25}\b(podiam|poderiam|deveriam|precisam|podia)\b/, 4],
    [/\b(seria|ia ser|ficaria)\b[^.?!]{0,25}\b(bom|otimo|legal|maravilhoso|perfeito)\b[^.?!]{0,20}\bse\b/, 3],
    [/\b(que tal|uma ideia|ideia)\b[^.?!]{0,40}\b(abrir|colocar|ter|fazer|oferecer)\b/, 3],
    [/\b(adorei|amei|gostei muito|parabens|nao gostei|reclamacao|melhorar|melhoria)\b/, 2],
  ],
};

function trechoDe(texto, t, posicao) {
  // Do sinal até o fim da frase/trecho, para guardar o conteúdo
  // da intenção secundária sem misturar com o resto da mensagem.
  let fim = texto.length;
  const resto = t.slice(posicao);
  const corte = resto.search(/[.;!?\n]|\b(e tambem|ah,? e|e uma (dica|sugestao)|e um recado)\b/);
  if (corte > 0) fim = posicao + corte;
  return texto.slice(posicao, fim).trim().replace(/[, ]+$/, '');
}

function detectarDirecionamento(texto, agora) {
  const original = String(texto || '').trim();
  const t = normalizar(original);
  const achados = {};
  const marcar = (tipo, peso, posicao) => {
    const atual = achados[tipo];
    if (!atual || peso > atual.peso ||
        (peso === atual.peso && posicao < atual.posicao)) {
      achados[tipo] = { peso, posicao };
    } else if (posicao < atual.posicao) {
      atual.posicao = posicao;
    }
  };
  for (const [tipo, sinais] of Object.entries(SINAIS)) {
    for (const [re, peso] of sinais) {
      const m = t.match(re);
      if (m) marcar(tipo, peso, m.index || 0);
    }
  }
  const proc = extrairProcedimento(original, {});
  const data = extrairData(original, agora || new Date());
  const hora = extrairHora(original, {});
  const posProc = proc ? Math.max(0, t.search(
    /selagem|progressiva|hidratacao|corte|cronograma|luzes|tintura|escova|sobrancelha|sombrancelha|botox/)) : 0;
  if (proc && (proc.procedimento || proc.ambiguo)) {
    // Procedimento dito já direciona para agenda; junto de desejo,
    // data ou hora, é marcação certa. Pergunta seca ("vocês fazem
    // luzes?") é dúvida, tratada por quem chama.
    const perguntaSeca = /^(oi[,. ]*)?(voces|vc)?\s*(fazem|faz|tem)\b/.test(t) &&
      !data && !hora && !/\b(quero|queria|marcar|agendar|horario|vaga)\b/.test(t);
    marcar('agendamento', perguntaSeca ? 1 : 3, posProc);
  }
  if (data && data.data && hora && hora.hora) {
    marcar('agendamento', 3, Math.min(
      t.search(/\b(hoje|amanha|sabado|domingo|segunda|terca|quarta|quinta|sexta|\d{1,2}\/\d{1,2})\b/) >>> 0,
      t.length));
  }
  // Elogio sozinho não rouba a cena de uma marcação clara.
  if (achados.dica && achados.dica.peso === 2 &&
      achados.agendamento && achados.agendamento.peso >= 3) {
    achados.dica.peso = 2; // continua secundária, registrada
  }

  // Pergunta de preço/aceitação não é marcação, mesmo citando um
  // procedimento: é dúvida para a Eliene confirmar, sem inventar.
  if (achados.agendamento &&
      /\b(quanto|preco|valor|custa|aceita|aceitam)\b/.test(t) &&
      !/\b(marcar|agendar|horario|vaga)\b/.test(t) && !data && !hora) {
    delete achados.agendamento;
  }
  const intencoes = Object.entries(achados)
    .filter(([, a]) => a.peso >= 2)
    .sort((a, b) => b[1].peso - a[1].peso || a[1].posicao - b[1].posicao)
    .map(([tipo]) => tipo);
  // Principal: a intenção forte que veio primeiro na mensagem;
  // agenda completa (peso 3+) só perde para pessoal explícito
  // que veio antes dela — e mesmo assim as duas são tratadas.
  let principal = null;
  if (intencoes.length) {
    principal = intencoes.slice().sort((a, b) =>
      achados[a].posicao - achados[b].posicao ||
      achados[b].peso - achados[a].peso)[0];
    if (achados.agendamento && achados.agendamento.peso >= 3 &&
        principal === 'dica') {
      principal = 'agendamento'; // elogio/dica não trava a marcação
    }
  }

  const conteudos = {};
  for (const tipo of ['pessoal', 'dica']) {
    if (!achados[tipo]) continue;
    const trecho = trechoDe(original, t, achados[tipo].posicao);
    conteudos[tipo] = conteudoReal(trecho, tipo, original);
  }

  const saudacaoPura = !t.replace(
    /\b(oi|ola|opa|ei|bom dia|boa tarde|boa noite|tudo bem|como vai|gente|pessoal)\b/g,
    '').replace(/[!.?, ]/g, '');
  const agradecimento =
    /^(muito )?(obrigada|obrigado|agradeco|valeu|brigada)[!. ]*$/.test(t) ||
    /\b(muito obrigada|muito obrigado|obrigada pelo|obrigado pelo)\b/.test(t) &&
      !intencoes.length;
  const duvida = !principal &&
    /\b(quanto|preco|valor|custa|onde fica|endereco|aceita|aceitam|fazem|abrem|abre|fecha|funciona)\b/.test(t);

  return {
    principal,
    intencoes,
    secundarias: intencoes.filter((i) => i !== principal),
    conteudos,
    saudacaoPura,
    agradecimento,
    duvida,
    // Sem intenção clara e sem ser cumprimento/agradecimento/
    // dúvida: ambíguo — pergunta com carinho, sem jogar o menu.
    ambiguo: !principal && !saudacaoPura && !agradecimento && !duvida,
  };
}

// O trecho traz conteúdo de verdade ou é só o pedido de falar?
// "preciso falar com a Eliene sobre um assunto particular" é só
// pedido (aí pede a mensagem); "vocês podiam abrir domingo" e
// "estou passando por um momento difícil" já são o conteúdo.
function conteudoReal(trecho, tipo, original) {
  const t = normalizar(trecho);
  const depoisDoisPontos = trecho.match(/[:\-–]\s*(.{3,})$/s);
  if (depoisDoisPontos &&
      !/^\d{1,2}:\d{2}/.test(depoisDoisPontos[1].trim())) {
    return depoisDoisPontos[1].trim();
  }
  if (tipo === 'dica') {
    if (/^(quero|queria|posso|vou)?\s*(dar|deixar|mandar)?\s*(uma\s+)?(dica|sugestao)[!. ]*$/.test(t)) {
      return null;
    }
    const m = trecho.match(
      /(?:minha (?:dica|sugest[aã]o) (?:é|eh|e)|sugiro(?: que)?)\s+(.{3,})/is);
    return m ? trecho.trim() : trecho.trim();
  }
  // pessoal
  if (/^(preciso|quero|queria|posso|gostaria de)?\s*(falar|conversar)?\s*(com a eliene|com eliene|com voce)?\s*(sobre um assunto (pessoal|particular)|sobre assunto (pessoal|particular)|um assunto (pessoal|particular)|assunto (pessoal|particular))?[!. ]*$/.test(t)) {
    return null;
  }
  if (/^(tenho|quero deixar|vou deixar)?\s*(um\s+)?(recado|mensagem)\s+(pessoal\s+)?(para a eliene|pra eliene|para eliene)[!. ]*$/.test(t)) {
    return null;
  }
  // Pedido + conteúdo na mesma frase: guarda a mensagem inteira
  // do trecho, do jeitinho que a cliente mandou.
  return trecho.trim() || original.trim();
}

module.exports = {
  MENU, MENU_CURTO, PROCEDIMENTOS, PAGAMENTOS,
  normalizar, listaProcedimentos, listaPagamentos,
  extrairProcedimento, extrairData, extrairHora, extrairPagamento,
  extrairNome, pareceNome, rotuloData, isoData,
  detectarDirecionamento,
};
