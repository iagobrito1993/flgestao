// Recebimento pela nota fiscal: XML, PDF/foto (leitura simulada), nota de bonificação, espelho do pedido,
// ficha do fornecedor, cadastro de produtos, vínculo com fator, custo médio e permissões. Base de teste local.
const {chromium,abrir,responderRb}=require('./h.js');
const {Pool,types}=require('pg');types.setTypeParser(1700,parseFloat);types.setTypeParser(20,v=>parseInt(v));
const db=new Pool({host:'/tmp/pgt',port:5499,user:'postgres',database:'t'});
const one=async(sql,p)=>(await db.query(sql,p)).rows[0];
const all=async(sql,p)=>(await db.query(sql,p)).rows;
const fs=require('fs');const path=require('path');
const FX=fs.existsSync(path.join(__dirname,'fixtures'))?path.join(__dirname,'fixtures'):path.join(__dirname,'../fixtures');
let ok=0,falhas=[];
async function cen(nome,fn){try{await fn();ok++;console.log('OK  '+nome);}catch(e){falhas.push(nome+': '+e.message.split('\n')[0]);console.log('ERRO '+nome+': '+e.message.split('\n')[0]);}}
const assert=(c,m)=>{if(!c)throw new Error(m);};
const perto=(a,b,m)=>assert(Math.abs(a-b)<0.005,`${m}: esperado ${b}, veio ${a}`);
const ia=async(...r)=>fetch('http://localhost:8099/__ia',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(r)});
const iaChamadas=async()=>(await fetch('http://localhost:8099/__ia_chamadas')).json();
const saldo=(sku,loc='Cuiabá (Roca)')=>one(`select coalesce(sum(m.qtd),0)::numeric s from fl_mov m join fl_produtos p on p.id=m.produto_id join fl_locais l on l.id=m.local_id where upper(p.sku)=upper($1) and l.nome=$2`,[sku,loc]).then(r=>+r.s);
const custoMov=sku=>all(`select c.custo_unit from fl_mov m join fl_mov_custo c on c.mov_id=m.id join fl_produtos p on p.id=m.produto_id where upper(p.sku)=upper($1) order by m.id`,[sku]).then(r=>r.map(x=>+x.custo_unit));
async function shot(p,n){await p.screenshot({path:`/tmp/uitest/nf_${n}.png`,fullPage:true});}
async function abrirReceb(p){await p.goto('http://localhost:8099/#roca');await p.reload();await p.waitForSelector('text=Receber mercadoria');await p.click('.barra-acoes >> text=Receber mercadoria');await p.waitForSelector('#rb_nf',{state:'attached'});}
const semIA=async p=>{const t=await p.innerText('#modal');assert(!/\bIA\b|intelig[eê]ncia artificial|Anthropic|Claude/i.test(t),'tela menciona IA: '+(t.match(/.{0,40}\b(IA|Anthropic|Claude)\b.{0,40}/i)||[''])[0]);};
async function lerArquivos(p,arqs){await p.setInputFiles('#rb_nf',arqs);for(let k=0;k<60;k++){const t=await p.innerText('#rb_nfst');if(!/Lendo/.test(t))break;await p.waitForTimeout(250);}}
async function lerEspelho(p,arq){await p.setInputFiles('#rb_ep',arq);for(let k=0;k<60;k++){const t=await p.innerText('#rb_epst');if(!/Lendo/.test(t))break;await p.waitForTimeout(250);}}
const linhas=p=>p.$$eval('#rb_it tbody tr',trs=>trs.map(tr=>{const ins=[...tr.querySelectorAll('td.n input')].map(i=>i.value);const tds=[...tr.querySelectorAll('td')];
  return {txt:tr.innerText,pago:+ins[0],bonus:+ins[1],rec:+ins[2],custo:ins[3],medio:(tds[5]||{}).innerText||''};}));
async function campo(p,linha,col,valor){const ins=await p.$$(`#rb_it tbody tr:nth-child(${linha}) td.n input`);await ins[col].fill(String(valor));await ins[col].dispatchEvent('change');await p.waitForTimeout(150);}
async function confirmar(p){await responderRb(p);await p.click('#rb_ok');await p.waitForSelector('#rb_ok',{state:'detached',timeout:10000});await p.waitForTimeout(400);}
const erroModal=p=>p.innerText('#modal .erro');

// respostas simuladas da leitura de PDF/foto (mesmo formato da função fl-nf-ia)
const NOTA_VENDA={status:200,body:{nota:{fornecedor:'DISTRIBUIDORA PDF LTDA',cnpj_fornecedor:'22333444000155',fornecedor_ie:'13.000.111-2',fornecedor_endereco:'Av. Teste, 50',fornecedor_cidade:'Várzea Grande',fornecedor_uf:'MT',fornecedor_cep:'78110000',fornecedor_telefone:'(65) 3333-0000',
  numero:'000000777',serie:'1',chave:'',emissao:'2026-12-01',natureza:'VENDA',valor_produtos:1000,desconto:50,frete:30,valor_total:980,
  itens:[{codigo:'P-1',ean:'7890000000017',descricao:'RACAO PREMIUM AD 15KG',nome_cadastro:'Ração Premium Adulto 15kg',marca:'Premium',categoria:'Ração',unidade:'UN',qtd:10,valor_unit:80,valor_total:800,cfop:'5102'},
         {codigo:'P-2',ean:'',descricao:'PETISCO BIFINHO 500G',nome_cadastro:'Petisco Bifinho 500g',marca:'',categoria:'Petiscos',unidade:'UN',qtd:20,valor_unit:10,valor_total:200,cfop:'5102'}],
  observacoes:'Leitura feita pela IA. Soma dos itens confere com o total.'}}};
const NOTA_BONIF={status:200,body:{nota:{fornecedor:'DISTRIBUIDORA PDF LTDA',cnpj_fornecedor:'22333444000155',numero:'778',serie:'1',natureza:'REMESSA EM BONIFICAÇÃO',nota_bonificacao:true,valor_total:100,
  itens:[{codigo:'P-1',descricao:'RACAO PREMIUM AD 15KG',unidade:'UN',qtd:2,valor_unit:80,valor_total:160,cfop:'5910'},{codigo:'P-2',descricao:'PETISCO BIFINHO 500G',unidade:'UN',qtd:5,valor_unit:10,valor_total:50,cfop:'5910'}]}}};
const ESPELHO={status:200,body:{pedido:{fornecedor:'DISTRIBUIDORA PDF LTDA',cnpj_fornecedor:'22333444000155',numero_pedido:'PED-900',
  itens:[{codigo:'P-1',descricao:'RACAO PREMIUM AD 15KG',qtd_paga:10,qtd_bonificada:2,valor_unit:80,valor_total:800},{codigo:'P-2',descricao:'PETISCO BIFINHO 500G',qtd_paga:20,qtd_bonificada:5,valor_unit:10,valor_total:200},
         {codigo:'P-9',descricao:'BRINQUEDO BOLINHA',qtd_paga:0,qtd_bonificada:4,valor_unit:0,valor_total:0}],observacoes:'A IA juntou a linha de bonificação.'}}};

(async()=>{
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
const pdf=path.join(FX,'danfe-teste.pdf'),foto=path.join(FX,'danfe-teste-foto.jpg'),esp=path.join(FX,'espelho-pedido-teste.pdf');
// a base de teste já tem um vinho com o EAN 7891234567895: a nota usa outro EAN
const xml='/tmp/uitest/nfe-teste.xml';fs.writeFileSync(xml,fs.readFileSync(path.join(FX,'nfe-teste.xml'),'utf8').replace(/7891234567895/g,'7891000000013'));

await cen('1. XML de venda: fornecedor novo abre a ficha preenchida; sem salvar a ficha, a entrada é recusada',async()=>{
  const p=await abrir(b,'iagobrito@hotmail.com');await abrirReceb(p);
  await lerArquivos(p,xml);const st=await p.innerText('#rb_nfst');
  assert(st.includes('Nota lida (XML)')&&st.includes('NF 4587/1')&&st.includes('3 novos'),'status XML: '+st);
  assert(await p.inputValue('#rb_f')==='DISTRIBUIDORA EXEMPLO DE TESTE LTDA','fornecedor');assert(await p.inputValue('#rb_doc')==='NF 4587/1','documento');
  await p.waitForSelector('#rf_nome');assert(await p.inputValue('#rf_cnpj')==='11222333000181','CNPJ na ficha');
  const l=await linhas(p);assert(l.length===3,'3 itens');assert(l[0].pago===20&&l[0].rec===20&&l[0].bonus===0,'qtd item 1');perto(+l[0].custo,46.2957,'custo XML item 1');
  assert(l.every(x=>x.txt.includes('NOVO')),'itens novos marcados');await semIA(p);
  await p.click('#rb_ok');await p.waitForTimeout(500);assert(/Cadastre o fornecedor/.test(await erroModal(p)),'deveria exigir fornecedor: '+await erroModal(p));
  assert(+(await one('select count(*) n from fl_compras')).n===0,'não deveria gravar compra');
  await p.fill('#rf_telefone','(65) 9999-0000');await p.click('#rf_ok');await p.waitForSelector('#rb_fst >> text=Fornecedor cadastrado');
  const f=await one(`select * from fl_fornecedores where cnpj='11222333000181'`);assert(f&&f.nome==='DISTRIBUIDORA EXEMPLO DE TESTE LTDA','fornecedor gravado');assert(f.telefone==='(65) 9999-0000','telefone completado na ficha');
  await shot(p,'1_xml');await confirmar(p);
  const c=await one(`select * from fl_compras order by id desc limit 1`);assert(c.fornecedor_id===f.id&&c.documento==='NF 4587/1'&&c.status==='recebida','compra: '+JSON.stringify(c));
  const nx=await one(`select * from fl_notas where tipo='entrada' and numero='4587'`);assert(nx&&nx.origem==='xml'&&nx.conferida&&nx.xml_path&&nx.status_receb==='recebida','nota XML salva: '+JSON.stringify(nx));
  const ps=await all(`select sku,nome,ean,custo_aquisicao from fl_produtos where sku like 'TF-%' order by sku`);assert(ps.length===3,'3 produtos cadastrados');
  assert(ps[0].ean==='7891000000013','EAN cadastrado');perto(+ps[0].custo_aquisicao,46.2957,'custo de aquisição do novo produto');
  const cods=await all(`select codigo,fator from fl_codigos where origem='fornecedor' and escopo='11222333000181' order by codigo`);assert(cods.length===3,'vínculos do fornecedor');
  assert(await saldo('TF-0101')===20&&await saldo('TF-0202')===5&&await saldo('TF-0303')===30,'saldos');perto((await custoMov('TF-0101'))[0],46.2957,'custo no estoque');
  await p.context().close();
});

await cen('1b. Fornecedor cadastrado em outra aba/por outra pessoa com a tela aberta: salvar a ficha reaproveita o cadastro e a entrada é gravada',async()=>{
  const xml2='/tmp/uitest/nfe-teste-b.xml';fs.writeFileSync(xml2,fs.readFileSync(xml,'utf8').replace(/11222333000181/g,'33444555000166').replace(/DISTRIBUIDORA EXEMPLO DE TESTE LTDA/g,'PREMIUN VET DISTRIBUIDORA LTDA').replace(/<nNF>4587</g,'<nNF>9901<'));
  const p=await abrir(b,'iagobrito@hotmail.com');await abrirReceb(p);await lerArquivos(p,xml2);await p.waitForSelector('#rf_nome');
  await db.query(`insert into fl_fornecedores(cnpj,nome,uf) values('33444555000166','PREMIUN VET DISTRIBUIDORA LTDA','MT')`);
  await p.click('#rf_ok');await p.waitForSelector('#rb_fst >> text=Fornecedor cadastrado',{timeout:5000});
  assert(await p.innerText('#rf_er').catch(()=>'')==='','sem erro na ficha');
  assert(+(await one(`select count(*) n from fl_fornecedores where cnpj='33444555000166'`)).n===1,'não duplicou o fornecedor');
  await confirmar(p);const c=await one(`select c.*,f.cnpj from fl_compras c join fl_fornecedores f on f.id=c.fornecedor_id order by c.id desc limit 1`);
  assert(c.cnpj==='33444555000166'&&/9901/.test(c.documento),'compra: '+JSON.stringify(c));await p.context().close();
});

await cen('1c. Fornecedor cadastrado por fora depois de fechar a ficha: confirmar a entrada reconhece sem pedir cadastro de novo',async()=>{
  const xml3='/tmp/uitest/nfe-teste-c.xml';fs.writeFileSync(xml3,fs.readFileSync(xml,'utf8').replace(/11222333000181/g,'44555666000177').replace(/DISTRIBUIDORA EXEMPLO DE TESTE LTDA/g,'OUTRA DISTRIBUIDORA LTDA').replace(/<nNF>4587</g,'<nNF>9902<'));
  const p=await abrir(b,'iagobrito@hotmail.com');await abrirReceb(p);await lerArquivos(p,xml3);await p.waitForSelector('#rf_nome');
  await p.click('text=Fechar ficha');await db.query(`insert into fl_fornecedores(cnpj,nome) values('44555666000177','OUTRA DISTRIBUIDORA LTDA')`);
  await confirmar(p);const c=await one(`select c.*,f.cnpj from fl_compras c join fl_fornecedores f on f.id=c.fornecedor_id order by c.id desc limit 1`);
  assert(c.cnpj==='44555666000177','compra: '+JSON.stringify(c));await p.context().close();
});

await cen('2. Mesma nota de novo: avisa duplicidade e reconhece os 3 produtos já cadastrados',async()=>{
  const p=await abrir(b,'iagobrito@hotmail.com');await abrirReceb(p);await lerArquivos(p,xml);
  const st=await p.innerText('#rb_nfst');assert(st.includes('3 já cadastrados, 0 novos'),'reconhecimento: '+st);assert(/Já existe entrada com NF 4587\/1/.test(st),'aviso de duplicidade');
  assert(await p.innerText('#rb_fst').then(t=>t.includes('Fornecedor cadastrado')),'fornecedor reconhecido');assert(!(await p.$('#rf_nome')),'ficha não deveria abrir');
  const l=await linhas(p);assert(!l.some(x=>x.txt.includes('NOVO')),'nenhum item novo');
  await lerArquivos(p,xml);assert(/já foi lida nesta entrada/.test(await p.innerText('#rb_nfst')),'mesma nota duas vezes na mesma entrada');
  assert((await linhas(p))[0].pago===20,'não duplicou quantidades');await p.context().close();
});

await cen('3. PDF de venda + PDF da nota de bonificação: bonificados entram sem custo e baixam o custo médio',async()=>{
  const p=await abrir(b,'iagobrito@hotmail.com');await abrirReceb(p);
  await ia(NOTA_VENDA,NOTA_BONIF);await lerArquivos(p,[pdf,pdf]);
  const ch=await iaChamadas();assert(ch.length===2&&ch.every(x=>x.tipo==='application/pdf'&&x.modo==='nota'),'chamadas de leitura: '+JSON.stringify(ch));
  const st=await p.innerText('#rb_nfst');assert(st.includes('Nota lida (PDF)')&&st.includes('nota de bonificação'),'status: '+st);
  assert(await p.inputValue('#rb_doc')==='NF 777/1 + NF 778/1','documento com as duas notas: '+await p.inputValue('#rb_doc'));
  await p.waitForSelector('#rf_nome');assert(await p.inputValue('#rf_cidade')==='Várzea Grande'&&await p.inputValue('#rf_telefone')==='(65) 3333-0000','ficha preenchida pelo PDF');
  await semIA(p);
  const l=await linhas(p);assert(l.length===2,'2 itens (bonificação juntou com a venda)');
  // ração: 800 −50*800/1000 +30*800/1000 = 784 → 78,40 pago; 10 pagos + 2 bonif = 784/12 = 65,33
  assert(l[0].pago===10&&l[0].bonus===2&&l[0].rec===12,'ração pago/bonif/chegou: '+JSON.stringify(l[0]));perto(+l[0].custo,78.4,'custo nota ração');
  assert(l[0].medio.includes('65,33'),'custo médio ração na tela: '+l[0].medio);
  assert(l[1].pago===20&&l[1].bonus===5&&l[1].medio.includes('7,84'),'petisco: '+JSON.stringify(l[1]));
  assert(await p.inputValue('#rb_it tbody tr:nth-child(1) input[title="Nome do cadastro"]')==='Ração Premium Adulto 15kg'&&l[0].txt.includes('Premium · Ração'),'nome limpo e marca sugeridos');
  await p.click('#rf_ok');await p.waitForSelector('#rb_fst >> text=Fornecedor cadastrado');await shot(p,'3_bonif');await confirmar(p);
  const it=await one(`select i.* from fl_compra_itens i join fl_produtos p on p.id=i.produto_id where p.sku='P-1' order by i.id desc limit 1`);
  assert(+it.qtd===12&&+it.qtd_bonificada===2,'item gravado com bonificação');perto(+it.custo_nota,78.4,'custo_nota');perto(+it.custo_unit,65.3333,'custo médio gravado');
  perto((await custoMov('P-1'))[0],65.3333,'custo médio no estoque');assert(await saldo('P-1')===12&&await saldo('P-2')===25,'saldos com bonificação');
  const pr=await one(`select * from fl_produtos where sku='P-1'`);assert(pr.marca==='Premium'&&pr.categoria==='Ração'&&pr.nome==='Ração Premium Adulto 15kg','dados do cadastro');
  const f=await one(`select * from fl_fornecedores where cnpj='22333444000155'`);assert(f.cidade==='Várzea Grande'&&f.uf==='MT'&&f.cep==='78110000','fornecedor completo');
  await p.context().close();
});

await cen('3b. Nota com 2 folhas (fotos): folhas juntadas na mesma nota, perguntas obrigatórias e nota salva em Notas fiscais de entrada',async()=>{
  const cab={fornecedor:'FOLHAS PET LTDA',cnpj_fornecedor:'55666777000188',numero:'5001',serie:'1',chave:'',emissao:'2026-12-02',natureza:'VENDA',valor_total:700};
  const F1={status:200,body:{nota:{...cab,itens:[{codigo:'F-1',descricao:'AREIA GATO 4KG',nome_cadastro:'Areia Gato 4kg',unidade:'UN',qtd:10,valor_unit:20,valor_total:200,cfop:'5102'},{codigo:'F-2',descricao:'COLEIRA P',nome_cadastro:'Coleira P',unidade:'UN',qtd:10,valor_unit:10,valor_total:100,cfop:'5102'}]}}};
  const F2={status:200,body:{nota:{...cab,itens:[{codigo:'F-3',descricao:'COMEDOURO INOX',nome_cadastro:'Comedouro Inox',unidade:'UN',qtd:20,valor_unit:20,valor_total:400,cfop:'5102'}]}}};
  const p=await abrir(b,'iagobrito@hotmail.com');await abrirReceb(p);
  await ia(F1,F2,F2);await lerArquivos(p,[foto,foto]);
  let st=await p.innerText('#rb_nfst');assert(/Folha 2 juntada/.test(st),'folha 2: '+st);assert((await linhas(p)).length===3,'3 itens das 2 folhas');
  await lerArquivos(p,foto);assert(/esta folha já foi lida/.test(await p.innerText('#rb_nfst')),'mesma folha de novo');assert((await linhas(p)).length===3,'não duplicou');
  assert(/2 folha\(s\) lida\(s\)/.test(await p.innerText('#rb_perg')),'mostra folhas lidas');
  await p.waitForSelector('#rf_nome');await p.click('#rf_ok');await p.waitForSelector('#rb_fst >> text=Fornecedor cadastrado');
  await p.click('#rb_ok');await p.waitForTimeout(400);assert(/mais de uma folha/.test(await erroModal(p)),'exige pergunta das folhas: '+await erroModal(p));
  await p.check('input[name=rb_q1][value=falta]');await p.click('#rb_ok');await p.waitForTimeout(400);assert(/Falta ler folha/.test(await erroModal(p)),'falta folha');
  await p.check('input[name=rb_q1][value=todas]');await p.click('#rb_ok');await p.waitForTimeout(400);assert(/teve bonificação/.test(await erroModal(p)),'exige pergunta da bonificação');
  await p.check('input[name=rb_q2][value=sim]');await p.click('#rb_ok');await p.waitForTimeout(400);assert(/nenhum item tem quantidade bonificada/.test(await erroModal(p)),'sim sem bonificados');
  assert(+(await one(`select count(*) n from fl_compras where documento like '%5001%'`)).n===0,'nada gravado antes de responder');
  await p.check('input[name=rb_q2][value=nao]');await semIA(p);await confirmar(p);
  const c=await one(`select * from fl_compras where documento like '%5001%'`);assert(c&&c.status==='recebida','compra gravada');
  const n=await one(`select * from fl_notas where tipo='entrada' and numero='5001'`);assert(n&&n.parceiro_doc==='55666777000188'&&n.status_receb==='recebida'&&n.origem==='imagem'&&n.pdf_path,'nota em Notas fiscais de entrada: '+JSON.stringify(n));
  const ni=await all(`select codigo,qtd,produto_id from fl_nota_itens where nota_id=$1 order by n_item`,[n.id]);assert(ni.length===3&&ni.every(i=>i.produto_id),'itens da nota com produto: '+JSON.stringify(ni));
  await p.context().close();
});

await cen('4. Espelho do pedido: bonificação por item, aviso de item fora da nota e de quantidade diferente; espelho fica na compra',async()=>{
  const p=await abrir(b,'iagobrito@hotmail.com');await abrirReceb(p);
  const venda=JSON.parse(JSON.stringify(NOTA_VENDA));venda.body.nota.numero='779';venda.body.nota.itens[1].qtd=18;venda.body.nota.itens[1].valor_total=180;
  await ia(venda);await lerArquivos(p,foto);assert((await iaChamadas())[0].tipo==='image/jpeg','foto enviada como JPEG');
  assert((await p.innerText('#rb_nfst')).includes('Nota lida (foto)'),'status foto');assert((await p.innerText('#rb_nfst')).includes('2 já cadastrados'),'produtos reconhecidos pelo vínculo');
  await ia(ESPELHO);await lerEspelho(p,esp);const ch=await iaChamadas();assert(ch[0].modo==='pedido','modo pedido');
  const st=await p.innerText('#rb_epst');assert(st.includes('pedido PED-900')&&st.includes('11 unidades bonificadas'),'status espelho: '+st);
  assert(/BRINQUEDO BOLINHA/.test(st),'aviso de item do pedido fora da nota');assert(/PETISCO BIFINHO 500G: pedido 20 pagos, nota 18/.test(st),'aviso de quantidade diferente: '+st);
  assert(!/\bIA\b/.test(st),'observação do espelho sem menção a IA');await semIA(p);
  const l=await linhas(p);assert(l[0].bonus===2&&l[0].rec===12&&l[1].bonus===5&&l[1].rec===23,'bonificação do espelho: '+JSON.stringify(l));
  assert(l[0].txt.includes('espelho do pedido'),'origem da bonificação indicada');
  await confirmar(p);const c=await one(`select * from fl_compras order by id desc limit 1`);assert(c.pedido==='PED-900'&&/^espelhos\//.test(c.espelho_path||''),'pedido e espelho gravados: '+JSON.stringify(c));
  // detalhe da compra
  await p.click('.abas2 >> text=Recebimentos');await p.waitForTimeout(500);await p.click(`td >> text=NF 779/1`);await p.waitForSelector('#modal >> text=espelho do pedido');
  const t=await p.innerText('#modal');assert(t.includes('pedido PED-900')&&t.includes('dos quais bonificados')&&t.includes('Custo médio'),'detalhe da compra: '+t.slice(0,300));
  await shot(p,'4_compra');await p.context().close();
});

await cen('5. Bonificação digitada à mão: 10 pagos a R$ 100 + 2 bonificados → custo médio R$ 83,33',async()=>{
  const p=await abrir(b,'iagobrito@hotmail.com');await abrirReceb(p);
  await p.fill('#rb_f','DISTRIBUIDORA EXEMPLO DE TESTE LTDA');await p.dispatchEvent('#rb_f','input');await p.fill('#rb_doc','PED-MANUAL');
  await p.fill('#rb_p','FONE-X · Fone Bluetooth X');await p.press('#rb_p','Enter');await p.waitForSelector('#rb_it table');
  await campo(p,1,0,10);await campo(p,1,3,100);await campo(p,1,1,2);
  const l=await linhas(p);assert(l[0].rec===12,'chegou agora acompanha pago+bonificado');assert(l[0].medio.includes('83,33'),'custo médio: '+l[0].medio);
  await campo(p,1,2,13);await p.click('#rb_ok');await p.waitForTimeout(400);assert(/não pode passar do pago \+ bonificado/.test(await erroModal(p)),'limite do chegou agora');
  await campo(p,1,2,8);const antes=await saldo('FONE-X');await confirmar(p);
  const it=await one(`select i.* from fl_compra_itens i join fl_compras c on c.id=i.compra_id where c.documento='PED-MANUAL'`);
  assert(+it.qtd===12&&+it.qtd_bonificada===2,'gravado 12 (2 bonif.)');perto(+it.custo_unit,83.3333,'custo médio');assert(await saldo('FONE-X')===antes+8,'entrada parcial de 8');
  const c=await one(`select status from fl_compras where documento='PED-MANUAL'`);assert(c.status==='parcial','fica pendente o restante');
  await p.context().close();
});

await cen('6. Item em caixa vinculado a produto existente com fator 12; na próxima nota o fator vem sozinho',async()=>{
  const x=fs.readFileSync(xml,'utf8').replace(/<det nItem="2">[\s\S]*?<\/det>/,'').replace(/<det nItem="3">[\s\S]*?<\/det>/,'')
    .replace('<cProd>TF-0101</cProd><cEAN>7891000000013</cEAN><xProd>FONE BLUETOOTH TESTE X1 PRETO</xProd>','<cProd>CX-FONE</cProd><cEAN>SEM GTIN</cEAN><xProd>FONE X CAIXA C/12</xProd>')
    .replace('<uCom>UN</uCom><qCom>20</qCom><vUnCom>45.90</vUnCom><vProd>918.00</vProd><vFrete>23.05</vFrete><vDesc>15.14</vDesc>','<uCom>CX</uCom><qCom>2</qCom><vUnCom>600.00</vUnCom><vProd>1200.00</vProd>')
    .replace(/<nNF>4587<\/nNF>/,'<nNF>5001</nNF>').replace(/NFe51261211222333000181550010000045871123456780/,'NFe51261211222333000181550010000050011123456780').replace(/<chNFe>[^<]+/,'<chNFe>51261211222333000181550010000050011123456780');
  const arq='/tmp/uitest/nf_cx.xml';fs.writeFileSync(arq,x);
  const p=await abrir(b,'iagobrito@hotmail.com');p.respostaPrompt='12';await abrirReceb(p);await lerArquivos(p,arq);
  const l0=await linhas(p);assert(l0.length===1&&l0[0].txt.includes('NOVO'),'item da caixa aparece como novo');
  await p.fill('#rb_it tbody tr:nth-child(1) input[list="rb_px_dl"]','FONE-X · Fone Bluetooth X');await p.dispatchEvent('#rb_it tbody tr:nth-child(1) input[list="rb_px_dl"]','change');await p.waitForTimeout(300);
  const l=await linhas(p);assert(l[0].pago===24&&l[0].rec===24&&!l[0].txt.includes('NOVO'),'2 caixas × 12 = 24: '+JSON.stringify(l[0]));perto(+l[0].custo,50,'custo por unidade (600/12)');
  await confirmar(p);const cod=await one(`select fator from fl_codigos where origem='fornecedor' and codigo='CX-FONE'`);assert(+cod.fator===12,'fator gravado no vínculo');
  assert(+(await one(`select count(*) n from fl_produtos where sku='CX-FONE'`)).n===0,'não criou produto da caixa');
  const p2=await abrir(b,'iagobrito@hotmail.com');await abrirReceb(p2);await lerArquivos(p2,arq);const l2=await linhas(p2);
  assert(l2[0].pago===24&&l2[0].txt.includes('Fone Bluetooth X'),'fator aplicado automaticamente: '+JSON.stringify(l2[0]));
  await p.context().close();await p2.context().close();
});

await cen('7. SKU e nome do produto novo podem ser ajustados antes de confirmar; remover item',async()=>{
  const p=await abrir(b,'iagobrito@hotmail.com');await abrirReceb(p);
  const v=JSON.parse(JSON.stringify(NOTA_VENDA));v.body.nota.numero='800';v.body.nota.itens=[{codigo:'NOVO-1',descricao:'COLEIRA AZUL M',nome_cadastro:'Coleira Azul M',unidade:'UN',qtd:4,valor_unit:25,valor_total:100},{codigo:'NOVO-2',descricao:'ITEM A REMOVER',qtd:1,valor_unit:5,valor_total:5}];
  await ia(v);await lerArquivos(p,pdf);
  const sku=await p.$('#rb_it tbody tr:nth-child(1) input[placeholder="SKU"]');await sku.fill('col-az-m');await sku.dispatchEvent('change');
  const nm=await p.$('#rb_it tbody tr:nth-child(1) input[title="Nome do cadastro"]');await nm.fill('Coleira Nylon Azul Tam. M');await nm.dispatchEvent('change');
  await p.click('#rb_it tbody tr:nth-child(2) >> text=remover');await p.waitForTimeout(200);assert((await linhas(p)).length===1,'item removido');
  await confirmar(p);const pr=await one(`select * from fl_produtos where sku='COL-AZ-M'`);assert(pr&&pr.nome==='Coleira Nylon Azul Tam. M','produto com SKU/nome ajustados');
  assert(+(await one(`select count(*) n from fl_produtos where sku='NOVO-2'`)).n===0,'item removido não foi cadastrado');await p.context().close();
});

await cen('8. Operador da Roca (sem permissão de custo): lê a nota, não vê custos e consegue dar entrada',async()=>{
  const p=await abrir(b,'roca@teste.com');await abrirReceb(p);
  const v=JSON.parse(JSON.stringify(NOTA_VENDA));v.body.nota.numero='900';v.body.nota.itens=[{codigo:'R-1',descricao:'AREIA SANITARIA 4KG',nome_cadastro:'Areia Sanitária 4kg',unidade:'UN',qtd:6,valor_unit:12,valor_total:72}];
  await ia(v);await lerArquivos(p,pdf);const h=await p.innerText('#rb_it thead');assert(!/Custo/.test(h),'não deveria mostrar custos: '+h);
  await confirmar(p);const pr=await one(`select * from fl_produtos where sku='R-1'`);assert(pr&&pr.custo_aquisicao===null,'produto criado sem custo (sem permissão)');assert(await saldo('R-1')===6,'entrada feita');
  await p.context().close();
});

await cen('9. Erros de leitura aparecem sem detalhes técnicos; arquivo de outro tipo é recusado',async()=>{
  await iaChamadas();const p=await abrir(b,'iagobrito@hotmail.com');await abrirReceb(p);
  await ia({status:502,body:{erro:'IA indisponível: overloaded_error from Anthropic model'}});await lerArquivos(p,pdf);
  let t=await p.innerText('#rb_nfst');assert(t.includes('Leitura indisponível no momento')&&!/Anthropic|IA\b/.test(t),'erro amigável: '+t);
  await ia({status:422,body:{erro:'Não foi possível ler o documento. Tente uma foto mais nítida ou o PDF.'}});await lerArquivos(p,foto);
  assert((await p.innerText('#rb_nfst')).includes('foto mais nítida'),'mensagem de foto ilegível');
  fs.writeFileSync('/tmp/uitest/planilha.csv','a;b\n1;2');await lerArquivos(p,'/tmp/uitest/planilha.csv');assert(/Envie o XML, o PDF ou uma foto/.test(await p.innerText('#rb_nfst')),'tipo recusado');
  fs.writeFileSync('/tmp/uitest/ruim.xml','<nada/>');await lerArquivos(p,'/tmp/uitest/ruim.xml');assert(/Não é um XML de NF-e/.test(await p.innerText('#rb_nfst')),'XML inválido');
  assert((await iaChamadas()).length===2,'csv/xml não chamam a leitura remota');await semIA(p);await p.context().close();
});

await cen('10. Aba Fornecedores: lista com nº de compras, edição e CNPJ inválido recusado',async()=>{
  const p=await abrir(b,'iagobrito@hotmail.com');await p.goto('http://localhost:8099/#roca');await p.reload();await p.waitForSelector('.abas2');
  await p.click('.abas2 >> text=Fornecedores');await p.waitForSelector('text=DISTRIBUIDORA PDF LTDA');const t=await p.innerText('#conteudo');
  assert(t.includes('Várzea Grande/MT')&&t.includes('22333444000155'),'lista: '+t.slice(0,300));
  await p.click('td >> text=DISTRIBUIDORA PDF LTDA');await p.waitForSelector('#fo_nome');await p.fill('#fo_cnpj','123');await p.click('#fo_ok');await p.waitForTimeout(300);
  assert(/CNPJ\/CPF inválido/.test(await erroModal(p)),'validação de CNPJ');await p.fill('#fo_cnpj','22333444000155');await p.fill('#fo_email','compras@pdf.com');await p.click('#fo_ok');await p.waitForTimeout(500);
  assert((await one(`select email from fl_fornecedores where cnpj='22333444000155'`)).email==='compras@pdf.com','edição gravada');await shot(p,'10_fornecedores');await p.context().close();
});

await cen('11. Sem erros de JavaScript e sem menção a IA na tela de recebimento',async()=>{
  const p=await abrir(b,'iagobrito@hotmail.com');await abrirReceb(p);await semIA(p);
  assert(!p.erros.length,'erros JS: '+p.erros.join(' | '));await p.context().close();
});

console.log(`\n${ok} cenários de recebimento OK, ${falhas.length} falha(s)`);falhas.forEach(f=>console.log(' - '+f));
await b.close();await db.end();process.exit(falhas.length?1:0);
})();
