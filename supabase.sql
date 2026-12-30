-- ============================================================
-- Salão Toda Bella — guarda externa (banco da Eliene)
-- ------------------------------------------------------------
-- Cole este arquivo inteiro no Supabase dela:
--   painel do projeto -> SQL Editor -> New query -> colar -> Run
-- (passo a passo em linguagem simples no README e no resumo
--  "como-funciona-e-como-testar.md")
--
-- O que ele cria: três tabelinhas só do salão, onde ficam
-- guardados fora da hospedagem (para sobreviver ao sono e ao
-- reinício da Render gratuita, igual aos seriais/QR do Locutor):
--   salao_registros          pedidos, agendamentos, assuntos
--                            pessoais, dicas, dúvidas e avisos
--   salao_sessoes_conversa   conversa de cada cliente (etapa,
--                            dados coletados e memória)
--   salao_whatsapp_auth      sessão do WhatsApp (credenciais do
--                            QR Code), para voltar conectada
--                            sozinha, sem escanear QR de novo
--
-- Segurança: RLS ligado e NENHUMA regra de acesso público.
-- Quem não tem a chave secreta do servidor (service role/secret
-- key, que só fica na variável de ambiente da Render) não lê
-- nem escreve nada aqui.
-- ============================================================

create table if not exists public.salao_registros (
  id text primary key,
  tipo text not null default '',
  dados jsonb not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.salao_sessoes_conversa (
  telefone text primary key,
  dados jsonb not null,
  atualizado_em timestamptz not null default now()
);

create table if not exists public.salao_whatsapp_auth (
  chave text primary key,
  dados jsonb not null,
  atualizado_em timestamptz not null default now()
);

alter table public.salao_registros enable row level security;
alter table public.salao_sessoes_conversa enable row level security;
alter table public.salao_whatsapp_auth enable row level security;

-- Sem políticas públicas de propósito: só a chave secreta do
-- servidor (que ignora o RLS) acessa estas tabelas.
-- A permissão abaixo é só para esse papel do servidor; sem ela
-- o banco responde "permission denied" mesmo com a chave certa.
grant all on table public.salao_registros to service_role;
grant all on table public.salao_sessoes_conversa to service_role;
grant all on table public.salao_whatsapp_auth to service_role;
