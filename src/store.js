'use strict';
// Guardado dos pedidos + conversas do Salão Toda Bella.
//
// Dois lugares, igual à receita do Locutor IA:
//   1. arquivo local (dados.json), escrita atômica — é a cópia
//      rápida de trabalho, nunca trava o atendimento;
//   2. guarda externa no banco da Eliene (src/banco.js), quando
//      configurada — é ela que sobrevive ao sono/reinício da
//      hospedagem gratuita (disco efêmero) e restaura tudo ao
//      acordar: pedidos, agendamentos, assuntos pessoais, dicas,
//      dúvidas, memória das conversas e avisos pendentes.
// Sem banco configurado, vale só o local, como sempre foi.
// Se o banco falhar, nada se perde nem trava: fica pendente,
// tenta de novo sozinho e o painel avisa.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class Store {
  constructor(arquivo, opcoes) {
    this.arquivo = arquivo;
    this.banco = (opcoes && opcoes.banco && opcoes.banco.ativo)
      ? opcoes.banco : null;
    this._sujosRegistros = new Set(); // ids esperando subir p/ banco
    this._sujasSessoes = new Set();   // telefones esperando subir
    this._sincronizando = false;
    this._relogioSync = null;
    this._bancoOk = null;             // null = ainda não tentou
    this._bancoUltimoErro = null;
    this.dados = { sessoes: {}, registros: [] };
    try {
      const bruto = fs.readFileSync(arquivo, 'utf8');
      const lido = JSON.parse(bruto);
      if (lido && typeof lido === 'object') {
        this.dados.sessoes = lido.sessoes || {};
        this.dados.registros = Array.isArray(lido.registros)
          ? lido.registros : [];
      }
    } catch (e) {
      if (e.code !== 'ENOENT') {
        console.error('Toda Bella: não consegui ler', arquivo, '-', e.message);
      }
    }
  }

  salvar() {
    try {
      fs.mkdirSync(path.dirname(this.arquivo), { recursive: true });
      const tmp = this.arquivo + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.dados, null, 2));
      fs.renameSync(tmp, this.arquivo);
    } catch (e) {
      // Disco local com problema não pode travar o atendimento:
      // os dados seguem na memória e sobem para o banco.
      console.error('Toda Bella: salvar local falhou -', e.message);
    }
    this._agendarSync();
  }

  // ---- Guarda externa (banco da Eliene) ----

  // Ao subir/acordar: busca tudo que está guardado fora e junta
  // com o que houver local. O que só existir local (ex.: banco
  // estava fora do ar) é marcado para subir. Nunca lança erro:
  // banco fora do ar não impede o painel de abrir.
  async inicializar() {
    if (!this.banco) return { bancoAtivo: false };
    try {
      const [registros, sessoes] = await Promise.all([
        this.banco.carregarRegistros(),
        this.banco.carregarSessoes(),
      ]);
      const porId = new Map(registros.map((r) => [r.id, r]));
      for (const local of this.dados.registros) {
        if (!porId.has(local.id)) {
          porId.set(local.id, local);
          this._sujosRegistros.add(local.id); // sobe depois
        }
      }
      this.dados.registros = [...porId.values()].sort((a, b) =>
        String(a.criadoEm).localeCompare(String(b.criadoEm)));
      for (const [telefone, sessao] of Object.entries(sessoes)) {
        if (!this.dados.sessoes[telefone]) {
          this.dados.sessoes[telefone] = sessao;
        }
      }
      for (const telefone of Object.keys(this.dados.sessoes)) {
        if (!sessoes[telefone]) this._sujasSessoes.add(telefone);
      }
      this._bancoOk = true;
      this._bancoUltimoErro = null;
      this.salvar();
      console.log('Toda Bella: guarda externa restaurada (' +
        this.dados.registros.length + ' registro(s), ' +
        Object.keys(this.dados.sessoes).length + ' conversa(s)).');
      return { bancoAtivo: true, ok: true };
    } catch (e) {
      this._bancoOk = false;
      this._bancoUltimoErro = e && e.message;
      console.error('Toda Bella: não consegui restaurar a guarda ' +
        'externa (seguindo com o local, tento de novo) -',
        e && e.message);
      this._agendarSync(30000);
      return { bancoAtivo: true, ok: false };
    }
  }

  estadoBanco() {
    return {
      ativo: !!this.banco,
      ok: this._bancoOk,
      ultimoErro: this._bancoUltimoErro,
      pendentes: this._sujosRegistros.size + this._sujasSessoes.size,
    };
  }

  _agendarSync(esperaMs) {
    if (!this.banco || this._relogioSync) return;
    this._relogioSync = setTimeout(() => {
      this._relogioSync = null;
      this.sincronizar().catch(() => {});
    }, esperaMs == null ? 400 : esperaMs);
    if (this._relogioSync.unref) this._relogioSync.unref();
  }

  // Sobe o que mudou. Falhou? Mantém pendente e tenta de novo em
  // 30s, sem travar atendimento nem perder mensagem.
  async sincronizar() {
    if (!this.banco || this._sincronizando) return false;
    if (!this._sujosRegistros.size && !this._sujasSessoes.size) {
      return true;
    }
    this._sincronizando = true;
    let falhou = false;
    try {
      for (const id of [...this._sujosRegistros]) {
        const r = this.registro(id);
        try {
          if (r) await this.banco.guardarRegistro(r);
          this._sujosRegistros.delete(id);
        } catch (e) { falhou = true; this._bancoUltimoErro = e.message; }
      }
      for (const telefone of [...this._sujasSessoes]) {
        try {
          await this.banco.guardarSessaoConversa(
            telefone, this.dados.sessoes[telefone] || null);
          this._sujasSessoes.delete(telefone);
        } catch (e) { falhou = true; this._bancoUltimoErro = e.message; }
      }
    } finally {
      this._sincronizando = false;
    }
    this._bancoOk = !falhou;
    if (falhou) {
      console.error('Toda Bella: guardar no banco falhou, fica ' +
        'pendente e tento de novo -', this._bancoUltimoErro);
      this._agendarSync(30000);
    } else {
      this._bancoUltimoErro = null;
    }
    return !falhou;
  }

  sessao(telefone) {
    return this.dados.sessoes[telefone] || null;
  }

  guardarSessao(telefone, sessao) {
    if (sessao) this.dados.sessoes[telefone] = sessao;
    else delete this.dados.sessoes[telefone];
    this._sujasSessoes.add(telefone);
    this.salvar();
  }

  adicionarRegistro(registro) {
    const completo = {
      id: crypto.randomUUID(),
      status: 'novo',
      criadoEm: new Date().toISOString(),
      ...registro,
    };
    // Pedido de agendamento nasce aguardando a Eliene olhar e
    // apertar "Marcado" no painel (horários do salão variam; ela
    // concilia 3 trabalhos, então não há horário fixo para validar).
    if (completo.tipo === 'agendamento' && !completo.situacao) {
      completo.situacao = 'aguardando';
    }
    this.dados.registros.push(completo);
    this._sujosRegistros.add(completo.id);
    this.salvar();
    return completo;
  }

  registro(id) {
    return this.dados.registros.find((x) => x.id === id) || null;
  }

  // Situação do pedido: aguardando | marcado | recusado.
  // Registro antigo, sem situação, conta como aguardando.
  static situacaoDe(r) {
    return r.situacao || 'aguardando';
  }

  agendamentos(situacao) {
    const lista = this.dados.registros.filter(
      (r) => r.tipo === 'agendamento' &&
        Store.situacaoDe(r) === situacao);
    if (situacao === 'marcado') {
      // Lista de agendamentos: por data e horário, do mais
      // próximo para o mais distante.
      return lista.sort((a, b) =>
        String(a.data).localeCompare(String(b.data)) ||
        String(a.hora).localeCompare(String(b.hora)) ||
        String(a.criadoEm).localeCompare(String(b.criadoEm)));
    }
    // Aguardando/recusados: quem pediu primeiro aparece primeiro.
    return lista.sort((a, b) =>
      String(a.criadoEm).localeCompare(String(b.criadoEm)));
  }

  // Muda a situação do pedido sem apagar nada. `aviso` é o aviso à
  // cliente já montado (pendente até o WhatsApp enviar de verdade),
  // ou null para manter/cancelar o que havia.
  mudarSituacao(id, situacao, aviso) {
    const r = this.registro(id);
    if (!r || r.tipo !== 'agendamento') return null;
    r.situacao = situacao;
    r.status = 'visto';
    const agora = new Date().toISOString();
    if (situacao === 'marcado') r.marcadoEm = agora;
    if (situacao === 'recusado') r.recusadoEm = agora;
    if (situacao === 'aguardando') r.voltouEm = agora;
    if (aviso !== undefined) r.aviso = aviso;
    this._sujosRegistros.add(r.id);
    this.salvar();
    return r;
  }

  marcarAvisoEnviado(id) {
    const r = this.registro(id);
    if (!r || !r.aviso) return false;
    r.aviso.situacao = 'enviado';
    r.aviso.enviadoEm = new Date().toISOString();
    this._sujosRegistros.add(r.id);
    this.salvar();
    return true;
  }

  avisosPendentes() {
    return this.dados.registros.filter(
      (r) => r.aviso && r.aviso.situacao === 'pendente');
  }

  registros(tipo) {
    const lista = tipo
      ? this.dados.registros.filter((r) => r.tipo === tipo)
      : this.dados.registros.slice();
    // Mais novo primeiro; no mesmo instante, o último guardado vem antes.
    return lista
      .map((r, i) => [r, i])
      .sort((a, b) => String(b[0].criadoEm).localeCompare(a[0].criadoEm) ||
        b[1] - a[1])
      .map(([r]) => r);
  }

  marcarVisto(id) {
    const r = this.dados.registros.find((x) => x.id === id);
    if (!r) return false;
    r.status = 'visto';
    r.vistoEm = new Date().toISOString();
    this._sujosRegistros.add(r.id);
    this.salvar();
    return true;
  }
}

module.exports = { Store };
