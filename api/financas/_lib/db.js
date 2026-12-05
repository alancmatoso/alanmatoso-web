import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
// globalThis.__SQL_TESTE__ permite rodar a API contra um banco local nos testes.
export const sql = globalThis.__SQL_TESTE__ || (url ? neon(url) : null);

// Usuários iniciais. A senha inicial precisa ser trocada no primeiro login.
const USUARIOS_INICIAIS = [
  { usuario: 'alanmatoso', nome: 'Alan', hash: 'scrypt$16384$qWXrBcEQRbbwLmLq5bcsvg$mhTHj-WSVey1lsUqXFaUc4p-OK_VynOZBLK1WIwazx0' },
  { usuario: 'larissaleitao', nome: 'Larissa', hash: 'scrypt$16384$UrOK9FpXMVCtAnXayH1bVw$RTQeNBp9EvY_jIpEL2MfIRihBnxSCYrBfgXr6xcFdqI' },
];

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
      // --- Dois usuários e despesas pessoais (só acrescenta; nada existente muda) ---
      sql`create table if not exists fin_usuarios (
        usuario text primary key,
        nome text not null unique,
        senha_hash text not null,
        trocar_senha boolean not null default true,
        atualizado_em timestamptz not null default now()
      )`,
      ...USUARIOS_INICIAIS.map((u) => sql`
        insert into fin_usuarios (usuario, nome, senha_hash) values (${u.usuario}, ${u.nome}, ${u.hash})
        on conflict (usuario) do nothing`),
      // Tudo que já existe fica como "da casa" (pessoal = false)
      sql`alter table fin_despesas add column if not exists pessoal boolean not null default false`,
      sql`alter table fin_despesas add column if not exists dono text`,
      // Transferências do acerto (podem ser parciais). valor > 0: Larissa → Alan; < 0: Alan → Larissa
      sql`create table if not exists fin_acerto_pagamentos (
        id serial primary key,
        mes text not null,
        valor integer not null,
        registrado_por text not null default '',
        criado_em timestamptz not null default now()
      )`,
      sql`create index if not exists fin_acerto_pagamentos_mes on fin_acerto_pagamentos(mes)`,
    ]).catch((e) => { schemaPronto = null; throw e; });
  }
  return schemaPronto;
}
