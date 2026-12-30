// Dados dos moradores (somente leitura). Só meses FECHADOS pelo síndico aparecem.
import { rota, sql, erro } from './_lib/http.js';
import { saldoAte, saldoInicialAno, taxasDoMes, TOTAL_APTOS, DRIVE_PASTA_URL } from './_lib/regras.js';
import { miniatura, original, linkDrive, googleConfigurado } from './_lib/google.js';
import { sincronizarExtratos } from './_lib/planilha.js';

const buscadoEm = {}; // por ano: evita consultar o Drive a cada visita enquanto faltar algum extrato

/** Meses fechados com extrato. Se faltar algum, procura no Drive (no máximo a cada 5 min). */
async function mesesComExtrato(ano, meses) {
  const ler = async () => new Set((await sql`select mes from cond_meses where extrato_id is not null and mes = any(${meses})`).map((r) => r.mes));
  const achados = await ler();
  if (achados.size === meses.length || !googleConfigurado() || Date.now() - (buscadoEm[ano] || 0) < 300000) return achados;
  buscadoEm[ano] = Date.now();
  try { await sincronizarExtratos(ano); } catch (e) { console.error('extratos', e); return achados; }
  return ler();
}

async function mesesFechados() {
  return (await sql`select mes from cond_meses where fechado order by mes`).map((r) => r.mes);
}

async function painel(req, res) {
  const fechados = await mesesFechados();
  const anos = [...new Set(fechados.map((m) => Number(m.slice(0, 4))))].reverse(); // mais recente primeiro
  const pedido = Number(req.query.ano);
  const ano = anos.includes(pedido) ? pedido : anos[0] || new Date().getFullYear();
  const doAno = fechados.filter((m) => m.startsWith(`${ano}-`));
  const base = { ano, anos, fechadoAte: fechados[fechados.length - 1] || null, driveUrl: DRIVE_PASTA_URL, totalAptos: TOTAL_APTOS };
  if (!doAno.length) return res.json({ ...base, meses: [], gastos: [] });

  const linhas = await sql`select id, data::text as data, mes, tipo, centro, descricao, valor, apto, analitico,
      cardinality(drive_ids) > 0 as comprovante
    from cond_lancamentos where mes = any(${doAno}) order by data desc, id desc`;

  // Uma taxa pode ter sido paga no mês vizinho, até na virada do ano.
  const taxas = await sql`select mes, tipo, categoria, centro, descricao, valor, apto from cond_lancamentos
    where centro = 'Taxa' and mes >= ${`${ano - 1}-12`} and mes <= ${`${ano + 1}-01`}`;
  const comExtrato = await mesesComExtrato(ano, doAno);

  const meses = [];
  for (const mes of doAno) {
    const ls = linhas.filter((l) => l.mes === mes);
    const ana = ls.filter((l) => l.analitico);
    const tx = taxasDoMes(taxas, mes);
    meses.push({
      mes,
      arrecadado: ana.filter((l) => l.tipo === 'Entrada').reduce((s, l) => s + l.valor, 0),
      gasto: -ana.filter((l) => l.tipo === 'Saída').reduce((s, l) => s + l.valor, 0),
      outros: ls.filter((l) => !l.analitico).reduce((s, l) => s + l.valor, 0), // tarifas, avulsos, estornos (líquido)
      taxasPagas: tx.pagas,
      taxasValor: tx.valor,
      extrato: comExtrato.has(mes),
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
  return mandarArquivo(req, res, driveId);
}

/** Extrato do banco de um mês fechado. */
async function extrato(req, res) {
  const mes = String(req.query.extrato);
  const [m] = await sql`select extrato_id, fechado from cond_meses where mes = ${mes}`;
  if (!m?.extrato_id || !(m.fechado || req.admin)) throw erro(404, 'Extrato não encontrado.');
  return mandarArquivo(req, res, m.extrato_id);
}

/** Miniatura (padrão), imagem grande (?g=1) ou o arquivo original (?original=1). */
async function mandarArquivo(req, res, driveId) {
  const img = req.query.original ? await original(driveId) : await miniatura(driveId, req.query.g ? 2400 : 1200);
  if (!img) throw erro(404, 'Não foi possível abrir por aqui. Use "Ver no Drive".');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', img.tipo);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.status(200).send(img.bytes);
}

export default rota({
  GET: async (req, res) => {
    if (req.query.extrato) return extrato(req, res);
    if (req.query.img) return imagem(req, res);
    if (req.query.gasto) return gasto(req, res);
    return painel(req, res);
  },
}, { papeis: ['morador', 'admin'] });
