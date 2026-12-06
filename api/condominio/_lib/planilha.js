// Planilha "Controle Financeiro Monte Gargano <ano>": importação e virada de ano.
import { sql } from './db.js';
import { erro } from './http.js';
import { lerFaixa, escreverFaixa, limparFaixa, copiarPlanilha, ABA_LANC, ABA_RESUMO } from './google.js';
import { linhaParaLancamento, centavos, saldoInicialAno } from './regras.js';

/** Acha a célula ao lado do rótulo "Saldo inicial" na aba Resumo mensal (ex.: {celula:'B2', valor:1234.5}). */
async function celulaSaldoInicial(sheetId) {
  const linhas = await lerFaixa(sheetId, ABA_RESUMO, 'A1:H40', 'UNFORMATTED_VALUE');
  for (let r = 0; r < linhas.length; r++) {
    for (let c = 0; c < (linhas[r] || []).length; c++) {
      const t = String(linhas[r][c] || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      if (t.includes('saldo inicial')) {
        // valor à direita; se não houver, embaixo
        const dir = linhas[r][c + 1];
        if (dir !== undefined && dir !== '') return { celula: `${String.fromCharCode(66 + c)}${r + 1}`, valor: dir };
        return { celula: `${String.fromCharCode(65 + c)}${r + 2}`, valor: linhas[r + 1]?.[c] };
      }
    }
  }
  return null;
}

/** Importa (ou reimporta) a aba Lançamentos de um ano. Idempotente pela linha da planilha. */
export async function importarAno(ano) {
  const [p] = await sql`select sheet_id from cond_planilhas where ano = ${ano}`;
  if (!p) throw erro(404, `Não conheço a planilha de ${ano}.`);
  const linhas = await lerFaixa(p.sheet_id, ABA_LANC, 'A2:G2000');
  let importados = 0;
  let ignorados = 0;
  for (let i = 0; i < linhas.length; i++) {
    const l = linhaParaLancamento(linhas[i], i + 2, ano);
    if (!l) { ignorados++; continue; }
    await sql`insert into cond_lancamentos
      (data, mes, tipo, categoria, centro, descricao, valor, apto, analitico, drive_ids, ano_planilha, linha_planilha, origem)
      values (${l.data}, ${l.mes}, ${l.tipo}, ${l.categoria}, ${l.centro}, ${l.descricao}, ${l.valor}, ${l.apto},
              ${l.analitico}, ${l.drive_ids}, ${ano}, ${l.linha_planilha}, 'planilha')
      on conflict (ano_planilha, linha_planilha) do update set
        data = excluded.data, mes = excluded.mes, tipo = excluded.tipo, categoria = excluded.categoria,
        descricao = excluded.descricao, valor = excluded.valor, apto = coalesce(cond_lancamentos.apto, excluded.apto),
        drive_ids = case when cardinality(excluded.drive_ids) > 0 then excluded.drive_ids else cond_lancamentos.drive_ids end`;
    importados++;
  }
  let saldoInicial = null;
  try {
    const s = await celulaSaldoInicial(p.sheet_id);
    const v = s ? centavos(s.valor) : NaN;
    if (Number.isFinite(v)) {
      saldoInicial = v;
      await sql`update cond_planilhas set saldo_inicial = ${v} where ano = ${ano}`;
    }
  } catch (e) { console.error('saldo inicial', e); }
  const meses = await sql`select mes, count(*)::int as n from cond_lancamentos where ano_planilha = ${ano} group by mes order by mes`;
  return { importados, ignorados, saldoInicial, meses };
}

/**
 * Devolve o id da planilha do ano; se for um ano novo, cria a partir da do ano anterior:
 * cópia do arquivo (mesma estrutura), Lançamentos vazia, meses do Resumo trocados de ano
 * e saldo inicial = saldo final do ano anterior.
 */
export async function planilhaDoAno(ano) {
  const [p] = await sql`select sheet_id from cond_planilhas where ano = ${ano}`;
  if (p) return p.sheet_id;
  const [ant] = await sql`select ano, sheet_id from cond_planilhas where ano < ${ano} order by ano desc limit 1`;
  if (!ant) throw erro(500, 'Nenhuma planilha anterior para copiar.');

  const nova = await copiarPlanilha(ant.sheet_id, ano);
  await limparFaixa(nova.id, ABA_LANC, 'A2:G5000');

  // Troca "2026-01" por "2027-01" etc. na coluna A do Resumo (as fórmulas SUMIFS continuam iguais).
  const colA = await lerFaixa(nova.id, ABA_RESUMO, 'A4:A40');
  const trocada = colA.map((r) => [String(r[0] ?? '').replace(new RegExp(`^${ant.ano}`), String(ano))]);
  if (trocada.length) await escreverFaixa(nova.id, ABA_RESUMO, `A4:A${3 + trocada.length}`, trocada);

  const [{ soma }] = await sql`select coalesce(sum(valor),0)::int as soma from cond_lancamentos where mes like ${`${ant.ano}-%`}`;
  const saldoFinalAnterior = (await saldoInicialAno(ant.ano)) + soma;
  const s = await celulaSaldoInicial(nova.id);
  if (s) await escreverFaixa(nova.id, ABA_RESUMO, s.celula, [[saldoFinalAnterior / 100]]);

  await sql`insert into cond_planilhas (ano, sheet_id, saldo_inicial) values (${ano}, ${nova.id}, ${saldoFinalAnterior})
            on conflict (ano) do nothing`;
  const [r] = await sql`select sheet_id from cond_planilhas where ano = ${ano}`;
  return r.sheet_id;
}
