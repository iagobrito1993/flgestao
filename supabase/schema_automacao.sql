-- =====================================================================
-- FL Gestão — Parte 10: auditoria, relatório gerencial completo e automação de envio (WhatsApp).
-- Rodar depois de schema_relatorio.sql. Idempotente.
--  • fl_auditoria: quem criou/alterou/excluiu o quê, quando (triggers nas tabelas principais).
--  • fl_relatorio_periodo(de, até): dados reais do período (entradas por produto, Full, trânsito,
--    estoque inicial/final, paradas, divergências, auditoria por usuário, vendas, financeiro e
--    comparativo com o período anterior). Nada é estimado: só o que está registrado.
--  • fl_rel_config / fl_rel_destinatarios / fl_rel_envios: configuração, destinatários e histórico.
--  • Envio automático: pg_cron chama a função fl-relatorio a cada 15 min; ela só envia quando a
--    automação está ATIVA, no horário configurado e uma única vez por dia e destinatário.
-- =====================================================================

-- ---------- 1. Auditoria (aproveita a fl_auditoria existente) ----------
alter table fl_auditoria add column if not exists usuario_nome text;
alter table fl_auditoria add column if not exists resumo text;
create index if not exists fl_auditoria_em on fl_auditoria(em);
create or replace function fl_audit() returns trigger language plpgsql security definer set search_path=public as $$
declare o jsonb:=case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end; n jsonb:=case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end; x jsonb:=coalesce(n,o);
begin
  if tg_op='UPDATE' and o=n then return new; end if;
  insert into fl_auditoria(tabela,operacao,registro,antes,depois,usuario_nome,resumo)
  values (tg_table_name,tg_op,coalesce(x->>'id',x->>'chave',x->>'sku'),o,n,
          coalesce((select coalesce(nome,email) from fl_perfis where user_id=auth.uid()),case when auth.uid() is null then 'sistema' end),
          left(coalesce(x->>'nome',x->>'descricao',x->>'numero',x->>'documento',x->>'fornecedor',x->>'motivo_cancelamento',''),200));
  return coalesce(new,old);
end $$;
revoke all on function fl_audit() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['fl_compras','fl_compra_itens','fl_fornecedores','fl_remessas','fl_remessa_itens','fl_vendas','fl_rel_config','fl_rel_destinatarios'] loop
    if to_regclass('public.'||t) is not null then
      execute format('drop trigger if exists %I on %I', t||'_audit', t);
      execute format('create trigger %I after insert or update or delete on %I for each row execute function fl_audit()', t||'_audit', t);
    end if;
  end loop;
end $$;
-- campos que mudaram numa alteração
create or replace function fl_audit_campos(a jsonb, d jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(k,jsonb_build_array(a->k,d->k)),'{}') from jsonb_object_keys(coalesce(d,'{}')) k where (a->k) is distinct from (d->k) and k not in ('atualizado_em','ultima_sync')
$$;

-- transportadora da remessa (para o relatório do Full)
alter table fl_remessas add column if not exists transportadora text;

-- ---------- 2. Configuração, destinatários e histórico ----------
create table if not exists fl_rel_config(
  id int primary key default 1 check (id=1),
  ativo boolean not null default false,               -- envio recorrente: só liga com aprovação do administrador
  horario time not null default '19:00', fuso text not null default 'America/Cuiaba',
  incluir_ia boolean not null default true,
  canal text not null default 'whatsapp_web' check (canal in ('whatsapp_web','zapi','meta')),
  atualizado_em timestamptz default now(), atualizado_por text);
insert into fl_rel_config(id) values (1) on conflict do nothing;
create table if not exists fl_rel_destinatarios(
  id serial primary key, nome text not null, telefone text not null unique check (telefone ~ '^[0-9]{12,13}$'),
  ativo boolean not null default true, criado_em timestamptz default now());
insert into fl_rel_destinatarios(nome,telefone) values ('Iago (teste)','5573988045555') on conflict do nothing;
create table if not exists fl_rel_envios(
  id bigserial primary key, criado_em timestamptz not null default now(),
  tipo text not null check (tipo in ('diario','semanal','mensal')), de date not null, ate date not null,
  destinatario text, telefone text, canal text not null, simulacao boolean not null default false,
  status text not null check (status in ('gerado','aberto_whatsapp_web','enviado','entregue','lido','erro','ignorado_duplicado')),
  mensagem_id text, erro text, texto text, analise text, origem text not null default 'manual', criado_por text, atualizado_em timestamptz);
create index if not exists fl_rel_envios_dia on fl_rel_envios(tipo,de,ate,telefone);
-- impede o envio automático duplicado do mesmo relatório para o mesmo número
create unique index if not exists fl_rel_envios_unico on fl_rel_envios(tipo,de,ate,telefone) where origem='automatico' and status in ('enviado','entregue','lido');
-- segredo usado pelo agendador do banco para chamar a função (não é lido por ninguém pela API)
create table if not exists fl_rel_segredo(id int primary key default 1 check(id=1), segredo text not null default encode(gen_random_bytes(24),'hex'));
insert into fl_rel_segredo(id) values (1) on conflict do nothing;
alter table fl_rel_segredo enable row level security;  -- sem políticas: só o servidor (service role) lê
alter table fl_rel_config enable row level security; alter table fl_rel_destinatarios enable row level security; alter table fl_rel_envios enable row level security;
drop policy if exists r on fl_rel_config; drop policy if exists w on fl_rel_config;
drop policy if exists r on fl_rel_destinatarios; drop policy if exists w on fl_rel_destinatarios;
drop policy if exists r on fl_rel_envios; drop policy if exists w on fl_rel_envios;
create policy r on fl_rel_config for select using (fl_master()); create policy w on fl_rel_config for update using (fl_master()) with check (fl_master());
create policy r on fl_rel_destinatarios for select using (fl_master()); create policy w on fl_rel_destinatarios for all using (fl_master()) with check (fl_master());
create policy r on fl_rel_envios for select using (fl_master()); create policy w on fl_rel_envios for insert with check (fl_master());

-- ---------- 3. Dados do relatório (período) ----------
create or replace function fl_relatorio_periodo(p_de date, p_ate date) returns jsonb
language plpgsql security definer set search_path=public as $$
declare tz text:='America/Cuiaba'; ini timestamptz; fim timestamptz; dias int:=(p_ate-p_de)+1;
  pini timestamptz; r jsonb;
begin
  -- administrador pelo app, ou o servidor (agendador / função) sem usuário
  if not (fl_master() or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role','')='service_role') then raise exception 'Sem permissão'; end if;
  ini:=(p_de::timestamp at time zone tz); fim:=((p_ate+1)::timestamp at time zone tz); pini:=((p_de-dias)::timestamp at time zone tz);

  create temp table if not exists _c(produto_id uuid primary key, custo numeric) on commit drop; truncate _c;
  insert into _c select m.produto_id, sum(m.qtd*c.custo_unit)/nullif(sum(m.qtd),0) from fl_mov m join fl_mov_custo c on c.mov_id=m.id where m.qtd>0 group by 1;
  insert into _c select p.id,p.custo_aquisicao from fl_produtos p where p.custo_aquisicao is not null on conflict do nothing;

  create temp table if not exists _m(id bigint, produto_id uuid, local_id int, local text, tipo_local text, op text, empresa text, conta text, data timestamptz, criado_em timestamptz, tipo text, qtd numeric, custo numeric, responsavel text, documento text) on commit drop; truncate _m;
  insert into _m select m.id,m.produto_id,m.local_id,l.nome,l.tipo,e.operacao,e.nome,(select apelido from fl_ml_contas where id=l.ml_conta_id),m.data,m.criado_em,m.tipo,m.qtd,coalesce(c.custo,0),m.responsavel,m.documento
    from fl_mov m join fl_locais l on l.id=m.local_id join fl_empresas e on e.id=l.empresa_id left join _c c on c.produto_id=m.produto_id where l.tipo<>'espelho';

  r:=jsonb_build_object('de',p_de,'ate',p_ate,'dias',dias,'fuso',tz,'gerado_em',now(),

  -- 1. Entradas de mercadoria, por produto
  'entradas',coalesce((select jsonb_agg(x order by x->>'data',x->>'compra') from (
     select jsonb_build_object('compra',c.id,'data',cr.data,'op',e.operacao,'empresa',e.nome,'fornecedor',c.fornecedor,'documento',coalesce(cr.documento,c.documento),'local',l.nome,
       'produto',p.nome,'sku',p.sku,'unidade',p.unidade,'qtd',ri.qtd,'bonificadas',i.qtd_bonificada,'custo_unit',i.custo_unit,'custo_total',ri.qtd*coalesce(i.custo_unit,0),
       'responsavel',coalesce(cr.responsavel_nome,(select coalesce(nome,email) from fl_perfis where user_id=c.criado_por)),
       'pendente',i.qtd-(select coalesce(sum(qtd),0) from fl_compra_receb_itens where item_id=i.id)) x
     from fl_compra_receb cr join fl_compras c on c.id=cr.compra_id join fl_empresas e on e.id=c.empresa_id join fl_locais l on l.id=cr.local_id
     join fl_compra_receb_itens ri on ri.receb_id=cr.id join fl_compra_itens i on i.id=ri.item_id join fl_produtos p on p.id=i.produto_id
     where cr.data between p_de and p_ate) t),'[]'),
  'compras_pendentes',coalesce((select jsonb_agg(jsonb_build_object('compra',c.id,'data',c.data,'fornecedor',c.fornecedor,'documento',c.documento,'dias',current_date-c.data,
       'pendente',(select sum(i.qtd)-coalesce((select sum(ri.qtd) from fl_compra_receb_itens ri join fl_compra_itens i2 on i2.id=ri.item_id where i2.compra_id=c.id),0) from fl_compra_itens i where i.compra_id=c.id)))
     from fl_compras c where c.status in ('aberta','parcial')),'[]'),

  -- 2. Envios para o Full (remessas movimentadas no período)
  'envios_full',coalesce((select jsonb_agg(x order by x->>'numero') from (
     select jsonb_build_object('numero',r.numero,'status',r.status,'empresa',e.nome,'conta',mc.apelido,'centro',r.centro_destino,'envio_id',r.envio_id,'transportadora',r.transportadora,
       'responsavel',r.responsavel_nome,'origem',lo.nome,'saida',r.saida_em,'recebida',r.recebida_em,
       'unidades',(select sum(qtd) from fl_remessa_itens where remessa_id=r.id),
       'recebidas',(select sum(coalesce(qtd_recebida,0)) from fl_remessa_itens where remessa_id=r.id),
       'valor',(select sum(i.qtd*coalesce(c.custo,0)) from fl_remessa_itens i left join _c c on c.produto_id=i.produto_id where i.remessa_id=r.id),
       'itens',(select jsonb_agg(jsonb_build_object('produto',p.nome,'sku',p.sku,'qtd',i.qtd,'recebida',i.qtd_recebida,'valor',i.qtd*coalesce(c.custo,0)) order by p.nome)
                from fl_remessa_itens i join fl_produtos p on p.id=i.produto_id left join _c c on c.produto_id=i.produto_id where i.remessa_id=r.id)) x
     from fl_remessas r join fl_locais lo on lo.id=r.origem_id join fl_empresas e on e.id=lo.empresa_id left join fl_ml_contas mc on mc.id=r.ml_conta_id
     where r.tipo='full' and ((r.criado_em>=ini and r.criado_em<fim) or (r.separada_em>=ini and r.separada_em<fim) or (r.saida_em>=ini and r.saida_em<fim) or (r.recebida_em>=ini and r.recebida_em<fim))) t),'[]'),

  -- 3. Mercadorias em trânsito / aguardando (situação agora)
  'transito',coalesce((select jsonb_agg(x order by (x->>'dias')::numeric desc) from (
     select jsonb_build_object('numero',r.numero,'tipo',r.tipo,'etapa',case r.status when 'aberta' then 'aguardando separação' when 'separada' then 'aguardando expedição'
         when 'em_transito' then case when r.tipo='full' then 'aguardando entrada no Full' else 'em trânsito entre unidades' end when 'divergente' then 'recebida com divergência' end,
       'origem',lo.nome,'destino',ld.nome,'conta',mc.apelido,'responsavel',r.responsavel_nome,
       'desde',coalesce(case r.status when 'em_transito' then r.saida_em when 'separada' then r.separada_em when 'divergente' then r.recebida_em end,r.criado_em),
       'dias',round(extract(epoch from now()-coalesce(case r.status when 'em_transito' then r.saida_em when 'separada' then r.separada_em when 'divergente' then r.recebida_em end,r.criado_em))/86400,1),
       'unidades',(select sum(qtd) from fl_remessa_itens where remessa_id=r.id),
       'valor',(select sum(i.qtd*coalesce(c.custo,0)) from fl_remessa_itens i left join _c c on c.produto_id=i.produto_id where i.remessa_id=r.id),
       'atrasada',case r.status when 'em_transito' then now()-r.saida_em>interval '5 days' when 'separada' then now()-r.separada_em>interval '2 days'
                  when 'aberta' then now()-r.criado_em>interval '2 days' when 'divergente' then true else false end) x
     from fl_remessas r join fl_locais lo on lo.id=r.origem_id join fl_locais ld on ld.id=r.destino_id left join fl_ml_contas mc on mc.id=r.ml_conta_id
     where r.status in ('aberta','separada','em_transito','divergente')) t),'[]'),

  -- 4. Estoque: inicial e final por empresa e local, movimentos do período, paradas e alterações
  'estoque_locais',coalesce((select jsonb_agg(x order by x->>'empresa',x->>'local') from (
     select jsonb_build_object('empresa',m.empresa,'op',m.op,'local',m.local,'tipo_local',m.tipo_local,'conta',m.conta,
       'qtd_inicial',sum(m.qtd) filter (where m.data<ini),'valor_inicial',sum(m.qtd*m.custo) filter (where m.data<ini),
       'qtd_final',sum(m.qtd) filter (where m.data<fim),'valor_final',sum(m.qtd*m.custo) filter (where m.data<fim),
       'entradas',coalesce(sum(m.qtd) filter (where m.data>=ini and m.data<fim and m.qtd>0),0),'saidas',coalesce(-sum(m.qtd) filter (where m.data>=ini and m.data<fim and m.qtd<0),0)) x
     from _m m group by m.empresa,m.op,m.local,m.tipo_local,m.conta having sum(m.qtd) filter (where m.data<fim)<>0 or sum(m.qtd) filter (where m.data<ini)<>0) t),'[]'),
  'movimentos',coalesce((select jsonb_agg(jsonb_build_object('op',op,'tipo',tipo,'lancamentos',n,'qtd',q,'valor',v) order by op,tipo) from (
     select op,tipo,count(*) n,sum(qtd) q,sum(qtd*custo) v from _m where data>=ini and data<fim group by 1,2) z),'[]'),
  'transito_valor',coalesce((select sum(i.qtd*coalesce(c.custo,0)) from fl_remessa_itens i join fl_remessas r on r.id=i.remessa_id left join _c c on c.produto_id=i.produto_id where r.status='em_transito'),0),
  'parados',coalesce((select jsonb_agg(x) from (
     select jsonb_build_object('op',s.op,'produto',p.nome,'sku',p.sku,'local',s.local,'qtd',s.q,'valor',s.q*coalesce(c.custo,0),'ultima_mov',s.ult,'dias',(fim::date-s.ult::date)) x
     from (select produto_id,op,local,sum(qtd) q,max(data) ult from _m where data<fim group by 1,2,3 having sum(qtd)>0 and max(data)<fim-interval '30 days') s
     join fl_produtos p on p.id=s.produto_id left join _c c on c.produto_id=s.produto_id order by s.q*coalesce(c.custo,0) desc limit 15) t),'[]'),
  'ajustes',coalesce((select jsonb_agg(jsonb_build_object('op',op,'data',data,'produto',(select nome from fl_produtos where id=produto_id),'local',local,'tipo',tipo,'qtd',qtd,'valor',qtd*custo,'motivo',documento,'responsavel',responsavel) order by data)
     from _m where data>=ini and data<fim and tipo in ('ajuste','perda','consumo_interno')),'[]'),
  'alteracoes_custo',coalesce((select jsonb_agg(jsonb_build_object('em',a.em,'usuario',a.usuario_nome,'produto',a.depois->>'nome','campo',k,'de',a.antes->k,'para',a.depois->k) order by a.em)
     from fl_auditoria a, jsonb_object_keys(fl_audit_campos(a.antes,a.depois)) k where a.tabela='fl_produtos' and a.operacao='UPDATE' and a.em>=ini and a.em<fim and k in ('custo_aquisicao','preco_venda')),'[]'),
  'divergencias_remessa',coalesce((select jsonb_agg(jsonb_build_object('numero',r.numero,'produto',p.nome,'enviado',i.qtd,'recebido',i.qtd_recebida,'perda',i.qtd_perda,
       'pendente',i.qtd-coalesce(i.qtd_recebida,0)-i.qtd_conferida_depois-i.qtd_perda))
     from fl_remessa_itens i join fl_remessas r on r.id=i.remessa_id join fl_produtos p on p.id=i.produto_id
     where r.status='divergente' and i.qtd-coalesce(i.qtd_recebida,0)-i.qtd_conferida_depois-i.qtd_perda<>0),'[]'),
  'recebido_nao_despachado',(select jsonb_build_object('qtd',coalesce(sum(m.qtd),0),'valor',coalesce(sum(m.qtd*m.custo),0)) from _m m where m.op='roca' and m.tipo_local in ('deposito','loja') and m.data<fim and m.local ilike '%cuiab%'),

  -- 5. Auditoria por usuário
  'auditoria_usuarios',coalesce((select jsonb_agg(jsonb_build_object('usuario',u,'acoes',n,'inclusoes',i,'alteracoes',a,'exclusoes',d,'movimentos',mv) order by n desc) from (
     select coalesce(x.u,'—') u,sum(x.n) n,sum(x.i) i,sum(x.a) a,sum(x.d) d,sum(x.mv) mv from (
       select coalesce(usuario_nome,(select coalesce(nome,email) from fl_perfis where user_id=fl_auditoria.usuario),'sistema') u,count(*) n,count(*) filter (where operacao='INSERT') i,count(*) filter (where operacao='UPDATE') a,count(*) filter (where operacao='DELETE') d,0 mv
       from fl_auditoria where em>=ini and em<fim and tabela not in ('fl_mov','fl_mov_custo','fl_compra_itens','fl_remessa_itens','fl_venda_itens_custo') group by 1
       union all select responsavel,count(*),0,0,0,count(*) from _m where criado_em>=ini and criado_em<fim group by 1) x group by 1) z),'[]'),
  'auditoria_eventos',coalesce((select jsonb_agg(jsonb_build_object('em',em,'usuario',coalesce(usuario_nome,(select coalesce(nome,email) from fl_perfis where user_id=a.usuario),'sistema'),'tabela',tabela,'acao',lower(operacao),'registro',registro,
       'resumo',coalesce(resumo,depois->>'nome',antes->>'nome',depois->>'descricao',antes->>'descricao',''),'campos',case when operacao='UPDATE' then (select jsonb_agg(k) from jsonb_object_keys(fl_audit_campos(antes,depois)) k) end) order by em)
     from (select * from fl_auditoria where em>=ini and em<fim and tabela not in ('fl_mov_custo','fl_venda_itens_custo','fl_compra_itens','fl_remessa_itens')
           and (operacao in ('UPDATE','DELETE') or tabela in ('fl_produtos','fl_fornecedores','fl_compras','fl_lancamentos','fl_perfis','fl_rel_destinatarios')) order by em limit 300) a),'[]'),
  'cancelamentos',coalesce((select jsonb_agg(jsonb_build_object('em',cancelado_em,'por',cancelado_por,'motivo',motivo_cancelamento,'valor',valor_bruto-desconto)) from fl_vendas where cancelado_em>=ini and cancelado_em<fim),'[]'),

  -- vendas e financeiro
  'vendas',coalesce((select jsonb_agg(jsonb_build_object('op',op,'canal',canal,'vendas',n,'total',t,'garrafas_ou_un',q,'custo',cu)) from (
     select e.operacao op,v.canal,count(distinct v.id) n,sum(i.qtd*i.preco_unit-i.desconto) t,sum(i.qtd) q,sum(i.qtd*coalesce(ic.custo_unit,c.custo,0)) cu
     from fl_vendas v join fl_empresas e on e.id=v.empresa_id join fl_venda_itens i on i.venda_id=v.id left join fl_venda_itens_custo ic on ic.item_id=i.id left join _c c on c.produto_id=i.produto_id
     where v.data_venda>=ini and v.data_venda<fim and v.status='concluida' and v.duplicada_de is null group by 1,2) z),'[]'),
  'baixo_giro',case when exists(select 1 from fl_vendas where data_venda>=fim-interval '30 days' and data_venda<fim) then coalesce((select jsonb_agg(x) from (
     select jsonb_build_object('op',s.op,'produto',p.nome,'qtd',s.q,'valor',s.q*coalesce(c.custo,0)) x
     from (select produto_id,op,sum(qtd) q from _m where data<fim group by 1,2 having sum(qtd)>0) s join fl_produtos p on p.id=s.produto_id left join _c c on c.produto_id=s.produto_id
     where not exists(select 1 from fl_venda_itens vi join fl_vendas v on v.id=vi.venda_id where vi.produto_id=s.produto_id and v.data_venda>=fim-interval '30 days' and v.data_venda<fim)
     order by s.q*coalesce(c.custo,0) desc limit 10) t),'[]') else null end,
  'financeiro',(select jsonb_build_object(
       'pago',coalesce(sum(coalesce(valor_pago,valor)) filter (where tipo='pagar' and data_pagamento between p_de and p_ate and status in ('pago','parcial')),0),
       'recebido',coalesce(sum(coalesce(valor_pago,valor)) filter (where tipo='receber' and data_pagamento between p_de and p_ate and status in ('pago','parcial')),0),
       'a_pagar_aberto',coalesce(sum(case when status='parcial' then valor-coalesce(valor_pago,0) else valor end) filter (where tipo='pagar' and status in ('aberto','parcial')),0),
       'a_pagar_vencido',coalesce(sum(case when status='parcial' then valor-coalesce(valor_pago,0) else valor end) filter (where tipo='pagar' and status in ('aberto','parcial') and vencimento<p_ate),0),
       'a_pagar_7d',coalesce(sum(case when status='parcial' then valor-coalesce(valor_pago,0) else valor end) filter (where tipo='pagar' and status in ('aberto','parcial') and vencimento between p_ate and p_ate+7),0),
       'maiores_abertos',(select jsonb_agg(jsonb_build_object('descricao',descricao,'parceiro',parceiro,'valor',case when status='parcial' then valor-coalesce(valor_pago,0) else valor end,'vencimento',vencimento) order by valor desc)
          from (select * from fl_lancamentos where tipo='pagar' and status in ('aberto','parcial') order by valor desc limit 5) z))
     from fl_lancamentos),

  -- comparativo com o período anterior (mesmo tamanho)
  'anterior',jsonb_build_object('de',p_de-dias,'ate',p_de-1,
     'entradas_valor',(select coalesce(sum(ri.qtd*coalesce(i.custo_unit,0)),0) from fl_compra_receb cr join fl_compra_receb_itens ri on ri.receb_id=cr.id join fl_compra_itens i on i.id=ri.item_id where cr.data between p_de-dias and p_de-1),
     'entradas_qtd',(select coalesce(sum(ri.qtd),0) from fl_compra_receb cr join fl_compra_receb_itens ri on ri.receb_id=cr.id where cr.data between p_de-dias and p_de-1),
     'vendas_valor',(select coalesce(sum(valor_bruto-desconto),0) from fl_vendas where data_venda>=pini and data_venda<ini and status='concluida' and duplicada_de is null),
     'vendas_n',(select count(*) from fl_vendas where data_venda>=pini and data_venda<ini and status='concluida' and duplicada_de is null),
     'estoque_valor_final',(select coalesce(sum(qtd*custo),0) from _m where data<ini),
     'full_unidades',(select coalesce(sum(i.qtd),0) from fl_remessa_itens i join fl_remessas r on r.id=i.remessa_id where r.tipo='full' and r.saida_em>=pini and r.saida_em<ini),
     'pago',(select coalesce(sum(coalesce(valor_pago,valor)),0) from fl_lancamentos where tipo='pagar' and data_pagamento between p_de-dias and p_de-1 and status in ('pago','parcial')))
  );
  return r;
end $$;

revoke execute on function fl_relatorio_periodo(date,date) from anon;

-- ---------- 4. Agendador (só age quando a automação estiver ativa e houver API configurada) ----------
-- Requer as extensões pg_cron e pg_net (Supabase → Database → Extensions; o comando abaixo tenta ligar).
do $$ begin
  create extension if not exists pg_net with schema extensions;
  create extension if not exists pg_cron with schema extensions;
  perform cron.unschedule('fl-relatorio-whatsapp') where exists(select 1 from cron.job where jobname='fl-relatorio-whatsapp');
  perform cron.schedule('fl-relatorio-whatsapp','*/15 * * * *',
    $c$select net.http_post(url:='https://rxqlkfzsvoqydqqzffih.supabase.co/functions/v1/fl-relatorio',
       headers:=jsonb_build_object('content-type','application/json','x-fl-cron',(select segredo from public.fl_rel_segredo where id=1)),
       body:='{"acao":"agendado"}'::jsonb)$c$);
exception when others then raise notice 'Agendador não configurado: %', sqlerrm; end $$;
