import { sql } from './_lib/db.js';
import { rota, erro } from './_lib/http.js';
import { mesValido, calcularAcerto } from './_lib/regras.js';

export default rota({
  GET: async (req, res) => {
    const mes = String(req.query.mes || '');
    if (!mesValido(mes)) throw erro(400, 'Mês inválido.');

    const [itens, transf, sugestoes] = await Promise.all([
      sql`
        select p.id, p.despesa_id as "despesaId", p.mes, p.numero, p.total, p.pessoa, p.valor, p.pago,
               d.descricao, d.tipo, d.responsavel, d.pct_alan as "pctAlan", d.pago_por as "pagoPor",
               d.centro_custo as "centroCusto", d.origem, d.observacao, d.valor_total as "valorTotal",
               d.num_parcelas as "numParcelas"
        from fin_parcelas p join fin_despesas d on d.id = p.despesa_id
        where p.mes = ${mes}
        order by p.pago, d.centro_custo, d.descricao, p.id`,
      sql`select feita, feita_em as "feitaEm" from fin_transferencias where mes = ${mes}`,
      sql`
        select 'cc' as tipo, centro_custo as valor, count(*) as n from fin_despesas group by centro_custo
        union all
        select 'origem', origem, count(*) from fin_despesas where origem <> '' group by origem
        order by n desc`,
    ]);

    res.json({
      mes,
      itens,
      acerto: calcularAcerto(itens),
      transferenciaFeita: transf[0]?.feita || false,
      sugestoes: {
        centros: sugestoes.filter((s) => s.tipo === 'cc').map((s) => s.valor),
        origens: sugestoes.filter((s) => s.tipo === 'origem').map((s) => s.valor),
      },
    });
  },
});
