// Testa o site no modo aplicativo (iPhone simulado, Capacitor falso)
const {chromium}=require('/opt/npm-tools/node_modules/playwright');
(async()=>{
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
const ctx=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
await ctx.addInitScript(()=>{window.__vib=[];window.__codigo='7891234567895';
  window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'ios',Plugins:{
   CapacitorBarcodeScanner:{scanBarcode:async()=>({ScanResult:window.__codigo,format:17})},
   Haptics:{notification:o=>window.__vib.push(o.type),impact:()=>{}},StatusBar:{setStyle:()=>{}},SplashScreen:{hide:()=>{}}}};});
const p=await ctx.newPage();const erros=[];p.on('pageerror',e=>erros.push(e.message));
const ok=(c,m)=>{console.log((c?'OK  ':'ERRO ')+m);if(!c)process.exitCode=1;};
await p.goto('http://localhost:8099/');await p.waitForSelector('#l_email');
ok(await p.evaluate(()=>document.documentElement.classList.contains('nativo')),'modo aplicativo ativado');
ok(!(await p.innerText('body')).includes('Criar acesso'),'tela de login do app sem "Criar acesso"');
ok((await p.innerText('body')).includes('Esqueci a senha'),'"Esqueci a senha" continua');
await p.screenshot({path:'/tmp/uitest/app_login.png'});
await p.fill('#l_email','pdv1@teste.com');await p.fill('#l_senha','qualquer123');await p.click('#l_ok');
await p.waitForTimeout(1500);
await p.evaluate(()=>ir('pdv'));await p.waitForSelector('#pv_cam',{timeout:8000});
ok(true,'botão Câmera aparece no PDV');
await p.click('#pv_cam');await p.waitForTimeout(500);
const itens=await p.innerText('#pv_itens');ok(/Malbec/.test(itens),'código lido pela câmera adiciona o vinho: '+itens.split('\n')[1]);
ok((await p.evaluate(()=>window.__vib)).includes('SUCCESS'),'vibra ao ler o código');
await p.evaluate(()=>window.__codigo='0000000000000');await p.click('#pv_cam');await p.waitForTimeout(400);
ok(/não encontrado/.test(await p.innerText('#pv_e')),'código desconhecido mostra aviso');
await p.screenshot({path:'/tmp/uitest/app_pdv.png'});ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),'sem rolagem lateral com item no carrinho');
ok(await p.evaluate(()=>urlRetorno())==='https://flgestao.com.br/','links de e-mail voltam para o site');
ok(erros.length===0,'sem erros de JavaScript '+erros.join(' | '));
await b.close();})();
