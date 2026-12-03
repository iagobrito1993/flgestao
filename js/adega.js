// =====================================================================
// FL Gestão — FL Adega: estoque de vinhos separado da Roca Imports.
// Vinhos (produtos com operação 'adega'), entrada pela nota, ajustes/inventário e saldo da loja.
// As regras valem no banco: fl_estoque_adega, fl_adega_ajuste, fl_compra_criar (local da Adega).
// =====================================================================
let abaAdega='estoque';const fAdega={busca:'',tipo:'',sit:''};
const podeEstoqueAdega=()=>master();
const TIPOS_VINHO=['Tinto','Branco','Rosé','Espumante','Fortificado','Sobremesa','Laranja'];

TELAS.adega=async function(extra){
  if(['estoque','vinhos','recebimentos','ajustes','fornecedores'].includes(extra))abaAdega=extra;
  if(extra==='receber')abaAdega='recebimentos';
  const loja=lojaAdega();if(!loja){$('conteudo').innerHTML='<div class="aviso">Loja da FL Adega não cadastrada.</div>';return;}
  const ed=podeEstoqueAdega();
  const ab=`<div class="barra-acoes">${ed?`<button class="pri" onclick="modalRecebimento('adega')">Receber vinhos</button><button onclick="modalVinho()">Novo vinho</button><button onclick="modalAjusteAdega()">Ajustar estoque / inventário</button>`:''}
    ${podePDV()?`<button onclick="ir('pdv')">Abrir PDV</button>`:''}</div>
    <div class="abas2">${[['estoque','Estoque'],['vinhos','Vinhos'],...(ed?[['recebimentos','Entradas'],['ajustes','Ajustes'],['fornecedores','Fornecedores']]:[])].map(([k,n])=>`<button class="${abaAdega===k?'on':''}" onclick="abaAdega='${k}';ir('adega')">${n}</button>`).join('')}</div>`;
  if(!ed&&!['estoque','vinhos'].includes(abaAdega))abaAdega='estoque';
  if(abaAdega==='estoque')await adegaEstoque(ab);
  if(abaAdega==='vinhos')await adegaVinhos(ab);
  if(abaAdega==='recebimentos')await rocaRecebimentos(ab,'adega');
  if(abaAdega==='ajustes')await adegaAjustes(ab);
  if(abaAdega==='fornecedores')await rocaFornecedores(ab);
  if(extra==='receber'&&ed)modalRecebimento('adega');
};
// --- fotos (bucket público fl-fotos)
function fotoProd(p,g){const u=p&&p.foto_url;const c='foto-prod'+(g?' g':'');
  return u?`<img class="${c}" src="${esc(u)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'${c} sem'}))">`:`<span class="${c} sem" title="Sem foto"></span>`;}
async function reduzirFoto(f,max){max=max||900;try{const b=await createImageBitmap(f);const k=Math.min(1,max/Math.max(b.width,b.height));const c=document.createElement('canvas');c.width=Math.round(b.width*k);c.height=Math.round(b.height*k);
  const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(b,0,0,c.width,c.height);return await new Promise(ok=>c.toBlob(x=>ok(x||f),'image/jpeg',0.86));}catch(e){return f;}}
async function enviarFotoProduto(arquivo,prod){
  if(!/^image\//.test(arquivo.type||'image/'))throw new Error('Escolha uma imagem.');
  const blob=await reduzirFoto(arquivo);const path=`produtos/${prod.id}-${Date.now()}.jpg`;
  const {error}=await sb.storage.from('fl-fotos').upload(path,blob,{contentType:'image/jpeg',upsert:true});if(error)throw new Error(error.message);
  const url=sb.storage.from('fl-fotos').getPublicUrl(path).data.publicUrl;
  const r=await q(sb.from('fl_produtos').update({foto_url:url}).eq('id',prod.id).select().single());
  const i=REF.produtos.findIndex(x=>x.id===r.id);if(i>=0)REF.produtos[i]=r;else REF.produtos.push(r);return r;}
const descVinho=x=>[x.tipo_vinho,x.uva,x.safra,x.volume_ml?x.volume_ml+' ml':'',x.pais].filter(Boolean).join(' · ');
function situacaoVinho(x){const s=[];const f=+x.fisico;
  if(f<=0)s.push(['zerado','r','Sem estoque']);else if(x.estoque_minimo!=null&&f<=+x.estoque_minimo)s.push(['baixo','a','Estoque baixo']);
  if(x.preco_venda==null)s.push(['sempreco','r','Sem preço']);
  if(!x.ativo)s.push(['inativo','','Inativo']);return s;}
async function adegaEstoque(ab){
  const l=await rpc('fl_estoque_adega');window._adg=l;
  const t=norm(fAdega.busca);const vc=podeCusto();
  const vis=l.filter(x=>(!t||norm([x.sku,x.nome,x.ean,x.uva,x.marca,x.pais].join(' ')).includes(t))&&(!fAdega.tipo||x.tipo_vinho===fAdega.tipo)
    &&(!fAdega.sit||situacaoVinho(x).some(s=>s[0]===fAdega.sit)||(fAdega.sit==='comestoque'&&+x.fisico>0)));
  const ativos=l.filter(x=>x.ativo);const gar=soma(ativos,x=>Math.max(0,+x.fisico));
  const vCusto=soma(ativos,x=>Math.max(0,+x.fisico)*(+x.custo||0)),vVenda=soma(ativos,x=>Math.max(0,+x.fisico)*(+x.preco_venda||0));
  const nSem=ativos.filter(x=>x.preco_venda==null).length,nBaixo=ativos.filter(x=>situacaoVinho(x).some(s=>s[0]==='baixo'||s[0]==='zerado')).length;
  $('conteudo').innerHTML=ab+`<div class="kpis">
     <div class="kpi" style="cursor:default"><div class="l">Garrafas na loja</div><div class="v">${nfq(gar)}</div><div class="mut peq">${ativos.filter(x=>+x.fisico>0).length} rótulos com estoque</div></div>
     ${vc?`<div class="kpi" style="cursor:default"><div class="l">Estoque a custo</div><div class="v">${brl(vCusto)}</div></div>`:''}
     <div class="kpi" style="cursor:default"><div class="l">Estoque a preço de venda</div><div class="v">${brl(vVenda)}</div>${vc&&vVenda?`<div class="mut peq">margem média ${nf((1-vCusto/vVenda)*100,1)}%</div>`:''}</div>
     <div class="kpi" style="cursor:default"><div class="l">Atenção</div><div class="v">${nSem+nBaixo}</div><div class="mut peq">${nSem} sem preço · ${nBaixo} zerados ou baixos</div></div></div>
   <div class="filtros"><div><label>Buscar vinho, uva, país, SKU ou código</label><input id="fa_b" value="${esc(fAdega.busca)}"></div>
    <div><label>Tipo</label><select id="fa_t"><option value="">Todos</option>${TIPOS_VINHO.map(x=>`<option ${fAdega.tipo===x?'selected':''}>${x}</option>`).join('')}</select></div>
    <div><label>Situação</label><select id="fa_s">${[['','Todas'],['comestoque','Com estoque'],['zerado','Sem estoque'],['baixo','Estoque baixo'],['sempreco','Sem preço']].map(([k,n])=>`<option value="${k}" ${fAdega.sit===k?'selected':''}>${n}</option>`).join('')}</select></div></div>
   <div class="info">Estoque da loja FL Adega (${esc(lojaAdega().nome)}), separado da Roca Imports. Entradas pela nota em “Receber vinhos”; as vendas do PDV baixam daqui.</div>
   <div class="secao">${tabela([{t:'Vinho',v:x=>x.nome,h:x=>`<div style="display:flex;gap:10px;align-items:center">${fotoProd(produto(x.produto_id))}<div><b>${esc(x.nome)}</b><div class="mut peq">${esc(descVinho(x))}</div></div></div>`},{t:'SKU',v:x=>x.sku||''},{t:'Código de barras',v:x=>x.ean||''},
     {t:'Estoque',v:x=>+x.fisico,n:1,fmt:nfq,h:x=>`<b>${nfq(+x.fisico)}</b>`},{t:'Preço',v:x=>x.preco_venda==null?null:+x.preco_venda,n:1,h:x=>x.preco_venda==null?'<span class="tag r">sem preço</span>':brl(+x.preco_venda)},
     ...(vc?[{t:'Custo médio',v:x=>x.custo==null?null:+x.custo,n:1},{t:'Margem',v:x=>x.custo!=null&&x.preco_venda?(1-x.custo/x.preco_venda)*100:null,n:1,fmt:v=>v==null?'—':nf(v,1)+'%'},
       {t:'Valor (custo)',v:x=>Math.max(0,+x.fisico)*(+x.custo||0),n:1,tot:1}]:[]),
     {t:'Situação',v:x=>situacaoVinho(x).map(s=>s[2]).join(', '),h:x=>situacaoVinho(x).map(s=>`<span class="tag ${s[1]}">${s[2]}</span>`).join(' ')||'<span class="tag v">OK</span>'}],
     vis,{clique:x=>historicoMov(x.produto_id,lojaAdega().id,x.nome,lojaAdega().nome),vazio:l.length?'Nenhum vinho com esses filtros.':'Nenhum vinho ainda. Use “Receber vinhos” (pela nota) ou “Novo vinho”.'})}</div>`;
  $('fa_b').oninput=()=>{fAdega.busca=val('fa_b');clearTimeout(adegaEstoque.t);adegaEstoque.t=setTimeout(()=>ir('adega'),350);};
  $('fa_t').onchange=()=>{fAdega.tipo=val('fa_t');ir('adega');};$('fa_s').onchange=()=>{fAdega.sit=val('fa_s');ir('adega');};
}
async function adegaVinhos(ab){
  const t=norm(fAdega.busca);const ps=prodsOp('adega').filter(p=>!t||norm([p.sku,p.nome,p.ean,p.uva,p.marca,p.pais].join(' ')).includes(t));
  $('conteudo').innerHTML=ab+`<div class="filtros"><div><label>Buscar vinho, SKU ou código de barras</label><input id="fa_b" value="${esc(fAdega.busca)}"></div></div>
   <div class="secao">${tabela([{t:'Vinho',v:p=>p.nome,h:p=>`<div style="display:flex;gap:10px;align-items:center">${fotoProd(p)}<div><b>${esc(p.nome)}</b><div class="mut peq">${esc(descVinho(p))}</div></div></div>`},{t:'Foto',v:p=>p.foto_url?'Sim':'Não',h:p=>p.foto_url?'<span class="tag v">com foto</span>':'<span class="tag">sem foto</span>'},{t:'Vinícola/Marca',v:p=>p.marca||''},{t:'SKU',v:p=>p.sku||''},{t:'Código de barras',v:p=>p.ean||''},
     {t:'Preço',v:p=>p.preco_venda==null?null:+p.preco_venda,n:1,h:p=>p.preco_venda==null?'<span class="tag r">sem preço</span>':brl(+p.preco_venda)},
     ...(podeCusto()?[{t:'Custo de aquisição',v:p=>p.custo_aquisicao==null?null:+p.custo_aquisicao,n:1}]:[]),{t:'Ativo',v:p=>p.ativo?'Sim':'Não'}],
     ps,{clique:podeEstoqueAdega()?p=>modalVinho(p):null,vazio:'Nenhum vinho cadastrado.'})}</div>`;
  $('fa_b').oninput=()=>{fAdega.busca=val('fa_b');clearTimeout(adegaVinhos.t);adegaVinhos.t=setTimeout(()=>ir('adega'),350);};
}
function modalVinho(p){
  const e=p||{};const pp=podePreco(),pc=podeCusto();
  window._vnFoto=null;window._vnTiraFoto=false;
  abrir(`<h2>${p?'Editar vinho':'Novo vinho'}</h2><div class="sub">Cadastro da FL Adega (separado dos produtos da Roca Imports).</div>
   <div style="display:flex;gap:14px;align-items:center;margin-bottom:12px"><div id="vn_fprev">${fotoProd(e,1)}</div>
    <div><label class="btn-arquivo"><span>📷 ${e.foto_url?'Trocar foto':'Adicionar foto'}</span><input type="file" id="vn_foto" accept="image/*" hidden></label>
     ${e.foto_url?'<button type="button" class="lk sm" id="vn_frem">remover foto</button>':''}<div class="mut peq" style="margin-top:4px">Tire a foto da garrafa ou escolha da galeria.</div></div></div>
   <div class="c2"><div class="campo"><label>SKU *</label><input id="vn_sku" value="${esc(e.sku||'')}"></div>
    <div class="campo"><label>Código de barras</label><div class="pv-busca"><input id="vn_ean" value="${esc(e.ean||'')}" inputmode="numeric">${botaoCamera('vn_ean','Aponte a câmera para o código de barras da garrafa')}</div><div id="vn_ean_st" class="mut peq"></div></div></div>
   <div class="campo"><label>Nome do vinho *</label><input id="vn_nome" value="${esc(e.nome||'')}" placeholder="Ex.: Catena Malbec 750ml"></div>
   <div class="c3"><div class="campo"><label>Tipo</label><select id="vn_tipo"><option value="">—</option>${TIPOS_VINHO.map(x=>`<option ${e.tipo_vinho===x?'selected':''}>${x}</option>`).join('')}</select></div>
    <div class="campo"><label>Uva</label><input id="vn_uva" value="${esc(e.uva||'')}"></div><div class="campo"><label>Safra</label><input id="vn_safra" inputmode="numeric" value="${e.safra||''}"></div></div>
   <div class="c3"><div class="campo"><label>Vinícola / marca</label><input id="vn_marca" value="${esc(e.marca||'')}"></div><div class="campo"><label>País</label><input id="vn_pais" value="${esc(e.pais||'')}"></div>
    <div class="campo"><label>Região</label><input id="vn_reg" value="${esc(e.regiao||'')}"></div></div>
   <div class="c3"><div class="campo"><label>Volume (ml)</label><input id="vn_vol" inputmode="numeric" value="${e.volume_ml||''}" placeholder="750"></div><div class="campo"><label>Teor alcoólico (%)</label><input id="vn_teor" inputmode="decimal" value="${e.teor_alcoolico!=null?String(e.teor_alcoolico).replace('.',','):''}"></div>
    <div class="campo"><label>Estoque mínimo (garrafas)</label><input id="vn_min" inputmode="numeric" value="${e.estoque_minimo??''}"></div></div>
   <div class="c3"><div class="campo"><label>Preço de venda (R$)</label><input id="vn_preco" inputmode="decimal" value="${e.preco_venda!=null?String(e.preco_venda).replace('.',','):''}" ${pp?'':'disabled placeholder="Sem permissão"'}></div>
    <div class="campo"><label>Custo de aquisição (R$)</label><input id="vn_custo" inputmode="decimal" value="${e.custo_aquisicao!=null?String(e.custo_aquisicao).replace('.',','):''}" ${pc?'':'disabled placeholder="Sem permissão"'}></div>
    <div class="campo"><label>Situação</label><select id="vn_at"><option value="1" ${e.ativo!==false?'selected':''}>Ativo (aparece no PDV)</option><option value="0" ${e.ativo===false?'selected':''}>Inativo</option></select></div></div>
   <div class="erro"></div><div class="rodape"><button onclick="fechar()">Cancelar</button><button class="pri" id="vn_ok">Salvar</button></div>`,true);
  $('vn_foto').onchange=ev=>{const f=ev.target.files[0];if(!f)return;window._vnFoto=f;window._vnTiraFoto=false;const u=URL.createObjectURL(f);$('vn_fprev').innerHTML=`<img class="foto-prod g" src="${u}" alt="">`;};
  if($('vn_frem'))$('vn_frem').onclick=()=>{window._vnTiraFoto=true;window._vnFoto=null;$('vn_fprev').innerHTML=fotoProd({},1);};
  $('vn_ean').onchange=()=>{const v=val('vn_ean').replace(/\s/g,'');const o=v&&prodsOp('adega').find(x=>x.ean===v&&(!p||x.id!==p.id));
    $('vn_ean_st').innerHTML=o?`<span style="color:var(--red)">Já usado por: ${esc(o.nome)}</span>`:(v&&!eanValido(v)?'<span style="color:var(--amb)">Dígito verificador não confere — confira o número.</span>':'');};
  const n=(id,int)=>{const v=val(id);if(v==='')return null;const x=num(v);if(isNaN(x)||x<0)throw new Error('Valor inválido em '+id.replace('vn_',''));return int?Math.round(x):x;};
  $('vn_ok').onclick=()=>rodar($('vn_ok'),async()=>{
    const d={sku:val('vn_sku').toUpperCase().trim()||null,nome:val('vn_nome').trim(),ean:val('vn_ean').replace(/\s/g,'')||null,tipo_vinho:val('vn_tipo')||null,uva:val('vn_uva').trim()||null,
      safra:n('vn_safra',1),marca:val('vn_marca').trim()||null,pais:val('vn_pais').trim()||null,regiao:val('vn_reg').trim()||null,volume_ml:n('vn_vol',1),teor_alcoolico:n('vn_teor'),
      estoque_minimo:n('vn_min'),ativo:val('vn_at')==='1',categoria:'Vinho',unidade:'UN'};
    if(!d.sku)throw new Error('Informe o SKU.');if(!d.nome)throw new Error('Informe o nome do vinho.');
    if(d.safra&&(d.safra<1900||d.safra>new Date().getFullYear()+1))throw new Error('Safra inválida.');
    if(pp)d.preco_venda=n('vn_preco');if(pc)d.custo_aquisicao=n('vn_custo');
    const ex=REF.produtos.find(x=>x.sku&&x.sku.toUpperCase()===d.sku&&(!p||x.id!==p.id));
    if(ex)throw new Error(opProd(ex)==='adega'?'Este SKU já existe: '+ex.nome:'Este SKU já é usado por um produto da Roca Imports ('+ex.nome+'). Use outro SKU.');
    if(d.ean){const o=prodsOp('adega').find(x=>x.ean===d.ean&&(!p||x.id!==p.id));if(o)throw new Error('Código de barras já usado por: '+o.nome);}
    if(!p)d.operacao='adega';
    if(window._vnTiraFoto)d.foto_url=null;
    let r=p?await q(sb.from('fl_produtos').update(d).eq('id',p.id).select().single()):await q(sb.from('fl_produtos').insert(d).select().single());
    const i=REF.produtos.findIndex(x=>x.id===r.id);if(i>=0)REF.produtos[i]=r;else REF.produtos.push(r);
    if(window._vnFoto){try{r=await enviarFotoProduto(window._vnFoto,r);}catch(er){fechar();toast('Vinho salvo, mas a foto não foi enviada: '+msgErro(er),7000);if(area==='adega')ir('adega');return;}}
    fechar();toast('Vinho salvo.');if(area==='adega')ir('adega');});
}
function modalAjusteAdega(pid){
  const p=pid?produto(pid):null;window._aj_chave=novaChave();
  abrir(`<h2>Ajustar estoque · FL Adega</h2><div class="sub">Use para inventário (contagem), quebra/perda, degustação ou entrada sem nota. Entrada com nota: use “Receber vinhos”.</div>
   <div class="campo"><label>Vinho *</label>${campoProduto('aj_p','Vinho: SKU, nome ou código de barras','adega')}</div><div id="aj_saldo" class="mut peq" style="margin:-6px 0 10px"></div>
   <div class="c2"><div class="campo"><label>Tipo de ajuste</label><select id="aj_m"><option value="contagem">Inventário: informar a contagem física</option><option value="saida">Saída (quebra, perda, degustação…)</option><option value="entrada">Entrada sem nota</option></select></div>
    <div class="campo"><label id="aj_ql">Quantidade contada</label><input id="aj_q" inputmode="numeric"></div></div>
   <div class="c2"><div class="campo"><label>Motivo *</label><input id="aj_mot" list="aj_mot_dl"><datalist id="aj_mot_dl">${['Inventário','Quebra','Perda','Degustação','Consumo interno','Correção de lançamento','Entrada sem nota'].map(x=>`<option>${x}</option>`).join('')}</datalist></div>
    <div class="campo"><label>Observação</label><input id="aj_obs"></div></div>
   <div id="aj_prev" class="info" style="display:none"></div><div class="erro"></div><div class="rodape"><button onclick="fechar()">Cancelar</button><button class="pri" id="aj_ok">Confirmar ajuste</button></div>`);
  if(p)$('aj_p').value=(p.sku?p.sku+' · ':'')+p.nome;
  const saldo=()=>{const x=acharProduto(val('aj_p'),'adega');const a=x&&(window._adg||[]).find(y=>y.produto_id===x.id);return x?{x,s:a?+a.fisico:null}:null;};
  const prev=async()=>{const r=saldo();if(!r){$('aj_saldo').textContent='';$('aj_prev').style.display='none';return;}
    let s=r.s;if(s==null){try{const l=await rpc('fl_estoque_adega');window._adg=l;const a=l.find(y=>y.produto_id===r.x.id);s=a?+a.fisico:0;}catch(e){s=0;}}
    $('aj_saldo').textContent='Saldo atual na loja: '+nfq(s)+' garrafa(s)';const m=val('aj_m'),q=num(val('aj_q'));
    $('aj_ql').textContent=m==='contagem'?'Quantidade contada':'Quantidade';
    if(val('aj_q')===''||isNaN(q)){$('aj_prev').style.display='none';return;}
    const dif=m==='contagem'?q-s:m==='saida'?-q:q;$('aj_prev').style.display='';$('aj_prev').innerHTML=`Saldo vai de <b>${nfq(s)}</b> para <b>${nfq(s+dif)}</b> (${dif>0?'+':''}${nfq(dif)}).`;};
  ['aj_p','aj_m','aj_q'].forEach(id=>{$(id).addEventListener('change',prev);$(id).addEventListener('input',prev);});
  $('aj_m').addEventListener('change',()=>{if(val('aj_m')==='contagem'&&!val('aj_mot'))$('aj_mot').value='Inventário';if(val('aj_m')==='entrada'&&!val('aj_mot'))$('aj_mot').value='Entrada sem nota';});
  $('aj_mot').value='Inventário';prev();
  $('aj_ok').onclick=()=>rodar($('aj_ok'),async()=>{const r=saldo();if(!r)throw new Error('Escolha o vinho.');const q=num(val('aj_q'));
    if(val('aj_q')===''||isNaN(q)||q<0)throw new Error('Informe a quantidade.');if(!val('aj_mot').trim())throw new Error('Informe o motivo.');
    await rpc('fl_adega_ajuste',{p:{produto_id:r.x.id,modo:val('aj_m'),qtd:q,motivo:val('aj_mot').trim(),obs:val('aj_obs').trim()||null,chave:window._aj_chave}});
    fechar();toast('Estoque ajustado.');abaAdega='estoque';ir('adega');});
}
async function adegaAjustes(ab){
  const loja=lojaAdega();
  const m=await q(sb.from('fl_mov').select('id,data,tipo,qtd,documento,responsavel,obs,produto_id').eq('local_id',loja.id).in('tipo',['ajuste','perda','consumo_interno','saldo_inicial']).order('data',{ascending:false}).limit(500));
  $('conteudo').innerHTML=ab+`<div class="secao"><h2>Ajustes de estoque <small>inventários, quebras, degustações e entradas sem nota</small></h2>
   ${tabela([{t:'Data',v:x=>fdh(x.data)},{t:'Vinho',v:x=>nomeProd(x.produto_id)},{t:'Tipo',v:x=>TIPO_MOV[x.tipo]||x.tipo},{t:'Qtd',v:x=>+x.qtd,n:1,fmt:nfq,h:x=>`<b style="color:${+x.qtd<0?'var(--red)':'var(--grn)'}">${+x.qtd>0?'+':''}${nfq(+x.qtd)}</b>`},
     {t:'Motivo',v:x=>x.documento||''},{t:'Obs.',v:x=>x.obs||''},{t:'Responsável',v:x=>x.responsavel||''}],m,{vazio:'Nenhum ajuste ainda.'})}</div>`;
}
