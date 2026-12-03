# FL Gestão

Painel de gestão da **Roca Imports** e da **FL Adega**: marketplaces (Mercado Livre, Amazon, Shopee) nas modalidades Full, Flex, Agência e Turbo, e a loja física de vinhos em Cuiabá (caixa de balcão). Cadastro mestre de produtos (com dados de vinho), estoque por local com baixa automática das vendas, expedição, notas fiscais, custo médio ponderado, margens, financeiro e conciliação.

Endereço: https://flgestao.com.br (GitHub Pages) · Banco: Supabase (projeto da Tudo Mix, tabelas `fl_*` isoladas por RLS).

## Estrutura
- `index.html` + `js/*.js` — site (estático, sem build). `js/fl.js`: caixa da loja, expedição, Amazon/Shopee.
- `supabase/schema.sql` — banco: tabelas, permissões (RLS), custo médio, baixa automática de estoque, expedição, caixa. Idempotente.
- `supabase/functions/fl-ml/index.ts` — integração Mercado Livre/Mercado Pago (somente leitura). Segredos: ML_CLIENT_ID, ML_CLIENT_SECRET, FL_SITE_URL.
- `supabase/functions/fl-nf-ia/index.ts` — leitura da nota fiscal (PDF/foto da DANFE) por IA no recebimento da Roca. Segredo: ANTHROPIC_API_KEY (opcional FL_IA_MODELO). Verify JWT ligado. Não grava nada.

## Regras principais
- Toda venda concluída baixa o estoque sozinha: Flex/Agência/Turbo/Coleta saem do depósito da empresa; balcão sai da Loja Cuiabá; Full só baixa se houver local Full cadastrado para a conta. Cancelou/devolveu → estoque volta.
- Modalidade vem da logística do ML (fulfillment → Full, self_service → Flex, drop_off → Agência, cross_docking → Coleta); Turbo e casos sem logística são marcados no pedido.
- Expedição: a separar → separado → despachado. Full/FBA/balcão não entram na fila.
- Custo médio ponderado reconstruído do razão de movimentações; custo da venda congelado na data da venda.
- Reimportação/ressincronização não duplica (chave `origem + origem_ref`).
- Permissões: master, financeiro, compras, estoque, operação (caixa e expedição).

## Operações (Parte 2 — `supabase/schema_operacoes.sql`, rodar depois de `schema.sql`)
- **Início**: cada usuário vê só as operações liberadas.
- **Roca Imports** (perfil Operacional Roca): produtos por SKU (sem duplicar), recebimento com entregas parciais e leitura da nota fiscal (XML direto; PDF/foto pela IA, com vínculo automático por código do fornecedor/EAN/SKU e cadastro rápido dos itens novos), estoque por local e conta (físico, reservado, disponível, em trânsito, pendente de conferência) com histórico, remessas para São Paulo e para o Full (separação reserva, saída põe em trânsito, chegada registra o recebido e deixa a diferença pendente de conferência). Cliques repetidos não duplicam movimentação.
- **FL Adega → Abrir PDV** (perfil Operador de PDV): busca por nome/SKU/código de barras com preço e disponível em Cuiabá, desconto só com permissão, troco no dinheiro, venda + pagamento + baixa numa única operação com chave anti-duplicidade, resumo da venda, fechamento de caixa por forma de pagamento, cancelamento com permissão e motivo (estorno único).
- **Conciliação** (Financeiro): importar arquivo de vendas (CSV/XLSX, com mapeamento de colunas, prévia e erro por linha) e extrato bancário (CSV/OFX); reimportação/sobreposição não duplica; conferência dos repasses (vínculo automático só por identificador; valor igual vira sugestão com confirmação manual + anexo/justificativa); Ganho em R$ e Margem (%) com base explícita e detalhamento.
- **Usuários e permissões** (Administrador): convidar por e-mail, perfil, operações, permissões específicas (custo, desconto, cancelamento), ativar/desativar. Tudo validado no banco (RLS + funções).
- "Vendas e Marketplace" saiu do menu; o histórico continua em Conciliação → Histórico de vendas.

## Fornecedores e cadastro automático (Parte 3 — `supabase/schema_fornecedores.sql`, rodar depois de `schema_operacoes.sql`)
- Recebimento pela nota: se o fornecedor não tem cadastro, abre a ficha preenchida com os dados da nota (CNPJ, IE, endereço, cidade/UF, telefone) para conferir e salvar; a entrada só é aceita com fornecedor cadastrado (validado no banco). Produtos sem cadastro são criados com SKU (código do fornecedor), nome limpo sugerido pela IA, marca, categoria, EAN, NCM e custo — tudo dentro da mesma operação de `fl_compra_criar`. O vínculo código do fornecedor → produto é gravado para as próximas notas.
- Roca Imports → aba Fornecedores: lista e edição.

## Bonificação e espelho do pedido (Parte 4 — `supabase/schema_bonificacao.sql`, rodar depois de `schema_fornecedores.sql`)
- No recebimento: colunas Pago, Bonificado, Custo nota e Custo médio. Bonificação vem da própria NF (CFOP 5910/6910/5911/6911) ou do espelho do pedido (PDF/foto lido pela IA, função `fl-nf-ia` com `modo: "pedido"`), ou digitada.
- Custo médio do item na compra = total pago ÷ (pago + bonificado); é esse custo que entra no estoque. O espelho fica guardado no Storage (`espelhos/`) e aparece na compra.

## FL Adega com estoque separado (Parte 5 — `supabase/schema_adega_estoque.sql`, rodar depois de `schema_bonificacao.sql`)
- Cada produto pertence a uma operação (`fl_produtos.operacao`: `roca` ou `adega`). Roca, PDV, recebimento e busca por código só enxergam os da própria operação; o banco recusa misturar (compra, troca de operação com estoque).
- Menu FL Adega → Estoque de vinhos: saldo da loja, valor a custo/venda, margem, sem preço/estoque baixo; Receber vinhos (mesma leitura de nota, com dados do vinho e preço de venda); Novo vinho; Ajustar estoque/inventário (`fl_adega_ajuste`); Entradas; Fornecedores. Alterações: administrador; operador de PDV só consulta.

## Fotos dos produtos (Parte 6 — `supabase/schema_fotos.sql`)
- `fl_produtos.foto_url`; fotos enviadas pela tela vão para o bucket público `fl-fotos` (reduzidas para 900px). As fotos do catálogo de vinhos ficam em `img/vinhos/FLA-xxx.jpg` (recortadas do catálogo).
- Aparecem no Estoque de vinhos, na lista de Vinhos, no cadastro do vinho e na busca/carrinho do PDV.

## Painel geral (Parte 8 — `supabase/schema_painel.sql`)
- Menu Painel geral (Roca + Adega): `fl_painel(de, até)` devolve tudo agregado — estoque por local e maiores estoques da Roca, entradas, remessas, vendas de marketplace; garrafas, valor a custo/venda, vendas do PDV (hoje, período, por dia, forma de pagamento, mais vendidos, lucro bruto), estoque por tipo e alertas da Adega. Administrador e financeiro (cada operação só para quem tem acesso).

## Relatório diário (Parte 9 — `supabase/schema_relatorio.sql`)
- Menu Relatório diário: `fl_relatorio_dia(dia)` reúne vendas (PDV e marketplace, itens, formas, operadores, cancelamentos), entradas e recebimentos, movimentação e ajustes de estoque, remessas, cadastros novos, financeiro do dia e estoque no fim do dia. `relatorioTexto(dia)` gera o resumo em texto (copiar para WhatsApp / envio automático). Imprimir/PDF pela tela.

## Testes
- `node tests/conc_logic.test.js` — leitura de arquivos, datas/valores BR, OFX, sugestões de conciliação e margem.
- `tests/db_fornecedores.sql` — recebimento com fornecedor e produtos novos.
- `tests/db_bonificacao.sql` — compra com bonificação e custo médio.
- `tests/db_cenarios.sql` + `tests/concorrencia_pdv.sh` — cenários do roteiro direto no banco (base de teste local).
- `tests/ui/receb_nf.test.js` — recebimento pela nota (XML, PDF/foto com leitura simulada, nota de bonificação, espelho do pedido, ficha do fornecedor, produtos novos, fator de caixa, permissões, erros). Roda dentro de `tests/ui/run.sh`.
- `tests/ui/camera.test.js` — leitura do código de barras pela câmera no navegador (cadastro de produto da Roca, cadastro mestre e PDV), com câmera simulada.
- `tests/ui/adega.test.js` — estoque separado da FL Adega (isolamento, entrada de vinhos, inventário, PDV, permissões).
- `tests/ui/painel.test.js` — painel geral.
- `tests/ui/relatorio.test.js` — relatório diário.
- `tests/ui/run.sh` — testes de ponta a ponta pela interface (Chrome headless) contra a base de teste local, com cliente Supabase simulado e RLS ativo.

## Fases
1. Fundação: domínio, login, empresas, produtos, estoque, caixa da loja, expedição, ML. **(esta)**
2. Amazon (SP-API) e Shopee (Open Platform) conectados; etiquetas.
3. NFC-e no caixa da loja.
4. Conciliação dos repasses e DRE por empresa/canal.
5. IA e automações por WhatsApp.
