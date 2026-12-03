// Relatório diário: entrada, venda, ajuste e lançamento do dia aparecem; texto para WhatsApp; permissões.
const {chromium,abrir}=require('./h.js');
let ok=0,falhas=[];
async function cen(nome,fn){try{await fn();ok++;console.log('OK  '+nome);}catch(e){falhas.push(nome+': '+e.message.split('\n')[0]);console.log('ERRO '+nome+': '+e.message.split('\n')[0]);}}
const assert=(c,m)=>{if(!c)throw new Error(m);};const U='http://localhost:8099';
(async()=>{
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
await cen('1. O dia aparece completo: venda do PDV, ajuste da Adega, lançamento financeiro e cadastros; texto do resumo',async()=>{
  const pdv=await abrir(b,'pdv1@teste.com');await pdv.goto(U+'/#pdv');await pdv.reload();await pdv.waitForSelector('#pv_b');
  await pdv.fill('#pv_b','Malbec');await pdv.press('#pv_b','Enter');await pdv.waitForTimeout(200);await pdv.click('.formas >> text=Dinheiro');await pdv.fill('#pv_rec','100');await pdv.click('#pv_ok');await pdv.waitForTimeout(1200);await pdv.context().close();
  const p=await abrir(b,'iagobrito@hotmail.com');
  await p.evaluate(async()=>{await rpc('fl_adega_ajuste',{p:{produto_id:REF.produtos.find(x=>x.sku==='VIN-ROS').id,modo:'saida',qtd:1,motivo:'Quebra',chave:novaChave()}});
    await q(sb.from('fl_lancamentos').insert({tipo:'pagar',natureza:'fornecedor',empresa_id:REF.empresas.find(e=>e.operacao==='roca').id,descricao:'Frete teste',valor:250,status:'pago',valor_pago:250,data_pagamento:hojeISO()}));});
  await p.goto(U+'/#relatorio');await p.reload();await p.waitForSelector('.rl-txt',{timeout:10000});const t=await p.innerText('#conteudo');const txt=await p.innerText('.rl-txt');
  assert(/Vendas: 1 · R\$\s*80,00/.test(txt),'venda no resumo: '+txt.slice(0,400));assert(/Dinheiro: 1/.test(txt),'forma de pagamento');assert(/Quebra/.test(txt),'ajuste no resumo');
  assert(/Pago no dia: R\$\s*250,00/.test(txt),'financeiro no resumo');assert(/Estoque no fim do dia: 9 garrafas/.test(txt),'estoque da Adega (11 − 1 venda − 1 quebra)');
  assert(t.includes('Itens vendidos')&&t.includes('Malbec Reserva')&&t.includes('Ajustes, perdas e inventário')&&t.includes('Frete teste'),'seções da tela');
  const tx=await p.evaluate(()=>relatorioTexto(hojeISO()));assert(tx.startsWith('*FL Gestão — Relatório do dia'),'função de texto');
  await p.click('text=◀ Dia anterior');await p.waitForSelector('.rl-txt');assert(/Sem movimentação no dia/.test(await p.innerText('.rl-txt')),'dia anterior sem movimento');
  assert(!p.erros.length,'erros JS: '+p.erros.join('|'));await p.screenshot({path:'/tmp/uitest/relatorio.png',fullPage:true});await p.context().close();
});
await cen('2. Operadores não veem o relatório; banco bloqueia',async()=>{
  for(const u of ['roca@teste.com','pdv1@teste.com']){const p=await abrir(b,u);const menu=(await p.$$eval('#nav button',x=>x.map(e=>e.textContent))).join('|');assert(!menu.includes('Relatório diário'),u+' vê');
    const r=await p.evaluate(async()=>{try{await rpc('fl_relatorio_dia',{p_dia:hojeISO()});return 'passou';}catch(e){return e.message;}});assert(/Sem permissão/.test(r),u+': '+r);await p.context().close();}
});
console.log(`\n${ok} cenários do relatório OK, ${falhas.length} falha(s)`);falhas.forEach(f=>console.log(' - '+f));
await b.close();process.exit(falhas.length?1:0);
})();
