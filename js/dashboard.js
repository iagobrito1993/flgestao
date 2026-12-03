// =====================================================================
// FL Gestão — Painel geral: visão consolidada da Roca Imports e da FL Adega.
// Tudo vem agregado do banco (fl_painel); a tela só desenha.
// =====================================================================
const PAINEL={per:'mes',de:null,ate:null};
const PERIODOS={hoje:'Hoje','7d':'Últimos 7 dias',mes:'Este mês',mesant:'Mês passado','30d':'Últimos 30 dias',ano:'Este ano'};
function periodoPainel(){const h=hojeISO();
  switch(PAINEL.per){case 'hoje':return [h,h];case '7d':return [addDias(h,-6),h];case '30d':return [addDias(h,-29),h];
    case 'mesant':{const i=inicioMes(addDias(inicioMes(h),-1));return [i,addDias(inicioMes(h),-1)];}
    case 'ano':return [h.slice(0,4)+'-01-01',h];case 'custom':return [PAINEL.de||inicioMes(h),PAINEL.ate||h];default:return [inicioMes(h),h];}}
const pctPn=(a,b)=>b?nf(a/b*100,1)+"%":"—";
const kpi=(l,v,sub,acao,cor)=>`<div class="kpi" ${acao?`onclick="${acao}"`:'style="cursor:default"'}><div class="l">${l}</div><div class="v"${cor?` style="color:${cor}"`:''}>${v}</div>${sub?`<div class="mut peq">${sub}</div>`:''}</div>`;
function barrasH(lista,rot,val,fmt,cor){const max=Math.max(1,...lista.map(val));
  return lista.length?`<div class="pn-barras">${lista.map(x=>`<div class="pn-b"><span class="pn-bl">${esc(rot(x))}</span><span class="pn-bt"><span style="width:${Math.max(2,val(x)/max*100)}%;background:${cor||'var(--pri)'}"></span></span><b>${fmt(val(x))}</b></div>`).join('')}</div>`:'<div class="vazio">Sem dados no período.</div>';}
function colunasDia(dias,de,ate){
  const mapa={};dias.forEach(d=>mapa[String(d.dia).slice(0,10)]=+d.total);const L=[];for(let d=de;d<=ate&&L.length<370;d=addDias(d,1))L.push([d,mapa[d]||0]);
  if(!L.some(x=>x[1]))return '<div class="vazio">Nenhuma venda no período.</div>';
  const max=Math.max(...L.map(x=>x[1])),W=Math.max(L.length*14,280),H=120;const bw=W/L.length;
  return `<div class="rolarx"><svg viewBox="0 0 ${W} ${H+18}" style="width:100%;min-width:${Math.min(W,600)}px;height:150px">${L.map(([d,v],i)=>{const h=v?Math.max(2,v/max*H):0;
    return `<rect x="${i*bw+1}" y="${H-h}" width="${Math.max(1,bw-2)}" height="${h}" rx="2" fill="var(--pri)"><title>${fd(d)}: ${brl(v)}</title></rect>${L.length<=31&&(i%Math.ceil(L.length/10)===0)?`<text x="${i*bw+bw/2}" y="${H+14}" font-size="9" text-anchor="middle" fill="#888">${d.slice(8,10)}/${d.slice(5,7)}</text>`:''}`;}).join('')}</svg></div>`;}
TELAS.painel=async function(){
  const [de,ate]=periodoPainel();
  $('conteudo').innerHTML=`<div class="filtros pn-filtros"><div class="pn-per">${Object.entries(PERIODOS).map(([k,n])=>`<button class="sm ${PAINEL.per===k?'on':''}" onclick="PAINEL.per='${k}';ir('painel')">${n}</button>`).join('')}</div>
    <div><label>De</label><input type="date" id="pn_de" value="${de}"></div><div><label>Até</label><input type="date" id="pn_ate" value="${ate}"></div><div style="align-self:end"><button class="sm" onclick="ir('painel')">Atualizar</button></div></div>
   <div id="pn_c"><div class="vazio">Carregando o painel…</div></div>`;
  const mud=()=>{PAINEL.per='custom';PAINEL.de=val('pn_de');PAINEL.ate=val('pn_ate');if(PAINEL.de&&PAINEL.ate&&PAINEL.de<=PAINEL.ate)ir('painel');};
  $('pn_de').onchange=mud;$('pn_ate').onchange=mud;
  const d=await rpc('fl_painel',{p_de:de,p_ate:ate});const R=d.roca,A=d.adega;const vc=podeCusto();
  const perTxt=de===ate?fd(de):fd(de)+' a '+fd(ate);
  let h=`<div class="mut peq" style="margin:-4px 0 10px">Período: <b>${perTxt}</b> · atualizado ${fdh(d.gerado_em)}</div>`;
  // ---------- consolidado
  const estR=R?soma(R.locais,x=>+x.valor):0,estA=A?+A.estoque.valor_custo:0;
  const venR=R?+R.vendas.bruto:0,venA=A?+A.vendas.faturamento:0;
  const entR=R?+R.entradas.valor:0,entA=A?+A.entradas.valor:0;
  const alertas=(A?(+A.estoque.zerados>0?1:0)+(+A.estoque.sem_preco>0?1:0)+(+A.estoque.baixos>0?1:0):0)+(R?((R.remessas.divergente||0)>0?1:0)+(+R.sem_custo>0?1:0):0);
  h+=`<div class="secao"><h2>Visão geral <small>Roca Imports + FL Adega</small></h2><div class="kpis">
    ${vc?kpi('Estoque total a custo',brl(estR+estA),`Roca ${brl(estR)} · Adega ${brl(estA)}`):''}
    ${kpi('Vendas no período',brl(venR+venA),`Roca ${brl(venR)} · Adega ${brl(venA)}`)}
    ${vc?kpi('Entradas de mercadoria no período',brl(entR+entA),`Roca ${brl(entR)} · Adega ${brl(entA)}`):''}
    ${kpi('Pontos de atenção',alertas,alertas?'veja abaixo em cada operação':'tudo em dia',null,alertas?'var(--amb)':'var(--grn)')}</div></div>`;
  h+='<div class="grade2">';
  // ---------- Roca
  if(R){const uni=soma(R.locais,x=>+x.unidades),rm=R.remessas;const prep=(rm.aberta||0)+(rm.separada||0);
    h+=`<div><div class="secao pn-op"><h2>Roca Imports <small><button class="lk" onclick="ir('roca')">abrir →</button></small></h2><div class="kpis">
      ${kpi('Unidades em estoque',nfq(uni),`${R.produtos} produtos cadastrados`,"abaRoca='estoque';ir('roca')")}
      ${vc?kpi('Valor do estoque (custo)',brl(estR),uni?'custo médio '+brl(estR/uni)+'/un':''):''}
      ${kpi('Entradas no período',vc?brl(+R.entradas.valor):nfq(+R.entradas.unidades)+' un',`${R.entradas.compras} entrada(s) · ${nfq(+R.entradas.unidades)} un`,"abaRoca='recebimentos';ir('roca')")}
      ${kpi('Remessas',`${prep} / ${rm.em_transito||0}`,`em preparação / em trânsito${rm.divergente?` · <b style="color:var(--red)">${rm.divergente} com divergência</b>`:''}`,"abaRoca='remessas';ir('roca')",rm.divergente?'var(--red)':null)}
      ${kpi('Vendas marketplace',brl(+R.vendas.bruto),`${R.vendas.pedidos} pedido(s)${+R.vendas.liquido?' · líquido previsto '+brl(+R.vendas.liquido):''}`)}</div>
      ${+R.sem_custo?`<div class="aviso">${R.sem_custo} produto(s) da Roca sem custo: o valor do estoque fica incompleto.</div>`:''}</div>
     <div class="secao"><h2>Estoque por local</h2>${barrasH(R.locais,x=>x.local,x=>vc?+x.valor:+x.unidades,vc?brl:nfq)}
       <div class="mut peq" style="margin-top:6px">${R.locais.map(x=>`${esc(x.local)}: ${nfq(+x.unidades)} un`).join(' · ')}</div></div>
     <div class="secao"><h2>Maiores estoques ${vc?'(valor a custo)':''}</h2>${tabela([{t:'SKU',v:x=>x.sku||''},{t:'Produto',v:x=>x.nome},{t:'Qtd',v:x=>+x.qtd,n:1,fmt:nfq},...(vc?[{t:'Custo médio',v:x=>x.custo==null?null:+x.custo,n:1},{t:'Valor',v:x=>+x.valor,n:1}]:[])],R.top_valor,{vazio:'Sem estoque.',rolar:false})}</div>
     <div class="secao"><h2>Últimas entradas</h2>${tabela([{t:'Data',v:x=>fd(x.data)},{t:'Documento',v:x=>x.documento||''},{t:'Unidades',v:x=>+x.unidades,n:1,fmt:nfq},...(vc?[{t:'Valor',v:x=>+x.valor,n:1}]:[]),
       {t:'Status',v:x=>x.status,h:x=>`<span class="tag ${x.status==='recebida'?'v':x.status==='parcial'?'a':''}">${x.status}</span>`}],R.ultimas_entradas,{vazio:'Nenhuma entrada.',rolar:false})}</div></div>`;}
  // ---------- Adega
  if(A){const E=A.estoque,V=A.vendas,I=A.itens;const lucro=+I.receita-+I.custo;
    h+=`<div><div class="secao pn-op"><h2>FL Adega <small><button class="lk" onclick="ir('adega')">abrir →</button></small></h2><div class="kpis">
      ${kpi('Vendas no período',brl(+V.faturamento),`${V.vendas} venda(s) · ${nfq(+I.garrafas)} garrafas${V.vendas?' · ticket '+brl(V.faturamento/V.vendas):''}`)}
      ${kpi('Hoje',brl(+V.hoje_fat),`${V.hoje_vendas} venda(s)`,"ir('fechamento')")}
      ${vc?kpi('Lucro bruto do período',brl(lucro),`margem ${pctPn(lucro,+I.receita)}${+I.sem_custo?` · ${I.sem_custo} item(ns) sem custo`:''}`,null,lucro<0?'var(--red)':null):''}
      ${kpi('Garrafas em estoque',nfq(+E.garrafas),`${E.rotulos} de ${E.cadastrados} rótulos com estoque`,"abaAdega='estoque';fAdega.sit='';ir('adega')")}
      ${vc?kpi('Estoque a custo / a venda',brl(+E.valor_custo),`a preço de venda ${brl(+E.valor_venda)} · margem ${pctPn(E.valor_venda-E.valor_custo,+E.valor_venda)}`):kpi('Estoque a preço de venda',brl(+E.valor_venda),'')}
      ${vc?kpi('Entradas no período',brl(+A.entradas.valor),`${nfq(+A.entradas.garrafas)} garrafas`,"abaAdega='recebimentos';ir('adega')"):''}</div>
      <div class="pn-alertas">${[[+E.zerados,'sem estoque',"fAdega.sit='zerado'",'r'],[+E.baixos,'com estoque baixo',"fAdega.sit='baixo'",'a'],[+E.sem_preco,'sem preço',"fAdega.sit='sempreco'",'r'],[+E.sem_foto,'sem foto',"abaAdega='vinhos'",'']]
        .filter(x=>x[0]).map(([n,t,a,c])=>`<button class="sm" onclick="${a};abaAdega=abaAdega==='vinhos'?'vinhos':'estoque';ir('adega')"><span class="tag ${c}">${n}</span> ${t}</button>`).join('')||'<span class="tag v">Estoque sem alertas</span>'}</div></div>
     <div class="secao"><h2>Vendas por dia <small>${perTxt}</small></h2>${colunasDia(A.por_dia,de,ate)}</div>
     <div class="grade2" style="gap:14px"><div class="secao"><h2>Forma de pagamento</h2>${barrasH(A.por_forma,x=>FORMAS_PDV[x.forma]||x.forma,x=>+x.total,brl,'#7a1f3d')}</div>
      <div class="secao"><h2>Estoque por tipo</h2>${barrasH(A.por_tipo,x=>x.tipo,x=>+x.garrafas,v=>nfq(v)+' gf','#7a1f3d')}</div></div>
     <div class="secao"><h2>Mais vendidos no período</h2>${A.top_vendidos.length?`<div class="pn-vinhos">${A.top_vendidos.map(x=>`<div class="pn-v">${fotoProd({foto_url:x.foto})}<div><b>${esc(x.nome)}</b><div class="mut peq">${nfq(+x.qtd)} garrafa(s) · ${brl(+x.total)}</div></div></div>`).join('')}</div>`:'<div class="vazio">Nenhuma venda no período.</div>'}</div>
     <div class="secao"><h2>Maiores estoques</h2>${A.top_estoque.length?`<div class="pn-vinhos">${A.top_estoque.map(x=>`<div class="pn-v">${fotoProd({foto_url:x.foto})}<div><b>${esc(x.nome)}</b><div class="mut peq">${nfq(+x.qtd)} garrafas${vc&&x.custo!=null?' · custo '+brl(+x.custo):''}${x.preco!=null?' · venda '+brl(+x.preco):''}</div></div></div>`).join('')}</div>`:'<div class="vazio">Sem estoque.</div>'}</div></div>`;}
  h+='</div>';
  $('pn_c').innerHTML=h;
};
