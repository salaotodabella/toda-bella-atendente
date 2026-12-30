'use strict';
// Painel simples do Salão Toda Bella, protegido por senha
// (PAINEL_SENHA no ambiente; sem senha, o painel fica fechado).
//
// Os horários do salão VARIAM (a Eliene concilia 3 trabalhos), por
// isso o painel tem duas listas claras:
//   1. "Pedidos Aguardando Confirmação" — a cliente pediu data e
//      horário; a Eliene visualiza e aperta o botão grande
//      "Marcado", ou "Não Deu / Recusar" (com confirmação, sem
//      apagar o registro);
//   2. "Lista de Agendamentos (Marcados)" — só entra aqui quem a
//      Eliene marcou, ordenada por data e horário, com botão para
//      voltar/desmarcar.
// Ao marcar/recusar, o aviso à cliente é preparado respeitando
// texto↔texto e áudio↔áudio; sem WhatsApp conectado, fica como
// aviso PENDENTE no painel — nunca fingir que foi enviado.
// Assuntos pessoais e dicas seguem com "Marcar como Visto".
// Página do QR Code para conectar o número exclusivo do salão
// quando João autorizar.
const http = require('http');
const crypto = require('crypto');
const { montarAviso } = require('./avisos');

function escapar(t) {
  return String(t == null ? '' : t)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function dataHoraBonita(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return escapar(iso);
  const p2 = (n) => String(n).padStart(2, '0');
  return p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + '/' +
    d.getFullYear() + ' às ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
}

const ESTILO = `
  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
    margin: 0; background: #fdf6f8; color: #3d2430; }
  header { background: #a4133c; color: #fff; padding: 18px 20px; }
  header h1 { margin: 0; font-size: 22px; }
  header p { margin: 4px 0 0; opacity: .9; font-size: 14px; }
  main { max-width: 860px; margin: 0 auto; padding: 20px 16px 48px; }
  h2 { font-size: 18px; margin: 28px 0 10px; color: #800f2f; }
  .cartao { background: #fff; border: 1px solid #f3d7e0;
    border-radius: 12px; padding: 14px 16px; margin-bottom: 10px;
    box-shadow: 0 1px 3px rgba(128,15,47,.06); }
  .cartao.visto { opacity: .62; }
  .selo { display: inline-block; font-size: 12px; font-weight: 700;
    border-radius: 999px; padding: 2px 10px; margin-right: 8px; }
  .selo.novo { background: #ffccd5; color: #800f2f; }
  .selo.visto { background: #e9ecef; color: #555; }
  .selo.aguardando { background: #fff3cd; color: #7a5b00; }
  .selo.marcado { background: #d3f9d8; color: #1b5e20; }
  .selo.recusado { background: #e9ecef; color: #555; }
  .acoes { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 10px; }
  button.grande { font-size: 19px; font-weight: 700;
    padding: 14px 28px; border-radius: 10px; }
  button.recusar { background: #fff; color: #a4133c;
    border: 1px solid #e5989b; }
  .aviso-cliente { margin-top: 10px; font-size: 14px;
    border-radius: 8px; padding: 9px 12px; line-height: 1.5; }
  .aviso-cliente.pendente { background: #fff3cd; color: #7a5b00; }
  .aviso-cliente.enviado { background: #e6f4ea; color: #1b5e20; }
  .quando { color: #8a6d77; font-size: 13px; }
  .detalhe { margin: 8px 0; line-height: 1.55; }
  button { background: #c9184a; color: #fff; border: 0;
    border-radius: 8px; padding: 9px 16px; font-size: 15px;
    cursor: pointer; }
  button:hover { background: #a4133c; }
  button.secundario { background: #fff; color: #a4133c;
    border: 1px solid #e5989b; }
  input[type=password] { width: 100%; padding: 11px 12px;
    font-size: 16px; border: 1px solid #e5989b; border-radius: 8px;
    margin: 8px 0 14px; }
  .aviso { background: #fff3cd; border: 1px solid #ffe08a;
    border-radius: 12px; padding: 14px 16px; line-height: 1.55; }
  .vazio { color: #8a6d77; }
  nav { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 14px; }
  nav a { color: #a4133c; font-weight: 600; }
  form.inline { display: inline; }
  img.qr { width: 280px; max-width: 100%; background: #fff;
    padding: 10px; border-radius: 12px; border: 1px solid #f3d7e0; }
`;

function pagina(titulo, corpo) {
  return '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + escapar(titulo) + ' — Salão Toda Bella</title>' +
    '<style>' + ESTILO + '</style></head><body>' +
    '<header><h1>Salão Toda Bella</h1>' +
    '<p>Atendente de WhatsApp — painel da Eliene</p></header>' +
    '<main>' + corpo + '</main></body></html>';
}

function criarServidor(opcoes) {
  const store = opcoes.store;
  const whatsapp = opcoes.whatsapp;
  const senha = opcoes.senha != null
    ? opcoes.senha : (process.env.PAINEL_SENHA || '');

  function assinar(valor) {
    return crypto.createHmac('sha256', 'toda-bella:' + senha)
      .update(valor).digest('hex');
  }
  function cookieSessao() {
    const expira = String(Date.now() + 12 * 60 * 60 * 1000);
    return expira + '.' + assinar(expira);
  }
  function logado(req) {
    if (!senha) return false;
    const cookies = String(req.headers.cookie || '');
    const m = cookies.match(/tb_sessao=([^;]+)/);
    if (!m) return false;
    const [expira, assinatura] = decodeURIComponent(m[1]).split('.');
    if (!expira || Number(expira) < Date.now()) return false;
    const esperado = assinar(expira);
    return assinatura && assinatura.length === esperado.length &&
      crypto.timingSafeEqual(
        Buffer.from(assinatura), Buffer.from(esperado));
  }
  function senhaCerta(tentativa) {
    if (!senha || !tentativa) return false;
    const a = Buffer.from(String(tentativa));
    const b = Buffer.from(senha);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  function lerCorpo(req) {
    return new Promise((resolve) => {
      let corpo = '';
      req.on('data', (pedaco) => {
        corpo += pedaco;
        if (corpo.length > 100000) req.destroy();
      });
      req.on('end', () => resolve(new URLSearchParams(corpo)));
      req.on('error', () => resolve(new URLSearchParams()));
    });
  }

  function responder(res, status, html, cabecalhos) {
    res.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(cabecalhos || {}),
    });
    res.end(html);
  }
  function redirecionar(res, destino, cabecalhos) {
    res.writeHead(303, { Location: destino, ...(cabecalhos || {}) });
    res.end();
  }

  function formulario(acao, id, rotulo, classe, confirmar) {
    return '<form class="inline" method="post" action="' + acao + '"' +
      (confirmar
        ? ' onsubmit="return confirm(\'' + confirmar + '\')"'
        : '') + '>' +
      '<input type="hidden" name="id" value="' + escapar(id) + '">' +
      '<button type="submit"' +
      (classe ? ' class="' + classe + '"' : '') + '>' + rotulo +
      '</button></form>';
  }

  function linhaAviso(r) {
    if (!r.aviso) return '';
    const como = r.aviso.responderAudio ? 'em áudio' : 'por texto';
    if (r.aviso.situacao === 'enviado') {
      return '<div class="aviso-cliente enviado">Aviso à cliente ' +
        'enviado ' + como + ' pelo WhatsApp.</div>';
    }
    return '<div class="aviso-cliente pendente"><strong>Aviso à ' +
      'cliente pendente</strong> (' + como + '): ele só sai quando ' +
      'o WhatsApp do salão estiver conectado. Ainda <strong>não ' +
      'foi enviado</strong>.</div>';
  }

  function cartaoAgendamento(r) {
    const situacao = r.situacao || 'aguardando';
    const selos = {
      aguardando: '<span class="selo aguardando">' +
        'Aguardando Confirmação</span>',
      marcado: '<span class="selo marcado">Marcado</span>',
      recusado: '<span class="selo recusado">Não Deu / Recusado</span>',
    };
    const detalhe = '<strong>' + escapar(r.nome) + '</strong> — ' +
      escapar(r.procedimento) + '<br>' +
      escapar(r.dataRotulo || r.data) + ' às ' + escapar(r.hora) +
      '<br>Pagamento: ' + escapar(r.pagamento);
    let acoes = '';
    if (situacao === 'aguardando') {
      acoes = '<div class="acoes">' +
        formulario('/painel/marcado', r.id, '✔ Marcado', 'grande') +
        formulario('/painel/recusar', r.id, 'Não Deu / Recusar',
          'recusar',
          'Recusar este pedido? Ele não é apagado, e a cliente ' +
          'recebe um aviso carinhoso pedindo outra data e horário.') +
        '</div>';
    } else if (situacao === 'marcado') {
      acoes = '<div class="acoes">' +
        formulario('/painel/desmarcar', r.id,
          'Voltar para Aguardando (Desmarcar)', 'secundario',
          'Desmarcar este horário? O pedido volta para ' +
          'Aguardando Confirmação.') +
        '</div>';
    } else {
      acoes = '<div class="acoes">' +
        formulario('/painel/desmarcar', r.id,
          'Voltar para Aguardando', 'secundario') +
        '</div>';
    }
    return '<div class="cartao' +
      (situacao === 'recusado' ? ' visto' : '') + '">' +
      selos[situacao] + '<span class="quando">pediu em ' +
      dataHoraBonita(r.criadoEm) + ' · WhatsApp ' + escapar(r.telefone) +
      (r.veioAudio ? ' · veio por áudio' : '') + '</span>' +
      '<div class="detalhe">' + detalhe + '</div>' +
      linhaAviso(r) + acoes + '</div>';
  }

  function cartaoRegistro(r) {
    const selo = r.status === 'visto'
      ? '<span class="selo visto">Visto</span>'
      : '<span class="selo novo">Novo</span>';
    const detalhe =
      (r.nome ? '<strong>' + escapar(r.nome) + '</strong><br>' : '') +
      escapar(r.mensagem);
    const botao = r.status === 'visto' ? ''
      : '<div class="acoes">' +
        formulario('/painel/visto', r.id,
          'Marcar como Visto / Atendido') + '</div>';
    return '<div class="cartao' + (r.status === 'visto' ? ' visto' : '') +
      '">' + selo + '<span class="quando">' +
      dataHoraBonita(r.criadoEm) + ' · WhatsApp ' + escapar(r.telefone) +
      (r.veioAudio ? ' · veio por áudio' : '') + '</span>' +
      '<div class="detalhe">' + detalhe + '</div>' + botao + '</div>';
  }

  function secao(titulo, registros, cartao, vazio) {
    if (!registros.length) {
      return '<h2>' + titulo + '</h2><p class="vazio">' +
        (vazio || 'Nada por aqui ainda.') + '</p>';
    }
    return '<h2>' + titulo + ' (' + registros.length + ')</h2>' +
      registros.map(cartao).join('');
  }

  // Prepara o aviso à cliente e tenta enviar. Sem WhatsApp
  // conectado (ou sem o método de envio), o aviso fica pendente
  // no registro e o painel mostra isso — sem fingir envio.
  async function prepararAviso(registro, tipoAviso) {
    const aviso = montarAviso(tipoAviso, registro);
    store.mudarSituacao(registro.id, registro.situacao, aviso);
    if (whatsapp && typeof whatsapp.enviarAviso === 'function') {
      const resultado = await whatsapp.enviarAviso(
        registro.telefone, aviso.texto, aviso.responderAudio)
        .catch(() => ({ enviado: false }));
      if (resultado && resultado.enviado) {
        store.marcarAvisoEnviado(registro.id);
      }
    }
  }

  const servidor = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const caminho = url.pathname;

    if (caminho === '/saude') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, servico: 'toda-bella-atendente' }));
      return;
    }
    if (caminho === '/') return redirecionar(res, '/painel');

    if (caminho === '/painel/login' && req.method === 'POST') {
      const corpo = await lerCorpo(req);
      if (senhaCerta(corpo.get('senha'))) {
        return redirecionar(res, '/painel', {
          'Set-Cookie': 'tb_sessao=' + encodeURIComponent(cookieSessao()) +
            '; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200',
        });
      }
      return responder(res, 401, pagina('Entrar',
        '<div class="cartao"><p>Senha incorreta. Tente de novo.</p>' +
        '<form method="post" action="/painel/login">' +
        '<label>Senha do painel<input type="password" name="senha" ' +
        'autocomplete="current-password" required></label>' +
        '<button type="submit">Entrar</button></form></div>'));
    }

    if (!senha) {
      return responder(res, 503, pagina('Painel fechado',
        '<div class="aviso"><strong>O painel está fechado.</strong><br>' +
        'Falta definir a senha do painel (PAINEL_SENHA) no ambiente ' +
        'onde o atendente roda. Sem senha, ninguém entra — é de ' +
        'propósito, para proteger os pedidos das clientes.</div>'));
    }

    if (!logado(req)) {
      return responder(res, 200, pagina('Entrar',
        '<div class="cartao"><p>Digite a senha para ver os pedidos ' +
        'do Salão Toda Bella.</p>' +
        '<form method="post" action="/painel/login">' +
        '<label>Senha do painel<input type="password" name="senha" ' +
        'autocomplete="current-password" required></label>' +
        '<button type="submit">Entrar</button></form></div>'));
    }

    if (caminho === '/painel/sair' && req.method === 'POST') {
      return redirecionar(res, '/painel', {
        'Set-Cookie': 'tb_sessao=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0',
      });
    }

    if (caminho === '/painel/visto' && req.method === 'POST') {
      const corpo = await lerCorpo(req);
      store.marcarVisto(corpo.get('id'));
      return redirecionar(res, '/painel');
    }

    if (caminho === '/painel/marcado' && req.method === 'POST') {
      const corpo = await lerCorpo(req);
      const r = store.mudarSituacao(corpo.get('id'), 'marcado');
      if (r) await prepararAviso(r, 'marcado');
      return redirecionar(res, '/painel');
    }

    if (caminho === '/painel/recusar' && req.method === 'POST') {
      const corpo = await lerCorpo(req);
      // Recusar não apaga: o registro fica na lista de recusados.
      const r = store.mudarSituacao(corpo.get('id'), 'recusado');
      if (r) await prepararAviso(r, 'recusado');
      return redirecionar(res, '/painel');
    }

    if (caminho === '/painel/desmarcar' && req.method === 'POST') {
      const corpo = await lerCorpo(req);
      const antes = store.registro(corpo.get('id'));
      const avisoAnterior = antes && antes.aviso;
      const r = store.mudarSituacao(corpo.get('id'), 'aguardando', null);
      if (r && avisoAnterior && avisoAnterior.situacao === 'enviado' &&
          avisoAnterior.tipo === 'marcado') {
        // A cliente já tinha recebido o "marcado": avisa a
        // desmarcação (pendente se o WhatsApp estiver desligado).
        await prepararAviso(r, 'desmarcado');
      }
      // Aviso ainda pendente é cancelado (null acima): não sai
      // um "marcado" velho depois que a Eliene voltou atrás.
      return redirecionar(res, '/painel');
    }

    if (caminho === '/painel/conectar' && req.method === 'POST') {
      // Só conecta quando alguém autorizado (com a senha) apertar.
      whatsapp.iniciar().catch(() => {});
      return redirecionar(res, '/painel/qr');
    }

    if (caminho === '/painel/qr') {
      const e = whatsapp.estadoAtual();
      let corpo = '<h2>Conectar o WhatsApp do salão</h2>' +
        '<div class="aviso"><strong>Atenção, leia antes:</strong> ' +
        'esta conexão é pelo método QR Code (igual ao WhatsApp Web), ' +
        'que não é o método oficial. Ele não cobra por mensagem, ' +
        'mas o WhatsApp pode banir o número. Por isso o atendente ' +
        'usa o <strong>número exclusivo do salão</strong>, separado ' +
        'do WhatsApp pessoal da Eliene — nunca o número pessoal.' +
        '</div>';
      if (e.status === 'conectado') {
        corpo += '<div class="cartao"><p><strong>Conectado!</strong> ' +
          'Número: ' + escapar(e.numero || '') + '</p>' +
          '<p>O atendente já está respondendo as clientes.</p></div>';
      } else if (e.status === 'aguardando-qr' && e.qrDataUrl) {
        corpo += '<div class="cartao"><p>No celular do salão, abra o ' +
          'WhatsApp, toque em <strong>Configurações → Aparelhos ' +
          'conectados → Conectar um aparelho</strong> e aponte a ' +
          'câmera para este código:</p>' +
          '<img class="qr" alt="QR Code para conectar" src="' +
          e.qrDataUrl + '">' +
          '<p class="quando">Esta página atualiza sozinha. ' +
          'Depois de escanear, espere alguns segundos aqui.</p>' +
          '</div>';
      } else {
        corpo += '<div class="cartao"><p>' +
          (e.status === 'conectando'
            ? 'Gerando o código / conectando, um momentinho...'
            : 'O WhatsApp do salão ainda não está conectado.') +
          '</p>' +
          (e.erro ? '<p>' + escapar(e.erro) + '</p>' : '') +
          '<form method="post" action="/painel/conectar">' +
          '<button type="submit">Conectar pelo QR Code</button></form>' +
          '</div>';
      }
      if (e.status !== 'conectado') {
        // Atualiza sozinha: o QR aparece sem precisar apertar
        // nada, e o "conectado" surge assim que escanear.
        corpo += '<script>setTimeout(function(){' +
          'location.reload();},3000);</script>';
      }
      corpo += '<nav><a href="/painel">← Voltar aos pedidos</a></nav>';
      return responder(res, 200, pagina('Conectar WhatsApp', corpo));
    }

    if (caminho === '/painel') {
      const e = whatsapp.estadoAtual();
      const estadoTexto = e.status === 'conectado'
        ? 'WhatsApp conectado (' + escapar(e.numero || '') + ')'
        : 'WhatsApp ainda não conectado';
      const guarda = typeof store.estadoBanco === 'function'
        ? store.estadoBanco() : { ativo: false };
      const linhaGuarda = !guarda.ativo ? ''
        : (guarda.ok === false || guarda.pendentes > 0)
          ? '<div class="aviso"><strong>Aviso da guarda dos ' +
            'dados:</strong> o banco onde os pedidos ficam ' +
            'guardados está com problema no momento (' +
            guarda.pendentes + ' item(ns) esperando guardar). ' +
            'Nada foi perdido: está tudo aqui no painel e o ' +
            'sistema tenta guardar de novo sozinho. Se continuar ' +
            'assim por horas, avise o João.</div>'
          : '<p class="quando">Guarda dos dados: tudo guardado ' +
            'no banco do salão, mesmo se o servidor dormir ou ' +
            'reiniciar.</p>';
      const corpo =
        '<p>' + estadoTexto + ' · <a href="/painel/qr">' +
        'Página de conexão (QR Code)</a></p>' + linhaGuarda +
        '<div class="aviso">Os horários do salão <strong>variam</strong> ' +
        '(a Eliene concilia 3 trabalhos), por isso não há horário ' +
        'fixo: a cliente pede a data e o horário que deseja, o ' +
        'pedido fica <strong>aguardando</strong>, e só entra na ' +
        '<strong>Lista de Agendamentos</strong> quando a Eliene ' +
        'apertar o botão <strong>Marcado</strong>.</div>' +
        secao('Pedidos Aguardando Confirmação',
          store.agendamentos('aguardando'), cartaoAgendamento,
          'Nenhum pedido aguardando. Quando uma cliente pedir um ' +
          'horário, ele aparece aqui para a Eliene confirmar.') +
        secao('Lista de Agendamentos (Marcados)',
          store.agendamentos('marcado'), cartaoAgendamento,
          'Nenhum horário marcado ainda. Aperte "Marcado" num ' +
          'pedido aguardando e ele entra aqui, por data e horário.') +
        secao('Pedidos Recusados (Não Deu)',
          store.agendamentos('recusado'), cartaoAgendamento,
          'Nenhum pedido recusado.') +
        secao('Dúvidas para a Eliene Confirmar',
          store.registros('duvida'), cartaoRegistro,
          'Nenhuma dúvida anotada. Quando a atendente não souber ' +
          'responder (preço, endereço...), ela anota aqui em vez ' +
          'de inventar.') +
        secao('Assuntos Pessoais', store.registros('pessoal'),
          cartaoRegistro) +
        secao('Dicas e Sugestões', store.registros('dica'),
          cartaoRegistro) +
        '<nav><form class="inline" method="post" action="/painel/sair">' +
        '<button class="secundario" type="submit">Sair</button>' +
        '</form></nav>';
      return responder(res, 200, pagina('Painel', corpo));
    }

    return responder(res, 404, pagina('Não encontrado',
      '<p>Página não encontrada. <a href="/painel">Ir ao painel</a></p>'));
  });

  return servidor;
}

module.exports = { criarServidor };
