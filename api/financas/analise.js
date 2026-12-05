import { sql } from './_lib/db.js';
import { rota, erro } from './_lib/http.js';
import { mesValido, somarMeses } from './_lib/regras.js';

// Devolve os dados já somados por mês / pessoa / centro / origem / tipo.
// A tela filtra por perfil (Casa, Alan, Larissa), grupo (casa/pessoal) e período sem nova consulta.
// Só vão as despesas da casa e as pessoais de quem está logado.
export default rota({
  GET: async (req, res) => {
    const mes = String(req.query.mes || '');
    if (!mesValido(mes)) throw erro(400, 'Mês inválido.');
    const ano = mes.slice(0, 4);
    const de = [somarMeses(mes, -6), `${ano}-01`].sort()[0];
    const ate = [somarMeses(mes, 6), `${ano}-12`].sort()[1];

    const eu = req.eu;
    const [linhas, compras] = await Promise.all([
      sql`select p.mes, p.pessoa, d.centro_custo as centro, coalesce(nullif(d.origem, ''), 'Sem origem') as origem, d.tipo, d.pessoal,
                 sum(p.valor)::int as valor,
                 (sum(p.valor) filter (where p.pago))::int as pago,
                 count(*)::int as qtd
          from fin_parcelas p join fin_despesas d on d.id = p.despesa_id
          where p.mes between ${de} and ${ate} and (not d.pessoal or d.dono = ${eu})
          group by 1, 2, 3, 4, 5, 6`,
      sql`select d.id, d.descricao, d.centro_custo as "centroCusto", d.origem, d.responsavel, d.pct_alan as "pctAlan",
                 d.num_parcelas as "numParcelas", d.valor_total as "valorTotal", d.pessoal,
                 (sum(p.valor) filter (where p.mes >= ${mes}))::int as restante,
                 (sum(p.valor) filter (where p.mes >= ${mes} and p.pessoa = 'Alan'))::int as "restanteAlan",
                 (sum(p.valor) filter (where p.mes >= ${mes} and p.pessoa = 'Larissa'))::int as "restanteLarissa",
                 (sum(p.valor) filter (where p.mes = ${mes}))::int as "valorMes",
                 (sum(p.valor) filter (where p.mes = ${mes} and p.pessoa = 'Alan'))::int as "valorMesAlan",
                 (sum(p.valor) filter (where p.mes = ${mes} and p.pessoa = 'Larissa'))::int as "valorMesLarissa",
                 (count(distinct p.mes) filter (where p.mes >= ${mes}))::int as "mesesRestantes",
                 (min(p.numero) filter (where p.mes = ${mes}))::int as "parcelaAtual",
                 max(p.mes) as fim
          from fin_despesas d join fin_parcelas p on p.despesa_id = d.id
          where d.tipo = 'parcelada' and (not d.pessoal or d.dono = ${eu})
          group by d.id
          having max(p.mes) >= ${mes}
          order by max(p.mes), d.descricao`,
    ]);

    res.json({ mes, de, ate, linhas, compras });
  },
});
