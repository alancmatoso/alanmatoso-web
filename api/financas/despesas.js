import { sql } from './_lib/db.js';
import { rota, erro } from './_lib/http.js';
import { normalizarDespesa, gerarParcelas } from './_lib/regras.js';
import { inserirDespesa } from './_lib/inserir.js';

export default rota({
  POST: async (req, res) => {
    const d = normalizarDespesa(req.body || {});
    const linhas = gerarParcelas(d);
    if (!linhas.length) throw erro(400, 'Nada para lançar com esses valores.');
    const r = await inserirDespesa(d, linhas);
    res.status(201).json({ ok: true, ...r });
  },

  // Edita dados gerais da compra (vale para todas as parcelas)
  PUT: async (req, res) => {
    const b = req.body || {};
    const id = Number(b.id);
    if (!Number.isInteger(id)) throw erro(400, 'Despesa inválida.');
    const descricao = String(b.descricao || '').trim().slice(0, 120);
    if (!descricao) throw erro(400, 'Informe a descrição.');
    const centroCusto = String(b.centroCusto || 'CASA').trim().toUpperCase().slice(0, 40) || 'CASA';
    const origem = String(b.origem || '').trim().slice(0, 40);
    const pagoPor = b.pagoPor === 'Larissa' ? 'Larissa' : 'Alan';
    const observacao = String(b.observacao || '').trim().slice(0, 300);
    const r = await sql`
      update fin_despesas set descricao = ${descricao}, centro_custo = ${centroCusto}, origem = ${origem},
             pago_por = ${pagoPor}, observacao = ${observacao}
      where id = ${id} returning id`;
    if (!r.length) throw erro(404, 'Despesa não encontrada.');
    res.json({ ok: true });
  },

  // Exclui: modo = 'parcela' | 'mes' | 'futuras' | 'tudo'
  DELETE: async (req, res) => {
    const { parcelaId, modo } = req.body || {};
    const [p] = await sql`select id, despesa_id, mes from fin_parcelas where id = ${Number(parcelaId)}`;
    if (!p) throw erro(404, 'Lançamento não encontrado.');

    if (modo === 'parcela') await sql`delete from fin_parcelas where id = ${p.id}`;
    else if (modo === 'mes') await sql`delete from fin_parcelas where despesa_id = ${p.despesa_id} and mes = ${p.mes}`;
    else if (modo === 'futuras') await sql`delete from fin_parcelas where despesa_id = ${p.despesa_id} and mes >= ${p.mes}`;
    else if (modo === 'tudo') await sql`delete from fin_despesas where id = ${p.despesa_id}`;
    else throw erro(400, 'Modo inválido.');

    // Remove a compra se não sobrou nenhuma parcela
    await sql`delete from fin_despesas d where d.id = ${p.despesa_id}
              and not exists (select 1 from fin_parcelas where despesa_id = d.id)`;
    res.json({ ok: true });
  },
});
