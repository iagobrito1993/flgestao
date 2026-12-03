-- =====================================================================
-- FL Gestão — Parte 9: Relatório diário (tudo o que foi feito no dia). Rodar depois de schema_painel.sql. Idempotente.
-- Uma chamada devolve o dia inteiro: estoque, entradas, vendas, remessas, cadastros, ajustes e financeiro.
-- Acesso: administrador (e financeiro, só as operações dele).
-- =====================================================================
create or replace function fl_relatorio_dia(p_dia date) returns jsonb
language plpgsql security definer set search_path=public as $$
declare ini timestamptz:=(p_dia::timestamp at time zone 'America/Sao_Paulo'); fim timestamptz:=((p_dia+1)::timestamp at time zone 'America/Sao_Paulo');
  ops text[]; r jsonb;
begin
  if fl_master() then ops:=array['roca','adega'];
  else ops:=array(select o from unnest(array['roca','adega']) o where fl_pode_fin(o)); end if;
  if coalesce(array_length(ops,1),0)=0 then raise exception 'Sem permissão'; end if;

  create temp table if not exists _cmr(produto_id uuid primary key, custo numeric) on commit drop; truncate _cmr;
  insert into _cmr select m.produto_id, sum(m.qtd*c.custo_unit)/nullif(sum(m.qtd),0) from fl_mov m join fl_mov_custo c on c.mov_id=m.id where m.qtd>0 group by 1;

  r:=jsonb_build_object('dia',p_dia,'operacoes',to_jsonb(ops),'gerado_em',now(),
   -- movimentações de estoque registradas no dia, por operação e tipo
   'mov_resumo',coalesce((select jsonb_agg(x order by x->>'op',x->>'tipo') from (
      select jsonb_build_object('op',e.operacao,'tipo',m.tipo,'lancamentos',count(*),'qtd',sum(m.qtd),'valor',sum(m.qtd*coalesce(cm.custo,p.custo_aquisicao,0))) x
      from fl_mov m join fl_locais l on l.id=m.local_id join fl_empresas e on e.id=l.empresa_id join fl_produtos p on p.id=m.produto_id left join _cmr cm on cm.produto_id=m.produto_id
      where m.criado_em>=ini and m.criado_em<fim and e.operacao=any(ops) group by e.operacao,m.tipo) t),'[]'),
   'ajustes',coalesce((select jsonb_agg(x order by x->>'hora') from (
      select jsonb_build_object('hora',to_char(m.criado_em at time zone 'America/Sao_Paulo','HH24:MI'),'op',e.operacao,'tipo',m.tipo,'produto',p.nome,'sku',p.sku,'local',l.nome,'qtd',m.qtd,'motivo',m.documento,'obs',m.obs,'responsavel',m.responsavel) x
      from fl_mov m join fl_locais l on l.id=m.local_id join fl_empresas e on e.id=l.empresa_id join fl_produtos p on p.id=m.produto_id
      where m.criado_em>=ini and m.criado_em<fim and e.operacao=any(ops) and m.tipo in ('ajuste','perda','consumo_interno','saldo_inicial')) t),'[]'),
   -- entradas de mercadoria lançadas no dia
   'entradas',coalesce((select jsonb_agg(x order by x->>'hora') from (
      select jsonb_build_object('id',c.id,'hora',to_char(c.criado_em at time zone 'America/Sao_Paulo','HH24:MI'),'op',e.operacao,'fornecedor',c.fornecedor,'documento',c.documento,'local',l.nome,
        'itens',count(i.id),'unidades',sum(i.qtd),'bonificadas',sum(i.qtd_bonificada),'valor',sum(i.qtd*coalesce(i.custo_unit,0)),'status',c.status,
        'por',(select coalesce(nome,email) from fl_perfis where user_id=c.criado_por)) x
      from fl_compras c join fl_empresas e on e.id=c.empresa_id join fl_locais l on l.id=c.local_id join fl_compra_itens i on i.compra_id=c.id
      where c.criado_em>=ini and c.criado_em<fim and e.operacao=any(ops) group by c.id,e.operacao,l.nome) t),'[]'),
   -- recebimentos de entregas pendentes (compras de outros dias)
   'recebimentos',coalesce((select jsonb_agg(jsonb_build_object('compra',c.id,'fornecedor',c.fornecedor,'documento',cr.documento,'unidades',(select sum(qtd) from fl_compra_receb_itens where receb_id=cr.id),'por',cr.responsavel_nome))
      from fl_compra_receb cr join fl_compras c on c.id=cr.compra_id join fl_empresas e on e.id=c.empresa_id
      where cr.data=p_dia and c.criado_em<ini and e.operacao=any(ops)),'[]'),
   -- vendas
   'vendas',coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('op',e.operacao,'canal',v.canal,'vendas',count(*) filter (where v.status<>'cancelada'),'total',coalesce(sum(v.valor_bruto-v.desconto) filter (where v.status<>'cancelada'),0),
        'desconto',coalesce(sum(v.desconto) filter (where v.status<>'cancelada'),0),'canceladas',count(*) filter (where v.status='cancelada')) x
      from fl_vendas v join fl_empresas e on e.id=v.empresa_id where v.data_venda>=ini and v.data_venda<fim and v.duplicada_de is null and e.operacao=any(ops) group by e.operacao,v.canal) t),'[]'),
   'vendas_forma',coalesce((select jsonb_agg(jsonb_build_object('forma',f,'vendas',n,'total',t) order by t desc) from (
      select coalesce(v.forma_pagamento,'—') f,count(*) n,sum(v.valor_bruto-v.desconto) t from fl_vendas v join fl_empresas e on e.id=v.empresa_id
      where v.data_venda>=ini and v.data_venda<fim and v.status='concluida' and v.canal='loja' and e.operacao=any(ops) group by 1) z),'[]'),
   'vendas_operador',coalesce((select jsonb_agg(jsonb_build_object('operador',o,'vendas',n,'total',t) order by t desc) from (
      select coalesce(v.operador_nome,'—') o,count(*) n,sum(v.valor_bruto-v.desconto) t from fl_vendas v join fl_empresas e on e.id=v.empresa_id
      where v.data_venda>=ini and v.data_venda<fim and v.status='concluida' and v.canal='loja' and e.operacao=any(ops) group by 1) z),'[]'),
   'vendas_itens',coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('op',e.operacao,'produto',coalesce(p.nome,i.descricao),'qtd',sum(i.qtd),'total',sum(i.qtd*i.preco_unit-i.desconto),
        'custo',sum(i.qtd*coalesce(ic.custo_unit,cm.custo,p.custo_aquisicao,0))) x
      from fl_venda_itens i join fl_vendas v on v.id=i.venda_id join fl_empresas e on e.id=v.empresa_id left join fl_produtos p on p.id=i.produto_id
      left join fl_venda_itens_custo ic on ic.item_id=i.id left join _cmr cm on cm.produto_id=i.produto_id
      where v.data_venda>=ini and v.data_venda<fim and v.status='concluida' and v.duplicada_de is null and e.operacao=any(ops)
      group by e.operacao,coalesce(p.nome,i.descricao) order by sum(i.qtd) desc limit 30) t),'[]'),
   'cancelamentos',coalesce((select jsonb_agg(jsonb_build_object('hora',to_char(v.cancelado_em at time zone 'America/Sao_Paulo','HH24:MI'),'total',v.valor_bruto-v.desconto,'por',v.cancelado_por,'motivo',v.motivo_cancelamento))
      from fl_vendas v join fl_empresas e on e.id=v.empresa_id where v.cancelado_em>=ini and v.cancelado_em<fim and e.operacao=any(ops)),'[]'),
   -- remessas da Roca (criadas, separadas, despachadas e recebidas no dia)
   'remessas',case when 'roca'=any(ops) then coalesce((select jsonb_agg(jsonb_build_object('numero',numero,'tipo',tipo,'status',status,
        'eventos',array_remove(array[case when criado_em>=ini and criado_em<fim then 'criada' end,case when separada_em>=ini and separada_em<fim then 'separada' end,
          case when saida_em>=ini and saida_em<fim then 'despachada' end,case when recebida_em>=ini and recebida_em<fim then 'recebida' end],null),
        'unidades',(select sum(qtd) from fl_remessa_itens where remessa_id=r.id),'por',responsavel_nome))
      from fl_remessas r where (criado_em>=ini and criado_em<fim) or (separada_em>=ini and separada_em<fim) or (saida_em>=ini and saida_em<fim) or (recebida_em>=ini and recebida_em<fim)),'[]') else '[]'::jsonb end,
   -- cadastros novos
   'produtos_novos',coalesce((select jsonb_agg(jsonb_build_object('op',operacao,'sku',sku,'nome',nome,'preco',preco_venda) order by operacao,nome)
      from fl_produtos where criado_em>=ini and criado_em<fim and operacao=any(ops)),'[]'),
   'fornecedores_novos',coalesce((select jsonb_agg(jsonb_build_object('nome',nome,'cnpj',cnpj,'cidade',cidade,'uf',uf)) from fl_fornecedores where criado_em>=ini and criado_em<fim),'[]'),
   -- financeiro
   'fin_lancados',coalesce((select jsonb_agg(jsonb_build_object('tipo',l.tipo,'op',e.operacao,'categoria',l.categoria,'descricao',l.descricao,'parceiro',l.parceiro,'valor',l.valor,'status',l.status,'vencimento',l.vencimento) order by l.id)
      from fl_lancamentos l left join fl_empresas e on e.id=l.empresa_id where l.criado_em>=ini and l.criado_em<fim and coalesce(e.operacao,'roca')=any(ops)),'[]'),
   'fin_pagos',(select jsonb_build_object('pagamentos',count(*) filter (where l.tipo='pagar'),'pago',coalesce(sum(coalesce(l.valor_pago,l.valor)) filter (where l.tipo='pagar'),0),
        'recebimentos',count(*) filter (where l.tipo='receber'),'recebido',coalesce(sum(coalesce(l.valor_pago,l.valor)) filter (where l.tipo='receber'),0))
      from fl_lancamentos l left join fl_empresas e on e.id=l.empresa_id where l.data_pagamento=p_dia and l.status in ('pago','parcial') and coalesce(e.operacao,'roca')=any(ops)),
   'fin_vencendo',(select jsonb_build_object('contas',count(*),'valor',coalesce(sum(case when l.status='parcial' then l.valor-coalesce(l.valor_pago,0) else l.valor end),0))
      from fl_lancamentos l left join fl_empresas e on e.id=l.empresa_id where l.tipo='pagar' and l.status in ('aberto','parcial') and l.vencimento<=p_dia+7 and coalesce(e.operacao,'roca')=any(ops)),
   -- fotografia do estoque no fim do dia
   'estoque',coalesce((select jsonb_object_agg(op,jsonb_build_object('unidades',u,'valor',v,'produtos',n)) from (
      select e.operacao op,sum(m.qtd) u,sum(m.qtd*coalesce(cm.custo,p.custo_aquisicao,0)) v,count(distinct m.produto_id) n
      from fl_mov m join fl_locais l on l.id=m.local_id join fl_empresas e on e.id=l.empresa_id join fl_produtos p on p.id=m.produto_id left join _cmr cm on cm.produto_id=m.produto_id
      where m.data<fim and e.operacao=any(ops) and l.tipo<>'espelho' group by e.operacao) z),'{}'));
  return r;
end $$;
