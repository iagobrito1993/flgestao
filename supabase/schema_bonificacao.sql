-- =====================================================================
-- FL Gestão — Parte 4: bonificação e espelho do pedido no recebimento
-- (rodar depois de schema_fornecedores.sql). Idempotente.
-- =====================================================================
alter table fl_compras add column if not exists espelho_path text;
alter table fl_compras add column if not exists pedido text;
alter table fl_compra_itens add column if not exists qtd_bonificada numeric not null default 0 check (qtd_bonificada>=0);
alter table fl_compra_itens add column if not exists custo_nota numeric check (custo_nota is null or custo_nota>=0);

-- Cria a compra (com quantidades esperadas) e, opcionalmente, já recebe o que chegou.
-- Exige fornecedor cadastrado; cadastra os produtos novos que vierem da nota e grava o vínculo código do fornecedor → produto.
-- Bonificação: qtd = paga + bonificada; custo_unit = custo médio (total pago ÷ qtd total); custo_nota = custo unitário da parte paga.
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
  insert into fl_compras(empresa_id,fornecedor,fornecedor_id,documento,data,local_id,obs,chave,espelho_path,pedido)
  values (coalesce((p->>'empresa_id')::int,emp),trim(p->>'fornecedor'),fid,nullif(p->>'documento',''),coalesce((p->>'data')::date,current_date),
          (p->>'local_id')::int,nullif(p->>'obs',''),p->>'chave',nullif(p->>'espelho_path',''),nullif(p->>'pedido','')) returning id into cid;
  for x in select * from jsonb_array_elements(p->'itens') loop
    pid:=nullif(x->>'produto_id','')::uuid;
    if pid is null and x ? 'novo' then pid:=fl_produto_garantir(x->'novo',(x->>'custo_unit')::numeric); end if;
    if pid is null then raise exception 'Item sem produto'; end if;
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
  if jsonb_array_length(rec)>0 then
    perform fl_compra_receber(cid,rec,coalesce((p->>'data')::date,current_date),nullif(p->>'documento',''),case when p->>'chave' is not null then (p->>'chave')||':1' end);
  end if;
  return cid;
end $$;

