import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
// globalThis.__SQL_TESTE__ permite rodar a API contra um banco local nos testes.
export const sql = globalThis.__SQL_TESTE__ || (url ? neon(url) : null);

let schemaPronto = null;

/** Cria as tabelas cond_* na primeira chamada. Só acrescenta; não mexe nas tabelas fin_*. */
export function garantirSchema() {
  if (!sql) {
    const e = new Error('Banco não configurado: falta a variável DATABASE_URL na Vercel.');
    e.status = 500;
    throw e;
  }
  if (!schemaPronto) {
    schemaPronto = sql.transaction([
      // Um lançamento = uma linha da aba "Lançamentos" da planilha do ano.
      sql`create table if not exists cond_lancamentos (
        id serial primary key,
        data date not null,
        mes text not null,                       -- AAAA-MM
        tipo text not null,                      -- Entrada | Saída
        categoria text not null default '',      -- como está na planilha
        centro text not null default 'Outros',   -- Limpeza, Manutenção, Melhorias, Energia, Água, Taxa, Tarifas, Avulso, Outros
        descricao text not null default '',
        valor integer not null,                  -- centavos, com sinal (saída negativa)
        apto text,                               -- recebimentos: "101"
        analitico boolean not null default true, -- false: tarifa, avulso, estorno/duplicado (entra no saldo, não nas análises)
        conferido boolean not null default false,-- bateu com o extrato
        drive_ids text[] not null default '{}',  -- comprovantes no Drive (o primeiro vai na coluna G)
        ano_planilha integer,
        linha_planilha integer,                  -- linha na aba Lançamentos
        origem text not null default 'app',      -- app | planilha
        criado_em timestamptz not null default now()
      )`,
      sql`create index if not exists cond_lancamentos_mes on cond_lancamentos(mes)`,
      sql`create unique index if not exists cond_lancamentos_linha on cond_lancamentos(ano_planilha, linha_planilha)`,
      sql`create table if not exists cond_meses (
        mes text primary key,
        fechado boolean not null default false,
        fechado_em timestamptz,
        saldo_inicial integer,
        saldo_final integer,
        extrato_id text
      )`,
      sql`create table if not exists cond_planilhas (
        ano integer primary key,
        sheet_id text not null,
        saldo_inicial integer not null default 0
      )`,
      sql`create table if not exists cond_login_falhas (
        id serial primary key,
        ip text not null,
        criado_em timestamptz not null default now()
      )`,
      sql`insert into cond_planilhas (ano, sheet_id, saldo_inicial) values (2026, '10JF6-FmiGE02fK_MVMeJw5q1ugQFHR8CklIEwOjFip8', 364)
          on conflict (ano) do nothing`,
    ]).catch((e) => { schemaPronto = null; throw e; });
  }
  return schemaPronto;
}
