import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
export const sql = url ? neon(url) : null;

let schemaPronto = null;

/** Cria as tabelas na primeira chamada (não precisa rodar SQL na mão). */
export function garantirSchema() {
  if (!sql) {
    const e = new Error('Banco não configurado: falta a variável DATABASE_URL na Vercel.');
    e.status = 500;
    throw e;
  }
  if (!schemaPronto) {
    schemaPronto = sql.transaction([
      sql`create table if not exists fin_despesas (
        id serial primary key,
        descricao text not null,
        tipo text not null,
        valor_total integer not null,
        num_parcelas integer not null default 1,
        parcela_inicial integer not null default 1,
        mes_inicio text not null,
        responsavel text not null,
        pct_alan integer not null default 50,
        pago_por text not null default 'Alan',
        centro_custo text not null default 'CASA',
        origem text not null default '',
        observacao text not null default '',
        criado_em timestamptz not null default now()
      )`,
      sql`create table if not exists fin_parcelas (
        id serial primary key,
        despesa_id integer not null references fin_despesas(id) on delete cascade,
        mes text not null,
        numero integer not null,
        total integer not null,
        pessoa text not null,
        valor integer not null,
        pago boolean not null default false
      )`,
      sql`create index if not exists fin_parcelas_mes on fin_parcelas(mes)`,
      sql`create index if not exists fin_parcelas_despesa on fin_parcelas(despesa_id)`,
      sql`create table if not exists fin_transferencias (
        mes text primary key,
        feita boolean not null default false,
        feita_em timestamptz
      )`,
      sql`create table if not exists fin_login_falhas (
        id serial primary key,
        ip text not null,
        criado_em timestamptz not null default now()
      )`,
    ]).catch((e) => { schemaPronto = null; throw e; });
  }
  return schemaPronto;
}
