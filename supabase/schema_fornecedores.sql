-- =====================================================================
-- FL Gestão — Parte 3: cadastro de fornecedores e cadastro automático
-- de produtos no recebimento (rodar depois de schema_operacoes.sql). Idempotente.
-- =====================================================================

create table if not exists fl_fornecedores(
  id bigserial primary key,
  cnpj text, nome text not null, fantasia text, ie text,
  endereco text, cidade text, uf text, cep text, telefone text, email text, obs text,
  ativo boolean not null default true,
  criado_por uuid default auth.uid(), criado_em timestamptz not null default now());
create unique index if not exists fl_fornecedores_cnpj_u on fl_fornecedores(cnpj) where cnpj is not null and cnpj<>'';
create index if not exists fl_fornecedores_nome on fl_fornecedores(upper(nome));
alter table fl_compras add column if not exists fornecedor_id bigint references fl_fornecedores(id);

alter table fl_fornecedores enable row level security;
drop policy if exists r on fl_fornecedores; drop policy if exists w on fl_fornecedores;
create policy r on fl_fornecedores for select using (fl_logado());
create policy w on fl_fornecedores for all using (fl_pode_roca() or fl_tem('compras','financeiro')) with check (fl_pode_roca() or fl_tem('compras','financeiro'));

-- Acha o fornecedor cadastrado pelo id, CNPJ ou nome. O cadastro é feito pela ficha (tela), não aqui.
drop function if exists fl_fornecedor_garantir(jsonb);
create or replace function fl_fornecedor_achar(p jsonb) returns bigint language sql stable security definer set search_path=public as $$
  select coalesce(
    (select id from fl_fornecedores where id=nullif(p->>'id','')::bigint),
    (select id from fl_fornecedores where cnpj=nullif(regexp_replace(coalesce(p->>'cnpj',''),'\D','','g'),'')),
    (select id from fl_fornecedores where upper(trim(nome))=upper(trim(coalesce(p->>'nome',''))) order by id limit 1))
$$;

-- Acha o produto (EAN ou SKU) ou cadastra um novo. p: {sku,nome,ean,unidade,ncm,marca,categoria}
create or replace function fl_produto_garantir(p jsonb, p_custo numeric default null) returns uuid language plpgsql security definer set search_path=public as $$
declare pid uuid; s text:=nullif(upper(trim(coalesce(p->>'sku',''))),''); e text:=nullif(regexp_replace(coalesce(p->>'ean',''),'\D','','g'),''); base text; k int:=1;
begin
  if not fl_pode_roca() then raise exception 'Sem permissão'; end if;
  if coalesce(trim(p->>'nome'),'')='' then raise exception 'Produto novo sem descrição'; end if;
  if e is not null then select id into pid from fl_produtos where ean=e limit 1; end if;
  if pid is null and s is not null then select id into pid from fl_produtos where upper(sku)=s and upper(trim(nome))=upper(trim(p->>'nome')) limit 1; end if;
  if pid is not null then return pid; end if;
  base:=coalesce(s,e,'P'||to_char(now(),'YYMMDDHH24MISS')); s:=base;
  while exists(select 1 from fl_produtos where upper(sku)=s) loop k:=k+1; s:=base||'-'||k; end loop;
  insert into fl_produtos(sku,nome,ean,unidade,ncm,marca,categoria,custo_aquisicao)
  values (s,trim(p->>'nome'),e,coalesce(nullif(upper(p->>'unidade'),''),'UN'),nullif(p->>'ncm',''),nullif(p->>'marca',''),nullif(p->>'categoria',''),
          case when fl_pode_custo() then p_custo end)
  returning id into pid;
  return pid;
end $$;

-- Cria a compra (com quantidades esperadas) e, opcionalmente, já recebe o que chegou.
-- Exige fornecedor cadastrado; cadastra os produtos novos que vierem da nota e grava o vínculo código do fornecedor → produto.
-- p: {"fornecedor":"X","fornecedor_id":1,"fornecedor_dados":{cnpj,nome},"documento":"NF 1","data":"2026-11-18","local_id":1,"chave":"uuid",
--     "itens":[{"produto_id":"uuid"|null,"novo":{sku,nome,ean,unidade,ncm,marca,categoria},"qtd":10,"recebido":6,"custo_unit":12.5,
--              "codigo_forn":"123","descricao_forn":"...","fator":1}]}
create or replace function fl_compra_criar(p jsonb) returns bigint language plpgsql security definer set search_path=public as $$
declare cid bigint; x jsonb; iid bigint; rec jsonb:='[]'; emp int; fid bigint; fdoc text; pid uuid; q numeric; r numeric;
begin
  if not fl_pode_roca() then raise exception 'Sem permissão'; end if;
  if coalesce(trim(p->>'fornecedor'),'')='' then raise exception 'Informe o fornecedor'; end if;
  if jsonb_array_length(coalesce(p->'itens','[]'))=0 then raise exception 'Inclua ao menos um produto'; end if;
  if p->>'chave' is not null then select id into cid from fl_compras where chave=p->>'chave'; if cid is not null then return cid; end if; end if;
  fid:=fl_fornecedor_achar(coalesce(p->'fornecedor_dados','{}'::jsonb)||jsonb_build_object('id',p->>'fornecedor_id','nome',trim(p->>'fornecedor')));
  if fid is null then raise exception 'Fornecedor sem cadastro: cadastre o fornecedor antes de dar entrada'; end if;
  select nullif(cnpj,'') into fdoc from fl_fornecedores where id=fid;
  select empresa_id into emp from fl_locais where id=(p->>'local_id')::int;
  insert into fl_compras(empresa_id,fornecedor,fornecedor_id,documento,data,local_id,obs,chave)
  values (coalesce((p->>'empresa_id')::int,emp),trim(p->>'fornecedor'),fid,nullif(p->>'documento',''),coalesce((p->>'data')::date,current_date),
          (p->>'local_id')::int,nullif(p->>'obs',''),p->>'chave') returning id into cid;
  for x in select * from jsonb_array_elements(p->'itens') loop
    pid:=nullif(x->>'produto_id','')::uuid;
    if pid is null and x ? 'novo' then pid:=fl_produto_garantir(x->'novo',(x->>'custo_unit')::numeric); end if;
    if pid is null then raise exception 'Item sem produto'; end if;
    q:=(x->>'qtd')::numeric; r:=coalesce((x->>'recebido')::numeric,0);
    if not coalesce(q>0,false) then raise exception 'Quantidade comprada inválida'; end if;
    select id into iid from fl_compra_itens where compra_id=cid and produto_id=pid;
    if iid is null then
      insert into fl_compra_itens(compra_id,produto_id,qtd,custo_unit)
      values (cid,pid,q,case when fl_pode_custo() then (x->>'custo_unit')::numeric end) returning id into iid;
    else update fl_compra_itens set qtd=qtd+q where id=iid; end if;
    if r>0 then rec:=rec||jsonb_build_object('item_id',iid,'qtd',r); end if;
    if fdoc is not null and coalesce(x->>'codigo_forn','')<>'' then
      insert into fl_codigos(produto_id,origem,escopo,codigo,descricao,fator,status,confirmado_por,confirmado_em)
      values (pid,'fornecedor',fdoc,x->>'codigo_forn',x->>'descricao_forn',coalesce((x->>'fator')::numeric,1),'confirmado',auth.uid(),now())
      on conflict (origem,escopo,codigo) do update set produto_id=excluded.produto_id,fator=excluded.fator,status='confirmado',confirmado_por=auth.uid(),confirmado_em=now();
    end if;
  end loop;
  if jsonb_array_length(rec)>0 then
    perform fl_compra_receber(cid,rec,coalesce((p->>'data')::date,current_date),nullif(p->>'documento',''),case when p->>'chave' is not null then (p->>'chave')||':1' end);
  end if;
  return cid;
end $$;

-- Fornecedores já usados nas compras antigas entram no cadastro
insert into fl_fornecedores(nome)
select distinct on (upper(trim(fornecedor))) trim(fornecedor) from fl_compras c
where fornecedor_id is null and not exists(select 1 from fl_fornecedores f where upper(trim(f.nome))=upper(trim(c.fornecedor)));
update fl_compras c set fornecedor_id=f.id from fl_fornecedores f where c.fornecedor_id is null and upper(trim(f.nome))=upper(trim(c.fornecedor));
