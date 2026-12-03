// FL Adega com estoque separado (só vinhos): entrada pela nota, PDV, ajustes/inventário, permissões e isolamento da Roca.
const {chromium,abrir,responderRb}=require('./h.js');
const {Pool,types}=require('pg');types.setTypeParser(1700,parseFloat);types.setTypeParser(20,v=>parseInt(v));
const db=new Pool({host:'/tmp/pgt',port:5499,user:'postgres',database:'t'});
const one=async(sql,p)=>(await db.query(sql,p)).rows[0];
const fs=require('fs');
let ok=0,falhas=[];
async function cen(nome,fn){try{await fn();ok++;console.log('OK  '+nome);}catch(e){falhas.push(nome+': '+e.message.split('\n')[0]);console.log('ERRO '+nome+': '+e.message.split('\n')[0]);}}
const assert=(c,m)=>{if(!c)throw new Error(m);};
const perto=(a,b,m)=>assert(Math.abs(a-b)<0.005,`${m}: esperado ${b}, veio ${a}`);
const U='http://localhost:8099';
const ia=async(...r)=>fetch(U+'/__ia',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(r)});
const saldoLoja=sku=>one(`select coalesce(sum(m.qtd),0) s from fl_mov m join fl_produtos p on p.id=m.produto_id join fl_locais l on l.id=m.local_id where p.sku=$1 and l.nome='Loja Cuiabá'`,[sku]).then(r=>+r.s);
async function irAdega(p,aba){await p.goto(U+'/#adega');await p.reload();await p.waitForSelector('.abas2');if(aba){await p.click(`.abas2 >> text=${aba}`);await p.waitForTimeout(400);}}
async function confirmar(p){await responderRb(p);await p.click('#rb_ok');await p.waitForSelector('#rb_ok',{state:'detached',timeout:10000});await p.waitForTimeout(400);}
const NOTA={status:200,body:{nota:{fornecedor:'IMPORTADORA DE VINHOS TESTE LTDA',cnpj_fornecedor:'55666777000188',fornecedor_cidade:'São Paulo',fornecedor_uf:'SP',numero:'1500',serie:'1',natureza:'VENDA',valor_total:1200,
  itens:[{codigo:'CAT-MAL',ean:'7790000000016',descricao:'VINHO CATENA MALBEC 750ML 2021',nome_cadastro:'Catena Malbec 750ml 2021',marca:'Catena Zapata',categoria:'Vinho',tipo_vinho:'Tinto',uva:'Malbec',safra:2021,volume_ml:750,pais:'Argentina',unidade:'UN',qtd:12,valor_unit:80,valor_total:960,cfop:'5102'},
         {codigo:'ESP-BRU',descricao:'ESPUMANTE BRUT 750ML',nome_cadastro:'Espumante Brut 750ml',tipo_vinho:'Espumante',volume_ml:750,pais:'Brasil',unidade:'UN',qtd:6,valor_unit:40,valor_total:240,cfop:'5102'}]}}};
const BONIF={status:200,body:{nota:{fornecedor:'IMPORTADORA DE VINHOS TESTE LTDA',cnpj_fornecedor:'55666777000188',numero:'1501',serie:'1',natureza:'BONIFICAÇÃO',nota_bonificacao:true,
  itens:[{codigo:'CAT-MAL',descricao:'VINHO CATENA MALBEC 750ML 2021',unidade:'UN',qtd:3,valor_unit:80,valor_total:240,cfop:'5910'}]}}};

(async()=>{
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
const pdf='/tmp/uitest/fixtures/danfe-teste.pdf';

await cen('1. Estoques separados: Roca não vê vinhos; PDV e Estoque de vinhos não veem produtos da Roca',async()=>{
  await db.query(`update fl_produtos set preco_venda=150 where sku='FONE-X'`); // produto da Roca com preço não pode ir para o PDV
  const p=await abrir(b,'iagobrito@hotmail.com');
  await p.goto(U+'/#roca');await p.reload();await p.click('.abas2 >> text=Produtos');await p.waitForTimeout(400);let t=await p.innerText('#conteudo');
  assert(t.includes('Fone Bluetooth X')&&!t.includes('Malbec'),'produtos da Roca: '+t.slice(0,200));
  await p.click('.barra-acoes >> text=Receber mercadoria');await p.waitForSelector('#rb_p');assert(!(await p.innerHTML('#rb_p_dl')).includes('Malbec'),'vinho no recebimento da Roca');
  await p.fill('#rb_p','7891234567895');await p.press('#rb_p','Enter');await p.waitForTimeout(300);assert(!(await p.$('#rb_it table')),'EAN de vinho não deveria entrar na Roca');
  await irAdega(p);t=await p.innerText('#conteudo');assert(t.includes('Malbec Reserva 750ml')&&t.includes('Rosé Provence')&&!t.includes('Fone Bluetooth'),'estoque de vinhos: '+t.slice(0,300));
  assert(t.includes('Garrafas na loja'),'resumo');
  const pdv=await abrir(b,'pdv1@teste.com');await pdv.goto(U+'/#pdv');await pdv.reload();await pdv.waitForSelector('#pv_b');await pdv.fill('#pv_b','Fone');await pdv.waitForTimeout(300);
  assert(!(await pdv.innerText('#pv_res')).includes('Fone'),'PDV mostrando produto da Roca');await pdv.fill('#pv_b','Malbec');await pdv.waitForTimeout(300);assert((await pdv.innerText('#pv_res')).includes('Malbec'),'PDV com vinho');
  await p.context().close();await pdv.context().close();
});

await cen('2. Receber vinhos pela nota + nota de bonificação: vinhos novos com dados do vinho e preço, entrada na loja, custo médio',async()=>{
  const p=await abrir(b,'iagobrito@hotmail.com');await irAdega(p);await p.click('.barra-acoes >> text=Receber vinhos');await p.waitForSelector('#rb_nf',{state:'attached'});
  assert((await p.innerText('#modal h2')).includes('Receber vinhos'),'título');const locs=await p.$$eval('#rb_l option',o=>o.map(x=>x.textContent));assert(locs.join()==='Loja Cuiabá','local só a loja: '+locs);
  await ia(NOTA,BONIF);await p.setInputFiles('#rb_nf',[pdf,pdf]);for(let k=0;k<40&&/Lendo/.test(await p.innerText('#rb_nfst'));k++)await p.waitForTimeout(250);
  const t=await p.innerText('#rb_it');assert(t.includes('VINHO NOVO')&&t.includes('Tinto · Malbec · 2021 · 750 ml · Argentina'),'dados do vinho: '+t.slice(0,400));
  const preco=await p.$$('#rb_it tbody tr input[placeholder="R$"]');assert(preco.length===2,'coluna preço de venda');
  await preco[0].fill('139,90');await preco[0].dispatchEvent('change');await p.waitForTimeout(200);
  const p2=await p.$$('#rb_it tbody tr input[placeholder="R$"]');await p2[1].fill('79,90');await p2[1].dispatchEvent('change');await p.waitForTimeout(200);
  assert((await p.innerText('#rb_it')).includes('margem'),'margem prevista');
  await p.click('#rf_ok');await p.waitForSelector('#rb_fst >> text=Fornecedor cadastrado');await p.screenshot({path:'/tmp/uitest/adega_receb.png',fullPage:true});await confirmar(p);
  const v=await one(`select * from fl_produtos where sku='CAT-MAL'`);assert(v.operacao==='adega'&&v.tipo_vinho==='Tinto'&&v.uva==='Malbec'&&v.safra===2021&&v.volume_ml===750&&v.pais==='Argentina','cadastro do vinho: '+JSON.stringify(v));
  perto(+v.preco_venda,139.9,'preço de venda');assert(await saldoLoja('CAT-MAL')===15&&await saldoLoja('ESP-BRU')===6,'entrada na loja (12+3 bonif., 6)');
  const roca=await one(`select coalesce(sum(m.qtd),0) s from fl_mov m join fl_locais l on l.id=m.local_id join fl_empresas e on e.id=l.empresa_id join fl_produtos p on p.id=m.produto_id where p.sku='CAT-MAL' and e.operacao='roca'`);assert(+roca.s===0,'nada na Roca');
  const c=await one(`select c.empresa_id,e.operacao from fl_compras c join fl_empresas e on e.id=c.empresa_id where c.documento like 'NF 1500/1%'`);assert(c.operacao==='adega','compra na empresa FL Adega');
  const cm=await one(`select i.custo_unit from fl_compra_itens i join fl_produtos p on p.id=i.produto_id where p.sku='CAT-MAL'`);perto(+cm.custo_unit,64,'custo médio 960/15');
  // aparece na tela, nas Entradas e no PDV
  await p.waitForSelector('.abas2 >> text=Entradas');assert((await p.innerText('#conteudo')).includes('NF 1500/1'),'lista de entradas da Adega');
  await p.click('.abas2 >> text=Estoque');await p.waitForTimeout(400);const e=await p.innerText('#conteudo');assert(e.includes('Catena Malbec 750ml 2021')&&e.includes('139,90'),'estoque: '+e.slice(0,200));
  await p.goto(U+'/#roca');await p.reload();await p.waitForSelector('.abas2');await p.click('.abas2 >> text=Recebimentos');await p.waitForTimeout(400);assert(!(await p.innerText('#conteudo')).includes('NF 1500/1'),'entrada da Adega não aparece na Roca');
  await p.context().close();
});

await cen('3. Inventário: contagem 13 de 15 → ajuste de −2; quebra de 1; contagem igual é recusada',async()=>{
  const p=await abrir(b,'iagobrito@hotmail.com');await irAdega(p);await p.click('.barra-acoes >> text=Ajustar estoque');await p.waitForSelector('#aj_p');
  await p.fill('#aj_p','CAT-MAL · Catena Malbec 750ml 2021');await p.dispatchEvent('#aj_p','change');await p.waitForTimeout(400);
  assert((await p.innerText('#aj_saldo')).includes('15'),'saldo atual mostrado');await p.fill('#aj_q','13');await p.dispatchEvent('#aj_q','input');await p.waitForTimeout(200);
  assert((await p.innerText('#aj_prev')).includes('para 13'),'prévia');await p.click('#aj_ok');await p.waitForSelector('#aj_ok',{state:'detached'});await p.waitForTimeout(300);
  assert(await saldoLoja('CAT-MAL')===13,'saldo após inventário');
  await p.click('.barra-acoes >> text=Ajustar estoque');await p.waitForSelector('#aj_p');await p.fill('#aj_p','CAT-MAL · Catena Malbec 750ml 2021');await p.dispatchEvent('#aj_p','change');
  await p.selectOption('#aj_m','saida');await p.fill('#aj_q','1');await p.fill('#aj_mot','Quebra');await p.click('#aj_ok');await p.waitForSelector('#aj_ok',{state:'detached'});await p.waitForTimeout(300);
  assert(await saldoLoja('CAT-MAL')===12,'saldo após quebra');const m=await one(`select tipo,qtd from fl_mov where documento='Quebra' order by id desc limit 1`);assert(m.tipo==='perda'&&+m.qtd===-1,'quebra registrada como perda');
  await p.click('.barra-acoes >> text=Ajustar estoque');await p.waitForSelector('#aj_p');await p.fill('#aj_p','CAT-MAL · Catena Malbec 750ml 2021');await p.dispatchEvent('#aj_p','change');await p.fill('#aj_q','12');await p.click('#aj_ok');await p.waitForTimeout(500);
  assert(/igual ao saldo atual/.test(await p.innerText('#modal .erro')),'contagem igual recusada');
  await p.click('text=Cancelar');await p.click('.abas2 >> text=Ajustes');await p.waitForTimeout(400);const t=await p.innerText('#conteudo');assert(t.includes('Inventário')&&t.includes('Quebra'),'histórico de ajustes');
  await p.context().close();
});

await cen('4. Novo vinho: câmera no código, SKU de produto da Roca é recusado, vinho salvo aparece no PDV',async()=>{
  const p=await abrir(b,'iagobrito@hotmail.com');await irAdega(p);await p.click('.barra-acoes >> text=Novo vinho');await p.waitForSelector('#vn_sku');
  assert(await p.$('#modal .cam-btn'),'botão câmera');await p.fill('#vn_sku','fone-x');await p.fill('#vn_nome','Teste');await p.click('#vn_ok');await p.waitForTimeout(400);
  assert(/usado por um produto da Roca Imports/.test(await p.innerText('#modal .erro')),'SKU da Roca recusado');
  await p.fill('#vn_sku','PIN-NOI');await p.fill('#vn_nome','Pinot Noir Reserva 750ml');await p.selectOption('#vn_tipo','Tinto');await p.fill('#vn_uva','Pinot Noir');await p.fill('#vn_safra','2022');await p.fill('#vn_preco','99,00');await p.fill('#vn_min','3');
  await p.click('#vn_ok');await p.waitForSelector('#vn_ok',{state:'detached'});const v=await one(`select * from fl_produtos where sku='PIN-NOI'`);assert(v&&v.operacao==='adega'&&+v.preco_venda===99&&v.uva==='Pinot Noir','vinho salvo');
  const t=await p.innerText('#conteudo');assert(t.includes('Pinot Noir Reserva')&&/Sem estoque/.test(t),'aparece zerado no estoque');
  const pdv=await abrir(b,'pdv1@teste.com');await pdv.goto(U+'/#pdv');await pdv.reload();await pdv.waitForSelector('#pv_b');await pdv.fill('#pv_b','Pinot');await pdv.waitForTimeout(300);assert((await pdv.innerText('#pv_res')).includes('Pinot Noir'),'no PDV');
  await p.context().close();await pdv.context().close();
});

await cen('5. Venda no PDV baixa o estoque de vinhos e aparece na tela de estoque',async()=>{
  const pdv=await abrir(b,'pdv1@teste.com');await pdv.goto(U+'/#pdv');await pdv.reload();await pdv.waitForSelector('#pv_b');
  await pdv.fill('#pv_b','Catena');await pdv.press('#pv_b','Enter');await pdv.waitForTimeout(200);await pdv.click('.formas >> text=Pix');await pdv.click('#pv_ok');await pdv.waitForTimeout(1200);
  assert(await saldoLoja('CAT-MAL')===11,'baixa de 1 garrafa');await pdv.context().close();
});

await cen('6. Operador de PDV vê o estoque de vinhos, sem botões de alteração; o banco bloqueia ajuste e entrada',async()=>{
  const p=await abrir(b,'pdv1@teste.com');await irAdega(p);const t=await p.innerText('#conteudo');
  const bt=await p.innerText('.barra-acoes');assert(t.includes('Catena Malbec')&&!bt.includes('Receber vinhos')&&!bt.includes('Ajustar estoque')&&!t.includes('Estoque a custo')&&!t.includes('Custo médio'),'tela do operador: '+bt.replace(/\n/g,' | '));
  const r=await p.evaluate(async()=>{try{await rpc('fl_adega_ajuste',{p:{produto_id:REF.produtos.find(x=>x.sku==='CAT-MAL').id,modo:'entrada',qtd:5,motivo:'x'}});return 'passou';}catch(e){return e.message;}});
  assert(/Sem permissão/.test(r),'ajuste bloqueado: '+r);
  const r2=await p.evaluate(async()=>{try{await rpc('fl_compra_criar',{p:{fornecedor:'IMPORTADORA DE VINHOS TESTE LTDA',local_id:lojaAdega().id,itens:[{produto_id:REF.produtos.find(x=>x.sku==='CAT-MAL').id,qtd:5,recebido:5}]}});return 'passou';}catch(e){return e.message;}});
  assert(/Sem permissão/.test(r2),'entrada bloqueada: '+r2);await p.context().close();
});

await cen('7. Operador da Roca não acessa a Adega; banco recusa vinho em compra da Roca e produto da Roca na Adega',async()=>{
  const p=await abrir(b,'roca@teste.com');const menu=(await p.$$eval('#nav button',x=>x.map(e=>e.textContent))).join('|');assert(!menu.includes('Estoque de vinhos'),'menu da Roca: '+menu);
  await p.goto(U+'/#adega');await p.reload();await p.waitForTimeout(500);assert(/Acesso bloqueado|Início/.test(await p.innerText('#conteudo')),'tela bloqueada');
  const r=await p.evaluate(async()=>{try{await rpc('fl_compra_criar',{p:{fornecedor:'IMPORTADORA DE VINHOS TESTE LTDA',local_id:locaisRoca()[0].id,itens:[{produto_id:'22222222-0000-0000-0000-000000000001',qtd:1,recebido:1}]}});return 'passou';}catch(e){return e.message;}});
  assert(/outra operação/.test(r),'vinho em compra da Roca: '+r);await p.context().close();
  const a=await abrir(b,'iagobrito@hotmail.com');const r2=await a.evaluate(async()=>{try{await rpc('fl_compra_criar',{p:{fornecedor:'IMPORTADORA DE VINHOS TESTE LTDA',local_id:lojaAdega().id,itens:[{produto_id:'11111111-0000-0000-0000-000000000001',qtd:1,recebido:1}]}});return 'passou';}catch(e){return e.message;}});
  assert(/outra operação/.test(r2),'produto da Roca na Adega: '+r2);
  const r3=await a.evaluate(async()=>{const {error}=await sb.from('fl_produtos').update({operacao:'roca'}).eq('sku','CAT-MAL');return error?error.message:'passou';});
  assert(/não pode mudar de operação/.test(r3),'troca de operação com estoque bloqueada: '+r3);await a.context().close();
});

await cen('8. Filtros: sem preço e estoque baixo; início mostra o resumo da Adega',async()=>{
  const p=await abrir(b,'iagobrito@hotmail.com');await irAdega(p);await p.selectOption('#fa_s','sempreco');await p.waitForTimeout(500);
  let t=await p.innerText('#conteudo');assert(!t.includes('Catena Malbec 750ml 2021')||t.includes('Nenhum vinho'),'filtro sem preço');
  await p.selectOption('#fa_s','zerado');await p.waitForTimeout(500);t=await p.innerText('#conteudo .secao');assert(t.includes('Pinot Noir'),'filtro sem estoque');
  await p.selectOption('#fa_s','');await p.goto(U+'/#inicio');await p.reload();await p.waitForSelector('#ini_adega');await p.waitForTimeout(800);
  assert(/garrafas em estoque/.test(await p.innerText('#ini_adega')),'resumo no início');assert(!p.erros.length,'erros JS: '+p.erros.join('|'));await p.context().close();
});

await cen('9. Lançamento manual: vinho existente com quantidade e custo; código desconhecido abre o cadastro do vinho novo; tudo entra ao confirmar',async()=>{
  const p=await abrir(b,'iagobrito@hotmail.com');await irAdega(p);await p.click('.barra-acoes >> text=Receber vinhos');await p.waitForSelector('#rb_man');
  assert((await p.innerText('#rb_man')).includes('Lançamento manual'),'área manual');
  await p.fill('#rb_f','IMPORTADORA DE VINHOS TESTE LTDA');await p.dispatchEvent('#rb_f','input');
  await p.fill('#rb_mq','6');await p.fill('#rb_mc','50');await p.fill('#rb_p','CAT-MAL');await p.press('#rb_p','Enter');await p.waitForTimeout(300);
  await p.fill('#rb_mq','2');await p.fill('#rb_p','CAT-MAL · Catena Malbec 750ml 2021');await p.dispatchEvent('#rb_p','change');await p.waitForTimeout(300);
  let l=await p.$$eval('#rb_it tbody tr',t=>t.length);assert(l===1,'mesmo vinho soma na mesma linha');
  let v=await p.$$eval('#rb_it tbody tr td.n input',x=>x.map(i=>i.value));assert(v[0]==='8'&&v[2]==='8','quantidade somada (6+2): '+v.join(','));
  await p.fill('#rb_p','7891000000021');await p.press('#rb_p','Enter');await p.waitForSelector('#nv_nome');
  assert(await p.inputValue('#nv_ean')==='7891000000021','código de barras já preenchido');assert(/^FLA-\d{3}$/.test(await p.inputValue('#nv_sku')),'SKU automático: '+await p.inputValue('#nv_sku'));
  await p.click('#nv_ok');await p.waitForTimeout(200);assert(/Informe o nome/.test(await p.innerText('#nv_er')),'nome obrigatório');
  await p.fill('#nv_nome','Trapiche Malbec 750ml');await p.selectOption('#nv_tipo','Tinto');await p.fill('#nv_uva','Malbec');await p.fill('#nv_pais','Argentina');await p.fill('#nv_safra','2023');
  await p.fill('#nv_preco','69,90');await p.fill('#nv_q','12');await p.fill('#nv_custo','35');await p.click('#nv_ok');await p.waitForSelector('#nv_nome',{state:'detached'});
  const t=await p.innerText('#rb_it');assert(t.includes('VINHO NOVO')&&t.includes('Tinto · Malbec · 2023'),'vinho novo na lista: '+t.slice(0,200));
  await p.click('#rb_mnovo');await p.waitForSelector('#nv_nome');await p.fill('#nv_nome','Outro');await p.fill('#nv_ean','7891000000021');await p.click('#nv_ok');await p.waitForTimeout(200);
  assert(/outro vinho novo desta entrada/.test(await p.innerText('#nv_er')),'código repetido na mesma entrada');await p.click('#rb_nv >> text=Fechar');
  const sku=(await one(`select max(sku) s from fl_produtos where sku like 'FLA-%'`)).s;
  const antes=await saldoLoja('CAT-MAL');await confirmar(p);
  assert(await saldoLoja('CAT-MAL')===antes+8,'entrada manual do vinho existente');
  const nv=await one(`select * from fl_produtos where ean='7891000000021'`);assert(nv&&nv.operacao==='adega'&&nv.nome==='Trapiche Malbec 750ml'&&+nv.preco_venda===69.9&&nv.safra===2023&&/^FLA-/.test(nv.sku),'vinho novo cadastrado: '+JSON.stringify(nv));
  assert(await saldoLoja(nv.sku)===12,'12 garrafas do vinho novo');const cu=await one(`select c.custo_unit from fl_mov m join fl_mov_custo c on c.mov_id=m.id where m.produto_id=$1`,[nv.id]);perto(+cu.custo_unit,35,'custo do vinho novo');
  await p.context().close();
});

await cen('10. Fotos: adicionar no cadastro do vinho, aparece no estoque e no PDV, remover; foto do vinho novo no recebimento',async()=>{
  const img='/tmp/uitest/fixtures/foto_codigo.jpg';
  const p=await abrir(b,'iagobrito@hotmail.com');await irAdega(p,'Vinhos');await p.click('td >> text=Pinot Noir Reserva 750ml');await p.waitForSelector('#vn_foto',{state:'attached'});
  await p.setInputFiles('#vn_foto',img);await p.waitForSelector('#vn_fprev img');await p.click('#vn_ok');await p.waitForSelector('#vn_ok',{state:'detached'});await p.waitForTimeout(300);
  const up=await p.evaluate(()=>window.__uploads||[]);assert(up.length===1&&/^fl-fotos\/produtos\/.+\.jpg$/.test(up[0]),'upload no bucket de fotos: '+up);
  const v=await one(`select foto_url from fl_produtos where sku='PIN-NOI'`);assert(/^\/fotos-teste\/fl-fotos\/produtos\//.test(v.foto_url||''),'foto_url gravada: '+v.foto_url);
  await p.click('.abas2 >> text=Estoque');await p.waitForTimeout(400);assert(await p.$(`#conteudo img.foto-prod[src="${v.foto_url}"]`),'foto no estoque');
  assert(await p.$('#conteudo .foto-prod.sem'),'vinho sem foto mostra o ícone');
  await p.click('.abas2 >> text=Vinhos');await p.waitForTimeout(300);await p.click('td >> text=Pinot Noir Reserva 750ml');await p.waitForSelector('#vn_frem');await p.click('#vn_frem');await p.click('#vn_ok');await p.waitForSelector('#vn_ok',{state:'detached'});
  assert((await one(`select foto_url from fl_produtos where sku='PIN-NOI'`)).foto_url===null,'foto removida');
  // vinho novo com foto pelo recebimento
  await p.click('.barra-acoes >> text=Receber vinhos');await p.waitForSelector('#rb_man');await p.fill('#rb_f','IMPORTADORA DE VINHOS TESTE LTDA');await p.dispatchEvent('#rb_f','input');
  await p.click('#rb_mnovo');await p.waitForSelector('#nv_nome');await p.fill('#nv_nome','Vinho Com Foto 750ml');await p.fill('#nv_q','2');await p.setInputFiles('#nv_foto',img);await p.click('#nv_ok');await p.waitForSelector('#nv_nome',{state:'detached'});
  await confirmar(p);await p.waitForTimeout(600);const nf=await one(`select foto_url from fl_produtos where nome='Vinho Com Foto 750ml'`);assert(nf&&/fl-fotos\/produtos\//.test(nf.foto_url||''),'foto do vinho novo: '+JSON.stringify(nf));
  await p.context().close();
  const pdv=await abrir(b,'pdv1@teste.com');await pdv.goto(U+'/#pdv');await pdv.reload();await pdv.waitForSelector('#pv_b');await pdv.fill('#pv_b','Com Foto');await pdv.waitForTimeout(300);
  assert(await pdv.$('#pv_res img.foto-prod'),'foto na busca do PDV');await pdv.context().close();
});

console.log(`\n${ok} cenários da Adega OK, ${falhas.length} falha(s)`);falhas.forEach(f=>console.log(' - '+f));
await b.close();await db.end();process.exit(falhas.length?1:0);
})();
