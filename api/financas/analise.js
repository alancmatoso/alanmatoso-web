import { sql } from './_lib/db.js';
import { rota, erro } from './_lib/http.js';
import { mesValido, somarMeses } from './_lib/regras.js';

export default rota({
  GET: async (req, res) => {
    const mes = String(req.query.mes || '');
    if (!mesValido(mes)) throw erro(400, 'Mês inválido.');
    const de = somarMeses(mes, -5);
    const ate = somarMeses(mes, 6);
    const ano = mes.slice(0, 4);

    const [evolucao, centrosMes, centrosAno, origensMes, pessoasAno, compras] = await Promise.all([
      sql`select mes, pessoa, sum(valor)::int as valor from fin_parcelas
          where mes between ${de} and ${ate} group by mes, pessoa`,
      sql`select d.centro_custo as nome, p.pessoa, sum(p.valor)::int as valor
          from fin_parcelas p join fin_despesas d on d.id = p.despesa_id
          where p.mes = ${mes} group by 1, 2 order by 3 desc`,
      sql`select d.centro_custo as nome, sum(p.valor)::int as valor
          from fin_parcelas p join fin_despesas d on d.id = p.despesa_id
          where p.mes like ${ano + '-%'} group by 1 order by 2 desc`,
      sql`select coalesce(nullif(d.origem, ''), 'Sem origem') as nome, sum(p.valor)::int as valor
          from fin_parcelas p join fin_despesas d on d.id = p.despesa_id
          where p.mes = ${mes} group by 1 order by 2 desc`,
      sql`select pessoa, sum(valor)::int as valor from fin_parcelas
          where mes like ${ano + '-%'} group by pessoa`,
      sql`select d.id, d.descricao, d.centro_custo as "centroCusto", d.origem, d.responsavel, d.num_parcelas as "numParcelas",
                 (sum(p.valor) filter (where p.mes >= ${mes}))::int as restante,
                 (count(distinct p.mes) filter (where p.mes >= ${mes}))::int as "mesesRestantes",
                 max(p.mes) as fim,
                 (sum(p.valor) filter (where p.mes = ${mes}))::int as "valorMes"
          from fin_despesas d join fin_parcelas p on p.despesa_id = d.id
          where d.tipo = 'parcelada'
          group by d.id
          having max(p.mes) >= ${mes}
          order by max(p.mes), d.descricao`,
    ]);

    const meses = [];
    for (let i = 0; i < 12; i++) meses.push(somarMeses(de, i));
    const serie = (pessoa) => meses.map((m) => evolucao.find((e) => e.mes === m && e.pessoa === pessoa)?.valor || 0);

    res.json({
      mes,
      evolucao: { meses, Alan: serie('Alan'), Larissa: serie('Larissa') },
      centrosMes,
      centrosAno,
      origensMes,
      pessoasAno: {
        Alan: pessoasAno.find((p) => p.pessoa === 'Alan')?.valor || 0,
        Larissa: pessoasAno.find((p) => p.pessoa === 'Larissa')?.valor || 0,
      },
      compras,
    });
  },
});
