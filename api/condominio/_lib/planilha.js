// Planilha "Controle Financeiro Monte Gargano <ano>": importação e virada de ano.
import { sql } from './db.js';
import { erro } from './http.js';
import {
  lerFaixa, escreverFaixa, limparFaixa, copiarPlanilha, repetirFormato, acharNaPasta, arquivosDaPasta, PASTAS, ABA_LANC, ABA_RESUMO,
} from './google.js';
import { linhaParaLancamento, centavos, saldoAte, dataISO } from './regras.js';

/** Acha a célula ao lado do rótulo "Saldo inicial" na aba Resumo mensal (ex.: {celula:'B2', valor:1234.5}). */
async function celulaSaldoInicial(sheetId) {
  const linhas = await lerFaixa(sheetId, ABA_RESUMO, 'A1:H40', 'UNFORMATTED_VALUE');
  for (let r = 0; r < linhas.length; r++) {
    for (let c = 0; c < (linhas[r] || []).length; c++) {
      const t = String(linhas[r][c] || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      if (t.includes('saldo inicial')) {
        // número à direita; se não houver (cabeçalho de tabela), a célula de baixo
        const dir = linhas[r][c + 1];
        if (Number.isFinite(centavos(dir))) return { celula: `${String.fromCharCode(66 + c)}${r + 1}`, valor: dir };
        return { celula: `${String.fromCharCode(65 + c)}${r + 2}`, valor: linhas[r + 1]?.[c] };
      }
    }
  }
  return null;
}

/** Importa (ou reimporta) a aba Lançamentos de um ano. Idempotente pela linha da planilha. */
export async function importarAno(ano) {
  const [p] = await sql`select sheet_id from cond_planilhas where ano = ${ano}`;
  if (!p) throw erro(404, `Ainda não há planilha de ${ano}: ela é criada no primeiro lançamento do ano.`);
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
  await atualizarAnoSeguinte(ano);
  let extratos = 0;
  try { extratos = await sincronizarExtratos(ano); } catch (e) { console.error('extratos', e); }
  const meses = await sql`select mes, count(*)::int as n from cond_lancamentos where ano_planilha = ${ano} group by mes order by mes`;
  return { importados, ignorados, saldoInicial, extratos, meses };
}

/** Liga ao app os extratos que já estão em "02 - Extratos Mensais/<ano>" (nome começando com o mês: "04_Abril.jpg"). */
export async function sincronizarExtratos(ano) {
  const pasta = await acharNaPasta(PASTAS.extratos, String(ano));
  if (!pasta) return 0;
  const porMes = {};
  for (const a of await arquivosDaPasta(pasta)) {
    const m = /^(0[1-9]|1[0-2])[ _-]/.exec(a.name);
    if (m) porMes[`${ano}-${m[1]}`] = a.id; // em ordem de criação: fica o mais novo
  }
  for (const [mes, id] of Object.entries(porMes)) {
    await sql`insert into cond_meses (mes, extrato_id) values (${mes}, ${id})
      on conflict (mes) do update set extrato_id = coalesce(cond_meses.extrato_id, excluded.extrato_id)`;
  }
  return Object.keys(porMes).length;
}

/** Se o ano seguinte já existe, leva para ele o saldo de dezembro atualizado (lançamentos atrasados). Não derruba quem chamou. */
export async function atualizarAnoSeguinte(ano) {
  try {
    for (let a = ano; ; a++) {
      const [prox] = await sql`select sheet_id, saldo_inicial from cond_planilhas where ano = ${a + 1}`;
      if (!prox) return;
      const saldo = await saldoAte(`${a}-12`);
      if (saldo === prox.saldo_inicial) return;
      const s = await celulaSaldoInicial(prox.sheet_id);
      if (s) await escreverFaixa(prox.sheet_id, ABA_RESUMO, s.celula, [[saldo / 100]]);
      await sql`update cond_planilhas set saldo_inicial = ${saldo} where ano = ${a + 1}`;
    }
  } catch (e) { console.error('saldo do ano seguinte', e); }
}

/** Resumo mensal do ano novo: janeiro a dezembro, com as mesmas fórmulas e formatação, começando pelo saldo informado. */
async function montarResumo(sheetId, ano, saldo) {
  const [[titulo] = []] = await lerFaixa(sheetId, ABA_RESUMO, 'A1:A1');
  if (titulo) await escreverFaixa(sheetId, ABA_RESUMO, 'A1', [[String(titulo).replace(/\b20\d{2}\b/, String(ano))]]);
  const s = await celulaSaldoInicial(sheetId);
  const ini = Number(/\d+/.exec(s?.celula || 'B4')[0]);
  const soma = (r, tipo) => `SUMIFS('${ABA_LANC}'!F:F;'${ABA_LANC}'!B:B;A${r};'${ABA_LANC}'!C:C;"${tipo}")`;
  const linhas = Array.from({ length: 12 }, (_, i) => {
    const r = ini + i;
    const serial = (Date.UTC(ano, i, 1) - Date.UTC(1899, 11, 30)) / 86400000;
    return [serial, i ? `=E${r - 1}` : saldo / 100, `=${soma(r, 'Entrada')}`, `=-${soma(r, 'Saída')}`, `=B${r}+C${r}-D${r}`];
  });
  await escreverFaixa(sheetId, ABA_RESUMO, `A${ini}:E${ini + 11}`, linhas);
  await repetirFormato(sheetId, ABA_RESUMO, ini, 12, 5);
}

/**
 * Devolve o id da planilha do ano; se for um ano novo, cria a partir da do ano anterior:
 * cópia do arquivo (mesma estrutura), Lançamentos vazia, Resumo de janeiro a dezembro
 * e saldo inicial = saldo final do ano anterior.
 */
export async function planilhaDoAno(ano) {
  const [p] = await sql`select sheet_id from cond_planilhas where ano = ${ano}`;
  if (p) return p.sheet_id;
  const [ant] = await sql`select ano, sheet_id from cond_planilhas where ano < ${ano} order by ano desc limit 1`;
  if (!ant) throw erro(500, 'Nenhuma planilha anterior para copiar.');

  // Uma tentativa anterior pode ter parado no meio: aproveita o arquivo em vez de criar outro.
  const saldo = await saldoAte(`${ant.ano}-12`);
  const id = (await acharNaPasta(PASTAS.extratos, `Controle Financeiro Monte Gargano ${ano}`)) || (await copiarPlanilha(ant.sheet_id, ano)).id;
  const linhas = await lerFaixa(id, ABA_LANC, 'A2:A5000');
  const jaUsada = linhas.some((l) => dataISO(l[0])?.startsWith(`${ano}-`)); // nunca limpa uma planilha que já tem lançamentos do ano
  if (!jaUsada) {
    await limparFaixa(id, ABA_LANC, 'A2:G5000');
    await montarResumo(id, ano, saldo);
  }
  await sql`insert into cond_planilhas (ano, sheet_id, saldo_inicial) values (${ano}, ${id}, ${saldo})
            on conflict (ano) do nothing`;
  const [r] = await sql`select sheet_id from cond_planilhas where ano = ${ano}`;
  return r.sheet_id;
}
