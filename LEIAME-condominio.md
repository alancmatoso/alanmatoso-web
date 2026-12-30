# Condomínio Monte Gargano: como colocar no ar

- Moradores (só leitura): **alanmatoso.com/condominio/monte-gargano/**
- Síndico: **alanmatoso.com/condominio/monte-gargano/admin/**
- `/condomínio/...` (com acento) redireciona para o endereço sem acento (`vercel.json`).

Os dois podem ser instalados como app (PWA): "Condomínio Monte Gargano" e "Admin - Monte Gargano". Também funcionam como site normal no celular.

## O que tem

```
api/condominio/            ← back-end (3 funções da Vercel: auth, dados, admin)
  _lib/                    ← banco (tabelas cond_*), sessão, Google Drive/Sheets, regras
condominio/monte-gargano/  ← tela dos moradores (+ admin/ para o síndico)
scripts/gerar-hash-senha.mjs   ← gera o hash de uma senha
scripts/google-auth.mjs        ← gera o GOOGLE_REFRESH_TOKEN (uma vez só)
```

O banco é o mesmo Neon do Gastos da Casa (`DATABASE_URL`). As tabelas `cond_*` são criadas sozinhas no primeiro acesso.

## 1. Variáveis de ambiente na Vercel

| Variável | O que é |
|---|---|
| `COND_SENHA_HASH` | hash da senha dos moradores |
| `COND_ADMIN_HASH` | hash da senha do síndico |
| `COND_SESSION_SECRET` | texto aleatório longo que assina os cookies de sessão |
| `GOOGLE_CLIENT_ID` | do passo 2 |
| `GOOGLE_CLIENT_SECRET` | do passo 2 |
| `GOOGLE_REFRESH_TOKEN` | do passo 3 |

As senhas **nunca** ficam no código nem em texto na Vercel, só o hash (scrypt). Para gerar um hash (ex.: trocar a senha depois):

```powershell
node scripts/gerar-hash-senha.mjs "nova senha"
```

Cole o resultado na Vercel (Settings → Environment Variables), em Production **e** Preview, e faça Redeploy.
Trocar `COND_SESSION_SECRET` desconecta todo mundo.

## 2. Criar o acesso ao Google (uma vez só, ~10 min)

O Drive é de uma conta pessoal do Gmail, então o app usa a **sua** conta via OAuth (service account não consegue subir arquivos lá).

1. Abra <https://console.cloud.google.com/> logado com a conta dona da pasta "Monte Gargano Residence".
2. No topo, **Selecionar projeto → Novo projeto** → nome `Monte Gargano` → Criar. Deixe ele selecionado.
3. Menu **APIs e serviços → Biblioteca**: ative **Google Drive API** e **Google Sheets API**.
4. **APIs e serviços → Tela de consentimento OAuth** (ou "Google Auth Platform"):
   - Tipo de usuário: **Externo** → Criar.
   - Nome do app: `Monte Gargano`, e-mail de suporte e de contato: o seu.
   - Em **Público-alvo / Usuários de teste**, adicione o seu próprio e-mail.
   - Em **Publicar app**, clique para publicar em **Produção** (sem isso o token expira a cada 7 dias). O Google vai avisar que o app não é verificado: tudo bem, só você usa.
5. **APIs e serviços → Credenciais → Criar credenciais → ID do cliente OAuth**:
   - Tipo de aplicativo: **App para computador** (Desktop app), nome `script local` → Criar.
   - Copie o **ID do cliente** e a **Chave secreta do cliente**.

## 3. Gerar o refresh token

No PowerShell, na pasta do repositório:

```powershell
$env:GOOGLE_CLIENT_ID="cole-o-id"; $env:GOOGLE_CLIENT_SECRET="cole-a-chave"; node scripts/google-auth.mjs
```

O navegador abre: escolha sua conta → "O Google não verificou este app" → **Avançado → Acessar Monte Gargano (não seguro)** → marque Drive e Planilhas → Continuar.
O terminal mostra `GOOGLE_REFRESH_TOKEN=...`. Coloque os três valores (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`) na Vercel e faça Redeploy.

## 4. Importar os dados de 2026

1. Entre no admin → aba **Mais → Importar planilha** (ano 2026).
   Lê a aba "Lançamentos" da planilha "Controle Financeiro Monte Gargano 2026" e liga cada linha ao comprovante pelo id do Drive da coluna G. Pode repetir sem duplicar.
2. Confira o **saldo inicial do ano** (a importação procura a célula ao lado de "Saldo inicial" na aba "Resumo mensal"; se não achar, preencha na mesma tela).
3. Para cada mês já conferido (abril a outubro), vá em **Extrato**, escolha o mês no topo e marque **Fechar comprovantes de &lt;mês&gt;**. Só meses fechados aparecem para os moradores.
4. Se algum lançamento caiu no centro de custo errado, toque em **editar** na lista do Início (dá para mudar o centro e tirar das análises).

## Como funciona

- **Morador** vê só meses fechados: saldo em caixa, taxas em dia ("X de 8", sem nomes), arrecadado e gasto, gráfico por mês, centros de custo, últimos gastos, o comprovante e o extrato do banco (em tela cheia, servidos pelo app). O ano é escolhido no topo; abre no mais recente.
- **Taxas**: conta um pagamento por pagador (apartamento ou, na falta dele, o nome da planilha). "Taxa condominial (agosto)" conta para agosto, mesmo paga em julho.
- **Extratos já no Drive**: arquivos em `02 - Extratos Mensais/AAAA` com nome começando pelo mês (`04_Abril.jpg`) são ligados ao app sozinhos.
- Tarifas bancárias, créditos avulsos e estornos/duplicados **não entram** nas análises, mas **entram no saldo**.
- Centros: Limpeza (serviço + material), Manutenção, Melhorias (inclui a obra do piso), Energia (Energisa), Água (CAGEPA: individualizada desde jun/2026).
- **Admin**: cada envio sobe o arquivo para `01 - Comprovantes/AAAA/MM_Mês/01_Recebimentos` ou `02_Pagamentos`
  (pagamento: `DD_MM-Descricao.ext`; recebimento: `ApNNN.ext`, com `_02` se já existir), acrescenta a linha na aba Lançamentos
  (Data, Mês, Tipo, Categoria, Descrição, Valor, `=HYPERLINK(url;"Ver")`) e grava no banco.
- **Extrato**: arquivo vai para `02 - Extratos Mensais/AAAA/MM_Mês.ext`; com saldo inicial e final o app diz se o saldo bate. Marque cada lançamento que aparece no extrato.
- **Virada de ano**: o primeiro lançamento de um ano novo cria "Controle Financeiro Monte Gargano &lt;ano&gt;" na pasta de Extratos, copiando a do ano anterior (mesma estrutura e fórmulas), com a aba Lançamentos vazia, o Resumo de janeiro a dezembro e o saldo inicial = saldo final do ano anterior. Lançamentos atrasados do ano velho atualizam esse saldo. Pastas de ano/mês são criadas quando precisa.
- Sessão: cookie `HttpOnly`, assinado, papel dentro do token (cookie de morador não abre o admin). "Manter conectado" = 180 dias; sem ele, some ao fechar o navegador.
- Depois de 8 senhas erradas, aquele IP espera 15 minutos.
