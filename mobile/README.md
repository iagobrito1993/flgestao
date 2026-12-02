# App FL Gestão (iPhone e Android)

O app é o próprio FL Gestão empacotado com Capacitor, com recursos nativos:
leitor de código de barras pela câmera no PDV da FL Adega, vibração de confirmação,
barra de status/áreas seguras do iPhone, aviso de sem internet. As bibliotecas
(Supabase, planilhas) vão dentro do app.

- `scripts/montar-www.js` copia `index.html` e `js/` do site para `www/`.
- `npm run sync` monta o `www/` e atualiza os projetos `ios/` e `android/` (Node 24).
- Ícone e tela de abertura: `assets/` → `npx capacitor-assets generate`.
- Identificador: `br.com.flgestao.app`.

## Publicar no iPhone (sem Mac)
GitHub → Actions → **App iPhone (App Store)** → Run workflow. Ele compila num Mac do GitHub
e envia o build para o App Store Connect (TestFlight). Precisa dos segredos
`APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`.

Distribuição: **não listada** (Unlisted App Distribution) — o app fica na App Store,
mas só abre pelo link enviado à equipe. Na revisão, informar nas notas que é para
distribuição não listada e fornecer um usuário de demonstração com dados de exemplo.

No app não existe "Criar acesso": as contas são criadas só por convite do administrador.
