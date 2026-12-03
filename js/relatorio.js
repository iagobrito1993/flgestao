// =====================================================================
// FL Gestão — Relatório diário: tudo o que foi feito no dia (fl_relatorio_dia).
// relatorioTexto(dia) devolve o resumo em texto (para copiar no WhatsApp e para o envio automático).
// =====================================================================
let diaRel=null;
const OPN={roca:'Roca Imports',adega:'FL Adega'};
const TIPO_REL={compra:'Entradas (recebimento)',venda:'Vendas (baixa)',estorno_venda:'Estornos de venda',ajuste:'Ajustes',perda:'Perdas/quebras',consumo_interno:'Consumo/degustação',
  transferencia_saida:'Saídas por remessa',transferencia_entrada:'Chegadas de remessa',saldo_inicial:'Saldo inicial',devolucao_venda:'Devoluções',bonificacao:'Bonificações'};
async function dadosRelatorio(dia){return rpc('fl_relatorio_dia',{p_dia:dia});}
function textoDoRelatorio(d){
  const L=[];const r2=n=>brl(+n||0);const vend=d.vendas||[];
  L.push(`*FL Gestão — Relatório do dia ${fd(d.dia)}*`);
  for(const op of d.operacoes){
    L.push('',`*${OPN[op]}*`);
    const v=vend.filter(x=>x.op===op);const tv=soma(v,x=>+x.total),nv=soma(v,x=>+x.vendas);
    if(op==='adega'){const it=(d.vendas_itens||[]).filter(x=>x.op==='adega');const g=soma(it,x=>+x.qtd),rec=soma(it,x=>+x.total),cu=soma(it,x=>+x.custo);
      L.push(!nv?'• Vendas: nenhuma':`• Vendas: ${nv} · ${r2(tv)}${g?` · ${nfq(g)} garrafas`:''}${rec&&cu?` · lucro bruto ${r2(rec-cu)} (${nf((rec-cu)/rec*100,1)}%)`:''}`);
      (d.vendas_forma||[]).forEach(x=>L.push(`   – ${FORMAS_PDV[x.forma]||x.forma}: ${x.vendas} · ${r2(x.total)}`));
      if(it.length)L.push('• Mais vendidos: '+it.slice(0,5).map(x=>`${x.produto} (${nfq(+x.qtd)})`).join(', '));
      if((d.cancelamentos||[]).length)L.push(`• Cancelamentos: ${d.cancelamentos.length} · ${r2(soma(d.cancelamentos,x=>+x.total))}`);
    }else if(nv)L.push(`• Vendas marketplace: ${nv} pedido(s) · ${r2(tv)}`);
    const ent=(d.entradas||[]).filter(x=>x.op===op);
    if(ent.length){L.push(`• Entradas: ${ent.length} · ${nfq(soma(ent,x=>+x.unidades))} un · ${r2(soma(ent,x=>+x.valor))}`);
      if(ent.length<=4)ent.forEach(x=>L.push(`   – ${x.fornecedor}${x.documento?' · '+x.documento:''}: ${nfq(+x.unidades)} un · ${r2(x.valor)}${x.por?' (por '+x.por+')':''}`));
      else{const g={};ent.forEach(x=>{const k=x.fornecedor;g[k]=g[k]||{n:0,u:0,v:0};g[k].n++;g[k].u+= +x.unidades;g[k].v+= +x.valor;});Object.entries(g).forEach(([f,x])=>L.push(`   – ${f}: ${x.n} entrada(s) · ${nfq(x.u)} un · ${r2(x.v)}`));}}
    const aj=(d.ajustes||[]).filter(x=>x.op===op);
    if(aj.length){L.push(`• Ajustes de estoque: ${aj.length}`);aj.slice(0,10).forEach(x=>L.push(`   – ${x.hora} ${x.produto}: ${+x.qtd>0?'+':''}${nfq(+x.qtd)} (${x.motivo||TIPO_MOV[x.tipo]||x.tipo})${x.responsavel?' · '+x.responsavel:''}`));}
    if(op==='roca'&&(d.remessas||[]).length){L.push(`• Remessas: ${d.remessas.length}`);d.remessas.forEach(x=>L.push(`   – ${x.numero} (${x.tipo==='sp'?'São Paulo':'Full'}): ${x.eventos.join(', ')} · ${nfq(+x.unidades||0)} un`));}
    const pn=(d.produtos_novos||[]).filter(x=>x.op===op);if(pn.length)L.push(`• ${op==='adega'?'Vinhos':'Produtos'} cadastrados: ${pn.length}`);
    const e=(d.estoque||{})[op];if(e)L.push(`• Estoque no fim do dia: ${nfq(+e.unidades)} ${op==='adega'?'garrafas':'unidades'}${veCustoRel()?' · '+r2(e.valor)+' a custo':''}`);
    if(!nv&&!ent.length&&!aj.length&&!pn.length&&!(op==='roca'&&(d.remessas||[]).length))L.push('• Sem movimentação no dia.');
  }
  const fp=d.fin_pagos||{};const fl=d.fin_lancados||[];
  if(fl.length||+fp.pago||+fp.recebido||+(d.fin_vencendo||{}).contas){L.push('','*Financeiro*');
    if(+fp.pago)L.push(`• Pago no dia: ${r2(fp.pago)} (${fp.pagamentos})`);if(+fp.recebido)L.push(`• Recebido no dia: ${r2(fp.recebido)} (${fp.recebimentos})`);
    if(fl.length)L.push(`• Lançamentos criados: ${fl.length} · ${r2(soma(fl,x=>+x.valor))}`);
    if(+(d.fin_vencendo||{}).contas)L.push(`• A pagar vencido/até 7 dias: ${d.fin_vencendo.contas} conta(s) · ${r2(d.fin_vencendo.valor)}`);}
  if((d.fornecedores_novos||[]).length)L.push('',`Fornecedores cadastrados: ${d.fornecedores_novos.map(x=>x.nome).join(', ')}`);
  return L.join('\n');
}
const veCustoRel=()=>typeof podeCusto==='function'?podeCusto():true;
async function relatorioTexto(dia){return textoDoRelatorio(await dadosRelatorio(dia||hojeISO()));}
TELAS.relatorio=async function(){
  const dia=diaRel||hojeISO();
  $('conteudo').innerHTML=`<div class="filtros"><div><label>Dia</label><input type="date" id="rl_d" value="${dia}" max="${hojeISO()}"></div>
    <div style="align-self:end;display:flex;gap:6px;flex-wrap:wrap"><button class="sm" onclick="diaRel=addDias(val('rl_d'),-1);ir('relatorio')">◀ Dia anterior</button><button class="sm" onclick="diaRel=null;ir('relatorio')">Hoje</button>
    <button class="sm" id="rl_cp">Copiar resumo (WhatsApp)</button><button class="sm" onclick="window.print()">Imprimir / PDF</button></div></div><div id="rl_c"><div class="vazio">Carregando…</div></div>`;
  $('rl_d').onchange=()=>{diaRel=val('rl_d');ir('relatorio');};
  const d=await dadosRelatorio(dia);window._rel=d;const vc=veCustoRel();
  $('rl_cp').onclick=async()=>{const t=textoDoRelatorio(d);try{await navigator.clipboard.writeText(t);toast('Resumo copiado. Cole no WhatsApp.');}catch(e){abrir(`<h2>Resumo do dia</h2><textarea style="width:100%;height:360px">${esc(t)}</textarea><div class="rodape"><button onclick="fechar()">Fechar</button></div>`);}};
  const sec=(t,h)=>`<div class="secao"><h2>${t}</h2>${h}</div>`;
  let h=`<div class="mut peq" style="margin:-4px 0 10px">${fd(dia)} · gerado ${fdh(d.gerado_em)}</div>`;
  h+=`<div class="secao"><h2>Resumo em texto <small>o mesmo enviado todo dia</small></h2><pre class="rl-txt">${esc(textoDoRelatorio(d))}</pre></div>`;
  const ops=d.operacoes;
  h+=sec('Vendas',tabela([{t:'Operação',v:x=>OPN[x.op]},{t:'Canal',v:x=>x.canal==='loja'?'Balcão (PDV)':x.canal},{t:'Vendas',v:x=>+x.vendas,n:1,fmt:nf},{t:'Total',v:x=>+x.total,n:1,tot:1},{t:'Descontos',v:x=>+x.desconto,n:1},{t:'Canceladas',v:x=>+x.canceladas,n:1,fmt:nf}],d.vendas,{vazio:'Nenhuma venda no dia.',rolar:false})+
    ((d.vendas_itens||[]).length?`<h3 style="font-size:14px;margin:12px 0 6px">Itens vendidos</h3>`+tabela([{t:'Produto',v:x=>x.produto},{t:'Operação',v:x=>OPN[x.op]},{t:'Qtd',v:x=>+x.qtd,n:1,fmt:nfq},{t:'Total',v:x=>+x.total,n:1},...(vc?[{t:'Custo',v:x=>+x.custo,n:1},{t:'Lucro bruto',v:x=>x.total-x.custo,n:1}]:[])],d.vendas_itens,{rolar:false}):'')+
    ((d.vendas_operador||[]).length?`<h3 style="font-size:14px;margin:12px 0 6px">Por operador do PDV</h3>`+tabela([{t:'Operador',v:x=>x.operador},{t:'Vendas',v:x=>+x.vendas,n:1,fmt:nf},{t:'Total',v:x=>+x.total,n:1}],d.vendas_operador,{rolar:false}):'')+
    ((d.cancelamentos||[]).length?`<h3 style="font-size:14px;margin:12px 0 6px">Cancelamentos</h3>`+tabela([{t:'Hora',v:x=>x.hora},{t:'Valor',v:x=>+x.total,n:1},{t:'Por',v:x=>x.por||''},{t:'Motivo',v:x=>x.motivo||''}],d.cancelamentos,{rolar:false}):''));
  h+=sec('Entradas de mercadoria',tabela([{t:'Hora',v:x=>x.hora},{t:'Operação',v:x=>OPN[x.op]},{t:'Fornecedor',v:x=>x.fornecedor},{t:'Documento',v:x=>x.documento||''},{t:'Local',v:x=>x.local},
    {t:'Unidades',v:x=>+x.unidades,n:1,fmt:nfq},...(vc?[{t:'Valor',v:x=>+x.valor,n:1,tot:1}]:[]),{t:'Por',v:x=>x.por||''}],d.entradas,{vazio:'Nenhuma entrada lançada no dia.',rolar:false})+
    ((d.recebimentos||[]).length?`<h3 style="font-size:14px;margin:12px 0 6px">Entregas pendentes recebidas</h3>`+tabela([{t:'Compra',v:x=>x.compra},{t:'Fornecedor',v:x=>x.fornecedor},{t:'Documento',v:x=>x.documento||''},{t:'Unidades',v:x=>+x.unidades,n:1,fmt:nfq},{t:'Por',v:x=>x.por||''}],d.recebimentos,{rolar:false}):''));
  h+=sec('Movimentação de estoque',tabela([{t:'Operação',v:x=>OPN[x.op]},{t:'Tipo',v:x=>TIPO_REL[x.tipo]||x.tipo},{t:'Lançamentos',v:x=>+x.lancamentos,n:1,fmt:nf},{t:'Quantidade',v:x=>+x.qtd,n:1,fmt:nfq},...(vc?[{t:'Valor (custo)',v:x=>+x.valor,n:1}]:[])],d.mov_resumo,{vazio:'Nenhuma movimentação no dia.',rolar:false})+
    ((d.ajustes||[]).length?`<h3 style="font-size:14px;margin:12px 0 6px">Ajustes, perdas e inventário</h3>`+tabela([{t:'Hora',v:x=>x.hora},{t:'Operação',v:x=>OPN[x.op]},{t:'Produto',v:x=>x.produto},{t:'Qtd',v:x=>+x.qtd,n:1,fmt:nfq},{t:'Motivo',v:x=>x.motivo||TIPO_MOV[x.tipo]||x.tipo},{t:'Responsável',v:x=>x.responsavel||''}],d.ajustes,{rolar:false}):''));
  if(ops.includes('roca'))h+=sec('Remessas (Roca)',tabela([{t:'Remessa',v:x=>x.numero},{t:'Destino',v:x=>x.tipo==='sp'?'São Paulo':'Full'},{t:'No dia',v:x=>x.eventos.join(', ')},{t:'Status',v:x=>x.status},{t:'Unidades',v:x=>+x.unidades||0,n:1,fmt:nfq},{t:'Responsável',v:x=>x.por||''}],d.remessas,{vazio:'Nenhuma remessa movimentada no dia.',rolar:false}));
  h+=sec('Cadastros novos',tabela([{t:'Operação',v:x=>OPN[x.op]},{t:'SKU',v:x=>x.sku||''},{t:'Nome',v:x=>x.nome},{t:'Preço',v:x=>x.preco==null?null:+x.preco,n:1}],d.produtos_novos,{vazio:'Nenhum produto cadastrado no dia.',rolar:false})+
    ((d.fornecedores_novos||[]).length?`<h3 style="font-size:14px;margin:12px 0 6px">Fornecedores</h3>`+tabela([{t:'Nome',v:x=>x.nome},{t:'CNPJ',v:x=>x.cnpj||''},{t:'Cidade/UF',v:x=>[x.cidade,x.uf].filter(Boolean).join('/')}],d.fornecedores_novos,{rolar:false}):''));
  h+=sec('Financeiro',`<div class="kpis">${[['Pago no dia',brl(+d.fin_pagos.pago),d.fin_pagos.pagamentos+' pagamento(s)'],['Recebido no dia',brl(+d.fin_pagos.recebido),d.fin_pagos.recebimentos+' recebimento(s)'],['A pagar vencido / 7 dias',brl(+d.fin_vencendo.valor),d.fin_vencendo.contas+' conta(s)']].map(([l,v,s])=>`<div class="kpi" style="cursor:default"><div class="l">${l}</div><div class="v">${v}</div><div class="mut peq">${s}</div></div>`).join('')}</div>`+
    tabela([{t:'Tipo',v:x=>x.tipo==='pagar'?'A pagar':x.tipo==='receber'?'A receber':x.tipo},{t:'Categoria',v:x=>x.categoria||''},{t:'Descrição',v:x=>x.descricao},{t:'Valor',v:x=>+x.valor,n:1,tot:1},{t:'Status',v:x=>x.status},{t:'Vencimento',v:x=>x.vencimento?fd(x.vencimento):''}],d.fin_lancados,{vazio:'Nenhum lançamento financeiro criado no dia.',rolar:false}));
  $('rl_c').innerHTML=h;
};
