// FL Gestão — Relatório gerencial (diário/semanal/mensal) e envio pelo WhatsApp.
// Deploy com "Verify JWT" DESLIGADO: a própria função confere quem chama
//   • app (administrador): Authorization: Bearer <sessão do usuário>  → gerar / enviar
//   • agendador do banco (pg_cron): header x-fl-cron = segredo da tabela fl_rel_segredo → envio automático
// Segredos: ANTHROPIC_API_KEY (já existe), opcional FL_IA_MODELO.
// API de WhatsApp (quando for contratada): WA_PROVEDOR = 'zapi' | 'meta'
//   Z-API: ZAPI_INSTANCIA, ZAPI_TOKEN, ZAPI_CLIENT_TOKEN      Meta: META_PHONE_ID, META_TOKEN
// Sem API configurada o envio é feito pelo WhatsApp Web (a tela abre a conversa pronta) e fica registrado no histórico.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-fl-cron" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const URL_SB = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const MODELO = Deno.env.get("FL_IA_MODELO") ?? "claude-sonnet-5-5";
const adm = createClient(URL_SB, SERVICE, { auth: { persistSession: false } });

// ---------- formatação ----------
const n = (x: unknown) => Number(x ?? 0) || 0;
const brl = (x: unknown) => n(x).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const nq = (x: unknown) => n(x).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const dbr = (s: string) => { const [a, m, d] = String(s).slice(0, 10).split("-"); return `${d}/${m}/${a}`; };
const var_ = (a: number, b: number) => { if (!b) return a ? " (antes: 0)" : ""; const p = (a - b) / Math.abs(b) * 100; if (Math.abs(p) < 0.05) return " (sem variação)"; return ` (${p >= 0 ? "▲" : "▼"} ${Math.abs(p).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% vs. anterior)`; };
const OPN: Record<string, string> = { roca: "Roca Imports", adega: "FL Adega" };
const TIPO: Record<string, string> = { compra: "entradas", venda: "vendas", transferencia_saida: "saídas p/ remessa", transferencia_entrada: "chegadas de remessa", ajuste: "ajustes", perda: "perdas", consumo_interno: "consumo", saldo_inicial: "saldo inicial", estorno_venda: "estornos", devolucao_venda: "devoluções" };

export function montarTexto(d: any, tipo: string, analise: string, simulacao = false): string {
  const L: string[] = [];
  const per = d.de === d.ate ? dbr(d.de) : `${dbr(d.de)} a ${dbr(d.ate)}`;
  const nomeT = tipo === "semanal" ? "semanal" : tipo === "mensal" ? "mensal" : "diário";
  if (simulacao) L.push("*⚠️ SIMULAÇÃO — mensagem de teste*", "");
  L.push(`*FL Gestão · Relatório ${nomeT}*`, `${per} · horário de Cuiabá`);
  const est = d.estoque_locais || [];
  const vFin = est.reduce((a: number, x: any) => a + n(x.valor_final), 0), vIni = est.reduce((a: number, x: any) => a + n(x.valor_inicial), 0);
  const ent = d.entradas || [], vend = d.vendas || [], full = d.envios_full || [], tr = d.transito || [];
  const vEnt = ent.reduce((a: number, x: any) => a + n(x.custo_total), 0), qEnt = ent.reduce((a: number, x: any) => a + n(x.qtd), 0);
  const vVen = vend.reduce((a: number, x: any) => a + n(x.total), 0), nVen = vend.reduce((a: number, x: any) => a + n(x.vendas), 0);
  const vTr = n(d.transito_valor), A = d.anterior || {}, F = d.financeiro || {};
  const mov = (d.movimentos || []).length + ent.length + full.length + (d.ajustes || []).length + nVen + (d.auditoria_eventos || []).filter((x: any) => x.acao !== "insert" || x.tabela !== "fl_perfis").length;

  L.push("", "*💰 Resumo*");
  L.push(`• Capital em mercadorias: *${brl(vFin + vTr)}*${vTr ? ` (inclui ${brl(vTr)} em trânsito)` : ""}${var_(vFin, n(A.estoque_valor_final) || vIni)}`);
  L.push(`• Entradas: ${brl(vEnt)} · ${nq(qEnt)} un${var_(vEnt, n(A.entradas_valor))}`);
  L.push(`• Vendas: ${nVen} · ${brl(vVen)}${var_(vVen, n(A.vendas_valor))}`);
  if (n(F.pago) || n(F.recebido)) L.push(`• Financeiro: pago ${brl(F.pago)} · recebido ${brl(F.recebido)}`);
  if (n(F.a_pagar_aberto)) L.push(`• Contas a pagar em aberto: ${brl(F.a_pagar_aberto)}${n(F.a_pagar_vencido) ? ` · *vencidas ${brl(F.a_pagar_vencido)}*` : ""}${n(F.a_pagar_7d) ? ` · 7 dias ${brl(F.a_pagar_7d)}` : ""}`);
  if (!mov) { L.push("", "_Nenhuma movimentação registrada no período._"); }

  if (ent.length) {
    L.push("", "*📥 Entradas de mercadoria*");
    const porDoc: Record<string, any> = {};
    for (const x of ent) { const k = `${x.op}|${x.fornecedor}|${x.documento || "sem documento"}`; (porDoc[k] ??= { ...x, qtd: 0, custo_total: 0, itens: 0 }); porDoc[k].qtd += n(x.qtd); porDoc[k].custo_total += n(x.custo_total); porDoc[k].itens++; }
    const docs = Object.values(porDoc);
    docs.slice(0, 8).forEach((x: any) => L.push(`• ${OPN[x.op]} · ${x.fornecedor} · ${x.documento || "sem documento"}: ${x.itens} produto(s), ${nq(x.qtd)} un, ${brl(x.custo_total)}${x.responsavel ? ` (${x.responsavel})` : ""}`));
    if (docs.length > 8) L.push(`• … e mais ${docs.length - 8} entrada(s)`);
    const top = [...ent].sort((a: any, b: any) => n(b.custo_total) - n(a.custo_total)).slice(0, 5);
    L.push("  Principais itens:"); top.forEach((x: any) => L.push(`  – ${x.produto}: ${nq(x.qtd)} ${x.unidade || "un"} × ${brl(x.custo_unit)} = ${brl(x.custo_total)}`));
    const pend = ent.filter((x: any) => n(x.pendente) > 0); if (pend.length) L.push(`  ⚠️ ${pend.length} item(ns) com quantidade ainda pendente de entrega`);
  }
  if (full.length) {
    L.push("", "*🚚 Envios para o Full*");
    full.forEach((x: any) => L.push(`• ${x.numero} · ${x.conta || x.empresa}${x.centro ? " · CD " + x.centro : ""}${x.envio_id ? " · envio " + x.envio_id : ""}${x.transportadora ? " · " + x.transportadora : ""}: ${nq(x.unidades)} un · ${brl(x.valor)} · ${x.status === "recebida" ? "recebido pelo Full" : x.status === "divergente" ? "*recebido com divergência*" : x.status === "em_transito" ? "aguardando entrada no Full" : x.status}${x.responsavel ? ` (${x.responsavel})` : ""}`));
  }
  if (tr.length) {
    const atr = tr.filter((x: any) => x.atrasada);
    L.push("", "*⏳ Em trânsito e aguardando*");
    const g: Record<string, any> = {}; tr.forEach((x: any) => { (g[x.etapa] ??= { n: 0, u: 0, v: 0, d: 0 }); g[x.etapa].n++; g[x.etapa].u += n(x.unidades); g[x.etapa].v += n(x.valor); g[x.etapa].d = Math.max(g[x.etapa].d, n(x.dias)); });
    Object.entries(g).forEach(([e, x]: any) => L.push(`• ${e}: ${x.n} remessa(s) · ${nq(x.u)} un · ${brl(x.v)} · até ${nq(x.d)} dia(s)`));
    if (atr.length) L.push(`  ⚠️ Atrasadas: ${atr.map((x: any) => `${x.numero} (${nq(x.dias)} d)`).join(", ")}`);
  }
  if (est.length) {
    L.push("", "*🏬 Estoque (início → fim)*");
    est.forEach((x: any) => L.push(`• ${OPN[x.op] || x.empresa} · ${x.local}${x.conta ? " (" + x.conta + ")" : ""}: ${nq(x.qtd_inicial)} → *${nq(x.qtd_final)}* un · ${brl(x.valor_final)}`));
    const mv = (d.movimentos || []).filter((x: any) => x.tipo !== "compra");
    if (mv.length) L.push("  Movimentos: " + mv.map((x: any) => `${TIPO[x.tipo] || x.tipo} ${nq(Math.abs(n(x.qtd)))}`).join(" · "));
  }
  const att: string[] = [];
  (d.divergencias_remessa || []).forEach((x: any) => att.push(`Divergência ${x.numero}: ${x.produto} pendente ${nq(x.pendente)}`));
  (d.compras_pendentes || []).forEach((x: any) => att.push(`Compra ${x.compra} (${x.fornecedor}) com ${nq(x.pendente)} un pendentes há ${x.dias} dia(s)`));
  (d.alteracoes_custo || []).forEach((x: any) => att.push(`${x.campo === "preco_venda" ? "Preço" : "Custo"} alterado: ${x.produto} ${brl(x.de)} → ${brl(x.para)} (${x.usuario || "—"})`));
  (d.ajustes || []).forEach((x: any) => att.push(`Ajuste ${x.produto}: ${n(x.qtd) > 0 ? "+" : ""}${nq(x.qtd)} (${x.motivo || x.tipo}${x.responsavel ? ", " + x.responsavel : ""})`));
  (d.cancelamentos || []).forEach((x: any) => att.push(`Venda cancelada ${brl(x.valor)} (${x.por || "—"}: ${x.motivo || "sem motivo"})`));
  (d.auditoria_eventos || []).filter((x: any) => x.acao === "delete").forEach((x: any) => att.push(`Exclusão em ${x.tabela.replace("fl_", "")}: ${x.resumo || x.registro} (${x.usuario})`));
  if ((d.parados || []).length) att.push(`Mercadoria parada há +30 dias: ${d.parados.length} produto(s), ${brl(d.parados.reduce((a: number, x: any) => a + n(x.valor), 0))}`);
  if (att.length) { L.push("", "*⚠️ Pontos de atenção*"); att.slice(0, 12).forEach((t) => L.push("• " + t)); if (att.length > 12) L.push(`• … e mais ${att.length - 12}`); }
  const eq = (d.auditoria_usuarios || []).filter((x: any) => x.usuario && x.usuario !== "sistema");
  if (eq.length) { L.push("", "*👥 Equipe*"); eq.slice(0, 8).forEach((x: any) => L.push(`• ${x.usuario}: ${x.acoes} ação(ões)${n(x.movimentos) ? ` · ${x.movimentos} mov. de estoque` : ""}${n(x.alteracoes) ? ` · ${x.alteracoes} alteração(ões)` : ""}${n(x.exclusoes) ? ` · *${x.exclusoes} exclusão(ões)*` : ""}`)); }
  if (analise) L.push("", "*🧠 Análise gerencial*", analise.trim());
  L.push("", "_Relatório completo: FL Gestão → Relatórios automáticos_");
  return L.join("\n");
}

async function analisar(d: any, tipo: string): Promise<string> {
  if (!KEY) return "";
  const enxuto = JSON.stringify({ ...d, auditoria_eventos: (d.auditoria_eventos || []).slice(0, 60), entradas: (d.entradas || []).slice(0, 150) });
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODELO, max_tokens: 4000,
      system: `Você é o gerente de operações da Roca Imports (atacado pet, envios para o Full do Mercado Livre) e da FL Adega (loja de vinhos em Cuiabá).
Analise SOMENTE os dados do JSON (relatório ${tipo}). Regras: não invente números, nomes ou fatos; não some a mesma mercadoria duas vezes (estoque final já inclui as entradas; "transito_valor" é separado do estoque físico); quando faltar dado, diga que não há registro.
Escreva em português, para WhatsApp no celular: no máximo 12 linhas curtas, com marcadores "•". Cubra, só quando houver dado: resumo do dia, comparação com o período anterior ("anterior"), capital investido, mercadoria recebida e ainda não despachada ("recebido_nao_despachado"), gargalos e atrasos, divergências, baixo giro (só se "baixo_giro" não for null), pendências e 3 prioridades para o próximo dia. Não use títulos, não repita a lista de entradas, não mencione inteligência artificial.`,
      messages: [{ role: "user", content: enxuto }] }),
  });
  const j = await r.json();
  if (!r.ok) { console.error("análise:", r.status, j?.error?.message); return ""; }
  let t = (j.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n").replace(/\b(IA|intelig[eê]ncia artificial)\b/gi, "").trim();
  // resposta interrompida pelo limite: descarta a última linha incompleta (nunca manda frase cortada)
  if (j.stop_reason === "max_tokens") t = t.split("\n").slice(0, -1).join("\n").trim();
  return t;
}

async function enviarApi(tel: string, texto: string): Promise<{ ok: boolean; id?: string; erro?: string; canal: string }> {
  const prov = (Deno.env.get("WA_PROVEDOR") ?? "").toLowerCase();
  try {
    if (prov === "zapi") {
      const r = await fetch(`https://api.z-api.io/instances/${Deno.env.get("ZAPI_INSTANCIA")}/token/${Deno.env.get("ZAPI_TOKEN")}/send-text`,
        { method: "POST", headers: { "content-type": "application/json", "Client-Token": Deno.env.get("ZAPI_CLIENT_TOKEN") ?? "" }, body: JSON.stringify({ phone: tel, message: texto }) });
      const j = await r.json().catch(() => ({}));
      return r.ok && (j.messageId || j.zaapId) ? { ok: true, id: j.messageId || j.zaapId, canal: "zapi" } : { ok: false, erro: `Z-API ${r.status}: ${JSON.stringify(j).slice(0, 300)}`, canal: "zapi" };
    }
    if (prov === "meta") {
      const r = await fetch(`https://graph.facebook.com/v21.0/${Deno.env.get("META_PHONE_ID")}/messages`,
        { method: "POST", headers: { "content-type": "application/json", Authorization: `Bearer ${Deno.env.get("META_TOKEN")}` }, body: JSON.stringify({ messaging_product: "whatsapp", to: tel, type: "text", text: { body: texto.slice(0, 4096) } }) });
      const j = await r.json().catch(() => ({}));
      return r.ok && j.messages?.[0]?.id ? { ok: true, id: j.messages[0].id, canal: "meta" } : { ok: false, erro: `Meta ${r.status}: ${j?.error?.message ?? JSON.stringify(j).slice(0, 300)}`, canal: "meta" };
    }
    return { ok: false, erro: "API de WhatsApp não configurada (envio automático pelo servidor indisponível). Use o envio pelo WhatsApp Web na tela.", canal: "whatsapp_web" };
  } catch (e) { return { ok: false, erro: String((e as Error)?.message ?? e), canal: prov || "whatsapp_web" }; }
}

function periodo(tipo: string, hojeCuiaba: string, ref?: string): [string, string] {
  const d = ref ?? hojeCuiaba; const dt = new Date(d + "T12:00:00Z");
  if (tipo === "semanal") { const i = new Date(dt); i.setUTCDate(i.getUTCDate() - 6); return [i.toISOString().slice(0, 10), d]; }
  if (tipo === "mensal") return [d.slice(0, 8) + "01", d];
  return [d, d];
}
const hojeEm = (fuso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const horaEm = (fuso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: fuso, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const corpo = await req.json().catch(() => ({}));
    const cron = req.headers.get("x-fl-cron");
    // ---------- envio automático (agendador do banco) ----------
    if (cron) {
      const { data: seg } = await adm.from("fl_rel_segredo").select("segredo").eq("id", 1).single();
      if (!seg || seg.segredo !== cron) return json({ erro: "não autorizado" }, 401);
      const { data: cfg } = await adm.from("fl_rel_config").select("*").eq("id", 1).single();
      if (!cfg?.ativo) return json({ ok: true, info: "automação desativada" });
      const agora = horaEm(cfg.fuso), alvo = String(cfg.horario).slice(0, 5);
      const mins = (s: string) => +s.slice(0, 2) * 60 + +s.slice(3, 5);
      if (mins(agora) < mins(alvo) || mins(agora) >= mins(alvo) + 15) return json({ ok: true, info: `fora do horário (${agora} / ${alvo})` });
      const hoje = hojeEm(cfg.fuso);
      const { data: dest } = await adm.from("fl_rel_destinatarios").select("*").eq("ativo", true);
      const { data: dados, error } = await adm.rpc("fl_relatorio_periodo", { p_de: hoje, p_ate: hoje });
      if (error) throw error;
      const analise = cfg.incluir_ia ? await analisar(dados, "diário") : "";
      const texto = montarTexto(dados, "diario", analise);
      const res = [];
      for (const d of dest ?? []) {
        const { count } = await adm.from("fl_rel_envios").select("id", { count: "exact", head: true }).eq("tipo", "diario").eq("de", hoje).eq("telefone", d.telefone).eq("origem", "automatico").in("status", ["enviado", "entregue", "lido"]);
        if (count) { res.push({ tel: d.telefone, status: "ignorado_duplicado" }); continue; }
        const e = await enviarApi(d.telefone, texto);
        await adm.from("fl_rel_envios").insert({ tipo: "diario", de: hoje, ate: hoje, destinatario: d.nome, telefone: d.telefone, canal: e.canal, status: e.ok ? "enviado" : "erro", mensagem_id: e.id, erro: e.erro, texto, analise, origem: "automatico", criado_por: "agendador" });
        res.push({ tel: d.telefone, status: e.ok ? "enviado" : "erro", erro: e.erro });
      }
      return json({ ok: true, enviados: res });
    }
    // ---------- chamadas do app (administrador) ----------
    const auth = req.headers.get("Authorization") ?? "";
    const u = createClient(URL_SB, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: ud } = await u.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
    if (!ud?.user) return json({ erro: "Faça login novamente." }, 401);
    const { data: master } = await u.rpc("fl_master");
    if (!master) return json({ erro: "Somente o administrador gera e envia os relatórios." }, 403);
    const { data: cfg } = await adm.from("fl_rel_config").select("*").eq("id", 1).single();
    const tipo = ["semanal", "mensal"].includes(corpo.tipo) ? corpo.tipo : "diario";
    const [de, ate] = corpo.de && corpo.ate ? [corpo.de, corpo.ate] : periodo(tipo, hojeEm(cfg?.fuso ?? "America/Cuiaba"), corpo.ref);
    const { data: dados, error } = await u.rpc("fl_relatorio_periodo", { p_de: de, p_ate: ate });
    if (error) throw error;
    const analise = corpo.ia === false ? "" : await analisar(dados, tipo === "diario" ? "diário" : tipo);
    const texto = montarTexto(dados, tipo, analise, !!corpo.simulacao);
    if (corpo.acao === "enviar_api") {
      const res = [];
      for (const tel of corpo.telefones ?? []) {
        const e = await enviarApi(String(tel), texto);
        await adm.from("fl_rel_envios").insert({ tipo, de, ate, telefone: tel, canal: e.canal, status: e.ok ? "enviado" : "erro", mensagem_id: e.id, erro: e.erro, texto, analise, simulacao: !!corpo.simulacao, origem: "manual", criado_por: ud.user.email });
        res.push({ tel, ...e });
      }
      return json({ texto, analise, dados, envios: res });
    }
    return json({ texto, analise, dados, api: !!Deno.env.get("WA_PROVEDOR") });
  } catch (e) {
    console.error("fl-relatorio:", e);
    return json({ erro: String((e as Error)?.message ?? e) }, 500);
  }
});
