import { sql } from './_lib/db.js';
import { rota, erro } from './_lib/http.js';
import { mesValido } from './_lib/regras.js';

export default rota({
  // Marca como pago/aberto ou corrige o valor de UM lançamento.
  // Também aceita { mes, pessoa, pago, escopo } para marcar tudo de uma pessoa no mês:
  // escopo 'casa' (padrão) = só despesas da casa; 'pessoal' = só as pessoais de quem está logado.
  PATCH: async (req, res) => {
    const b = req.body || {};
    const eu = req.eu;

    if (b.mes !== undefined) {
      if (!mesValido(b.mes) || !['Alan', 'Larissa'].includes(b.pessoa)) throw erro(400, 'Dados inválidos.');
      if (b.escopo === 'pessoal') {
        await sql`update fin_parcelas p set pago = ${!!b.pago} from fin_despesas d
                  where d.id = p.despesa_id and p.mes = ${b.mes} and p.pessoa = ${eu} and d.pessoal and d.dono = ${eu}`;
      } else {
        await sql`update fin_parcelas p set pago = ${!!b.pago} from fin_despesas d
                  where d.id = p.despesa_id and p.mes = ${b.mes} and p.pessoa = ${b.pessoa} and not d.pessoal`;
      }
      return res.json({ ok: true });
    }

    const id = Number(b.id);
    if (!Number.isInteger(id)) throw erro(400, 'Lançamento inválido.');
    const [p] = await sql`select p.id from fin_parcelas p join fin_despesas d on d.id = p.despesa_id
                          where p.id = ${id} and (not d.pessoal or d.dono = ${eu})`;
    if (!p) throw erro(404, 'Lançamento não encontrado.');

    if (b.valor !== undefined) {
      const valor = Math.round(Number(b.valor));
      if (!Number.isFinite(valor) || valor <= 0) throw erro(400, 'Valor inválido.');
      await sql`update fin_parcelas set valor = ${valor} where id = ${id}`;
    }
    if (b.pago !== undefined) {
      await sql`update fin_parcelas set pago = ${!!b.pago} where id = ${id}`;
    }
    res.json({ ok: true });
  },
});
