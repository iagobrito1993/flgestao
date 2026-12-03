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
function podeCamera(){return NATIVO||!!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia);}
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
function lerCodigoWeb(instrucao){
  return new Promise(async(resolve,reject)=>{
    if(!podeCamera())return reject(new Error('Este navegador não permite usar a câmera.'));
    const ov=document.createElement('div');ov.id='scan';
    ov.innerHTML=`<div class="scan-box"><video playsinline muted autoplay></video><div class="scan-mira"></div></div><div class="scan-txt">${instrucao.replace(/</g,'&lt;')}</div><div class="scan-st"></div><button type="button" class="scan-sair">Cancelar</button>`;
    document.body.appendChild(ov);const video=ov.querySelector('video'),st=ov.querySelector('.scan-st');
    let fim=false,stream=null,leitor=null,timer=null,ultimo='',vezes=0;
    const encerrar=()=>{fim=true;clearTimeout(timer);if(stream)stream.getTracks().forEach(t=>t.stop());ov.remove();document.removeEventListener('keydown',esc);};
    const esc=e=>{if(e.key==='Escape'){encerrar();resolve('');}};document.addEventListener('keydown',esc);
    ov.querySelector('.scan-sair').onclick=()=>{encerrar();resolve('');};
    // só aceita o código quando ele é lido igual 2 vezes seguidas e o dígito verificador confere
    const achou=c=>{c=String(c||'').trim();if(!c||fim)return;if(!eanValido(c)){vezes=0;return;}
      if(c===ultimo)vezes++;else{ultimo=c;vezes=1;}if(vezes>=2){encerrar();resolve(c);}};
    try{
      const restr={audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}};
      let det=null;
      if('BarcodeDetector' in window){try{const f=await window.BarcodeDetector.getSupportedFormats();const q=['ean_13','ean_8','upc_a','upc_e','code_128','code_39','itf'].filter(x=>f.includes(x));if(q.includes('ean_13'))det=new window.BarcodeDetector({formats:q});}catch(e){}}
      if(!det){st.textContent='Abrindo a câmera…';await carregarZXing();if(fim)return;}
      stream=await navigator.mediaDevices.getUserMedia(restr);if(fim){stream.getTracks().forEach(t=>t.stop());return;}
      video.srcObject=stream;await video.play().catch(()=>{});st.textContent='';
      let ler;
      if(det)ler=async()=>{const r=await det.detect(video);return r&&r[0]?r[0].rawValue:'';};
      else{ // leitor alternativo (iPhone e navegadores sem leitor embutido): decodifica quadros do vídeo
        const Z=window.ZXing;const hints=new Map();hints.set(Z.DecodeHintType.POSSIBLE_FORMATS,[Z.BarcodeFormat.EAN_13,Z.BarcodeFormat.EAN_8,Z.BarcodeFormat.UPC_A,Z.BarcodeFormat.UPC_E,Z.BarcodeFormat.CODE_128,Z.BarcodeFormat.CODE_39,Z.BarcodeFormat.ITF]);
        leitor=new Z.MultiFormatReader();leitor.setHints(hints);const cv=document.createElement('canvas'),cx=cv.getContext('2d',{willReadFrequently:true});
        ler=async()=>{const w=video.videoWidth,h=video.videoHeight;if(!w)return '';const k=Math.min(1,1000/w);cv.width=Math.round(w*k);cv.height=Math.round(h*k);cx.drawImage(video,0,0,cv.width,cv.height);
          try{return leitor.decodeWithState(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(cv)))).getText();}catch(e){return '';}};
      }
      const passo=async()=>{if(fim)return;try{if(video.readyState>=2)achou(await ler());}catch(e){}if(!fim)timer=setTimeout(passo,det?120:180);};passo();
    }catch(e){encerrar();const m=String(e&&(e.name||e.message)||e);
      reject(new Error(/NotAllowed|Permission/i.test(m)?'Permita o uso da câmera para este site (no navegador: cadeado/“aA” ao lado do endereço → Câmera → Permitir).':/NotFound|Overconstrained/i.test(m)?'Nenhuma câmera encontrada neste aparelho.':(e.message||m)));}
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
