import { sql } from './_lib/db.js';
import { rota, erro } from './_lib/http.js';
import { normalizarDespesa, gerarParcelas } from './_lib/regras.js';
import { inserirDespesa } from './_lib/inserir.js';

/** Despesa que quem está logado pode ver/editar: as da casa e as pessoais dele. */
async function buscarVisivel(id, eu) {
  const [d] = await sql`select id, pessoal, dono, responsavel, pago_por from fin_despesas
                        where id = ${id} and (not pessoal or dono = ${eu})`;
  if (!d) throw erro(404, 'Despesa não encontrada.');
  return d;
}

export default rota({
  POST: async (req, res) => {
    const d = normalizarDespesa(req.body || {}, req.eu);
    const linhas = gerarParcelas(d);
    if (!linhas.length) throw erro(400, 'Nada para lançar com esses valores.');
    const r = await inserirDespesa(d, linhas);
    res.status(201).json({ ok: true, ...r });
  },

  // Edita dados gerais da compra (vale para todas as parcelas). Também troca entre "da casa" e "pessoal".
  PUT: async (req, res) => {
    const b = req.body || {};
    const id = Number(b.id);
    if (!Number.isInteger(id)) throw erro(400, 'Despesa inválida.');
    const atual = await buscarVisivel(id, req.eu);
    const descricao = String(b.descricao || '').trim().slice(0, 120);
    if (!descricao) throw erro(400, 'Informe a descrição.');
    const centroCusto = String(b.centroCusto || 'CASA').trim().toUpperCase().slice(0, 40) || 'CASA';
    const origem = String(b.origem || '').trim().slice(0, 40);
    const observacao = String(b.observacao || '').trim().slice(0, 300);
    const pessoal = b.pessoal === undefined ? atual.pessoal : b.pessoal === true;

    if (pessoal && !atual.pessoal) {
      // Casa → pessoal: a compra passa a ser toda de quem está editando.
      // Em cada mês, as partes de Alan e Larissa viram um lançamento só.
      const eu = req.eu;
      await sql.transaction([
        sql`update fin_despesas set descricao = ${descricao}, centro_custo = ${centroCusto}, origem = ${origem},
               observacao = ${observacao}, pessoal = true, dono = ${eu}, responsavel = ${eu},
               pct_alan = ${eu === 'Alan' ? 100 : 0}, pago_por = ${eu}
            where id = ${id}`,
        sql`with g as (
              select min(id) as manter, mes, numero, sum(valor)::int as v, bool_and(pago) as pg
              from fin_parcelas where despesa_id = ${id} group by mes, numero
            ), apaga as (
              delete from fin_parcelas where despesa_id = ${id} and id not in (select manter from g)
            )
            update fin_parcelas p set pessoa = ${eu}, valor = g.v, pago = g.pg from g where p.id = g.manter`,
      ]);
    } else if (!pessoal && atual.pessoal) {
      // Pessoal → casa: continua sendo de quem era dono, agora visível para os dois e no acerto.
      await sql`update fin_despesas set descricao = ${descricao}, centro_custo = ${centroCusto}, origem = ${origem},
                       observacao = ${observacao}, pessoal = false, dono = null
                where id = ${id}`;
    } else {
      // Em despesa pessoal, quem paga é sempre o dono
      const pagoPor = atual.pessoal ? atual.pago_por : (b.pagoPor === 'Larissa' ? 'Larissa' : 'Alan');
      await sql`update fin_despesas set descricao = ${descricao}, centro_custo = ${centroCusto}, origem = ${origem},
                       pago_por = ${pagoPor}, observacao = ${observacao}
                where id = ${id}`;
    }
    res.json({ ok: true });
  },

  // Exclui: modo = 'parcela' | 'mes' | 'futuras' | 'tudo'
  DELETE: async (req, res) => {
    const { parcelaId, modo } = req.body || {};
    const [p] = await sql`select p.id, p.despesa_id, p.mes from fin_parcelas p join fin_despesas d on d.id = p.despesa_id
                          where p.id = ${Number(parcelaId)} and (not d.pessoal or d.dono = ${req.eu})`;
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
