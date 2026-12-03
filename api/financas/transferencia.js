import { sql } from './_lib/db.js';
import { rota, erro } from './_lib/http.js';
import { mesValido } from './_lib/regras.js';

export default rota({
  POST: async (req, res) => {
    const { mes, feita } = req.body || {};
    if (!mesValido(mes)) throw erro(400, 'Mês inválido.');
    await sql`
      insert into fin_transferencias (mes, feita, feita_em) values (${mes}, ${!!feita}, ${feita ? new Date() : null})
      on conflict (mes) do update set feita = excluded.feita, feita_em = excluded.feita_em`;
    res.json({ ok: true });
  },
});
