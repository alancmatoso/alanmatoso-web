# Gastos da Casa: como colocar no ar

O sistema abre em **alanmatoso.com/financas/gastos-casa** e usa o mesmo projeto da Vercel do seu site.

## O que tem neste pacote

Copie tudo para a **raiz do repositório do site**, na mesma pasta do `index.html`:

```
api/financas/           ← o "back-end" (funções da Vercel)
  _lib/                 ← código compartilhado (não vira rota)
  auth.js  mes.js  despesas.js  parcelas.js  transferencia.js  analise.js  importar.js
financas/gastos-casa/   ← a tela do sistema
  index.html  app.js
package.json            ← só adiciona o driver do banco (Neon)
```

O seu `index.html` atual não muda. Se o repositório já tiver um `package.json`, **não substitua o seu**: só adicione esta linha em `dependencies`:
`"@neondatabase/serverless": "^1.0.0"` e também `"type": "module"`.

## Passo a passo (uma vez só)

1. **Crie o banco gratuito.** Na Vercel, abra o projeto do site → aba **Storage** → **Create Database** → escolha **Neon (Postgres)** → plano **Free** → conecte ao projeto.
   A Vercel cria sozinha a variável `DATABASE_URL`. As tabelas são criadas automaticamente no primeiro acesso.

2. **Crie o login.** No projeto, vá em **Settings → Environment Variables** e adicione:
   | Nome | Valor |
   |---|---|
   | `FINANCAS_USUARIO` | o usuário que vocês vão usar (ex: `casa`) |
   | `FINANCAS_SENHA` | uma senha forte (12+ caracteres) |

   Opcional: `FINANCAS_SEGREDO`, um texto aleatório longo usado para assinar a sessão. Se você não criar, ele é derivado da senha. Ao trocar a senha, todo mundo é deslogado.

3. **Suba o código.** Faça commit e push no GitHub, ou use `vercel --prod`. Se você adicionou as variáveis depois do último deploy, faça **Redeploy**.

4. **Acesse** `alanmatoso.com/financas/gastos-casa/` e entre com o usuário e a senha.

5. **Traga os dados de 2026:** no menu **⋮ → Importar planilha antiga** estão as instruções. Importe **uma vez só**.

## Segurança

- A senha fica só nas variáveis da Vercel, nunca no código nem no navegador.
- A sessão é um cookie `HttpOnly` + `Secure` + `SameSite=Strict`, assinado, válido por 30 dias.
- Depois de 5 tentativas erradas, o login bloqueia aquele IP por 15 minutos.
- Todas as rotas de dados exigem login. A página tem `noindex`, para não aparecer no Google.

## Como funciona a divisão

- **À vista:** um lançamento no mês escolhido.
- **Parcelada:** você digita o **valor total da compra** (ou, se preferir, o valor da parcela) e o número de parcelas. O sistema calcula a parcela e gera os meses seguintes. Os centavos que sobram vão para as primeiras parcelas, então a soma sempre fecha.
  Se a compra já está em andamento, informe "Este mês é a parcela 4", por exemplo.
- **Fixa mensal:** repete o mesmo valor por N meses (ex: internet, aluguel).
- **Dividir:** 50/50 por padrão, ou outra porcentagem no controle deslizante.
- **Acerto:** quem não pagou a conta transfere a parte dele para quem pagou. Por padrão, quem paga é o Alan, igual à planilha antiga. Para mudar, use "Mais opções → Quem paga a fatura/conta".
