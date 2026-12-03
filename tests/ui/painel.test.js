// Painel geral (Roca + FL Adega): números do banco, período, venda do PDV aparecendo, permissões.
const {chromium,abrir}=require('./h.js');
const {Pool}=require('pg');const db=new Pool({host:'/tmp/pgt',port:5499,user:'postgres',database:'t'});
let ok=0,falhas=[];
async function cen(nome,fn){try{await fn();ok++;console.log('OK  '+nome);}catch(e){falhas.push(nome+': '+e.message.split('\n')[0]);console.log('ERRO '+nome+': '+e.message.split('\n')[0]);}}
const assert=(c,m)=>{if(!c)throw new Error(m);};const U='http://localhost:8099';
(async()=>{
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
await cen('1. Administrador: painel com Roca e Adega, estoque da seed e sem erros',async()=>{
  const p=await abrir(b,'iagobrito@hotmail.com');await p.goto(U+'/#painel');await p.reload();await p.waitForSelector('#pn_c .kpis',{timeout:10000});
  const t=await p.innerText('#conteudo');
  assert(t.includes('Visão geral')&&t.includes('Roca Imports')&&t.includes('FL Adega'),'seções: '+t.slice(0,200));
  assert(/Garrafas em estoque\s*11/.test(t),'garrafas da Adega (10 Malbec + 1 Rosé)');assert(t.includes('Malbec Reserva 750ml'),'maiores estoques');
  assert(!p.erros.length,'erros JS: '+p.erros.join('|'));await p.screenshot({path:'/tmp/uitest/painel.png',fullPage:true});await p.context().close();
});
await cen('2. Venda no PDV aparece em "Hoje", no faturamento e nos mais vendidos; lucro bruto calculado',async()=>{
  const pdv=await abrir(b,'pdv1@teste.com');await pdv.goto(U+'/#pdv');await pdv.reload();await pdv.waitForSelector('#pv_b');
  await pdv.fill('#pv_b','Malbec');await pdv.press('#pv_b','Enter');await pdv.waitForTimeout(200);await pdv.click('.formas >> text=Pix');await pdv.click('#pv_ok');await pdv.waitForTimeout(1200);await pdv.context().close();
  const p=await abrir(b,'iagobrito@hotmail.com');await p.goto(U+'/#painel');await p.reload();await p.waitForSelector('#pn_c .kpis');
  await p.click('.pn-per >> text=Hoje');await p.waitForSelector('#pn_c .kpis');const t=await p.innerText('#pn_c');
  assert(/Hoje\s*R\$\s*80,00/.test(t),'hoje: '+t.match(/Hoje[\s\S]{0,40}/));assert(/Mais vendidos[\s\S]*Malbec Reserva/.test(t),'mais vendidos');
  assert(/Lucro bruto do período\s*R\$\s*40,00/.test(t),'lucro 80−40: '+(t.match(/Lucro bruto[\s\S]{0,40}/)||[''])[0]);assert(t.includes('Pix'),'forma de pagamento');
  await p.context().close();
});
await cen('3. Operador da Roca e operador de PDV não veem o painel; banco bloqueia',async()=>{
  for(const u of ['roca@teste.com','pdv1@teste.com']){const p=await abrir(b,u);const menu=(await p.$$eval('#nav button',x=>x.map(e=>e.textContent))).join('|');assert(!menu.includes('Painel geral'),u+' vê o painel');
    const r=await p.evaluate(async()=>{try{await rpc('fl_painel',{p_de:'2026-01-01',p_ate:'2026-12-31'});return 'passou';}catch(e){return e.message;}});assert(/Sem permissão/.test(r),u+': '+r);await p.context().close();}
});
console.log(`\n${ok} cenários do painel OK, ${falhas.length} falha(s)`);falhas.forEach(f=>console.log(' - '+f));
await b.close();await db.end();process.exit(falhas.length?1:0);
})();
