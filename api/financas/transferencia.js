import { sql } from './_lib/db.js';
import { rota, erro } from './_lib/http.js';
import { mesValido } from './_lib/regras.js';

// Transferências do acerto, que podem ser parciais. O que faltar passa para o mês seguinte.
// { acao: 'pagar', mes, valor }   valor com sinal: + = Larissa → Alan, − = Alan → Larissa (em centavos)
// { acao: 'desfazer', id }        apaga uma transferência
// { acao: 'desfazer', mes, legado: true }  desmarca um mês marcado como "feito" no sistema antigo
export default rota({
  POST: async (req, res) => {
    const b = req.body || {};

    if (b.acao === 'pagar') {
      if (!mesValido(b.mes)) throw erro(400, 'Mês inválido.');
      const valor = Math.round(Number(b.valor));
      if (!Number.isFinite(valor) || valor === 0) throw erro(400, 'Informe um valor maior que zero.');
      if (Math.abs(valor) > 100_000_000_00) throw erro(400, 'Valor alto demais.');
      await sql`insert into fin_acerto_pagamentos (mes, valor, registrado_por) values (${b.mes}, ${valor}, ${req.eu})`;
      return res.json({ ok: true });
    }

    if (b.acao === 'desfazer') {
      if (b.legado) {
        if (!mesValido(b.mes)) throw erro(400, 'Mês inválido.');
        await sql`update fin_transferencias set feita = false, feita_em = null where mes = ${b.mes}`;
        return res.json({ ok: true });
      }
      const r = await sql`delete from fin_acerto_pagamentos where id = ${Number(b.id)} returning id`;
      if (!r.length) throw erro(404, 'Transferência não encontrada.');
      return res.json({ ok: true });
    }

    throw erro(400, 'Ação inválida.');
  },
});
