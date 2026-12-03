-- Cenário: compra com bonificação (espelho do pedido) — custo médio = total pago ÷ (pago + bonificado)
\set ON_ERROR_STOP on
\pset footer off
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','iagobrito@hotmail.com','{"nome":"Admin"}') on conflict do nothing;
set role authenticated;
select set_config('test.uid','00000000-0000-0000-0000-00000000000a',false) \g /dev/null
select papel from fl_entrar();
insert into fl_fornecedores(nome,cnpj) values ('FORN BONIF','99888777000166');
select fl_compra_criar(jsonb_build_object('fornecedor','FORN BONIF','documento','NF 10','local_id',1,'chave','b1','pedido','PED-55','espelho_path','espelhos/x.pdf',
  'itens',jsonb_build_array(
    jsonb_build_object('novo',jsonb_build_object('sku','RAC-15','nome','Ração 15kg'),'qtd',12,'bonificado',2,'recebido',12,'custo_nota',100,'custo_unit',83.3333,'codigo_forn','R15'),
    jsonb_build_object('novo',jsonb_build_object('sku','PET-1','nome','Petisco'),'qtd',5,'bonificado',5,'recebido',5,'custo_nota',null,'custo_unit',0)))) as compra;
select p.sku,i.qtd,i.qtd_bonificada,i.custo_nota,i.custo_unit from fl_compra_itens i join fl_produtos p on p.id=i.produto_id order by sku;
select pedido,espelho_path,status from fl_compras;
select p.sku,sum(m.qtd) qtd,round(sum(m.qtd*c.custo_unit)/sum(m.qtd),4) custo_medio_estoque from fl_mov m join fl_produtos p on p.id=m.produto_id join fl_mov_custo c on c.mov_id=m.id group by p.sku order by 1;
-- mesmo produto em duas linhas na mesma entrada (antes dava erro de chave duplicada)
select fl_compra_criar(jsonb_build_object('fornecedor','FORN BONIF','documento','NF 11','local_id',1,'chave','b2',
  'itens',jsonb_build_array(jsonb_build_object('produto_id',(select id from fl_produtos where sku='RAC-15'),'qtd',5,'recebido',5,'custo_unit',80),
                            jsonb_build_object('produto_id',(select id from fl_produtos where sku='RAC-15'),'qtd',35,'recebido',35,'custo_unit',90)))) as compra_duas_linhas;
select i.qtd,round(i.custo_unit,4) custo,(select sum(qtd) from fl_compra_receb_itens where item_id=i.id) recebido from fl_compra_itens i join fl_compras c on c.id=i.compra_id where c.documento='NF 11';
