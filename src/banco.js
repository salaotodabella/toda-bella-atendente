'use strict';
// Guarda externa do Salão Toda Bella (banco gratuito Supabase,
// projeto próprio da Eliene), no mesmo padrão usado para os
// seriais/QR do Locutor IA: a hospedagem gratuita (Render) pode
// dormir/reiniciar e apagar o disco, mas o que importa — sessão
// do WhatsApp, pedidos/agendamentos, assuntos pessoais, dicas,
// dúvidas, memória das conversas e avisos pendentes — fica
// guardado FORA, no banco dela, e é restaurado ao acordar, sem
// pedir QR Code de novo e sem perder pedido nenhum.
//
// Nada aqui é compartilhado com a rádio: projeto, tabelas e
// variáveis são só do salão (SALAO_SUPABASE_*).
//
// Sem as variáveis, o banco fica desligado e o sistema usa só o
// guardado local de sempre (modo de teste). Com as variáveis, a
// escrita continua primeiro no local (nunca trava o atendimento)
// e sobe para o banco em seguida; se o banco falhar, fica
// pendente e tenta de novo sozinho (ver store.js).
//
// Acesso só pela chave secreta do servidor (service role/secret
// key), que só existe na variável de ambiente da hospedagem —
// nunca no código, nunca no navegador. As tabelas têm RLS
// ligado e nenhuma regra pública: quem não tem a chave secreta
// não lê nem escreve nada (ver supabase.sql).

const TABELA_REGISTROS = 'salao_registros';
const TABELA_SESSOES = 'salao_sessoes_conversa';
const TABELA_AUTH = 'salao_whatsapp_auth';

function criarBanco(opcoes) {
  const opts = opcoes || {};
  const urlBase = String(
    opts.url != null ? opts.url
      : (process.env.SALAO_SUPABASE_URL || '')).trim()
    .replace(/\/+$/, '');
  const chave = String(
    opts.chave != null ? opts.chave
      : (process.env.SALAO_SUPABASE_SERVICE_ROLE_KEY || '')).trim();
  const buscar = opts.fetch || globalThis.fetch;
  const timeoutMs = Number(opts.timeoutMs ||
    process.env.SALAO_SUPABASE_TIMEOUT_MS || 10000);
  const ativo = !!(urlBase && chave && typeof buscar === 'function');

  async function pedir(caminho, metodo, corpo, cabecalhosExtras) {
    const cabecalhos = {
      apikey: chave,
      'Content-Type': 'application/json',
      ...(cabecalhosExtras || {}),
    };
    // Chave antiga do Supabase (service_role) é um JWT e vai
    // também como Bearer; a chave secreta nova (sb_secret_...)
    // vai só no apikey. Aceitamos as duas.
    if (chave.split('.').length === 3) {
      cabecalhos.Authorization = 'Bearer ' + chave;
    }
    const controle = new AbortController();
    const relogio = setTimeout(() => controle.abort(), timeoutMs);
    try {
      const resp = await buscar(urlBase + '/rest/v1/' + caminho, {
        method: metodo,
        headers: cabecalhos,
        body: corpo == null ? undefined : JSON.stringify(corpo),
        signal: controle.signal,
      });
      const texto = await resp.text();
      if (!resp.ok) {
        throw new Error('Supabase respondeu ' + resp.status +
          (texto ? ': ' + texto.slice(0, 200) : ''));
      }
      return texto ? JSON.parse(texto) : null;
    } finally {
      clearTimeout(relogio);
    }
  }

  // ---- Registros do painel (agendamento/pessoal/dica/dúvida) ----
  async function carregarRegistros() {
    const linhas = await pedir(
      TABELA_REGISTROS + '?select=dados&order=criado_em.asc', 'GET');
    return (linhas || []).map((l) => l.dados).filter(Boolean);
  }

  async function guardarRegistro(registro) {
    await pedir(TABELA_REGISTROS + '?on_conflict=id', 'POST', {
      id: registro.id,
      tipo: registro.tipo || '',
      dados: registro,
      criado_em: registro.criadoEm || new Date().toISOString(),
      atualizado_em: new Date().toISOString(),
    }, { Prefer: 'resolution=merge-duplicates,return=minimal' });
  }

  // ---- Sessões de conversa (etapa, dados coletados, memória) ----
  async function carregarSessoes() {
    const linhas = await pedir(
      TABELA_SESSOES + '?select=telefone,dados', 'GET');
    const sessoes = {};
    for (const l of linhas || []) {
      if (l && l.telefone && l.dados) sessoes[l.telefone] = l.dados;
    }
    return sessoes;
  }

  async function guardarSessaoConversa(telefone, sessao) {
    if (!sessao) {
      await pedir(TABELA_SESSOES + '?telefone=eq.' +
        encodeURIComponent(telefone), 'DELETE', null,
        { Prefer: 'return=minimal' });
      return;
    }
    await pedir(TABELA_SESSOES + '?on_conflict=telefone', 'POST', {
      telefone,
      dados: sessao,
      atualizado_em: new Date().toISOString(),
    }, { Prefer: 'resolution=merge-duplicates,return=minimal' });
  }

  // ---- Sessão do WhatsApp (credenciais + chaves do QR Code) ----
  // Guardada em pedacinhos chave/valor, igual aos arquivos que o
  // Baileys guardaria na pasta local — só que fora, no banco.
  async function lerAuth(chaveAuth) {
    const linhas = await pedir(TABELA_AUTH + '?select=dados&chave=eq.' +
      encodeURIComponent(chaveAuth), 'GET');
    return linhas && linhas[0] ? linhas[0].dados : null;
  }

  async function lerAuthVarias(chaves) {
    if (!chaves.length) return {};
    // Em pedacinhos: o Baileys pede centenas de chaves de uma
    // vez (pre-keys) e uma consulta única estoura o tamanho do
    // endereço — o banco responde "Request headers too large" e
    // a atendente não consegue ler as mensagens. 20 por vez.
    const mapa = {};
    for (let i = 0; i < chaves.length; i += 20) {
      const lote = chaves.slice(i, i + 20);
      const lista = lote.map((c) => '"' + String(c).replace(/"/g, '') + '"')
        .join(',');
      const linhas = await pedir(TABELA_AUTH +
        '?select=chave,dados&chave=in.(' +
        encodeURIComponent(lista) + ')', 'GET');
      for (const l of linhas || []) mapa[l.chave] = l.dados;
    }
    return mapa;
  }

  async function guardarAuth(chaveAuth, dados) {
    if (dados == null) {
      await pedir(TABELA_AUTH + '?chave=eq.' +
        encodeURIComponent(chaveAuth), 'DELETE', null,
        { Prefer: 'return=minimal' });
      return;
    }
    await pedir(TABELA_AUTH + '?on_conflict=chave', 'POST', {
      chave: chaveAuth,
      dados,
      atualizado_em: new Date().toISOString(),
    }, { Prefer: 'resolution=merge-duplicates,return=minimal' });
  }

  async function limparAuth() {
    // Só quando o WhatsApp desloga de verdade (401/403): apaga a
    // sessão guardada para o próximo QR nascer limpo.
    await pedir(TABELA_AUTH + '?chave=not.is.null', 'DELETE', null,
      { Prefer: 'return=minimal' });
  }

  return {
    ativo,
    carregarRegistros,
    guardarRegistro,
    carregarSessoes,
    guardarSessaoConversa,
    lerAuth,
    lerAuthVarias,
    guardarAuth,
    limparAuth,
  };
}

module.exports = { criarBanco };
