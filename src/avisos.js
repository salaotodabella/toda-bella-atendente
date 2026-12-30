'use strict';
// Textos dos avisos à cliente quando a Eliene decide no painel.
// O aviso respeita a conversa dela: quem pediu por áudio recebe
// áudio, quem pediu por texto recebe texto (campo responderAudio).
// Sem WhatsApp conectado, o aviso fica guardado como PENDENTE —
// nunca fingir que foi enviado.

function primeiroNome(nome) {
  return String(nome || '').trim().split(' ')[0] || '';
}

// Texto base de João (30/12/2026): ao marcar "marcado", a
// atendente avisa a confirmação e agradece em nome de toda a
// Equipe Toda Bella.
function textoAvisoMarcado(r) {
  const nome = primeiroNome(r.nome);
  return 'Olá' + (nome ? ', ' + nome : '') +
    '! Seu horário está confirmado: ' + r.procedimento +
    ', no dia ' + (r.dataRotulo || r.data) + ', às ' + r.hora +
    '. Forma de pagamento: ' + r.pagamento +
    '. Muito obrigada pela preferência! Toda a Equipe Toda Bella ' +
    'agradece e espera por você com muito carinho.';
}

function textoAvisoRecusado(r) {
  const nome = primeiroNome(r.nome);
  return 'Olá' + (nome ? ', ' + nome : '') +
    ', obrigada pelo seu pedido! Infelizmente não conseguimos ' +
    'atender ' + r.procedimento + ' em ' + (r.dataRotulo || r.data) +
    ', às ' + r.hora + '. Você pode mandar outra data e outro ' +
    'horário que fiquem bons para você? Assim que conferirmos a ' +
    'disponibilidade, entraremos em contato para confirmação. ' +
    'O Salão Toda Bella agradece o seu contato!';
}

function textoAvisoDesmarcado(r) {
  const nome = primeiroNome(r.nome);
  return 'Olá' + (nome ? ', ' + nome : '') +
    ', precisamos desmarcar o horário de ' + r.procedimento +
    ' em ' + (r.dataRotulo || r.data) + ', às ' + r.hora +
    '. Desculpe o transtorno! Você pode mandar outra data e ' +
    'outro horário? Assim que conferirmos a disponibilidade, ' +
    'entraremos em contato para confirmação. ' +
    'O Salão Toda Bella agradece o seu contato!';
}

// Monta o aviso guardado no registro, já com a situação pendente.
function montarAviso(tipo, registro) {
  const textos = {
    marcado: textoAvisoMarcado,
    recusado: textoAvisoRecusado,
    desmarcado: textoAvisoDesmarcado,
  };
  return {
    tipo,
    texto: textos[tipo](registro),
    responderAudio: !!registro.veioAudio,
    situacao: 'pendente', // pendente | enviado
    criadoEm: new Date().toISOString(),
    enviadoEm: null,
  };
}

module.exports = {
  textoAvisoMarcado, textoAvisoRecusado, textoAvisoDesmarcado,
  montarAviso,
};
