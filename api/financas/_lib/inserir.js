import { sql } from './db.js';

export async function inserirDespesa(d, linhas) {
  // Um único comando: cria a despesa e todas as parcelas (atômico).
  const rows = await sql`
    with nova as (
      insert into fin_despesas (descricao, tipo, valor_total, num_parcelas, parcela_inicial, mes_inicio,
                                responsavel, pct_alan, pago_por, centro_custo, origem, observacao, pessoal, dono)
      values (${d.descricao}, ${d.tipo}, ${d.valorTotal}, ${d.numParcelas}, ${d.parcelaInicial}, ${d.mesInicio},
              ${d.responsavel}, ${d.pctAlan}, ${d.pagoPor}, ${d.centroCusto}, ${d.origem}, ${d.observacao}, ${!!d.pessoal}, ${d.dono || null})
      returning id
    ), ins as (
      insert into fin_parcelas (despesa_id, mes, numero, total, pessoa, valor, pago)
      select nova.id, x.mes, x.numero, x.total, x.pessoa, x.valor, x.pago
      from nova, unnest(${linhas.map((l) => l.mes)}::text[], ${linhas.map((l) => l.numero)}::int[],
                        ${linhas.map((l) => l.total)}::int[], ${linhas.map((l) => l.pessoa)}::text[],
                        ${linhas.map((l) => l.valor)}::int[], ${linhas.map((l) => !!l.pago)}::bool[])
           as x(mes, numero, total, pessoa, valor, pago)
      returning 1
    )
    select id, (select count(*)::int from ins) as parcelas from nova`;
  return rows[0];
}
