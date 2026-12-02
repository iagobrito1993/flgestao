-- Cenário: recebimento pela nota com fornecedor cadastrado pela ficha e produtos novos (base de teste local)
\set ON_ERROR_STOP on
\pset footer off
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','iagobrito@hotmail.com','{"nome":"Admin"}'),('00000000-0000-0000-0000-00000000000b','roca@teste.com','{"nome":"Op Roca"}') on conflict do nothing;
set role authenticated;
select set_config('test.uid','00000000-0000-0000-0000-00000000000a',false); select papel from fl_entrar();
insert into fl_convites(email,nome,papel,operacoes) values ('roca@teste.com','Op Roca','roca','{roca}') on conflict do nothing;
select set_config('test.uid','00000000-0000-0000-0000-00000000000b',false); select papel from fl_entrar();
\set p '{"fornecedor":"DISTRIBUIDORA TESTE LTDA","fornecedor_dados":{"nome":"DISTRIBUIDORA TESTE LTDA","cnpj":"11.222.333/0001-81","cidade":"Cuiabá","uf":"mt"},"documento":"NF 4587/1","local_id":LOC,"chave":"k1","itens":[{"produto_id":null,"novo":{"sku":"TF-0101","nome":"Fone Bluetooth X1 Preto","ean":"7891234567895","unidade":"UN","marca":"Teste","categoria":"Eletrônicos"},"qtd":20,"recebido":20,"custo_unit":46.3,"codigo_forn":"TF-0101","descricao_forn":"FONE BT X1"},{"produto_id":null,"novo":{"sku":"TF-0303","nome":"Cabo USB-C 1m","unidade":"UN"},"qtd":30,"recebido":10,"custo_unit":17.55,"codigo_forn":"TF-0303"}]}'
select replace(:'p','LOC',(select min(id)::text from fl_locais where nome ilike 'Cuiab%')) as pj \gset
select set_config('x.pj',:'pj',false) \g /dev/null
do $$ begin perform fl_compra_criar(replace(current_setting('x.pj'),'"chave":"k1"','"chave":"k0"')::jsonb); raise exception 'deveria exigir fornecedor';
exception when others then if sqlerrm not like 'Fornecedor sem cadastro%' then raise; end if; raise notice 'OK: sem fornecedor cadastrado a entrada é recusada'; end $$;
insert into fl_fornecedores(nome,cnpj,cidade,uf) values ('DISTRIBUIDORA TESTE LTDA','11222333000181','Cuiabá','MT');
select fl_compra_criar(:'pj'::jsonb) as compra;
select fl_compra_criar(:'pj'::jsonb) as compra_repetida;  -- mesma chave: não duplica
select nome,cnpj,cidade,uf from fl_fornecedores;
select sku,nome,ean,marca,categoria,custo_aquisicao from fl_produtos order by sku;
select origem,escopo,codigo,fator from fl_codigos order by codigo;
select c.status,c.fornecedor_id is not null tem_forn,(select sum(qtd) from fl_compra_itens where compra_id=c.id) comprado from fl_compras c;
-- segunda nota do mesmo fornecedor (CNPJ sem máscara, nome diferente) e produto com SKU já usado por outro produto
\set p2 '{"fornecedor":"Distribuidora Teste","fornecedor_dados":{"cnpj":"11222333000181"},"documento":"NF 4600/1","local_id":LOC,"chave":"k2","itens":[{"produto_id":null,"novo":{"sku":"TF-0303","nome":"Carregador 20W"},"qtd":5,"recebido":5,"custo_unit":190}]}'
select replace(:'p2','LOC',(select min(id)::text from fl_locais where nome ilike 'Cuiab%')) as pj2 \gset
select fl_compra_criar(:'pj2'::jsonb) as compra2;
select count(*) fornecedores from fl_fornecedores;
select sku,nome from fl_produtos order by sku;
