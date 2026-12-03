-- =====================================================================
-- FL Gestão — Parte 5: estoque separado da FL Adega (só vinhos)
-- (rodar depois de schema_bonificacao.sql). Idempotente.
-- Cada produto pertence a UMA operação: 'roca' ou 'adega'. Telas, PDV, recebimento e
-- busca por código de barras só enxergam os produtos da própria operação.
-- =====================================================================
alter table fl_produtos add column if not exists operacao text not null default 'roca' check (operacao in ('roca','adega'));
create index if not exists fl_produtos_op on fl_produtos(operacao);
-- vinhos já cadastrados (campos de vinho, preço de balcão sem estoque na Roca, ou já movimentados na loja) passam para a Adega
update fl_produtos p set operacao='adega' where operacao='roca' and (
  tipo_vinho is not null or uva is not null or safra is not null
  or exists(select 1 from fl_mov m join fl_locais l on l.id=m.local_id join fl_empresas e on e.id=l.empresa_id where m.produto_id=p.id and e.operacao='adega')
  or (preco_venda is not null and not exists(select 1 from fl_mov m join fl_locais l on l.id=m.local_id join fl_empresas e on e.id=l.empresa_id where m.produto_id=p.id and e.operacao='roca')));

-- Produto com movimentação não troca de operação (o estoque ficaria no lugar errado)
create or replace function fl_produto_op_trg() returns trigger language plpgsql as $$
begin
  if new.operacao is distinct from old.operacao and exists(select 1 from fl_mov where produto_id=new.id) then
    raise exception 'Este produto já tem movimentação de estoque: não pode mudar de operação (Roca ↔ FL Adega)'; end if;
  return new;
end $$;
drop trigger if exists fl_produto_op on fl_produtos;
create trigger fl_produto_op before update of operacao on fl_produtos for each row execute function fl_produto_op_trg();

-- Quem mexe no estoque de cada operação: Roca = perfis da Roca; Adega = administrador
create or replace function fl_pode_estoque_op(p_op text) returns boolean language sql stable security definer set search_path=public as $$
  select case when p_op='adega' then fl_master() else fl_pode_roca() end
$$;
create or replace function fl_ve_estoque_adega() returns boolean language sql stable security definer set search_path=public as $$
  select fl_master() or fl_pode_pdv() or fl_pode_fin('adega')
$$;

-- fornecedores: o administrador (Adega) também cadastra
drop policy if exists w on fl_fornecedores;
create policy w on fl_fornecedores for all using (fl_pode_roca() or fl_master() or fl_tem('compras','financeiro')) with check (fl_pode_roca() or fl_master() or fl_tem('compras','financeiro'));

-- PDV: só vinhos da Adega
create or replace function fl_pdv_produtos(p_local int) returns table(produto_id uuid, sku text, ean text, nome text, preco numeric, disponivel numeric,
  tipo_vinho text, uva text, safra int, volume_ml int)
language sql stable security definer set search_path=public as $$
  select p.id,p.sku,p.ean,p.nome,p.preco_venda,fl_saldo_fisico(p_local,p.id),p.tipo_vinho,p.uva,p.safra,p.volume_ml
  from fl_produtos p where fl_pode_pdv() and p.ativo and not p.eh_kit and p.operacao='adega'
  order by p.nome
$$;

-- Estoque da Roca: só produtos da Roca
create or replace function fl_estoque_roca() returns table(produto_id uuid, sku text, descricao text, unidade text, local_id int, local text,
  tipo_local text, conta text, fisico numeric, reservado numeric, disponivel numeric, em_transito numeric, pendente_conferencia numeric)
language sql stable security definer set search_path=public as $$
  with loc as (select l.* from fl_locais l join fl_empresas e on e.id=l.empresa_id where e.operacao='roca' and l.ativo),
  fis as (select m.produto_id,m.local_id,sum(m.qtd) q from fl_mov m join loc on loc.id=m.local_id group by 1,2),
  res as (select i.produto_id,r.origem_id local_id,sum(i.qtd) q from fl_remessa_itens i join fl_remessas r on r.id=i.remessa_id where r.status='separada' group by 1,2),
  tra as (select i.produto_id,r.destino_id local_id,sum(i.qtd) q from fl_remessa_itens i join fl_remessas r on r.id=i.remessa_id where r.status='em_transito' group by 1,2),
  pen as (select i.produto_id,r.destino_id local_id,sum(i.qtd-coalesce(i.qtd_recebida,0)-i.qtd_conferida_depois-i.qtd_perda) q
          from fl_remessa_itens i join fl_remessas r on r.id=i.remessa_id where r.status='divergente' group by 1,2),
  chaves as (select produto_id,local_id from fis union select produto_id,local_id from res union select produto_id,local_id from tra union select produto_id,local_id from pen)
  select k.produto_id,p.sku,p.nome,p.unidade,k.local_id,loc.nome,loc.tipo,(select apelido from fl_ml_contas where id=loc.ml_conta_id),
    coalesce(fis.q,0),coalesce(res.q,0),coalesce(fis.q,0)-coalesce(res.q,0),coalesce(tra.q,0),coalesce(pen.q,0)
  from chaves k join loc on loc.id=k.local_id join fl_produtos p on p.id=k.produto_id and p.operacao='roca'
  left join fis on fis.produto_id=k.produto_id and fis.local_id=k.local_id
  left join res on res.produto_id=k.produto_id and res.local_id=k.local_id
  left join tra on tra.produto_id=k.produto_id and tra.local_id=k.local_id
  left join pen on pen.produto_id=k.produto_id and pen.local_id=k.local_id
  where fl_pode_roca() or fl_pode_fin('roca')
  order by p.nome, loc.nome
$$;

-- Estoque da Adega: um registro por vinho (saldo na loja, preço, custo médio e valor)
create or replace function fl_estoque_adega() returns table(produto_id uuid, sku text, ean text, nome text, tipo_vinho text, uva text, safra int, volume_ml int,
  pais text, marca text, preco_venda numeric, custo numeric, fisico numeric, estoque_minimo numeric, ativo boolean, ultima_entrada timestamptz, ultima_venda timestamptz)
language sql stable security definer set search_path=public as $$
  with loc as (select l.id from fl_locais l join fl_empresas e on e.id=l.empresa_id where e.operacao='adega' and l.ativo),
  mv as (select m.produto_id,sum(m.qtd) q,max(m.data) filter (where m.qtd>0 and m.tipo in ('compra','bonificacao','transferencia_entrada','saldo_inicial')) ent,
           max(m.data) filter (where m.tipo='venda') ven from fl_mov m join loc on loc.id=m.local_id group by 1),
  cm as (select m.produto_id,sum(m.qtd*c.custo_unit)/nullif(sum(m.qtd),0) c from fl_mov m join loc on loc.id=m.local_id join fl_mov_custo c on c.mov_id=m.id where m.qtd>0 group by 1)
  select p.id,p.sku,p.ean,p.nome,p.tipo_vinho,p.uva,p.safra,p.volume_ml,p.pais,p.marca,p.preco_venda,
    case when fl_ve_custo() then coalesce(cm.c,p.custo_aquisicao) end,coalesce(mv.q,0),p.estoque_minimo,p.ativo,mv.ent,mv.ven
  from fl_produtos p left join mv on mv.produto_id=p.id left join cm on cm.produto_id=p.id
  where p.operacao='adega' and fl_ve_estoque_adega()
  order by p.nome
$$;

-- Ajuste de estoque da Adega (contagem/inventário, perda, quebra, consumo): só administrador
-- p: {"produto_id":"uuid","modo":"contagem"|"saida"|"entrada","qtd":10,"motivo":"Inventário","obs":"...","chave":"uuid"}
create or replace function fl_adega_ajuste(p jsonb) returns bigint language plpgsql security definer set search_path=public as $$
declare loc int; pid uuid:=(p->>'produto_id')::uuid; atual numeric; dif numeric; q numeric:=(p->>'qtd')::numeric; mid bigint; tp text; cu numeric;
begin
  if not fl_pode_estoque_op('adega') then raise exception 'Sem permissão'; end if;
  if (select operacao from fl_produtos where id=pid) is distinct from 'adega' then raise exception 'Produto não é da FL Adega'; end if;
  if coalesce(trim(p->>'motivo'),'')='' then raise exception 'Informe o motivo'; end if;
  if p->>'chave' is not null then select id into mid from fl_mov where origem='manual' and origem_ref='aj:'||(p->>'chave'); if mid is not null then return mid; end if; end if;
  select l.id into loc from fl_locais l join fl_empresas e on e.id=l.empresa_id where e.operacao='adega' and l.tipo='loja' and l.ativo order by l.id limit 1;
  if loc is null then raise exception 'Loja da FL Adega não cadastrada'; end if;
  if q is null or q<0 then raise exception 'Quantidade inválida'; end if;
  atual:=fl_saldo_fisico(loc,pid);
  dif:=case p->>'modo' when 'contagem' then q-atual when 'saida' then -q when 'entrada' then q else null end;
  if dif is null then raise exception 'Modo inválido'; end if;
  if dif=0 then raise exception 'A contagem é igual ao saldo atual (%): nada a ajustar', atual; end if;
  if atual+dif<0 then raise exception 'Saída maior que o saldo (%).', atual; end if;
  tp:=case when dif<0 and (p->>'motivo' ilike '%perda%' or p->>'motivo' ilike '%quebr%') then 'perda' when dif<0 and (p->>'motivo' ilike '%consumo%' or p->>'motivo' ilike '%degusta%') then 'consumo_interno' else 'ajuste' end;
  insert into fl_mov(produto_id,local_id,tipo,qtd,origem,origem_ref,documento,responsavel,obs)
  values (pid,loc,tp,dif,'manual','aj:'||coalesce(p->>'chave',gen_random_uuid()::text),trim(p->>'motivo'),fl_nome_usuario(),nullif(p->>'obs','')) returning id into mid;
  if dif>0 then cu:=(select custo from fl_estoque_adega() where produto_id=pid);
    if cu is not null then insert into fl_mov_custo(mov_id,custo_unit,confiavel,fonte) values (mid,cu,false,'Ajuste de estoque'); end if; end if;
  return mid;
end $$;

create or replace function fl_compra_receber(p_compra bigint, p_itens jsonb, p_data date default null, p_documento text default null,
  p_chave text default null, p_local int default null) returns bigint language plpgsql security definer set search_path=public as $$
declare c fl_compras; rid bigint; x jsonb; it fl_compra_itens; ja numeric; q numeric; mid bigint; cu numeric; tot numeric; rec numeric; loc int;
begin
  -- permissão conforme a operação da compra (Roca ou FL Adega)
  if p_chave is not null then select id into rid from fl_compra_receb where chave=p_chave; if rid is not null then return rid; end if; end if;
  select * into c from fl_compras where id=p_compra for update;
  if not fl_pode_estoque_op(fl_op_empresa(c.empresa_id)) then raise exception 'Sem permissão'; end if;
  if c.id is null then raise exception 'Compra não encontrada'; end if;
  if c.status in ('recebida','cancelada') then raise exception 'Compra já %', c.status; end if;
  loc:=coalesce(p_local,c.local_id);
  insert into fl_compra_receb(compra_id,data,local_id,documento,chave,responsavel_nome)
  values (p_compra,coalesce(p_data,current_date),loc,coalesce(p_documento,c.documento),p_chave,fl_nome_usuario()) returning id into rid;
  for x in select * from jsonb_array_elements(p_itens) loop
    q:=coalesce((x->>'qtd')::numeric,0); if q<=0 then continue; end if;
    select * into it from fl_compra_itens where id=(x->>'item_id')::bigint and compra_id=p_compra;
    if it.id is null then raise exception 'Item não pertence à compra'; end if;
    select coalesce(sum(ri.qtd),0) into ja from fl_compra_receb_itens ri where ri.item_id=it.id;
    if ja+q>it.qtd then raise exception 'Quantidade recebida (%) maior que a pendente (%) para o item', q, it.qtd-ja; end if;
    insert into fl_compra_receb_itens(receb_id,item_id,qtd) values (rid,it.id,q);
    insert into fl_mov(produto_id,local_id,data,tipo,qtd,origem,origem_ref,documento,responsavel)
    values (it.produto_id,loc,(coalesce(p_data,current_date)::timestamp+interval '12 hours'),'compra',q,'compra','cr:'||rid||':'||it.id,
            'Compra '||c.id||coalesce(' · doc '||coalesce(p_documento,c.documento),''),fl_nome_usuario()) returning id into mid;
    cu:=coalesce(it.custo_unit,(select custo_aquisicao from fl_produtos where id=it.produto_id));
    if cu is not null then insert into fl_mov_custo(mov_id,custo_unit,confiavel,fonte) values (mid,cu,true,'Compra '||c.id); end if;
  end loop;
  if not exists(select 1 from fl_compra_receb_itens where receb_id=rid) then raise exception 'Informe ao menos uma quantidade recebida'; end if;
  select sum(qtd) into tot from fl_compra_itens where compra_id=p_compra;
  select coalesce(sum(ri.qtd),0) into rec from fl_compra_receb_itens ri join fl_compra_itens i on i.id=ri.item_id where i.compra_id=p_compra;
  update fl_compras set status=case when rec>=tot then 'recebida' else 'parcial' end where id=p_compra;
  return rid;
end $$;

create or replace function fl_produto_garantir(p jsonb, p_custo numeric default null) returns uuid language plpgsql security definer set search_path=public as $$
declare op text:=coalesce(nullif(p->>'operacao',''),'roca'); pid uuid; s text:=nullif(upper(trim(coalesce(p->>'sku',''))),''); e text:=nullif(regexp_replace(coalesce(p->>'ean',''),'\D','','g'),''); base text; k int:=1;
begin
  if not fl_pode_estoque_op(op) then raise exception 'Sem permissão'; end if;
  if coalesce(trim(p->>'nome'),'')='' then raise exception 'Produto novo sem descrição'; end if;
  if e is not null then select id into pid from fl_produtos where ean=e and operacao=op limit 1; end if;
  if pid is null and s is not null then select id into pid from fl_produtos where upper(sku)=s and upper(trim(nome))=upper(trim(p->>'nome')) and operacao=op limit 1; end if;
  if pid is not null then return pid; end if;
  base:=coalesce(s,e,'P'||to_char(now(),'YYMMDDHH24MISS')); s:=base;
  while exists(select 1 from fl_produtos where upper(sku)=s) loop k:=k+1; s:=base||'-'||k; end loop;
  insert into fl_produtos(operacao,sku,nome,ean,unidade,ncm,marca,categoria,custo_aquisicao,tipo_vinho,uva,safra,volume_ml,pais,regiao,teor_alcoolico,preco_venda)
  values (op,s,trim(p->>'nome'),e,coalesce(nullif(upper(p->>'unidade'),''),'UN'),nullif(p->>'ncm',''),nullif(p->>'marca',''),nullif(p->>'categoria',''),
          case when fl_pode_custo() then p_custo end,nullif(p->>'tipo_vinho',''),nullif(p->>'uva',''),nullif(p->>'safra','')::int,nullif(p->>'volume_ml','')::int,
          nullif(p->>'pais',''),nullif(p->>'regiao',''),nullif(p->>'teor_alcoolico','')::numeric,case when fl_master() or fl_pode_custo() then nullif(p->>'preco_venda','')::numeric end)
  returning id into pid;
  return pid;
end $$;

create or replace function fl_compra_criar(p jsonb) returns bigint language plpgsql security definer set search_path=public as $$
declare op text; cid bigint; x jsonb; iid bigint; rec jsonb:='[]'; emp int; fid bigint; fdoc text; pid uuid; q numeric; r numeric;
begin
  op:=coalesce((select e.operacao from fl_locais l join fl_empresas e on e.id=l.empresa_id where l.id=(p->>'local_id')::int),'roca');
  if not fl_pode_estoque_op(op) then raise exception 'Sem permissão'; end if;
  if coalesce(trim(p->>'fornecedor'),'')='' then raise exception 'Informe o fornecedor'; end if;
  if jsonb_array_length(coalesce(p->'itens','[]'))=0 then raise exception 'Inclua ao menos um produto'; end if;
  if p->>'chave' is not null then select id into cid from fl_compras where chave=p->>'chave'; if cid is not null then return cid; end if; end if;
  fid:=fl_fornecedor_achar(coalesce(p->'fornecedor_dados','{}'::jsonb)||jsonb_build_object('id',p->>'fornecedor_id','nome',trim(p->>'fornecedor')));
  if fid is null then raise exception 'Fornecedor sem cadastro: cadastre o fornecedor antes de dar entrada'; end if;
  select nullif(cnpj,'') into fdoc from fl_fornecedores where id=fid;
  select empresa_id into emp from fl_locais where id=(p->>'local_id')::int;
  insert into fl_compras(empresa_id,fornecedor,fornecedor_id,documento,data,local_id,obs,chave,espelho_path,pedido)
  values (coalesce((p->>'empresa_id')::int,emp),trim(p->>'fornecedor'),fid,nullif(p->>'documento',''),coalesce((p->>'data')::date,current_date),
          (p->>'local_id')::int,nullif(p->>'obs',''),p->>'chave',nullif(p->>'espelho_path',''),nullif(p->>'pedido','')) returning id into cid;
  for x in select * from jsonb_array_elements(p->'itens') loop
    pid:=nullif(x->>'produto_id','')::uuid;
    if pid is null and x ? 'novo' then pid:=fl_produto_garantir((x->'novo')||jsonb_build_object('operacao',op),(x->>'custo_unit')::numeric); end if;
    if pid is null then raise exception 'Item sem produto'; end if;
    if (select operacao from fl_produtos where id=pid)<>op then raise exception 'O produto % é de outra operação (estoques separados)', (select nome from fl_produtos where id=pid); end if;
    q:=(x->>'qtd')::numeric; r:=coalesce((x->>'recebido')::numeric,0);
    if not coalesce(q>0,false) then raise exception 'Quantidade comprada inválida'; end if;
    select id into iid from fl_compra_itens where compra_id=cid and produto_id=pid;
    if iid is null then
      insert into fl_compra_itens(compra_id,produto_id,qtd,custo_unit,qtd_bonificada,custo_nota)
      values (cid,pid,q,case when fl_pode_custo() then (x->>'custo_unit')::numeric end,coalesce((x->>'bonificado')::numeric,0),
              case when fl_pode_custo() then (x->>'custo_nota')::numeric end) returning id into iid;
    else
      -- mesmo produto em duas linhas: soma as quantidades e refaz o custo médio ponderado
      update fl_compra_itens set custo_unit=case when custo_unit is null or (x->>'custo_unit') is null or not fl_pode_custo() then custo_unit
               else (custo_unit*qtd+(x->>'custo_unit')::numeric*q)/(qtd+q) end,
             qtd=qtd+q, qtd_bonificada=qtd_bonificada+coalesce((x->>'bonificado')::numeric,0) where id=iid;
    end if;
    if r>0 then rec:=rec||jsonb_build_object('item_id',iid,'qtd',r); end if;
    if fdoc is not null and coalesce(x->>'codigo_forn','')<>'' then
      insert into fl_codigos(produto_id,origem,escopo,codigo,descricao,fator,status,confirmado_por,confirmado_em)
      values (pid,'fornecedor',fdoc,x->>'codigo_forn',x->>'descricao_forn',coalesce((x->>'fator')::numeric,1),'confirmado',auth.uid(),now())
      on conflict (origem,escopo,codigo) do update set produto_id=excluded.produto_id,fator=excluded.fator,status='confirmado',confirmado_por=auth.uid(),confirmado_em=now();
    end if;
  end loop;
  -- o mesmo produto em duas linhas vira um item só: junta o que chegou dele (evita lançar duas vezes)
  select coalesce(jsonb_agg(jsonb_build_object('item_id',t.k,'qtd',t.s)),'[]'::jsonb) into rec
  from (select (e->>'item_id')::bigint k,sum((e->>'qtd')::numeric) s from jsonb_array_elements(rec) e group by 1) t;
  if jsonb_array_length(rec)>0 then
    perform fl_compra_receber(cid,rec,coalesce((p->>'data')::date,current_date),nullif(p->>'documento',''),case when p->>'chave' is not null then (p->>'chave')||':1' end);
  end if;
  return cid;
end $$;
