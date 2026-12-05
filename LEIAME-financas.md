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

2. **Usuários.** São dois, criados sozinhos no banco (tabela `fin_usuarios`) no primeiro acesso: `alanmatoso` e `larissaleitao`.
   Cada um recebe uma senha inicial e o app pede para trocar no primeiro login. Depois, a senha pode ser trocada a qualquer momento no perfil (toque no círculo com a inicial, no topo).
   A senha fica guardada no banco só como hash (scrypt), nunca em texto.

   Opcional: `FINANCAS_SEGREDO`, um texto aleatório longo usado para assinar a sessão. Se não existir, ele é derivado de `FINANCAS_SENHA` (variável antiga, que pode continuar lá) e do banco.

3. **Suba o código.** Faça commit e push no GitHub, ou use `vercel --prod`. Se você adicionou as variáveis depois do último deploy, faça **Redeploy**.

4. **Acesse** `alanmatoso.com/financas/gastos-casa/` e entre com o seu usuário e senha.

5. **Traga os dados de 2026:** no menu **⋮ → Importar planilha antiga** estão as instruções. Importe **uma vez só**.

## Segurança

- As senhas ficam no banco só como hash (scrypt). Cada um troca a sua no perfil.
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

## Casa e Pessoal

- **Casa** (antiga tela Mês): as despesas divididas da casa, o acerto e o total de cada um. Tudo o que foi cadastrado antes desta versão continua aqui.
- **Pessoal**: despesas marcadas como pessoais na hora de lançar. Só quem lançou vê (o filtro é feito no servidor). Não entram no acerto.
  "Gastos pessoais" mostra só as pessoais; "Gastos do mês" soma as pessoais com a sua parte na casa.
- Ao editar, dá para trocar uma despesa entre "Da casa" e "Pessoal". De casa para pessoal, a compra inteira passa a ser de quem está editando.
- **Parcelas**: Casa, Alan e Larissa como antes; no seu nome, "Incluir meus pessoais" mostra casa e pessoal juntos.
- **Análises**: filtros por tipo, centro de custo e cartão; no seu nome, escolha Casa, Pessoais ou Tudo.

## Acerto e transferências

- "Marcar transferência como feita" abre uma janela já com o valor total. Dá para registrar só uma parte (Metade ou Outro valor).
- O que não for acertado passa sozinho para o mês seguinte, a partir de dezembro de 2026. Meses marcados como transferidos na versão antiga continuam quitados.
- Em "ver detalhes" aparecem todas as transferências do mês, com opção de desfazer.
