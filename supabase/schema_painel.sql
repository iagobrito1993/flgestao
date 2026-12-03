-- =====================================================================
-- FL Gestão — Parte 8: Painel geral (Roca Imports + FL Adega). Rodar depois de schema_correcoes.sql. Idempotente.
-- Uma chamada devolve tudo agregado no banco (estoque, entradas, remessas e vendas do período).
-- Acesso: administrador ou financeiro (cada operação só para quem tem acesso a ela).
-- =====================================================================
create or replace function fl_painel(p_de date, p_ate date) returns jsonb
language plpgsql security definer set search_path=public as $$
declare ini timestamptz:=(p_de::timestamp at time zone 'America/Sao_Paulo'); fim timestamptz:=((p_ate+1)::timestamp at time zone 'America/Sao_Paulo');
  hoje date:=(now() at time zone 'America/Sao_Paulo')::date; vr boolean; va boolean; r jsonb:='{}'; a jsonb:='{}';
begin
  vr:=fl_master() or fl_pode_fin('roca'); va:=fl_master() or fl_pode_fin('adega');
  if not (vr or va) then raise exception 'Sem permissão'; end if;

  -- custo médio por produto e operação (entradas com custo)
  create temp table if not exists _cm(produto_id uuid primary key, custo numeric) on commit drop; truncate _cm;
  insert into _cm select m.produto_id, sum(m.qtd*c.custo_unit)/nullif(sum(m.qtd),0)
    from fl_mov m join fl_mov_custo c on c.mov_id=m.id where m.qtd>0 group by 1;

  if vr then
    r:=jsonb_build_object(
      'locais',coalesce((select jsonb_agg(x order by x->>'local') from (
         select jsonb_build_object('local',l.nome,'tipo',l.tipo,'unidades',sum(m.qtd),'skus',count(distinct m.produto_id) filter (where true),
           'valor',sum(m.qtd*coalesce(cm.custo,p.custo_aquisicao,0))) x
         from fl_mov m join fl_locais l on l.id=m.local_id join fl_empresas e on e.id=l.empresa_id and e.operacao='roca'
         join fl_produtos p on p.id=m.produto_id left join _cm cm on cm.produto_id=m.produto_id
         group by l.id,l.nome,l.tipo having sum(m.qtd)<>0) t),'[]'),
      'top_valor',coalesce((select jsonb_agg(x) from (
         select jsonb_build_object('sku',p.sku,'nome',p.nome,'qtd',s.q,'custo',coalesce(cm.custo,p.custo_aquisicao),'valor',s.q*coalesce(cm.custo,p.custo_aquisicao,0)) x
         from (select m.produto_id,sum(m.qtd) q from fl_mov m join fl_locais l on l.id=m.local_id join fl_empresas e on e.id=l.empresa_id and e.operacao='roca' group by 1 having sum(m.qtd)>0) s
         join fl_produtos p on p.id=s.produto_id left join _cm cm on cm.produto_id=s.produto_id
         order by s.q*coalesce(cm.custo,p.custo_aquisicao,0) desc limit 10) t),'[]'),
      'sem_custo',(select count(*) from fl_produtos p where p.operacao='roca' and p.ativo and p.custo_aquisicao is null and not exists(select 1 from _cm where produto_id=p.id)),
      'produtos',(select count(*) from fl_produtos where operacao='roca' and ativo),
      'remessas',coalesce((select jsonb_object_agg(status,n) from (select status,count(*) n from fl_remessas group by 1) t),'{}'),
      'entradas',(select jsonb_build_object('compras',count(distinct c.id),'unidades',coalesce(sum(ri.qtd),0),'valor',coalesce(sum(ri.qtd*coalesce(i.custo_unit,0)),0))
         from fl_compra_receb cr join fl_compras c on c.id=cr.compra_id join fl_empresas e on e.id=c.empresa_id and e.operacao='roca'
         join fl_compra_receb_itens ri on ri.receb_id=cr.id join fl_compra_itens i on i.id=ri.item_id where cr.data between p_de and p_ate),
      'ultimas_entradas',coalesce((select jsonb_agg(x) from (
         select jsonb_build_object('id',c.id,'data',c.data,'documento',c.documento,'fornecedor',c.fornecedor,'unidades',sum(i.qtd),'valor',sum(i.qtd*coalesce(i.custo_unit,0)),'status',c.status) x
         from fl_compras c join fl_empresas e on e.id=c.empresa_id and e.operacao='roca' join fl_compra_itens i on i.compra_id=c.id
         group by c.id order by c.data desc,c.id desc limit 6) t),'[]'),
      'vendas',(select jsonb_build_object('pedidos',count(*),'bruto',coalesce(sum(v.valor_bruto-v.desconto),0),'liquido',coalesce(sum(v.valor_liquido_previsto),0),
           'por_canal',coalesce((select jsonb_object_agg(canal,t) from (select v2.canal,sum(v2.valor_bruto-v2.desconto) t from fl_vendas v2 join fl_empresas e2 on e2.id=v2.empresa_id and e2.operacao='roca'
              where v2.data_venda>=ini and v2.data_venda<fim and v2.status<>'cancelada' and v2.duplicada_de is null group by 1) z),'{}'))
         from fl_vendas v join fl_empresas e on e.id=v.empresa_id and e.operacao='roca'
         where v.data_venda>=ini and v.data_venda<fim and v.status<>'cancelada' and v.duplicada_de is null));
  end if;

  if va then
    a:=jsonb_build_object(
      'estoque',(select jsonb_build_object('garrafas',coalesce(sum(greatest(x.fisico,0)),0),'rotulos',count(*) filter (where x.fisico>0),'cadastrados',count(*),
          'valor_custo',coalesce(sum(greatest(x.fisico,0)*coalesce(x.custo,0)),0),'valor_venda',coalesce(sum(greatest(x.fisico,0)*coalesce(x.preco_venda,0)),0),
          'zerados',count(*) filter (where x.fisico<=0),'baixos',count(*) filter (where x.fisico>0 and x.estoque_minimo is not null and x.fisico<=x.estoque_minimo),
          'sem_preco',count(*) filter (where x.preco_venda is null),'sem_foto',count(*) filter (where x.foto_url is null))
         from (select p.id,p.preco_venda,p.estoque_minimo,p.foto_url,coalesce(cm.custo,p.custo_aquisicao) custo,
                 coalesce((select sum(m.qtd) from fl_mov m join fl_locais l on l.id=m.local_id join fl_empresas e on e.id=l.empresa_id and e.operacao='adega' where m.produto_id=p.id),0) fisico
               from fl_produtos p left join _cm cm on cm.produto_id=p.id where p.operacao='adega' and p.ativo) x),
      'por_tipo',coalesce((select jsonb_agg(jsonb_build_object('tipo',t,'garrafas',g,'valor',v) order by g desc) from (
          select coalesce(p.tipo_vinho,'Sem tipo') t,sum(m.qtd) g,sum(m.qtd*coalesce(cm.custo,p.custo_aquisicao,0)) v
          from fl_mov m join fl_locais l on l.id=m.local_id join fl_empresas e on e.id=l.empresa_id and e.operacao='adega'
          join fl_produtos p on p.id=m.produto_id left join _cm cm on cm.produto_id=p.id group by 1 having sum(m.qtd)>0) z),'[]'),
      'top_estoque',coalesce((select jsonb_agg(x) from (
          select jsonb_build_object('sku',p.sku,'nome',p.nome,'foto',p.foto_url,'qtd',s.q,'custo',coalesce(cm.custo,p.custo_aquisicao),'preco',p.preco_venda) x
          from (select m.produto_id,sum(m.qtd) q from fl_mov m join fl_locais l on l.id=m.local_id join fl_empresas e on e.id=l.empresa_id and e.operacao='adega' group by 1 having sum(m.qtd)>0) s
          join fl_produtos p on p.id=s.produto_id left join _cm cm on cm.produto_id=s.produto_id order by s.q*coalesce(cm.custo,p.custo_aquisicao,0) desc limit 8) t),'[]'),
      'vendas',(select jsonb_build_object('vendas',count(*),'faturamento',coalesce(sum(v.valor_bruto-v.desconto),0),'desconto',coalesce(sum(v.desconto),0),
           'hoje_vendas',count(*) filter (where (v.data_venda at time zone 'America/Sao_Paulo')::date=hoje),
           'hoje_fat',coalesce(sum(v.valor_bruto-v.desconto) filter (where (v.data_venda at time zone 'America/Sao_Paulo')::date=hoje),0))
         from fl_vendas v join fl_empresas e on e.id=v.empresa_id and e.operacao='adega' where v.data_venda>=ini and v.data_venda<fim and v.status='concluida'),
      'itens',(select jsonb_build_object('garrafas',coalesce(sum(i.qtd),0),'receita',coalesce(sum(i.qtd*i.preco_unit-i.desconto),0),
           'custo',coalesce(sum(i.qtd*coalesce(ic.custo_unit,cm.custo,p.custo_aquisicao,0)),0),'sem_custo',count(*) filter (where coalesce(ic.custo_unit,cm.custo,p.custo_aquisicao) is null))
         from fl_venda_itens i join fl_vendas v on v.id=i.venda_id join fl_empresas e on e.id=v.empresa_id and e.operacao='adega'
         left join fl_venda_itens_custo ic on ic.item_id=i.id left join fl_produtos p on p.id=i.produto_id left join _cm cm on cm.produto_id=i.produto_id
         where v.data_venda>=ini and v.data_venda<fim and v.status='concluida'),
      'por_forma',coalesce((select jsonb_agg(jsonb_build_object('forma',f,'vendas',n,'total',t) order by t desc) from (
          select coalesce(v.forma_pagamento,'—') f,count(*) n,sum(v.valor_bruto-v.desconto) t from fl_vendas v join fl_empresas e on e.id=v.empresa_id and e.operacao='adega'
          where v.data_venda>=ini and v.data_venda<fim and v.status='concluida' group by 1) z),'[]'),
      'por_dia',coalesce((select jsonb_agg(jsonb_build_object('dia',d,'total',t,'vendas',n) order by d) from (
          select (v.data_venda at time zone 'America/Sao_Paulo')::date d,sum(v.valor_bruto-v.desconto) t,count(*) n from fl_vendas v join fl_empresas e on e.id=v.empresa_id and e.operacao='adega'
          where v.data_venda>=ini and v.data_venda<fim and v.status='concluida' group by 1) z),'[]'),
      'top_vendidos',coalesce((select jsonb_agg(x) from (
          select jsonb_build_object('nome',coalesce(p.nome,i.descricao),'foto',p.foto_url,'qtd',sum(i.qtd),'total',sum(i.qtd*i.preco_unit-i.desconto)) x
          from fl_venda_itens i join fl_vendas v on v.id=i.venda_id join fl_empresas e on e.id=v.empresa_id and e.operacao='adega' left join fl_produtos p on p.id=i.produto_id
          where v.data_venda>=ini and v.data_venda<fim and v.status='concluida' group by coalesce(p.nome,i.descricao),p.foto_url order by sum(i.qtd) desc limit 8) t),'[]'),
      'entradas',(select jsonb_build_object('compras',count(distinct c.id),'garrafas',coalesce(sum(ri.qtd),0),'valor',coalesce(sum(ri.qtd*coalesce(i.custo_unit,0)),0))
         from fl_compra_receb cr join fl_compras c on c.id=cr.compra_id join fl_empresas e on e.id=c.empresa_id and e.operacao='adega'
         join fl_compra_receb_itens ri on ri.receb_id=cr.id join fl_compra_itens i on i.id=ri.item_id where cr.data between p_de and p_ate));
  end if;
  return jsonb_build_object('de',p_de,'ate',p_ate,'roca',case when vr then r end,'adega',case when va then a end,'gerado_em',now());
end $$;
