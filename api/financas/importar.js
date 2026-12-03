import { sql } from './_lib/db.js';
import { rota, erro } from './_lib/http.js';
import { converterDadosAntigos } from './_lib/regras.js';
import { inserirDespesa } from './_lib/inserir.js';

export default rota({
  POST: async (req, res) => {
    let { dados, ano } = req.body || {};
    if (typeof dados === 'string') {
      try { dados = JSON.parse(dados); } catch { throw erro(400, 'O texto colado não é um JSON válido.'); }
    }
    const { despesas, transferencias } = converterDadosAntigos(dados, Number(ano) || 2026);
    if (!despesas.length) throw erro(400, 'Nenhum lançamento encontrado para importar.');

    let parcelas = 0;
    for (const d of despesas) {
      const r = await inserirDespesa(d, d.linhas);
      parcelas += r.parcelas;
    }
    for (const mes of transferencias) {
      await sql`insert into fin_transferencias (mes, feita, feita_em) values (${mes}, true, now())
                on conflict (mes) do update set feita = true`;
    }
    res.json({ ok: true, despesas: despesas.length, parcelas, transferencias: transferencias.length });
  },
});
