// Dados dos moradores (somente leitura). Só meses FECHADOS pelo síndico aparecem.
import { rota, sql, erro } from './_lib/http.js';
import { saldoAte, saldoInicialAno, TOTAL_APTOS, DRIVE_PASTA_URL } from './_lib/regras.js';
import { miniatura, linkDrive } from './_lib/google.js';

async function mesesFechados() {
  return (await sql`select mes from cond_meses where fechado order by mes`).map((r) => r.mes);
}

async function painel(req, res) {
  const fechados = await mesesFechados();
  const anos = [...new Set(fechados.map((m) => Number(m.slice(0, 4))))];
  const ano = Number(req.query.ano) || anos[anos.length - 1] || new Date().getFullYear();
  const doAno = fechados.filter((m) => m.startsWith(`${ano}-`));
  const base = { ano, anos, fechadoAte: fechados[fechados.length - 1] || null, driveUrl: DRIVE_PASTA_URL, totalAptos: TOTAL_APTOS };
  if (!doAno.length) return res.json({ ...base, meses: [], gastos: [] });

  const linhas = await sql`select id, data::text as data, mes, tipo, centro, descricao, valor, apto, analitico,
      cardinality(drive_ids) > 0 as comprovante
    from cond_lancamentos where mes = any(${doAno}) order by data desc, id desc`;

  const meses = [];
  for (const mes of doAno) {
    const ls = linhas.filter((l) => l.mes === mes);
    const ana = ls.filter((l) => l.analitico);
    meses.push({
      mes,
      arrecadado: ana.filter((l) => l.tipo === 'Entrada').reduce((s, l) => s + l.valor, 0),
      gasto: -ana.filter((l) => l.tipo === 'Saída').reduce((s, l) => s + l.valor, 0),
      outros: ls.filter((l) => !l.analitico).reduce((s, l) => s + l.valor, 0), // tarifas, avulsos, estornos (líquido)
      taxasPagas: new Set(ls.filter((l) => l.centro === 'Taxa' && l.apto).map((l) => l.apto)).size,
      taxasValor: ls.filter((l) => l.centro === 'Taxa').reduce((s, l) => s + l.valor, 0),
      saldoFinal: await saldoAte(mes),
    });
  }
  // Moradores não veem nomes nem apartamentos: só as saídas que entram nas análises.
  const gastos = linhas.filter((l) => l.tipo === 'Saída' && l.analitico)
    .map(({ id, data, mes, centro, descricao, valor, comprovante }) => ({ id, data, mes, centro, descricao, valor: -valor, comprovante }));
  res.json({ ...base, saldoInicial: await saldoInicialAno(ano), meses, gastos });
}

async function gasto(req, res) {
  const id = Number(req.query.gasto);
  const [l] = await sql`select l.id, l.data::text as data, l.mes, l.centro, l.categoria, l.descricao, l.valor, l.drive_ids
    from cond_lancamentos l join cond_meses m on m.mes = l.mes and m.fechado
    where l.id = ${id} and l.tipo = 'Saída' and l.analitico`;
  if (!l) throw erro(404, 'Gasto não encontrado.');
  res.json({
    id: l.id, data: l.data, mes: l.mes, centro: l.centro, categoria: l.categoria, descricao: l.descricao, valor: -l.valor,
    comprovantes: l.drive_ids.map((d, i) => ({ i, drive: linkDrive(d) })),
  });
}

/** Miniatura do comprovante, servida pelo app (o arquivo continua privado no Drive). */
async function imagem(req, res) {
  const id = Number(req.query.img);
  const i = Number(req.query.i) || 0;
  const [l] = req.admin
    ? await sql`select drive_ids from cond_lancamentos where id = ${id}`
    : await sql`select l.drive_ids from cond_lancamentos l join cond_meses m on m.mes = l.mes and m.fechado
        where l.id = ${id} and l.tipo = 'Saída' and l.analitico`;
  const driveId = l?.drive_ids?.[i];
  if (!driveId) throw erro(404, 'Comprovante não encontrado.');
  const img = await miniatura(driveId);
  if (!img) throw erro(404, 'Sem pré-visualização. Use "Ver no Drive".');
  res.setHeader('Content-Type', img.tipo);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.status(200).send(img.bytes);
}

export default rota({
  GET: async (req, res) => {
    if (req.query.img) return imagem(req, res);
    if (req.query.gasto) return gasto(req, res);
    return painel(req, res);
  },
}, { papeis: ['morador', 'admin'] });
