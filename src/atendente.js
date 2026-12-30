'use strict';
// Cérebro da conversa do Salão Toda Bella (projeto novo e separado).
// Regras de ouro, no mesmo padrão de atendimento combinado:
// - texto responde texto, áudio responde áudio (quem envia decide
//   pelo campo responderAudio);
// - grupo é ignorado por completo;
// - campo já dito nunca é reperguntado;
// - quem já manda tudo de uma vez é reconhecido pela intenção,
//   sem menu no meio;
// - agendamento confirmado aqui é PEDIDO registrado: quem confirma
//   o horário é a Eliene (nunca prometer horário garantido).
// - os horários do salão VARIAM (a Eliene concilia 3 trabalhos):
//   não existe horário fixo de funcionamento para validar/recusar.
//   A cliente manda a data e o horário que deseja, o pedido nasce
//   "Aguardando Confirmação" e só entra na lista de agendamentos
//   quando a Eliene apertar "Marcado" no painel. Só data passada
//   ou inexistente é recusada, com carinho.
// - atendimento inteligente e humanizado (João, 30/12/2026): com
//   o Cérebro IA do salão (src/cerebro.js, chave própria), a
//   atendente entende intenção livre, lembra da conversa e fala
//   como gente. O cérebro só sugere: cada campo e cada resposta
//   passam pelas validações/travas daqui antes de enviar ou
//   registrar. Sem chave/cota/erro, cai para o modo direto
//   (processar), sem travar e sem perder o que já foi coletado.
const regras = require('./regras');
const {
  MENU, normalizar, listaProcedimentos, listaPagamentos,
  extrairProcedimento, extrairData, extrairHora, extrairPagamento,
  extrairNome, pareceNome, detectarDirecionamento,
} = regras;

const VALIDADE_SESSAO_MS = 24 * 60 * 60 * 1000;
const CAMPOS = ['nome', 'procedimento', 'data', 'hora', 'pagamento'];

function ehGrupo(telefone) {
  return typeof telefone === 'string' && telefone.endsWith('@g.us');
}

function criarAtendente(opcoes) {
  const store = opcoes.store;
  const agora = opcoes.agora || (() => new Date());
  const cerebro = opcoes.cerebro || null;

  function novaSessao() {
    return {
      etapa: 'inicio', dados: {}, historico: [],
      atualizadoEm: agora().getTime(),
    };
  }

  // Intervenção humana: Eliene respondeu pelo celular do
  // salão na conversa da cliente -> a atendente para naquela
  // conversa e NÃO volta mais nela (regra do João, 30/12/2026:
  // "se houver a intervenção humana não deve ter mais o
  // atendimento da atendente"). Outras clientes seguem normal.
  function pausarConversa(telefone) {
    const sessao = carregarSessao(telefone);
    sessao.pausada = true;
    delete sessao.pausadaAte;
    sessao.atualizadoEm = agora().getTime();
    store.guardarSessao(telefone, sessao);
    return true;
  }
  function conversaPausada(telefone) {
    const s = store.sessao(telefone);
    return !!(s && (s.pausada ||
      (s.pausadaAte && s.pausadaAte > agora().getTime())));
  }

  function carregarSessao(telefone) {
    const s = store.sessao(telefone);
    if (!s) return novaSessao();
    if (agora().getTime() - (s.atualizadoEm || 0) > VALIDADE_SESSAO_MS) {
      const nova = novaSessao();
      if (s.pausada) nova.pausada = true; // intervenção humana fica
      return nova;
    }
    s.dados = s.dados || {};
    s.historico = Array.isArray(s.historico) ? s.historico : [];
    return s;
  }

  // Memória da conversa (por cliente, sem misturar): guarda as
  // últimas falas para a atendente responder com continuidade.
  function lembrar(sessao, mensagemCliente, respostaAtendente) {
    sessao.historico = sessao.historico || [];
    if (mensagemCliente) {
      sessao.historico.push({ de: 'cliente', texto: mensagemCliente });
    }
    if (respostaAtendente) {
      sessao.historico.push({ de: 'atendente', texto: respostaAtendente });
    }
    sessao.historico = sessao.historico.slice(-12);
  }

  // Lê da mensagem tudo que ela já traz (sem reperguntar depois).
  // Devolve avisos quando algo veio errado (data passada, notinha...).
  function colher(sessao, texto, campoAtual) {
    const avisos = [];
    const d = sessao.dados;

    const nome = extrairNome(texto);
    if (nome && !d.nome) d.nome = nome;

    const proc = extrairProcedimento(texto, {
      aceitarNumero: campoAtual === 'procedimento',
    });
    if (proc && proc.procedimento) d.procedimento = proc.procedimento;
    else if (proc && proc.ambiguo) avisos.push('progressiva-ambigua');
    else if (proc && proc.erro === 'numero') avisos.push('procedimento-numero');

    const data = extrairData(texto, agora(), {
      aceitarDiaSolto: campoAtual === 'data',
    });
    if (data && data.data) { d.data = data.data; d.dataRotulo = data.rotulo; }
    else if (data && data.erro) avisos.push('data-' + data.erro);

    const hora = extrairHora(texto, {
      aceitarNumeroSolto: campoAtual === 'hora',
    });
    if (hora && hora.hora) d.hora = hora.hora;
    else if (hora && hora.erro) avisos.push('hora-invalida');

    const pag = extrairPagamento(texto, {
      aceitarNumero: campoAtual === 'pagamento',
    });
    if (pag && pag.pagamento) d.pagamento = pag.pagamento;
    else if (pag && pag.notinha) avisos.push('notinha');
    else if (pag && pag.ambiguoCartao) avisos.push('cartao-ambiguo');

    return avisos;
  }

  function primeiroFaltante(d) {
    return CAMPOS.find((c) => !d[c]) || null;
  }

  function pergunta(campo, sessao, avisos) {
    const d = sessao.dados;
    const oi = d.nome ? d.nome.split(' ')[0] + ', ' : '';
    const aviso = (avisos || [])[0];
    if (campo === 'nome') {
      return 'Que bom! Para agendar, qual é o seu nome?';
    }
    if (campo === 'procedimento') {
      let cabeca = oi + 'qual procedimento você deseja fazer?';
      if (aviso === 'progressiva-ambigua') {
        cabeca = oi + 'a progressiva é a simples ou a com protocolo? ' +
          'Pode responder pelo número ou pelo nome:';
      } else if (aviso === 'procedimento-numero') {
        cabeca = 'Esse número não está na lista. ' +
          'Qual procedimento você deseja fazer?';
      }
      return cabeca + '\n\n' + listaProcedimentos() +
        '\n\nPode responder pelo número ou pelo nome.';
    }
    if (campo === 'data') {
      let cabeca = oi + 'qual data você deseja? ' +
        'Pode escrever, por exemplo: amanhã, sábado ou 05/01.';
      if (aviso === 'data-passada') {
        cabeca = 'Essa data já passou. Qual outra data você deseja? ' +
          'Pode escrever, por exemplo: amanhã, sábado ou 05/01.';
      } else if (aviso === 'data-invalida') {
        cabeca = 'Essa data não existe no calendário. ' +
          'Qual data você deseja? Por exemplo: amanhã, sábado ou 05/01.';
      }
      return cabeca;
    }
    if (campo === 'hora') {
      let cabeca = oi + 'qual horário você prefere? ' +
        'Por exemplo: 9h, 14h30 ou 2 da tarde.';
      if (aviso === 'hora-invalida') {
        cabeca = 'Esse horário não existe. Qual horário você prefere? ' +
          'Por exemplo: 9h, 14h30 ou 2 da tarde.';
      }
      return cabeca;
    }
    if (campo === 'pagamento') {
      let cabeca = oi + 'qual será a forma de pagamento?';
      if (aviso === 'notinha') {
        cabeca = 'Entendo, e agradeço a confiança. Com carinho, aviso ' +
          'que a partir do dia 01/01/2027 o salão não trabalha mais ' +
          'com notinhas: somente dinheiro, Pix, cartão de crédito e ' +
          'débito. Qual dessas formas fica melhor para você?';
      } else if (aviso === 'cartao-ambiguo') {
        cabeca = oi + 'o cartão é de crédito ou de débito?';
      }
      return cabeca + '\n\n' + listaPagamentos() +
        '\n\nPode responder pelo número ou pelo nome.';
    }
    return '';
  }

  function resumo(sessao) {
    const d = sessao.dados;
    return [
      'Confira, por favor:',
      '',
      'Nome: ' + d.nome,
      'Procedimento: ' + d.procedimento,
      'Data: ' + (d.dataRotulo || d.data),
      'Horário: ' + d.hora,
      'Pagamento: ' + d.pagamento,
      '',
      'Está tudo certo?',
      '1 - Confirmar',
      '2 - Corrigir',
    ].join('\n');
  }

  // Avança o agendamento: pergunta só o que falta, ou mostra o resumo.
  function avancarAgendamento(sessao, avisos) {
    const faltante = primeiroFaltante(sessao.dados);
    if (faltante) {
      sessao.etapa = 'agendamento';
      sessao.campoAtual = faltante;
      return pergunta(faltante, sessao, avisos);
    }
    sessao.etapa = 'confirmacao';
    sessao.campoAtual = null;
    return resumo(sessao);
  }

  function comecarAgendamento(sessao, texto) {
    const avisos = colher(sessao, texto, null);
    return avancarAgendamento(sessao, avisos);
  }

  function guardarMensagem(telefone, sessao, tipo, texto, veioAudio) {
    store.adicionarRegistro({
      tipo,
      telefone,
      nome: sessao.dados.nome || null,
      mensagem: texto,
      veioAudio: !!veioAudio,
    });
    const agradecimento = tipo === 'pessoal'
      ? 'Recebido! Guardei a sua mensagem para a Eliene, e ela ' +
        'responde pessoalmente assim que puder. Obrigada pela confiança!'
      : 'Muito obrigada pela dica! Guardei aqui com carinho para a ' +
        'Eliene ler. É assim que o Salão Toda Bella fica cada vez melhor.';
    // Mensagem misturada: depois de guardar o pessoal/a dica,
    // retoma o agendamento que veio junto, sem perder nada.
    if (sessao.retomarAgendamento) {
      sessao.retomarAgendamento = false;
      return agradecimento + '\n\nAgora, do seu horário: ' +
        avancarAgendamento(sessao, []);
    }
    sessao.etapa = 'inicio';
    sessao.dados = {};
    sessao.campoAtual = null;
    return agradecimento;
  }

  // Intenção secundária de mensagem misturada: com conteúdo, já
  // guarda no lugar certo; sem conteúdo, fica pendente para pedir
  // depois do principal, sem perder nem misturar.
  function tratarSecundarias(telefone, sessao, dir, veioAudio, exceto) {
    const registradas = [];
    for (const tipo of (dir ? dir.secundarias : [])) {
      if (tipo === exceto || tipo === 'agendamento') continue;
      const conteudo = dir.conteudos && dir.conteudos[tipo];
      if (conteudo) {
        store.adicionarRegistro({
          tipo, telefone,
          nome: sessao.dados.nome || null,
          mensagem: conteudo,
          veioAudio: !!veioAudio,
        });
        registradas.push(tipo);
      } else if (!sessao.pendenteSecundaria) {
        sessao.pendenteSecundaria = tipo;
      }
    }
    return registradas;
  }

  function prefixoSecundarias(registradas) {
    if (!registradas.length) return '';
    const nomes = registradas.map((t) =>
      t === 'pessoal' ? 'seu assunto pessoal para a Eliene'
        : 'sua dica para a Eliene').join(' e ');
    return 'Guardei também ' + nomes + ', com carinho.\n\n';
  }

  const PERGUNTA_ESCLARECER =
    'Claro! Para eu te direcionar certinho: é para agendar um ' +
    'horário, um assunto pessoal com a Eliene ou uma dica para ' +
    'a gente? Pode me contar do seu jeito mesmo.';

  function processar(entrada) {
    const telefone = entrada.telefone;
    const texto = String(entrada.texto || '').trim();
    const veioAudio = !!entrada.veioAudio;
    if (ehGrupo(telefone)) return null; // grupo: silêncio total
    if (!texto) return null;
    if (conversaPausada(telefone)) return null; // Eliene assumiu

    const sessao = carregarSessao(telefone);
    const t = normalizar(texto);
    let resposta = null;

    const terminar = () => {
      lembrar(sessao, texto, resposta);
      sessao.atualizadoEm = agora().getTime();
      store.guardarSessao(telefone, sessao);
      return { texto: resposta, responderAudio: veioAudio };
    };

    // Saídas que valem em qualquer etapa.
    if (/^(cancelar|cancela|desistir|deixa pra la|deixa para la)$/.test(t) &&
        sessao.etapa !== 'inicio' && sessao.etapa !== 'menu') {
      sessao.etapa = 'inicio'; sessao.dados = {}; sessao.campoAtual = null;
      resposta = 'Tudo bem, cancelei por aqui. Quando quiser, é só ' +
        'mandar uma mensagem. O Salão Toda Bella agradece o seu contato!';
      return terminar();
    }
    if (/^(menu|voltar|inicio)$/.test(t)) {
      sessao.etapa = 'menu'; sessao.dados = {}; sessao.campoAtual = null;
      resposta = MENU;
      return terminar();
    }

    if (sessao.etapa === 'pessoal') {
      resposta = guardarMensagem(telefone, sessao, 'pessoal', texto, veioAudio);
      return terminar();
    }
    if (sessao.etapa === 'dica') {
      resposta = guardarMensagem(telefone, sessao, 'dica', texto, veioAudio);
      return terminar();
    }

    if (sessao.etapa === 'corrigir') {
      const campo = /nome/.test(t) ? 'nome'
        : /procedimento|servico/.test(t) ? 'procedimento'
        : /data|dia/.test(t) ? 'data'
        : /horario|hora/.test(t) ? 'hora'
        : /pagamento|pagar/.test(t) ? 'pagamento' : null;
      if (campo) {
        delete sessao.dados[campo];
        if (campo === 'data') delete sessao.dados.dataRotulo;
        resposta = avancarAgendamento(sessao, []);
      } else {
        // Talvez já tenha mandado o valor novo direto (ex.: "às 15h").
        const antes = JSON.stringify(sessao.dados);
        const avisos = colher(sessao, texto, null);
        if (JSON.stringify(sessao.dados) !== antes &&
            !primeiroFaltante(sessao.dados)) {
          sessao.etapa = 'confirmacao';
          resposta = resumo(sessao);
        } else if (primeiroFaltante(sessao.dados)) {
          resposta = avancarAgendamento(sessao, avisos);
        } else {
          resposta = 'O que você deseja corrigir: nome, procedimento, ' +
            'data, horário ou pagamento?';
        }
      }
      return terminar();
    }

    if (sessao.etapa === 'confirmacao') {
      if (/^(1|sim|confirmo|confirmar|esta certo|ta certo|correto|isso)$/.test(t)) {
        const d = sessao.dados;
        store.adicionarRegistro({
          tipo: 'agendamento',
          situacao: 'aguardando', // Eliene visualiza e aperta "Marcado"
          telefone,
          nome: d.nome,
          procedimento: d.procedimento,
          data: d.data,
          dataRotulo: d.dataRotulo || d.data,
          hora: d.hora,
          pagamento: d.pagamento,
          veioAudio,
        });
        const primeiroNome = (d.nome || '').split(' ')[0];
        const pendente = sessao.pendenteSecundaria;
        sessao.pendenteSecundaria = null;
        sessao.etapa = pendente || 'inicio';
        sessao.dados = {}; sessao.campoAtual = null;
        resposta = 'Pronto' + (primeiroNome ? ', ' + primeiroNome : '') +
          '! Seu pedido de agendamento foi registrado: ' +
          d.procedimento + ', ' + (d.dataRotulo || d.data) + ', às ' +
          d.hora + ', pagamento em ' + d.pagamento + '. ' +
          'Assim que conferirmos a disponibilidade de data e horário, ' +
          'entraremos em contato para confirmação. ' +
          'O Salão Toda Bella agradece o seu contato!' +
          (pendente === 'pessoal'
            ? '\n\nE do assunto pessoal: pode deixar a sua mensagem ' +
              'aqui, por texto ou por áudio, que guardo para a Eliene.'
            : pendente === 'dica'
              ? '\n\nE da sua dica: pode escrever ou mandar por ' +
                'áudio, que guardo com carinho para a Eliene ler.'
              : '');
        return terminar();
      }
      if (/^(2|nao|corrigir|errado|mudar)$/.test(t)) {
        sessao.etapa = 'corrigir';
        resposta = 'Sem problema! O que você deseja corrigir: nome, ' +
          'procedimento, data, horário ou pagamento?';
        return terminar();
      }
      // Mandou um valor novo direto (ex.: "melhor às 15h"): atualiza
      // e mostra o resumo de novo, sem reperguntar o resto.
      const antes = JSON.stringify(sessao.dados);
      const avisos = colher(sessao, texto, null);
      if (JSON.stringify(sessao.dados) !== antes) {
        resposta = resumo(sessao);
      } else if (avisos.includes('notinha')) {
        delete sessao.dados.pagamento;
        resposta = avancarAgendamento(sessao, avisos);
      } else {
        resposta = 'Não entendi. Está tudo certo?\n' +
          '1 - Confirmar\n2 - Corrigir';
      }
      return terminar();
    }

    if (sessao.etapa === 'agendamento') {
      const campoAtual = sessao.campoAtual || primeiroFaltante(sessao.dados);
      const avisos = colher(sessao, texto, campoAtual);
      if (campoAtual === 'nome' && !sessao.dados.nome) {
        const nome = pareceNome(texto) ||
          pareceNome(texto.split(',')[0]);
        if (nome) sessao.dados.nome = nome;
      }
      if (campoAtual && !sessao.dados[campoAtual] &&
          !avisos.length) {
        // Não entendeu a resposta daquele campo: pede de novo, com
        // exemplo, sem perder o que já foi dito.
        const exemplos = {
          nome: 'Não entendi o nome. Qual é o seu nome?',
          procedimento: 'Não entendi. Qual procedimento você deseja?\n\n' +
            listaProcedimentos() +
            '\n\nPode responder pelo número ou pelo nome.',
          data: 'Não entendi a data. Qual data você deseja? ' +
            'Por exemplo: amanhã, sábado ou 05/01.',
          hora: 'Não entendi o horário. Qual horário você prefere? ' +
            'Por exemplo: 9h, 14h30 ou 2 da tarde.',
          pagamento: 'Não entendi. Qual será a forma de pagamento?\n\n' +
            listaPagamentos() +
            '\n\nPode responder pelo número ou pelo nome.',
        };
        resposta = exemplos[campoAtual];
        return terminar();
      }
      resposta = avancarAgendamento(sessao, avisos);
      return terminar();
    }

    // Início, menu ou esclarecimento: escolha 1/2/3 ou
    // direcionamento direto da primeira mensagem (agenda vai
    // para agenda, pessoal para pessoal, dica para dicas), sem
    // exigir cumprimento nem apertar número.
    const escolha = /^[123]$/.test(t) ? t : null;
    const dir = detectarDirecionamento(texto, agora());
    const tipo = escolha === '1' ? 'agendamento'
      : escolha === '2' ? 'pessoal'
      : escolha === '3' ? 'dica'
      : dir.principal;

    if (!tipo && dir.saudacaoPura) {
      sessao.etapa = 'menu';
      resposta = MENU;
      return terminar();
    }
    if (!tipo && dir.agradecimento) {
      sessao.etapa = 'inicio';
      resposta = 'Eu que agradeço o carinho! O Salão Toda Bella ' +
        'agradece o seu contato. Quando precisar, é só mandar ' +
        'uma mensagem.';
      return terminar();
    }
    if (!tipo && dir.duvida) {
      sessao.etapa = 'inicio';
      const procDuvida = extrairProcedimento(texto, {});
      if (/\b(aceita|aceitam)\b/.test(t) &&
          /(pix|cartao|dinheiro|debito|credito)/.test(t)) {
        resposta = 'Aceita sim, com todo carinho: dinheiro, Pix, ' +
          'cartão de crédito e débito. Quer que eu anote um ' +
          'horário para você?';
      } else if (procDuvida && procDuvida.procedimento &&
          /\b(fazem|faz|tem)\b/.test(t)) {
        resposta = 'Fazemos sim: ' + procDuvida.procedimento +
          ' está na nossa lista de procedimentos. Quer que eu ' +
          'anote um horário para você?';
      } else {
        registrarDuvida(telefone, sessao, texto, veioAudio);
        resposta = 'Boa pergunta! Não quero te passar informação ' +
          'errada: vou confirmar com a Eliene e a gente te ' +
          'retorna, tá? Já deixei a sua dúvida anotada aqui.';
      }
      return terminar();
    }
    if (!tipo) {
      // Ambíguo de verdade: pergunta com carinho, do jeito
      // natural, sem jogar o menu inteiro.
      sessao.etapa = 'esclarecer';
      resposta = PERGUNTA_ESCLARECER;
      return terminar();
    }

    if (tipo === 'agendamento') {
      const registradas = tratarSecundarias(
        telefone, sessao, dir, veioAudio, 'agendamento');
      resposta = prefixoSecundarias(registradas) +
        comecarAgendamento(sessao, texto);
      return terminar();
    }
    // Pessoal ou dica direto: já trazendo o conteúdo, guarda na
    // hora; só pedindo para falar, pede a mensagem. Se veio um
    // agendamento junto, ele fica guardado para retomar depois.
    const registradas = tratarSecundarias(
      telefone, sessao, dir, veioAudio, tipo);
    if (dir.intencoes.includes('agendamento')) {
      colher(sessao, texto, null);
      sessao.retomarAgendamento = true;
    }
    const conteudo = !escolha && dir.conteudos[tipo];
    if (conteudo) {
      resposta = prefixoSecundarias(registradas) +
        guardarMensagem(telefone, sessao, tipo, conteudo, veioAudio);
    } else {
      sessao.etapa = tipo;
      resposta = prefixoSecundarias(registradas) + (tipo === 'pessoal'
        ? 'Claro, pode deixar a sua mensagem aqui, por texto ' +
          'ou por áudio. A Eliene lê e responde pessoalmente assim ' +
          'que puder.'
        : 'Que bom! Pode escrever ou mandar por áudio a sua ' +
          'dica ou sugestão para o Salão Toda Bella.');
    }
    return terminar();
  }

  // ---- Cérebro IA: pensa, mas quem manda é o sistema ----
  // A resposta sugerida pelo cérebro só sai se passar nas travas:
  // nada de prometer horário, inventar preço/endereço/promoção/
  // horário de funcionamento, aceitar notinha ou risada escrita.
  function respostaSegura(textoResposta) {
    if (!textoResposta || typeof textoResposta !== 'string') return false;
    const t = normalizar(textoResposta);
    const proibido = [
      /\b(k{2,}|ha(ha)+|rs(rs)+)\b/, // risada escrita
      /r\$|\bcusta\b|\d+\s*reais|preco (e|de) \d|valor de \d/,
      /horario (garantido|confirmado|marcado)|esta (confirmado|marcado|garantido)|vaga garantida|pode vir que (esta|ta)/,
      /\babrimos\b|\bfechamos\b|\bfuncionamos\b|horario de funcionamento|estamos abertos|salao (abre|fecha)/,
      /\b(rua|avenida)\s+[a-z][^,.]*\d|\bcep\s*\d/,
      /\bpromocao\b|desconto de \d|\d+%\s*(off|de desconto)/,
      /(pode|aceitamos|aceita|deixo|deixa)[^.]{0,25}(notinha|fiado)/,
    ];
    return !proibido.some((re) => re.test(t));
  }

  // Campos sugeridos pelo cérebro passam pelas mesmas validações
  // do modo direto. Fora da lista/trava: não entra, vira aviso.
  function aplicarCamposCerebro(sessao, campos) {
    const avisos = [];
    const d = sessao.dados;
    if (!campos) return avisos;
    if (campos.nome) {
      const nome = pareceNome(String(campos.nome)) ||
        extrairNome('meu nome é ' + campos.nome);
      if (nome) d.nome = nome;
    }
    if (campos.procedimento) {
      const bruto = String(campos.procedimento);
      const exato = regras.PROCEDIMENTOS.find(
        (p) => normalizar(p.nome) === normalizar(bruto));
      if (exato) d.procedimento = exato.nome;
      else {
        const proc = extrairProcedimento(bruto, {});
        if (proc && proc.procedimento) d.procedimento = proc.procedimento;
        else if (proc && proc.ambiguo) avisos.push('progressiva-ambigua');
        else avisos.push('procedimento-fora-da-lista');
      }
    }
    if (campos.data) {
      let bruto = String(campos.data).trim();
      const iso = bruto.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (iso) bruto = iso[3] + '/' + iso[2] + '/' + iso[1];
      const data = extrairData(bruto, agora(), { aceitarDiaSolto: true });
      if (data && data.data) { d.data = data.data; d.dataRotulo = data.rotulo; }
      else if (data && data.erro) avisos.push('data-' + data.erro);
    }
    if (campos.hora) {
      const hora = extrairHora(String(campos.hora),
        { aceitarNumeroSolto: true });
      if (hora && hora.hora) d.hora = hora.hora;
      else if (hora && hora.erro) avisos.push('hora-invalida');
    }
    if (campos.pagamento) {
      const bruto = String(campos.pagamento);
      const exato = regras.PAGAMENTOS.find(
        (p) => normalizar(p) === normalizar(bruto));
      if (exato) d.pagamento = exato;
      else {
        const pag = extrairPagamento(bruto, {});
        if (pag && pag.pagamento) d.pagamento = pag.pagamento;
        else if (pag && pag.notinha) avisos.push('notinha');
        else if (pag && pag.ambiguoCartao) avisos.push('cartao-ambiguo');
        else avisos.push('pagamento-fora-da-lista');
      }
    }
    return avisos;
  }

  function registrarDuvida(telefone, sessao, duvida, veioAudio) {
    if (!duvida) return;
    store.adicionarRegistro({
      tipo: 'duvida',
      telefone,
      nome: sessao.dados.nome || null,
      mensagem: duvida,
      veioAudio: !!veioAudio,
    });
  }

  // Atendimento inteligente/humanizado. Sem cérebro (sem chave,
  // sem cota, erro ou demora), cai para o modo direto (processar)
  // sem perder nada do que já foi coletado.
  async function processarInteligente(entrada) {
    const telefone = entrada.telefone;
    const texto = String(entrada.texto || '').trim();
    const veioAudio = !!entrada.veioAudio;
    if (ehGrupo(telefone) || !texto) return null;
    if (conversaPausada(telefone)) return null; // Eliene assumiu
    if (!cerebro || !cerebro.disponivel()) return processar(entrada);

    const sessao = carregarSessao(telefone);
    const t = normalizar(texto);

    // Atalhos determinísticos: menu, escolha 1/2/3, confirmação do
    // resumo, assunto pessoal/dica já em andamento (guardar a
    // mensagem da cliente do jeitinho que ela mandou) e saudação
    // de primeira mensagem (menu combinado na saudação).
    const atalho =
      sessao.etapa === 'pessoal' || sessao.etapa === 'dica' ||
      /^(menu|voltar|inicio|cancelar|cancela)$/.test(t) ||
      ((sessao.etapa === 'inicio' || sessao.etapa === 'menu' ||
        sessao.etapa === 'esclarecer') && /^[123]$/.test(t)) ||
      (sessao.etapa === 'confirmacao' &&
        /^(1|2|sim|nao|confirmo|confirmar|corrigir)$/.test(t)) ||
      (sessao.etapa === 'inicio' && !sessao.historico.length &&
        detectarDirecionamento(texto, agora()).saudacaoPura);
    if (atalho) return processar(entrada);

    // Resposta curtinha ao campo perguntado ("Pix", "sábado", "3"):
    // o modo direto resolve na hora, sem gastar cérebro nem tempo.
    if (sessao.etapa === 'agendamento' && texto.split(/\s+/).length <= 3) {
      const copia = { dados: { ...sessao.dados } };
      const campoAtual = sessao.campoAtual ||
        primeiroFaltante(sessao.dados);
      const avisosTeste = colher(copia, texto, campoAtual);
      if ((campoAtual && copia.dados[campoAtual]) || avisosTeste.length) {
        return processar(entrada);
      }
    }

    let pensamento = null;
    try {
      pensamento = await cerebro.pensar({
        mensagem: texto,
        veioAudio,
        etapa: sessao.etapa,
        campoAtual: sessao.campoAtual || null,
        dados: { ...sessao.dados },
        historico: sessao.historico.slice(),
        hojeIso: regras.isoData ? regras.isoData(agora()) : '',
        hojeRotulo: regras.rotuloData(agora()),
      });
    } catch (e) {
      pensamento = null;
    }
    if (!pensamento) return processar(entrada); // modo direto

    let respostaBrain = respostaSegura(pensamento.resposta)
      ? pensamento.resposta : null;
    let resposta = null;
    const finalizar = () => {
      lembrar(sessao, texto, resposta);
      sessao.atualizadoEm = agora().getTime();
      store.guardarSessao(telefone, sessao);
      return { texto: resposta, responderAudio: veioAudio };
    };
    const nomeCliente = () =>
      sessao.dados.nome ? sessao.dados.nome.split(' ')[0] : null;

    // Direcionamento da primeira mensagem é regra do sistema,
    // não opinião do cérebro: agenda/pessoal/dica reconhecidos
    // vão para o lugar certo mesmo se o cérebro disser conversa.
    const dir = detectarDirecionamento(texto, agora());
    if (dir.principal &&
        ['conversa', 'menu'].includes(pensamento.intencao)) {
      pensamento.intencao = dir.principal;
      respostaBrain = null; // resposta distraída não sai
    }
    // Secundária que o cérebro viu e o detector não (ou vice-versa)
    // entra na lista para ser registrada no lugar certo.
    if (pensamento.intencaoSecundaria &&
        pensamento.intencaoSecundaria !== pensamento.intencao &&
        !dir.secundarias.includes(pensamento.intencaoSecundaria)) {
      dir.secundarias.push(pensamento.intencaoSecundaria);
      if (pensamento.conteudoSecundario) {
        dir.conteudos[pensamento.intencaoSecundaria] =
          pensamento.conteudoSecundario;
      }
    }
    if (pensamento.intencao === 'menu') return processar(entrada);

    if (pensamento.intencao === 'cancelar') {
      sessao.etapa = 'inicio'; sessao.dados = {}; sessao.campoAtual = null;
      resposta = respostaBrain ||
        'Tudo bem, cancelei por aqui. Quando quiser, é só mandar ' +
        'uma mensagem. O Salão Toda Bella agradece o seu contato!';
      return finalizar();
    }

    if (pensamento.intencao === 'pessoal' ||
        pensamento.intencao === 'dica') {
      const tipo = pensamento.intencao;
      const registradas = tratarSecundarias(
        telefone, sessao, dir, veioAudio, tipo);
      if (dir.intencoes.includes('agendamento') ||
          pensamento.intencaoSecundaria === 'agendamento') {
        colher(sessao, texto, null);
        aplicarCamposCerebro(sessao, pensamento.campos);
        sessao.retomarAgendamento = true;
      }
      const conteudo = pensamento.conteudo || dir.conteudos[tipo];
      if (conteudo) {
        resposta = prefixoSecundarias(registradas) +
          guardarMensagem(telefone, sessao, tipo, conteudo, veioAudio);
      } else {
        sessao.etapa = tipo;
        resposta = prefixoSecundarias(registradas) +
          (respostaBrain || (tipo === 'pessoal'
            ? 'Claro, pode deixar a sua mensagem aqui, por texto ou ' +
              'por áudio. A Eliene lê e responde pessoalmente assim ' +
              'que puder.'
            : 'Que bom! Pode escrever ou mandar por áudio a sua dica ' +
              'ou sugestão para o Salão Toda Bella.'));
      }
      return finalizar();
    }

    if (pensamento.intencao === 'duvida' ||
        pensamento.intencao === 'conversa' ||
        pensamento.intencao === 'agradecimento') {
      const ehDuvida = pensamento.intencao === 'duvida' ||
        !!pensamento.duvida;
      if (ehDuvida) {
        registrarDuvida(telefone, sessao,
          pensamento.duvida || texto, veioAudio);
      }
      resposta = respostaBrain;
      if (!resposta) {
        resposta = ehDuvida
          ? 'Boa pergunta! Não quero te passar informação errada: ' +
            'vou confirmar com a Eliene e a gente te retorna, tá? ' +
            'Já deixei a sua dúvida anotada aqui.'
          : 'Que bom falar com você' +
            (nomeCliente() ? ', ' + nomeCliente() : '') +
            '! Como posso te ajudar?';
      } else if (ehDuvida &&
          !/confirmar com a (eliene|equipe)|perguntar (para|pra) a eliene/i
            .test(normalizar(resposta))) {
        resposta += ' Vou confirmar com a Eliene e a gente te ' +
          'retorna, tá? Já deixei a sua dúvida anotada aqui.';
      }
      // Ambíguo de verdade: pergunta com carinho, do jeito
      // natural, sem jogar o menu inteiro. Cumprimento puro já
      // caiu no atalho da saudação; agradecimento nunca reexibe.
      if (pensamento.intencao === 'conversa' && dir.ambiguo &&
          (sessao.etapa === 'inicio' || sessao.etapa === 'esclarecer')) {
        sessao.etapa = 'esclarecer';
        if (!respostaBrain || !respostaBrain.includes('?')) {
          resposta = PERGUNTA_ESCLARECER;
        }
      }
      return finalizar();
    }

    const registradas = tratarSecundarias(
      telefone, sessao, dir, veioAudio, 'agendamento');
    // Agendamento com intenção livre: aproveita tudo que ela já
    // disse (inclusive mudança de ideia), valida cada campo e
    // pergunta só o que falta, uma coisa de cada vez.
    const campoAtual = sessao.campoAtual ||
      primeiroFaltante(sessao.dados);
    const avisos = colher(sessao, texto, campoAtual)
      .concat(aplicarCamposCerebro(sessao, pensamento.campos));
    if (campoAtual === 'nome' && !sessao.dados.nome) {
      const nome = pareceNome(texto) || pareceNome(texto.split(',')[0]);
      if (nome) sessao.dados.nome = nome;
    }
    if (pensamento.duvida) {
      registrarDuvida(telefone, sessao, pensamento.duvida, veioAudio);
    }
    if (avisos.includes('procedimento-fora-da-lista')) {
      registrarDuvida(telefone, sessao,
        'Cliente pediu procedimento fora da lista: ' + texto, veioAudio);
    }

    if (avisos.includes('notinha')) {
      delete sessao.dados.pagamento;
      sessao.etapa = 'agendamento';
      sessao.campoAtual = 'pagamento';
      resposta = prefixoSecundarias(registradas) +
        pergunta('pagamento', sessao, avisos);
      return finalizar();
    }
    if (avisos.some((a) => a.startsWith('data-'))) {
      delete sessao.dados.data;
      delete sessao.dados.dataRotulo;
    }
    if (avisos.includes('hora-invalida')) delete sessao.dados.hora;

    const faltante = primeiroFaltante(sessao.dados);
    if (!faltante) {
      sessao.etapa = 'confirmacao';
      sessao.campoAtual = null;
      resposta = prefixoSecundarias(registradas) + resumo(sessao);
      return finalizar();
    }
    sessao.etapa = 'agendamento';
    sessao.campoAtual = faltante;
    if (avisos.includes('procedimento-fora-da-lista') &&
        faltante === 'procedimento') {
      resposta = 'Esse serviço eu não tenho na minha listinha, mas ' +
        'já anotei a sua dúvida para a Eliene confirmar. ' +
        'Dos procedimentos que fazemos, qual você deseja?\n\n' +
        listaProcedimentos() +
        '\n\nPode responder pelo número ou pelo nome.';
    } else if (avisos.length) {
      resposta = pergunta(faltante, sessao, avisos);
    } else if (respostaBrain && respostaBrain.includes('?')) {
      resposta = respostaBrain;
    } else {
      resposta = pergunta(faltante, sessao, avisos);
    }
    resposta = prefixoSecundarias(registradas) + resposta;
    return finalizar();
  }

  return { processar, processarInteligente, respostaSegura, ehGrupo, pausarConversa, conversaPausada };
}

module.exports = { criarAtendente, ehGrupo };
