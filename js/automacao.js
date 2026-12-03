// =====================================================================
// FL Gestão — Relatórios automáticos (WhatsApp): configuração, destinatários, geração
// (diário/semanal/mensal), envio (API ou WhatsApp Web), histórico e exportação PDF/Excel.
// O texto e a análise são montados no servidor (função fl-relatorio) com os dados reais.
// =====================================================================
const RA={tipo:'diario',ref:null,sim:false,res:null};
const ST_ENVIO={gerado:['Gerado',''],aberto_whatsapp_web:['Aberto no WhatsApp Web','a'],enviado:['Enviado','v'],entregue:['Entregue','v'],lido:['Lido','v'],erro:['Erro','r'],ignorado_duplicado:['Duplicado (ignorado)','']};
const fmtTel=t=>{const d=String(t||'').replace(/\D/g,'');return d.length>=12?`+${d.slice(0,2)} (${d.slice(2,4)}) ${d.slice(4,-4)}-${d.slice(-4)}`:t;};
async function chamarRelatorio(corpo){
  const {data,error}=await sb.functions.invoke('fl-relatorio',{body:corpo});
  if(error){let m=error.message;try{const j=await error.context.json();if(j.erro)m=j.erro;}catch{}throw new Error(/non-2xx|fetch/i.test(m)?'Não foi possível gerar o relatório agora. Tente de novo.':m);}
  if(data&&data.erro)throw new Error(data.erro);return data;}
TELAS.automacao=async function(){
  const [cfg,dest,env]=await Promise.all([q(sb.from('fl_rel_config').select('*').eq('id',1).single()),q(sb.from('fl_rel_destinatarios').select('*').order('id')),
    q(sb.from('fl_rel_envios').select('id,criado_em,tipo,de,ate,destinatario,telefone,canal,status,erro,simulacao,origem,criado_por').order('id',{ascending:false}).limit(100))]);
  window._ra={cfg,dest,env};
  const ref=RA.ref||hojeISO();
  $('conteudo').innerHTML=`<div class="grade2">
   <div class="secao"><h2>Envio automático <small>${cfg.ativo?'<span class="tag v">ATIVO</span>':'<span class="tag">DESATIVADO</span>'}</small></h2>
     <div class="c3"><div class="campo"><label>Horário (Cuiabá)</label><input type="time" id="ra_h" value="${String(cfg.horario).slice(0,5)}"></div>
      <div class="campo"><label>Análise gerencial</label><select id="ra_ia"><option value="1" ${cfg.incluir_ia?'selected':''}>Incluir</option><option value="0" ${cfg.incluir_ia?'':'selected'}>Não incluir</option></select></div>
      <div class="campo"><label>Situação</label><select id="ra_at"><option value="0" ${cfg.ativo?'':'selected'}>Desativado</option><option value="1" ${cfg.ativo?'selected':''}>Ativo (todos os dias)</option></select></div></div>
     <div class="info peq">Todos os dias, inclusive sábados, domingos e feriados, no horário acima, o servidor gera o relatório do dia e envia para os destinatários ativos, uma única vez por dia e número. O envio automático precisa de uma API de WhatsApp (Z-API ou Meta). Enquanto ela não estiver configurada, envie pela tela, pelo WhatsApp Web.</div>
     <div class="rodape" style="justify-content:flex-start"><button class="pri" id="ra_salvar">Salvar configuração</button><span class="mut peq">${cfg.atualizado_por?'Alterado por '+esc(cfg.atualizado_por)+' em '+fdh(cfg.atualizado_em):''}</span></div></div>
   <div class="secao"><h2>Destinatários</h2>
     ${tabela([{t:'Nome',v:x=>x.nome},{t:'WhatsApp',v:x=>fmtTel(x.telefone)},{t:'Situação',v:x=>x.ativo?'Ativo':'Inativo',h:x=>`<button class="lk sm" onclick="raAtivo(${x.id},${!x.ativo})">${x.ativo?'<span class="tag v">ativo</span>':'<span class="tag">inativo</span>'}</button>`},
       {t:'',v:()=>'',h:x=>`<button class="lk sm" onclick="raRemover(${x.id})">remover</button>`}],dest,{vazio:'Nenhum destinatário.',rolar:false})}
     <div class="c3" style="margin-top:10px"><div class="campo"><label>Nome</label><input id="ra_dn"></div><div class="campo"><label>WhatsApp (com DDD)</label><input id="ra_dt" inputmode="tel" placeholder="(65) 99999-9999"></div>
      <div style="align-self:end"><button id="ra_dadd">Adicionar</button></div></div></div></div>
  <div class="secao"><h2>Gerar e enviar agora</h2>
    <div class="filtros" style="margin:0"><div><label>Relatório</label><select id="ra_t">${[['diario','Diário'],['semanal','Semanal (7 dias)'],['mensal','Mensal (mês até a data)']].map(([k,n])=>`<option value="${k}" ${RA.tipo===k?'selected':''}>${n}</option>`).join('')}</select></div>
     <div><label>Até o dia</label><input type="date" id="ra_r" value="${ref}" max="${hojeISO()}"></div>
     <div><label>Marcar como</label><select id="ra_s"><option value="0">Relatório real</option><option value="1" ${RA.sim?'selected':''}>SIMULAÇÃO (teste)</option></select></div>
     <div style="align-self:end"><button class="pri" id="ra_g">Gerar relatório</button></div></div>
    <div id="ra_out" style="margin-top:12px"></div></div>
  <div class="secao"><h2>Histórico de relatórios e envios</h2>${tabela([{t:'Quando',v:x=>fdh(x.criado_em)},{t:'Relatório',v:x=>({diario:'Diário',semanal:'Semanal',mensal:'Mensal'})[x.tipo]+(x.simulacao?' (simulação)':'')},
    {t:'Período',v:x=>x.de===x.ate?fd(x.de):fd(x.de)+' a '+fd(x.ate)},{t:'Destinatário',v:x=>(x.destinatario?x.destinatario+' · ':'')+fmtTel(x.telefone||'')},{t:'Canal',v:x=>({whatsapp_web:'WhatsApp Web',zapi:'Z-API',meta:'API Meta'})[x.canal]||x.canal},
    {t:'Origem',v:x=>x.origem==='automatico'?'Automático':'Manual'+(x.criado_por?' · '+x.criado_por:'')},{t:'Status',v:x=>x.status,h:x=>`<span class="tag ${(ST_ENVIO[x.status]||[])[1]||''}">${(ST_ENVIO[x.status]||[x.status])[0]}</span>`},{t:'Erro',v:x=>x.erro||''}],
    env,{clique:raVerEnvio,vazio:'Nenhum relatório enviado ainda.'})}</div>`;
  $('ra_salvar').onclick=()=>rodar($('ra_salvar'),async()=>{const at=val('ra_at')==='1';
    if(at&&!cfg.ativo&&!confirm('Ativar o envio automático diário às '+val('ra_h')+' (Cuiabá) para os destinatários ativos?\n\nO envio pelo servidor só acontece com a API de WhatsApp configurada.'))return;
    await q(sb.from('fl_rel_config').update({ativo:at,horario:val('ra_h'),incluir_ia:val('ra_ia')==='1',atualizado_em:new Date().toISOString(),atualizado_por:pf().nome||pf().email}).eq('id',1));toast('Configuração salva.');ir('automacao');});
  $('ra_dadd').onclick=()=>rodar($('ra_dadd'),async()=>{let t=val('ra_dt').replace(/\D/g,'');if(t.length===10||t.length===11)t='55'+t;
    if(!/^55\d{10,11}$/.test(t))throw new Error('WhatsApp inválido: informe DDD e número (ex.: 65 99999-9999).');if(!val('ra_dn').trim())throw new Error('Informe o nome.');
    await q(sb.from('fl_rel_destinatarios').insert({nome:val('ra_dn').trim(),telefone:t}));toast('Destinatário adicionado.');ir('automacao');});
  $('ra_g').onclick=()=>rodar($('ra_g'),async()=>{RA.tipo=val('ra_t');RA.ref=val('ra_r');RA.sim=val('ra_s')==='1';
    $('ra_out').innerHTML='<div class="vazio">Gerando com os dados do sistema (pode levar até 1 minuto)…</div>';
    try{RA.res=await chamarRelatorio({acao:'gerar',tipo:RA.tipo,ref:RA.ref,simulacao:RA.sim,ia:cfg.incluir_ia});raMostrar();}catch(e){$('ra_out').innerHTML=`<div class="aviso">${esc(msgErro(e))}</div>`;}});
};
async function raAtivo(id,at){await q(sb.from('fl_rel_destinatarios').update({ativo:at}).eq('id',id));ir('automacao');}
async function raRemover(id){if(!confirm('Remover este destinatário?'))return;await q(sb.from('fl_rel_destinatarios').delete().eq('id',id));ir('automacao');}
function raVerEnvio(x){q(sb.from('fl_rel_envios').select('texto').eq('id',x.id).single()).then(r=>abrir(`<h2>Relatório ${fd(x.de)}${x.de!==x.ate?' a '+fd(x.ate):''}</h2><div class="sub">${esc((ST_ENVIO[x.status]||[x.status])[0])} · ${fdh(x.criado_em)}${x.erro?' · '+esc(x.erro):''}</div>
  <div class="wa-bolha">${waHtml(r.texto||'')}</div><div class="rodape"><button onclick="fechar()">Fechar</button></div>`,true));}
// WhatsApp: *negrito* e _itálico_
function waHtml(t){return esc(t).replace(/\*([^*\n]+)\*/g,'<b>$1</b>').replace(/(^|\s)_([^_\n]+)_/g,'$1<i>$2</i>').replace(/\n/g,'<br>');}
function raMostrar(){const R=RA.res,dest=window._ra.dest.filter(d=>d.ativo);
  $('ra_out').innerHTML=`<div class="grade2"><div><div class="wa-bolha">${waHtml(R.texto)}</div><div class="mut peq" style="margin-top:6px">${R.texto.length} caracteres</div></div>
    <div><div class="secao" style="margin:0"><h2>Enviar</h2>
      ${dest.length?dest.map(d=>`<div class="pn-v" style="justify-content:space-between;margin-bottom:8px"><div><b>${esc(d.nome)}</b><div class="mut peq">${fmtTel(d.telefone)}</div></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">${R.api?`<button class="sm pri" onclick="raEnviarApi('${d.telefone}')">Enviar pela API</button>`:''}<button class="sm" onclick="raWhatsWeb('${d.telefone}','${esc(d.nome).replace(/'/g,'')}')">Abrir no WhatsApp Web</button></div></div>`).join(''):'<div class="aviso">Cadastre um destinatário ativo.</div>'}
      ${R.api?'':'<div class="info peq">API de WhatsApp ainda não configurada: o envio é pelo WhatsApp Web (abre a conversa com o texto pronto; clique em enviar lá).</div>'}
      <div class="botoes" style="margin-top:10px"><button class="sm" onclick="navigator.clipboard.writeText(RA.res.texto).then(()=>toast('Texto copiado.'))">Copiar texto</button><button class="sm" onclick="raPdf()">Exportar PDF</button><button class="sm" onclick="raExcel()">Exportar Excel</button></div></div></div></div>`;}
async function raRegistrar(tel,nome,status,canal,erro,id){const R=RA.res;
  await q(sb.from('fl_rel_envios').insert({tipo:RA.tipo,de:R.dados.de,ate:R.dados.ate,destinatario:nome||null,telefone:tel,canal,status,erro:erro||null,mensagem_id:id||null,texto:R.texto,analise:R.analise||null,simulacao:RA.sim,origem:'manual',criado_por:pf().nome||pf().email}));}
async function raWhatsWeb(tel,nome){window.open('https://web.whatsapp.com/send?phone='+tel+'&text='+encodeURIComponent(RA.res.texto),'_blank');
  try{await raRegistrar(tel,nome,'aberto_whatsapp_web','whatsapp_web');toast('Conversa aberta no WhatsApp Web. Confira e clique em enviar.');}catch(e){toast(msgErro(e),6000);}}
async function raEnviarApi(tel){try{const r=await chamarRelatorio({acao:'enviar_api',tipo:RA.tipo,ref:RA.ref,simulacao:RA.sim,telefones:[tel]});const e=r.envios[0];
  toast(e.ok?'Enviado pela API.':'Erro no envio: '+e.erro,7000);ir('automacao');}catch(e){toast(msgErro(e),7000);}}
function raPdf(){const R=RA.res;const w=window.open('','_blank');if(!w)return toast('Permita pop-ups para exportar o PDF.');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Relatório FL Gestão ${R.dados.de}</title><style>body{font:13px/1.5 Inter,Arial,sans-serif;max-width:760px;margin:24px auto;color:#111}h1{font-size:18px}b{font-weight:700}.t{white-space:normal}</style></head>
   <body><h1>FL Gestão — Relatório ${RA.tipo==='diario'?'diário':RA.tipo}</h1><div class="t">${waHtml(R.texto)}</div><script>setTimeout(()=>print(),300)<\/script></body></html>`);w.document.close();}
function raExcel(){const D=RA.res.dados;if(typeof XLSX==='undefined')return toast('Planilha ainda carregando, tente de novo.');
  const wb=XLSX.utils.book_new();const add=(nome,linhas)=>XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(linhas.length?linhas:[{info:'sem registros'}]),nome.slice(0,31));
  add('Resumo',RA.res.texto.split('\n').map(l=>({linha:l.replace(/[*_]/g,'')})));
  add('Entradas',(D.entradas||[]).map(x=>({data:x.data,operacao:x.op,fornecedor:x.fornecedor,documento:x.documento,local:x.local,produto:x.produto,sku:x.sku,unidade:x.unidade,qtd:+x.qtd,custo_unit:+x.custo_unit,custo_total:+x.custo_total,bonificadas:+x.bonificadas||0,pendente:+x.pendente||0,responsavel:x.responsavel})));
  add('Envios Full',(D.envios_full||[]).flatMap(r=>(r.itens||[]).map(i=>({remessa:r.numero,status:r.status,conta:r.conta,centro:r.centro,envio:r.envio_id,transportadora:r.transportadora,responsavel:r.responsavel,produto:i.produto,sku:i.sku,qtd:+i.qtd,recebida:i.recebida==null?'':+i.recebida,valor:+i.valor}))));
  add('Em trânsito',(D.transito||[]).map(x=>({remessa:x.numero,etapa:x.etapa,origem:x.origem,destino:x.destino,conta:x.conta,dias:+x.dias,unidades:+x.unidades,valor:+x.valor,atrasada:x.atrasada?'sim':'não'})));
  add('Estoque',(D.estoque_locais||[]).map(x=>({empresa:x.empresa,local:x.local,conta:x.conta,qtd_inicial:+x.qtd_inicial||0,qtd_final:+x.qtd_final||0,valor_inicial:+x.valor_inicial||0,valor_final:+x.valor_final||0,entradas:+x.entradas,saidas:+x.saidas})));
  add('Parados 30d',(D.parados||[]).map(x=>({produto:x.produto,sku:x.sku,local:x.local,qtd:+x.qtd,valor:+x.valor,ultima_mov:x.ultima_mov,dias:x.dias})));
  add('Ajustes',(D.ajustes||[]).map(x=>({data:x.data,produto:x.produto,local:x.local,tipo:x.tipo,qtd:+x.qtd,valor:+x.valor,motivo:x.motivo,responsavel:x.responsavel})));
  add('Auditoria',(D.auditoria_eventos||[]).map(x=>({quando:x.em,usuario:x.usuario,tabela:x.tabela,acao:x.acao,registro:x.registro,resumo:x.resumo,campos:(x.campos||[]).join(', ')})));
  add('Equipe',(D.auditoria_usuarios||[]).map(x=>({usuario:x.usuario,acoes:+x.acoes,inclusoes:+x.inclusoes,alteracoes:+x.alteracoes,exclusoes:+x.exclusoes,movimentos_estoque:+x.movimentos})));
  add('Vendas',(D.vendas||[]).map(x=>({operacao:x.op,canal:x.canal,vendas:+x.vendas,total:+x.total,quantidade:+x.garrafas_ou_un,custo:+x.custo})));
  XLSX.writeFile(wb,`relatorio-fl-gestao-${D.de}${D.de!==D.ate?'_'+D.ate:''}.xlsx`);}
