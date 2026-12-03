import { sql } from './_lib/db.js';
import { rota, erro } from './_lib/http.js';
import { mesValido } from './_lib/regras.js';

export default rota({
  // Marca como pago/aberto ou corrige o valor de UM lançamento.
  // Também aceita { mes, pessoa, pago } para marcar tudo de uma pessoa no mês.
  PATCH: async (req, res) => {
    const b = req.body || {};

    if (b.mes !== undefined) {
      if (!mesValido(b.mes) || !['Alan', 'Larissa'].includes(b.pessoa)) throw erro(400, 'Dados inválidos.');
      await sql`update fin_parcelas set pago = ${!!b.pago} where mes = ${b.mes} and pessoa = ${b.pessoa}`;
      return res.json({ ok: true });
    }

    const id = Number(b.id);
    if (!Number.isInteger(id)) throw erro(400, 'Lançamento inválido.');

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
