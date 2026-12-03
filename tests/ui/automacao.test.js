// Relatórios automáticos: config (desativado por padrão), destinatários, geração com dados reais,
// simulação marcada, envio pelo WhatsApp Web registrado no histórico, exportações e permissões.
const {chromium,abrir}=require('./h.js');
let ok=0,falhas=[];
async function cen(nome,fn){try{await fn();ok++;console.log('OK  '+nome);}catch(e){falhas.push(nome+': '+e.message.split('\n')[0]);console.log('ERRO '+nome+': '+e.message.split('\n')[0]);}}
const assert=(c,m)=>{if(!c)throw new Error(m);};const U='http://localhost:8099';
(async()=>{
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
await cen('1. Tela: envio automático DESATIVADO por padrão, destinatário de teste cadastrado, número inválido recusado',async()=>{
  const p=await abrir(b,'iagobrito@hotmail.com');await p.goto(U+'/#automacao');await p.reload();await p.waitForSelector('#ra_g');
  const t=await p.innerText('#conteudo');assert(t.includes('DESATIVADO'),'deve começar desativado');assert(t.includes('+55 (73) 98804-5555'),'destinatário de teste');
  assert(await p.inputValue('#ra_h')==='19:00','horário 19:00');
  await p.fill('#ra_dn','Sócio');await p.fill('#ra_dt','123');await p.click('#ra_dadd');await p.waitForTimeout(300);assert(/inválido/.test(await p.innerText('#toast')),'número inválido');
  await p.fill('#ra_dt','(65) 99999-1234');await p.click('#ra_dadd');await p.waitForFunction(()=>document.body.innerText.includes('+55 (65) 99999-1234'));
  assert(!p.erros.filter(e=>!/inválido/.test(e)).length,'erros JS: '+p.erros.join('|'));await p.context().close();
});
await cen('2. Relatório real do dia: entrada de venda aparece, sem marca de simulação; WhatsApp Web abre com o texto e fica no histórico',async()=>{
  const pdv=await abrir(b,'pdv1@teste.com');await pdv.goto(U+'/#pdv');await pdv.reload();await pdv.waitForSelector('#pv_b');
  await pdv.fill('#pv_b','Malbec');await pdv.press('#pv_b','Enter');await pdv.waitForTimeout(200);await pdv.click('.formas >> text=Dinheiro');await pdv.fill('#pv_rec','100');await pdv.click('#pv_ok');await pdv.waitForTimeout(500);await pdv.context().close();
  const p=await abrir(b,'iagobrito@hotmail.com');await p.goto(U+'/#automacao');await p.reload();await p.waitForSelector('#ra_g');
  await p.click('#ra_g');await p.waitForSelector('.wa-bolha',{timeout:15000});const txt=await p.innerText('.wa-bolha');
  assert(!/SIMULAÇÃO/.test(txt),'real não pode ter SIMULAÇÃO');assert(/Vendas/.test(txt)&&/80,00/.test(txt),'venda no texto: '+txt.slice(0,600));
  await p.evaluate(()=>{window.open=u=>{window._aberto=u;return null;};});await p.click('text=Abrir no WhatsApp Web');await p.waitForTimeout(400);
  const url=await p.evaluate(()=>window._aberto||'');assert(url.startsWith('https://web.whatsapp.com/send?phone=5573988045555&text='),'url: '+url.slice(0,80));
  assert(decodeURIComponent(url.split('text=')[1]).replace(/\+/g,' ').includes('FL Gestão'),'texto na url');
  await p.waitForTimeout(500);await p.goto(U+'/#automacao');await p.reload();await p.waitForSelector('#ra_g');
  assert((await p.innerText('#conteudo')).includes('Aberto no WhatsApp Web'),'histórico');
  assert(!p.erros.length,'erros JS: '+p.erros.join('|'));await p.screenshot({path:'/tmp/uitest/automacao.png',fullPage:true});await p.context().close();
});
await cen('3. Simulação marcada; semanal; Excel e PDF; ativar exige confirmação',async()=>{
  const p=await abrir(b,'iagobrito@hotmail.com');await p.goto(U+'/#automacao');await p.reload();await p.waitForSelector('#ra_g');
  await p.selectOption('#ra_s','1');await p.selectOption('#ra_t','semanal');await p.click('#ra_g');await p.waitForSelector('.wa-bolha',{timeout:15000});
  const txt=await p.innerText('.wa-bolha');assert(/SIMULAÇÃO/.test(txt),'simulação marcada');
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('text=Exportar Excel')]);assert(/relatorio-fl-gestao-.*\.xlsx$/.test(dl.suggestedFilename()),'xlsx: '+dl.suggestedFilename());
  const [pdf]=await Promise.all([p.context().waitForEvent('page'),p.click('text=Exportar PDF')]);await pdf.waitForLoadState();assert((await pdf.content()).includes('FL Gestão — Relatório'),'pdf');await pdf.close();
  await p.selectOption('#ra_at','1');await p.click('#ra_salvar');await p.waitForFunction(()=>document.body.innerText.includes('ATIVO'));
  await p.selectOption('#ra_at','0');await p.click('#ra_salvar');await p.waitForFunction(()=>document.body.innerText.includes('DESATIVADO'));
  assert(!p.erros.filter(e=>!/print/i.test(e)).length,'erros JS: '+p.erros.join('|'));await p.context().close();
});
await cen('4. Não administradores: sem menu, sem dados e sem função',async()=>{
  for(const u of ['roca@teste.com','pdv1@teste.com']){const p=await abrir(b,u);const menu=(await p.$$eval('#nav button',x=>x.map(e=>e.textContent))).join('|');assert(!menu.includes('Relatórios automáticos'),u+' vê menu');
    const r=await p.evaluate(async()=>{const a=await sb.from('fl_rel_destinatarios').select('*');let f='';try{await chamarRelatorio({tipo:'diario',ref:hojeISO()});f='passou';}catch(e){f=e.message;}
      let g='';try{await rpc('fl_relatorio_periodo',{p_de:hojeISO(),p_ate:hojeISO()});g='passou';}catch(e){g=e.message;}return {n:(a.data||[]).length,f,g};});
    assert(r.n===0,u+' leu destinatários');assert(/administrador/.test(r.f),u+' função: '+r.f);assert(/Sem permissão/.test(r.g),u+' rpc: '+r.g);await p.context().close();}
});
console.log(`\n${ok} cenários da automação OK, ${falhas.length} falha(s)`);falhas.forEach(f=>console.log(' - '+f));
await b.close();process.exit(falhas.length?1:0);
})();
