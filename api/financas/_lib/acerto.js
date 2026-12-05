import { sql } from './db.js';
import { calcularSaldoAnterior, SALDO_DESDE } from './regras.js';

/**
 * Situação do acerto de um mês. Valores com sinal: + = Larissa transfere para Alan; − = Alan para Larissa.
 * acertoMes: o que as contas do mês geram; saldoAnterior: o que sobrou dos meses anteriores;
 * devido = acertoMes + saldoAnterior; pago = soma das transferências; falta = devido − pago.
 */
export async function situacaoAcerto(mes, acertoMes) {
  const [acertos, pagos, legados, pagamentos, [legadoMes]] = await Promise.all([
    sql`select p.mes, sum(case when p.pessoa = 'Larissa' then p.valor else -p.valor end)::int as v
        from fin_parcelas p join fin_despesas d on d.id = p.despesa_id
        where not d.pessoal and p.pessoa <> d.pago_por and p.mes >= ${SALDO_DESDE} and p.mes < ${mes}
        group by 1`,
    sql`select mes, sum(valor)::int as v from fin_acerto_pagamentos
        where mes >= ${SALDO_DESDE} and mes < ${mes} group by 1`,
    sql`select mes from fin_transferencias where feita and mes >= ${SALDO_DESDE} and mes < ${mes}`,
    sql`select id, valor, registrado_por as "registradoPor", criado_em as "criadoEm"
        from fin_acerto_pagamentos where mes = ${mes} order by criado_em, id`,
    sql`select feita, feita_em as "feitaEm" from fin_transferencias where mes = ${mes}`,
  ]);

  const porMes = new Map();
  const pegar = (m) => porMes.get(m) || porMes.set(m, { mes: m, acerto: 0, pago: 0, legado: false }).get(m);
  for (const a of acertos) pegar(a.mes).acerto = a.v;
  for (const p of pagos) pegar(p.mes).pago = p.v;
  for (const l of legados) pegar(l.mes).legado = true;
  const saldoAnterior = calcularSaldoAnterior([...porMes.values()]);

  const devido = acertoMes + saldoAnterior;
  // Mês marcado como feito no sistema antigo (sem transferências registradas) conta como quitado.
  const legado = !!legadoMes?.feita && pagamentos.length === 0;
  const pago = legado ? devido : pagamentos.reduce((s, p) => s + p.valor, 0);
  return {
    acertoMes,
    saldoAnterior,
    devido,
    pago,
    falta: devido - pago,
    pagamentos,
    legado: legado ? { feitaEm: legadoMes.feitaEm } : null,
  };
}
