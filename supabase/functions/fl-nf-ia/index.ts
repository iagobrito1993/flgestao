// FL Gestão — leitura de nota fiscal (DANFE em PDF ou foto) por IA, para o recebimento de mercadoria.
// Segredo necessário (Supabase → Edge Functions → Secrets): ANTHROPIC_API_KEY
// Opcional: FL_IA_MODELO (padrão claude-sonnet-5-5)
// Deploy com "Verify JWT" LIGADO. A função também confere se o usuário está ativo no FL Gestão.
// Não grava nada: só devolve os dados lidos para o usuário conferir na tela.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const MODELO = Deno.env.get("FL_IA_MODELO") ?? "claude-sonnet-5-5";

const FERRAMENTA = {
  name: "registrar_nota",
  description: "Registra os dados lidos da nota fiscal (DANFE / NF-e / cupom / pedido de compra).",
  input_schema: {
    type: "object",
    properties: {
      fornecedor: { type: "string", description: "Razão social do EMITENTE (quem vendeu)" },
      cnpj_fornecedor: { type: "string", description: "CNPJ/CPF do emitente, só dígitos" },
      fornecedor_fantasia: { type: "string", description: "Nome fantasia do emitente, se aparecer" },
      fornecedor_ie: { type: "string", description: "Inscrição estadual do emitente" },
      fornecedor_endereco: { type: "string", description: "Logradouro, número e bairro do emitente" },
      fornecedor_cidade: { type: "string" },
      fornecedor_uf: { type: "string", description: "Sigla do estado, 2 letras" },
      fornecedor_cep: { type: "string", description: "só dígitos" },
      fornecedor_telefone: { type: "string" },
      destinatario: { type: "string" },
      cnpj_destinatario: { type: "string", description: "só dígitos" },
      numero: { type: "string", description: "Número da NF" },
      natureza: { type: "string", description: "Natureza da operação, como impressa" },
      nota_bonificacao: { type: "boolean", description: "true se a nota inteira é de bonificação/brinde/doação (natureza ou CFOPs de bonificação)" },
      serie: { type: "string" },
      chave: { type: "string", description: "Chave de acesso com 44 dígitos, só dígitos (vazio se não legível)" },
      emissao: { type: "string", description: "Data de emissão AAAA-MM-DD" },
      valor_produtos: { type: "number" },
      desconto: { type: "number" },
      frete: { type: "number" },
      outras: { type: "number", description: "seguro + outras despesas" },
      ipi: { type: "number" },
      icms_st: { type: "number" },
      valor_total: { type: "number", description: "Valor total da nota" },
      itens: {
        type: "array",
        items: {
          type: "object",
          properties: {
            codigo: { type: "string", description: "Código do produto do fornecedor (coluna CÓDIGO)" },
            ean: { type: "string", description: "Código de barras (GTIN/EAN) se aparecer; senão vazio" },
            descricao: { type: "string", description: "Descrição exatamente como está na nota" },
            nome_cadastro: { type: "string", description: "Nome limpo para o cadastro do produto: sem códigos internos, sem abreviações confusas, com marca, modelo, tamanho/voltagem/cor quando houver. Ex.: 'Fone de Ouvido Bluetooth X1 Preto'" },
            marca: { type: "string", description: "Marca do produto, se identificável" },
            categoria: { type: "string", description: "Categoria curta do produto (ex.: Eletrônicos, Ração, Vinho, Acessórios)" },
            tipo_vinho: { type: "string", description: "Só para vinhos: Tinto, Branco, Rosé, Espumante, Fortificado, Sobremesa ou Laranja" },
            uva: { type: "string", description: "Só para vinhos: uva(s), ex.: Malbec; Cabernet Sauvignon e Merlot" },
            safra: { type: "number", description: "Só para vinhos: ano da safra, se aparecer" },
            volume_ml: { type: "number", description: "Volume da garrafa em ml (750, 375, 1500…)" },
            pais: { type: "string", description: "Só para vinhos: país de origem, se identificável" },
            ncm: { type: "string" },
            cfop: { type: "string" },
            unidade: { type: "string", description: "UN, CX, PCT, KG…" },
            qtd: { type: "number" },
            valor_unit: { type: "number" },
            valor_total: { type: "number" },
            desconto: { type: "number" },
            ipi: { type: "number" },
            bonificacao: { type: "boolean", description: "true se o item é bonificação/brinde (CFOP 5910/6910, 'bonificação' na descrição ou natureza)" },
          },
          required: ["descricao", "qtd", "valor_unit", "valor_total"],
        },
      },
      observacoes: { type: "string", description: "Avisos sobre partes ilegíveis ou dúvidas na leitura" },
    },
    required: ["fornecedor", "itens"],
  },
};

const PEDIDO = {
  name: "registrar_pedido",
  description: "Registra os itens do espelho do pedido de compra, separando a quantidade paga da quantidade bonificada.",
  input_schema: {
    type: "object",
    properties: {
      fornecedor: { type: "string" },
      cnpj_fornecedor: { type: "string", description: "só dígitos" },
      numero_pedido: { type: "string" },
      data: { type: "string", description: "AAAA-MM-DD" },
      valor_total: { type: "number" },
      itens: {
        type: "array",
        items: {
          type: "object",
          properties: {
            codigo: { type: "string", description: "Código do produto no fornecedor" },
            ean: { type: "string" },
            descricao: { type: "string" },
            unidade: { type: "string" },
            qtd_paga: { type: "number", description: "Quantidade cobrada (com preço)" },
            qtd_bonificada: { type: "number", description: "Quantidade bonificada/brinde/grátis deste item (0 se não houver)" },
            valor_unit: { type: "number", description: "Preço unitário cobrado" },
            valor_total: { type: "number", description: "Valor total cobrado do item (sem a bonificação)" },
          },
          required: ["descricao", "qtd_paga", "qtd_bonificada"],
        },
      },
      observacoes: { type: "string" },
    },
    required: ["itens"],
  },
};
const INSTRUCOES_PEDIDO = `Você lê espelhos de pedido de compra brasileiros (pedido do fornecedor/representante) para calcular o custo médio com bonificação.
Para cada produto informe a quantidade paga e a quantidade bonificada. A bonificação pode aparecer como coluna própria ("bonif.", "brinde", "grátis", "bônus"),
como linha separada do mesmo produto com valor zero ou marcada como bonificação, ou como regra ("compre 10 leve 12"). Junte numa linha só por produto quando for o mesmo código.
Números no formato brasileiro (1.234,56) viram 1234.56. Não invente; dúvidas vão em "observacoes". Responda apenas chamando a ferramenta registrar_pedido.
Em "observacoes", escreva em português, de forma objetiva, como um conferente; nunca mencione inteligência artificial, IA, modelo, assistente ou ferramenta.`;

const INSTRUCOES = `Você lê notas fiscais brasileiras (DANFE de NF-e, NFC-e, cupom ou pedido) para dar entrada de mercadoria no estoque.
Leia TODOS os itens da tabela "Dados dos produtos/serviços", inclusive os que continuam em outras páginas, na ordem.
Números no formato brasileiro (1.234,56) devem virar número (1234.56). Quantidades podem ter casas decimais.
Não invente: se um campo não estiver legível, deixe vazio e explique em "observacoes".
Confira se a soma dos itens bate com o valor dos produtos; se não bater, avise em "observacoes".
Marque bonificacao=true nos itens de bonificação: CFOP 5910/6910/5911/6911, natureza 'bonificação/brinde', item com valor zero, ou 'bonificação' na descrição/informações complementares. Se a nota inteira for de bonificação, marque nota_bonificacao=true.
Para cada item, proponha também um nome limpo de cadastro, a marca e a categoria; se for vinho, preencha tipo, uva, safra, volume e país quando a descrição permitir (não invente) (os produtos novos serão cadastrados com esses dados).
Responda apenas chamando a ferramenta registrar_nota.
Em "observacoes", escreva em português, de forma objetiva, como um conferente; nunca mencione inteligência artificial, IA, modelo, assistente ou ferramenta.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (!KEY) return json({ erro: "Leitura de notas não configurada no servidor." }, 500);
    const auth = req.headers.get("Authorization") ?? "";
    const u = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: ud } = await u.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
    if (!ud?.user) return json({ erro: "Faça login novamente." }, 401);
    const { data: ok } = await u.rpc("fl_pode_roca");
    if (!ok) return json({ erro: "Usuário sem acesso ao recebimento da Roca." }, 403);

    const { arquivo, tipo, modo } = await req.json();
    const ehPedido = modo === "pedido";
    if (!arquivo || !tipo) return json({ erro: "Arquivo não enviado." }, 400);
    if (arquivo.length > 28_000_000) return json({ erro: "Arquivo grande demais (máx. ~20 MB)." }, 400);
    const bloco = tipo === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: arquivo } }
      : { type: "image", source: { type: "base64", media_type: tipo, data: arquivo } };

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: MODELO, max_tokens: 16000, system: ehPedido ? INSTRUCOES_PEDIDO : INSTRUCOES,
        tools: [ehPedido ? PEDIDO : FERRAMENTA], tool_choice: { type: "auto" },
        messages: [{ role: "user", content: [bloco, { type: "text", text: ehPedido ? "Leia este espelho de pedido e registre os itens." : "Leia esta nota fiscal e registre os dados." }] }],
      }),
    });
    const d = await r.json();
    if (!r.ok) return (console.error("leitura:", r.status, d?.error?.message), json({ erro: "Leitura indisponível no momento. Tente de novo em instantes." }, 502));
    const uso = (d.content ?? []).find((c: any) => c.type === "tool_use");
    if (!uso) return json({ erro: "Não foi possível ler o documento. Tente uma foto mais nítida ou o PDF." }, 422);
    const n = uso.input;
    const dig = (s?: string) => (s ?? "").replace(/\D/g, "");
    if (ehPedido) {
      n.cnpj_fornecedor = dig(n.cnpj_fornecedor);
      n.itens = (n.itens ?? []).map((i: any) => ({ ...i, ean: /^\d{8,14}$/.test(dig(i.ean)) ? dig(i.ean) : "", qtd_paga: +i.qtd_paga || 0, qtd_bonificada: +i.qtd_bonificada || 0 }));
      return json({ pedido: n });
    }
    n.cnpj_fornecedor = dig(n.cnpj_fornecedor); n.fornecedor_cep = dig(n.fornecedor_cep); n.cnpj_destinatario = dig(n.cnpj_destinatario);
    n.chave = dig(n.chave); if (n.chave.length !== 44) n.chave = "";
    n.itens = (n.itens ?? []).map((i: any) => ({ ...i, ean: /^\d{8,14}$/.test(dig(i.ean)) ? dig(i.ean) : "" }));
    if (d.stop_reason === "max_tokens") n.observacoes = ((n.observacoes ?? "") + " A nota é muito longa: confira se todos os itens vieram.").trim();
    return json({ nota: n });
  } catch (e) {
    console.error("leitura:", e);
    return json({ erro: "Não foi possível ler o documento. Tente de novo." }, 500);
  }
});
