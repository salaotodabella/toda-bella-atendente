'use strict';
// Fila de atendimento do Salão Toda Bella (anti-gargalo):
// - uma fila por conversa: as mensagens da mesma cliente são
//   atendidas na ordem, uma de cada vez;
// - limite de atendimentos simultâneos: uma cliente demorada
//   (ex.: áudio longo para transcrever) não trava as outras;
// - quem espera além do tempo combinado recebe um aviso educado
//   ("um momentinho, já te atendo") em vez de silêncio.
// Nada aqui é compartilhado com a rádio/Locutor IA: processo,
// fila e cota do Gemini são próprios do salão.

function criarFila(opcoes) {
  const limite = Math.max(1,
    Number((opcoes && opcoes.limite) || 5));
  const esperaEducadaMs = Math.max(0,
    Number((opcoes && opcoes.esperaEducadaMs) != null
      ? opcoes.esperaEducadaMs : 15000));
  const cadeias = new Map(); // conversa -> promessa da última tarefa
  const esperando = [];      // quem aguarda vaga de atendimento
  let ativos = 0;

  function adquirir(aoEsperar) {
    if (ativos < limite) {
      ativos += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const item = { resolve, timer: null };
      if (aoEsperar && esperaEducadaMs > 0) {
        item.timer = setTimeout(() => {
          Promise.resolve().then(aoEsperar).catch(() => {});
        }, esperaEducadaMs);
        if (item.timer.unref) item.timer.unref();
      }
      esperando.push(item);
    });
  }

  function liberar() {
    const proximo = esperando.shift();
    if (proximo) {
      // A vaga passa direto para quem esperava (ativos não muda).
      if (proximo.timer) clearTimeout(proximo.timer);
      proximo.resolve();
    } else {
      ativos -= 1;
    }
  }

  // Executa a tarefa na fila daquela conversa, respeitando o
  // limite simultâneo. Devolve a promessa do resultado.
  function executar(conversa, tarefa, opcoesTarefa) {
    const anterior = cadeias.get(conversa) || Promise.resolve();
    const atual = anterior.catch(() => {}).then(async () => {
      await adquirir(opcoesTarefa && opcoesTarefa.aoEsperar);
      try {
        return await tarefa();
      } finally {
        liberar();
      }
    });
    cadeias.set(conversa, atual);
    atual.catch(() => {}).finally(() => {
      if (cadeias.get(conversa) === atual) cadeias.delete(conversa);
    });
    return atual;
  }

  function estado() {
    return { ativos, esperando: esperando.length, limite };
  }

  return { executar, estado };
}

module.exports = { criarFila };
