// =====================================================================
// FL Gestão — recursos do aplicativo (iPhone/Android). No site não faz nada.
// =====================================================================
const NATIVO=!!(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform());
const SITE_URL='https://flgestao.com.br/';

// Endereço para onde os e-mails de convite e de nova senha devem voltar.
// No app o endereço interno (capacitor://localhost) não abre fora dele, então usa o site.
function urlRetorno(){return NATIVO?SITE_URL:location.origin+location.pathname;}

function pluginNativo(nome){
  if(!NATIVO)return null;
  const C=window.Capacitor;
  return (C.Plugins&&C.Plugins[nome])||(C.registerPlugin?C.registerPlugin(nome):null);
}

// Leitor de código de barras pela câmera (EAN-13, EAN-8, UPC, Code 128…).
// No aplicativo usa o leitor nativo; no navegador do celular/computador usa a câmera pela página.
function podeCamera(){return true;} // no navegador sempre há ao menos a opção de tirar foto do código
async function lerCodigoBarras(instrucao){
  instrucao=instrucao||'Aponte a câmera para o código de barras';
  if(NATIVO){const p=pluginNativo('CapacitorBarcodeScanner');
    if(!p)throw new Error('Leitor de código de barras indisponível neste aparelho.');
    const r=await p.scanBarcode({hint:17,scanInstructions:instrucao,scanButton:false,cameraDirection:1,scanOrientation:3});
    return String((r&&r.ScanResult)||'').trim();}
  return lerCodigoWeb(instrucao);
}
function eanValido(c){if(!/^\d{8}$|^\d{12,14}$/.test(c))return true; // outros formatos (Code 128 etc.) não têm dígito verificador fixo
  const d=c.split('').map(Number),dv=d.pop();const s=d.reverse().reduce((a,n,i)=>a+n*(i%2?1:3),0);return (10-s%10)%10===dv;}
let _zxing=null;
function carregarZXing(){if(window.ZXing)return Promise.resolve();if(_zxing)return _zxing;
  _zxing=new Promise((ok,er)=>{const sc=document.createElement('script');sc.src='https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';sc.onload=()=>ok();sc.onerror=()=>{_zxing=null;er(new Error('Não foi possível carregar o leitor. Verifique a internet.'));};document.head.appendChild(sc);});
  return _zxing;}
const IOS=/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
function msgCameraBloqueada(){return IOS?'A câmera foi bloqueada para este site. No iPhone: toque em “aA” (ou no ícone ao lado do endereço) → Ajustes do Site → Câmera → Permitir. Ou em Ajustes do iPhone → Safari → Câmera → Permitir. Enquanto isso, use “Tirar foto do código”.'
  :'A câmera foi bloqueada para este site. Toque no cadeado ao lado do endereço → Câmera → Permitir. Enquanto isso, use “Tirar foto do código”.';}
// decodifica um canvas com o leitor alternativo (tenta a imagem inteira, o centro e girada)
function decodificarCanvas(cv){const Z=window.ZXing;if(!Z)return '';
  if(!decodificarCanvas.r){const h=new Map();h.set(Z.DecodeHintType.POSSIBLE_FORMATS,[Z.BarcodeFormat.EAN_13,Z.BarcodeFormat.EAN_8,Z.BarcodeFormat.UPC_A,Z.BarcodeFormat.UPC_E,Z.BarcodeFormat.CODE_128,Z.BarcodeFormat.CODE_39,Z.BarcodeFormat.ITF]);h.set(Z.DecodeHintType.TRY_HARDER,true);
    decodificarCanvas.r=new Z.MultiFormatReader();decodificarCanvas.r.setHints(h);}
  try{return decodificarCanvas.r.decodeWithState(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(cv)))).getText();}catch(e){return '';}}
function recortes(fonte,w,h){ // inteiro (reduzido), faixa central em resolução cheia, e girado 90°
  const out=[];const mk=(cw,ch)=>{const c=document.createElement('canvas');c.width=cw;c.height=ch;return c;};
  const k=Math.min(1,1200/Math.max(w,h));let c=mk(Math.round(w*k),Math.round(h*k));c.getContext('2d').drawImage(fonte,0,0,c.width,c.height);out.push(c);
  const cw=Math.round(w*0.8),ch=Math.round(h*0.4);c=mk(Math.min(cw,1600),Math.round(ch*Math.min(1,1600/cw)));c.getContext('2d').drawImage(fonte,(w-cw)/2,(h-ch)/2,cw,ch,0,0,c.width,c.height);out.push(c);
  c=mk(out[0].height,out[0].width);const g=c.getContext('2d');g.translate(c.width/2,c.height/2);g.rotate(Math.PI/2);g.drawImage(out[0],-out[0].width/2,-out[0].height/2);out.push(c);
  return out;}
async function lerCodigoDeFoto(arquivo){await carregarZXing();
  const img=await new Promise((ok,er)=>{const u=URL.createObjectURL(arquivo);const i=new Image();i.onload=()=>{URL.revokeObjectURL(u);ok(i);};i.onerror=()=>er(new Error('Não foi possível abrir a foto.'));i.src=u;});
  for(const c of recortes(img,img.naturalWidth,img.naturalHeight)){const t=decodificarCanvas(c);if(t&&eanValido(t))return t;}
  return '';}
function lerCodigoWeb(instrucao){
  return new Promise(async(resolve,reject)=>{
    const ov=document.createElement('div');ov.id='scan';
    ov.innerHTML=`<div class="scan-box"><video playsinline muted autoplay></video><div class="scan-mira"></div></div><div class="scan-txt">${instrucao.replace(/</g,'&lt;')}</div><div class="scan-st"></div>
      <div class="scan-acoes"><label class="scan-foto">📸 Tirar foto do código<input type="file" accept="image/*" capture="environment" hidden></label><button type="button" class="scan-sair">Cancelar</button></div>`;
    document.body.appendChild(ov);const video=ov.querySelector('video'),st=ov.querySelector('.scan-st');
    let fim=false,stream=null,timer=null,ultimo='',vezes=0;
    const encerrar=()=>{fim=true;clearTimeout(timer);if(stream)stream.getTracks().forEach(t=>t.stop());ov.remove();document.removeEventListener('keydown',esc);};
    const esc=e=>{if(e.key==='Escape'){encerrar();resolve('');}};document.addEventListener('keydown',esc);
    ov.querySelector('.scan-sair').onclick=()=>{encerrar();resolve('');};
    // foto: funciona em qualquer celular, mesmo com a câmera da página bloqueada
    ov.querySelector('.scan-foto input').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;st.textContent='Procurando o código na foto…';
      try{const c=await lerCodigoDeFoto(f);if(c){encerrar();resolve(c);}else st.textContent='Não encontrei o código na foto. Tire outra mais de perto, com o código reto e bem iluminado.';}
      catch(er){st.textContent=er.message||String(er);}};
    // só aceita o código quando ele é lido igual 2 vezes seguidas e o dígito verificador confere
    const achou=c=>{c=String(c||'').trim();if(!c||fim)return;if(!eanValido(c)){vezes=0;return;}
      if(c===ultimo)vezes++;else{ultimo=c;vezes=1;}if(vezes>=2){encerrar();resolve(c);}};
    let det=null;const zx=carregarZXing().catch(()=>null); // carrega o leitor em paralelo
    try{
      if(!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia)){const er=new Error('sem câmera');er.name='SemCamera';throw er;}
      // pede a câmera primeiro (no iPhone o pedido de permissão precisa vir logo após o toque)
      try{stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}});}
      catch(e1){if(/NotAllowed|Permission|Security/i.test(e1.name||''))throw e1;stream=await navigator.mediaDevices.getUserMedia({audio:false,video:true});}
      if(fim){stream.getTracks().forEach(t=>t.stop());return;}
      video.setAttribute('playsinline','');video.muted=true;video.srcObject=stream;await video.play().catch(()=>{});
      if('BarcodeDetector' in window){try{const f=await window.BarcodeDetector.getSupportedFormats();const q=['ean_13','ean_8','upc_a','upc_e','code_128','code_39','itf'].filter(x=>f.includes(x));if(q.includes('ean_13'))det=new window.BarcodeDetector({formats:q});}catch(e){}}
      if(!det){st.textContent='Preparando o leitor…';await zx;st.textContent=window.ZXing?'':'Não foi possível carregar o leitor ao vivo. Use “Tirar foto do código”.';}
      let n=0;
      const ler=async()=>{if(det){const r=await det.detect(video);return r&&r[0]?r[0].rawValue:'';}
        if(!window.ZXing||!video.videoWidth)return '';const cs=recortes(video,video.videoWidth,video.videoHeight);n++;return decodificarCanvas(cs[n%2?1:0]);};
      const passo=async()=>{if(fim)return;try{if(video.readyState>=2)achou(await ler());}catch(e){}if(!fim)timer=setTimeout(passo,det?120:150);};passo();
    }catch(e){
      // sem câmera ao vivo: mantém a tela aberta com a opção de foto
      const m=String(e&&(e.name||e.message)||e);ov.querySelector('.scan-box').style.display='none';ov.querySelector('.scan-txt').textContent='Leitura do código de barras';
      st.innerHTML=/NotAllowed|Permission|Security/i.test(m)?msgCameraBloqueada():/SemCamera/.test(m)?'Este navegador não abre a câmera dentro da página. Use “Tirar foto do código” (ou abra o site no Safari/Chrome).':/NotFound|Overconstrained/i.test(m)?'Nenhuma câmera encontrada. Use “Tirar foto do código”.':'Não foi possível abrir a câmera ('+(e.message||m)+'). Use “Tirar foto do código”.';
      st.classList.add('scan-aviso');
    }
  });
}
// Botão "Câmera" ao lado de um campo: lê o código e coloca no campo
function botaoCamera(campo,instrucao){return podeCamera()?`<button type="button" class="sm cam-btn" title="Ler código de barras pela câmera" onclick="camParaCampo('${campo}',${JSON.stringify(instrucao||'').replace(/"/g,'&quot;')})">📷 Câmera</button>`:'';}
async function camParaCampo(campo,instrucao){
  try{const c=await lerCodigoBarras(instrucao||'Aponte a câmera para o código de barras do produto');if(!c)return;
    const el=document.getElementById(campo);if(!el)return;el.value=c;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
    vibrar('ok');toast('Código lido: '+c);}
  catch(e){vibrar('erro');toast(String(e&&e.message||e),6000);}
}

// Vibração curta de confirmação (venda concluída, item lido)
function vibrar(tipo){
  const h=pluginNativo('Haptics');if(!h)return;
  try{tipo==='erro'?h.notification({type:'ERROR'}):tipo==='ok'?h.notification({type:'SUCCESS'}):h.impact({style:'LIGHT'});}catch(e){}
}

if(NATIVO){
  document.documentElement.classList.add('nativo');
  const plat=window.Capacitor.getPlatform&&window.Capacitor.getPlatform();
  if(plat)document.documentElement.classList.add('nativo-'+plat);
  try{const sbar=pluginNativo('StatusBar');if(sbar){sbar.setStyle({style:'LIGHT'});if(plat==='android')sbar.setBackgroundColor({color:'#ffffff'});}}catch(e){}
  try{const sp=pluginNativo('SplashScreen');if(sp)window.addEventListener('load',()=>setTimeout(()=>sp.hide(),250));}catch(e){}
  // Aviso de sem internet
  const aviso=()=>{let d=document.getElementById('sem-net');
    if(!navigator.onLine){if(!d){d=document.createElement('div');d.id='sem-net';d.textContent='Sem internet. Os dados aparecem assim que a conexão voltar.';document.body.appendChild(d);}}
    else if(d)d.remove();};
  window.addEventListener('online',aviso);window.addEventListener('offline',aviso);window.addEventListener('load',aviso);
}
