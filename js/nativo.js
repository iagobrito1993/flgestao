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

// Leitor de código de barras pela câmera (EAN-13, EAN-8, UPC, Code 128, QR…)
async function lerCodigoBarras(){
  const p=pluginNativo('CapacitorBarcodeScanner');
  if(!p)throw new Error('Leitor de código de barras disponível só no aplicativo.');
  const r=await p.scanBarcode({hint:17,scanInstructions:'Aponte a câmera para o código de barras do vinho',scanButton:false,cameraDirection:1,scanOrientation:3});
  return String((r&&r.ScanResult)||'').trim();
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
