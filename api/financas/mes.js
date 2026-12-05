import { sql } from './_lib/db.js';
import { rota, erro } from './_lib/http.js';
import { mesValido, calcularAcerto } from './_lib/regras.js';
import { situacaoAcerto } from './_lib/acerto.js';

export default rota({
  GET: async (req, res) => {
    const mes = String(req.query.mes || '');
    if (!mesValido(mes)) throw erro(400, 'Mês inválido.');
    const eu = req.eu;

    const [itens, sugestoes, mesesPes] = await Promise.all([
      // Despesas da casa + as pessoais de quem está logado (as do outro nunca saem do servidor)
      sql`
        select p.id, p.despesa_id as "despesaId", p.mes, p.numero, p.total, p.pessoa, p.valor, p.pago,
               d.descricao, d.tipo, d.responsavel, d.pct_alan as "pctAlan", d.pago_por as "pagoPor",
               d.centro_custo as "centroCusto", d.origem, d.observacao, d.valor_total as "valorTotal",
               d.num_parcelas as "numParcelas", d.pessoal, d.dono
        from fin_parcelas p join fin_despesas d on d.id = p.despesa_id
        where p.mes = ${mes} and (not d.pessoal or d.dono = ${eu})
        order by p.pago, d.centro_custo, d.descricao, p.id`,
      sql`
        select 'cc' as tipo, centro_custo as valor, count(*) as n from fin_despesas where not pessoal or dono = ${eu} group by centro_custo
        union all
        select 'origem', origem, count(*) from fin_despesas where origem <> '' and (not pessoal or dono = ${eu}) group by origem
        order by n desc`,
      // Meses em que eu tenho gasto pessoal (para a tela Pessoal apontar onde estão)
      sql`
        select distinct p.mes from fin_parcelas p join fin_despesas d on d.id = p.despesa_id
        where d.pessoal and d.dono = ${eu} order by p.mes`,
    ]);

    const acerto = calcularAcerto(itens);
    const situacao = await situacaoAcerto(mes, acerto);

    res.json({
      mes,
      eu,
      itens,
      acerto,
      situacao,
      mesesPessoais: mesesPes.map((r) => r.mes),
      sugestoes: {
        centros: sugestoes.filter((s) => s.tipo === 'cc').map((s) => s.valor),
        origens: sugestoes.filter((s) => s.tipo === 'origem').map((s) => s.valor),
      },
    });
  },
});
