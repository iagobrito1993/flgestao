// Leitura de código de barras pela câmera no navegador (cadastro de produto e PDV).
// A câmera é simulada pelo Chrome com um vídeo de um código EAN-13 (7891234000019).
const {chromium,URL}=require('./h.js');
const {Pool}=require('pg');const db=new Pool({host:'/tmp/pgt',port:5499,user:'postgres',database:'t'});
const fs=require('fs');const path=require('path');
const VIDEO='/tmp/uitest/ean.y4m',EAN='7891234000019';
const ZX=fs.readFileSync(path.join(__dirname,'node_modules/@zxing/library/umd/index.min.js'));
let ok=0,falhas=[];
async function cen(nome,fn){try{await fn();ok++;console.log('OK  '+nome);}catch(e){falhas.push(nome+': '+e.message.split('\n')[0]);console.log('ERRO '+nome+': '+e.message.split('\n')[0]);}}
const assert=(c,m)=>{if(!c)throw new Error(m);};
async function entrar(b,email,{semBarcodeDetector,negarCamera,iphone}={}){
  const ctx=await b.newContext({viewport:{width:420,height:860},permissions:['camera'],...(iphone?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'}:{})});const p=await ctx.newPage();
  p.erros=[];p.on('pageerror',e=>p.erros.push(e.message));
  await p.route('**/cdn.jsdelivr.net/npm/@zxing/**',r=>r.fulfill({body:ZX,contentType:'application/javascript'}));
  if(semBarcodeDetector||negarCamera)await p.addInitScript(({s,n})=>{if(s)delete window.BarcodeDetector;
    if(n)navigator.mediaDevices.getUserMedia=()=>Promise.reject(Object.assign(new Error('Permission denied'),{name:'NotAllowedError'}));},{s:!!semBarcodeDetector,n:!!negarCamera});
  await p.goto(URL);await p.fill('#l_email',email);await p.fill('#l_senha','x12345678');await p.click('#l_ok');await p.waitForSelector('#nav button',{timeout:8000});return p;
}
async function esperaCampo(p,sel){for(let k=0;k<60;k++){const v=await p.inputValue(sel);if(v)return v;await p.waitForTimeout(250);}return '';}

(async()=>{
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture='+VIDEO]});
const temBD=await (async()=>{const c=await b.newContext();const p=await c.newPage();await p.goto(URL);const r=await p.evaluate(async()=>'BarcodeDetector' in window&&(await BarcodeDetector.getSupportedFormats()).includes('ean_13'));await c.close();return r;})();
console.log('BarcodeDetector nativo neste Chrome: '+(temBD?'sim':'não (usa o leitor alternativo)'));

await cen('1. Roca → Novo produto → Câmera: lê o EAN, fecha a câmera e preenche o campo',async()=>{
  const p=await entrar(b,'iagobrito@hotmail.com');await p.goto(URL+'#roca');await p.reload();await p.waitForSelector('text=Novo produto');
  await p.click('.barra-acoes >> text=Novo produto');await p.waitForSelector('#pr_ean');
  await p.click('#modal .cam-btn');await p.waitForSelector('#scan video');
  const v=await esperaCampo(p,'#pr_ean');assert(v===EAN,'EAN lido: '+v);
  await p.waitForSelector('#scan',{state:'detached',timeout:3000});
  const ativas=await p.evaluate(()=>[...document.querySelectorAll('video')].length);assert(ativas===0,'vídeo deveria ser removido');
  await p.screenshot({path:'/tmp/uitest/cam_1.png'});
  await p.fill('#pr_sku','CAM-1');await p.fill('#pr_nome','Produto lido pela câmera');await p.click('#pr_ok');await p.waitForTimeout(600);
  const r=(await db.query(`select ean from fl_produtos where sku='CAM-1'`)).rows[0];assert(r&&r.ean===EAN,'EAN gravado');
  assert(!p.erros.length,'erros JS: '+p.erros.join('|'));await p.context().close();
});

await cen('2. Leitor alternativo (navegador sem leitor embutido, ex.: iPhone) também lê',async()=>{
  const p=await entrar(b,'iagobrito@hotmail.com',{semBarcodeDetector:true});await p.goto(URL+'#roca');await p.reload();await p.waitForSelector('text=Novo produto');
  await p.click('.barra-acoes >> text=Novo produto');await p.waitForSelector('#pr_ean');await p.click('#modal .cam-btn');
  const v=await esperaCampo(p,'#pr_ean');assert(v===EAN,'EAN lido pelo leitor alternativo: '+v);await p.waitForSelector('#scan',{state:'detached',timeout:3000});
  assert(!p.erros.length,'erros JS: '+p.erros.join('|'));await p.context().close();
});

await cen('3. Código já cadastrado em outro produto: avisa na hora',async()=>{
  const p=await entrar(b,'iagobrito@hotmail.com');await p.goto(URL+'#roca');await p.reload();await p.waitForSelector('text=Novo produto');
  await p.click('.barra-acoes >> text=Novo produto');await p.waitForSelector('#pr_ean');await p.click('#modal .cam-btn');await esperaCampo(p,'#pr_ean');
  await p.waitForTimeout(300);const t=await p.innerText('#pr_ean_st');assert(t.includes('Já usado por: Produto lido pela câmera'),'aviso de duplicado: '+t);
  await p.fill('#pr_ean','7891234000018');await p.dispatchEvent('#pr_ean','change');assert((await p.innerText('#pr_ean_st')).includes('Dígito verificador'),'aviso de dígito');
  await p.context().close();
});

await cen('4. Cadastro mestre de produtos: botão Câmera no EAN/GTIN',async()=>{
  const p=await entrar(b,'iagobrito@hotmail.com');await p.goto(URL+'#produtos');await p.reload();await p.waitForSelector('text=+ Produto');
  await p.click('text=+ Produto');await p.waitForSelector('#mp_e');await p.click('#modal .cam-btn');
  const v=await esperaCampo(p,'#mp_e');assert(v===EAN,'EAN no cadastro mestre: '+v);await p.context().close();
});

await cen('5. Cancelar fecha a câmera sem preencher nada',async()=>{
  const p=await entrar(b,'iagobrito@hotmail.com');await p.goto(URL+'#roca');await p.reload();await p.waitForSelector('text=Novo produto');
  await p.click('.barra-acoes >> text=Novo produto');await p.waitForSelector('#pr_ean');
  await p.evaluate(()=>{window._orig=lerCodigoWeb;}); // abre e cancela antes de ler
  await p.click('#modal .cam-btn');await p.waitForSelector('#scan .scan-sair');await p.click('#scan .scan-sair');
  await p.waitForSelector('#scan',{state:'detached'});await p.waitForTimeout(1500);assert(await p.inputValue('#pr_ean')==='','campo deveria continuar vazio');
  await p.context().close();
});

await cen('6. Câmera bloqueada (iPhone): explica como liberar e a foto do código resolve',async()=>{
  const p=await entrar(b,'iagobrito@hotmail.com',{negarCamera:true,iphone:true});await p.goto(URL+'#roca');await p.reload();await p.waitForSelector('text=Novo produto');
  await p.click('.barra-acoes >> text=Novo produto');await p.waitForSelector('#pr_ean');await p.click('#modal .cam-btn');
  await p.waitForSelector('#scan .scan-aviso');const t=await p.innerText('#scan');assert(/Ajustes do Site → Câmera → Permitir/.test(t)&&/Tirar foto do código/.test(t),'mensagem: '+t);
  await p.screenshot({path:'/tmp/uitest/cam_bloqueada.png'});
  await p.setInputFiles('#scan .scan-foto input','/tmp/uitest/foto_codigo.jpg');const v=await esperaCampo(p,'#pr_ean');assert(v===EAN,'EAN pela foto: '+v);
  await p.waitForSelector('#scan',{state:'detached'});await p.context().close();
});

await cen('6b. Foto sem código: pede outra foto e continua aberto',async()=>{
  const p=await entrar(b,'iagobrito@hotmail.com',{semBarcodeDetector:true});await p.goto(URL+'#roca');await p.reload();await p.waitForSelector('text=Novo produto');
  await p.click('.barra-acoes >> text=Novo produto');await p.waitForSelector('#pr_ean');await p.evaluate(()=>{navigator.mediaDevices.getUserMedia=()=>new Promise(()=>{});});await p.click('#modal .cam-btn');
  await p.waitForSelector('#scan .scan-foto');await p.setInputFiles('#scan .scan-foto input','/tmp/uitest/sem_codigo.jpg');
  for(let k=0;k<40&&!/Não encontrei/.test(await p.innerText('#scan'));k++)await p.waitForTimeout(250);assert(/Não encontrei o código na foto/.test(await p.innerText('#scan')),'mensagem foto sem código');
  assert(await p.inputValue('#pr_ean')==='','campo vazio');await p.context().close();
});

await cen('7. PDV no navegador: botão Câmera adiciona o vinho pelo código',async()=>{
  await db.query(`update fl_produtos set ean=$1 where sku='VIN-MAL'`,[EAN]);await db.query(`update fl_produtos set ean=null where sku='CAM-1'`);
  const p=await entrar(b,'pdv1@teste.com');await p.goto(URL+'#pdv');await p.reload();await p.waitForSelector('#pv_cam');
  await p.click('#pv_cam');for(let k=0;k<40&&!(await p.innerText('#conteudo')).includes('Malbec');k++)await p.waitForTimeout(250);
  assert((await p.innerText('#conteudo')).includes('Malbec Reserva'),'vinho no carrinho');await p.screenshot({path:'/tmp/uitest/cam_pdv.png'});await p.context().close();
});

await cen('8. Receber mercadoria: Câmera no campo Produto adiciona o item; tela sem rolagem lateral no celular',async()=>{
  await db.query(`update fl_produtos set ean=null where sku='VIN-MAL'`);await db.query(`update fl_produtos set ean=$1 where sku='FONE-X'`,[EAN]);
  const p=await entrar(b,'iagobrito@hotmail.com',{iphone:true});await p.goto(URL+'#roca');await p.reload();await p.waitForSelector('text=Receber mercadoria');
  await p.click('.barra-acoes >> text=Receber mercadoria');await p.waitForSelector('#rb_p');
  const larg=await p.evaluate(()=>{const m=document.getElementById('modal');return [...m.querySelectorAll('input,select')].filter(e=>e.offsetParent&&e.getBoundingClientRect().right>m.getBoundingClientRect().right+1).map(e=>e.id||e.type);});
  assert(!larg.length,'campos passando da tela: '+larg.join(','));
  await p.click('#rb_p ~ .cam-btn');for(let k=0;k<60&&!(await p.$('#rb_it table'));k++)await p.waitForTimeout(250);
  assert((await p.innerText('#rb_it')).includes('Fone Bluetooth X'),'produto da Roca adicionado pela câmera');await p.screenshot({path:'/tmp/uitest/cam_receb.png'});
  await p.click('#rb_p ~ .cam-btn');await p.waitForSelector('#scan',{state:'detached',timeout:15000});await p.waitForTimeout(300);
  const l=await p.$$eval('#rb_it tbody tr',t=>t.length);assert(l===1,'mesmo produto não duplica linha');await p.context().close();
});

await cen('9. Remessa: Câmera no campo Produto',async()=>{
  const p=await entrar(b,'iagobrito@hotmail.com');await p.goto(URL+'#roca');await p.reload();await p.waitForSelector('text=Criar remessa para São Paulo');
  await p.click('text=Criar remessa para São Paulo');await p.waitForSelector('#rm_p');assert(await p.$('#rm_p ~ .cam-btn'),'botão câmera na remessa');await p.context().close();
});

console.log(`\n${ok} cenários de câmera OK, ${falhas.length} falha(s)`);falhas.forEach(f=>console.log(' - '+f));
await b.close();await db.end();process.exit(falhas.length?1:0);
})();
