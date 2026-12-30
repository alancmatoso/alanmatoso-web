// Área do síndico (somente admin).
import { rota, sql, erro } from './_lib/http.js';
import {
  pastaComprovantes, pastaFilha, nomesNaPasta, nomeLivre, subirArquivo, apagarArquivo, linkDrive, nomePastaMes,
  acrescentarLinha, limparFaixa, escreverFaixa, googleConfigurado, PASTAS, MESES, ABA_LANC,
} from './_lib/google.js';
import { classificar, dataBR, saldoInicialDoMes, ultimoMesFechado, prevMes, taxasDoMes, TOTAL_APTOS, CENTROS_SAIDA } from './_lib/regras.js';
import { importarAno, planilhaDoAno, sincronizarExtratos, atualizarAnoSeguinte } from './_lib/planilha.js';

const MES_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'application/pdf': 'pdf' };
const mesAtual = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 7); // horário de Brasília

function arquivosDe(lista) {
  return (Array.isArray(lista) ? lista : []).slice(0, 6).map((a) => {
    const tipo = String(a?.tipo || '');
    if (!EXT[tipo]) throw erro(400, 'Envie foto (JPG/PNG) ou PDF.');
    const bytes = Buffer.from(String(a.base64 || ''), 'base64');
    if (!bytes.length) throw erro(400, 'Arquivo vazio.');
    if (bytes.length > 4 * 1024 * 1024) throw erro(413, 'Arquivo grande demais (máx. 4 MB).');
    return { tipo, ext: EXT[tipo], bytes };
  });
}

/** "Produto de limpeza (balde)" → "Produto_de_limpeza_balde" */
const nomeArquivo = (s) => String(s).normalize('NFC').replace(/[\\/:*?"<>|()[\]{}#%&,;'`]+/g, ' ').trim().replace(/\s+/g, '_').slice(0, 80);

/** Do primeiro ao último mês, sem pular os que ainda não têm lançamento. */
function mesesSeguidos(lista) {
  const [primeiro, ...resto] = [...lista].sort();
  const seguidos = [resto.pop() || primeiro];
  while (seguidos[0] > primeiro) seguidos.unshift(prevMes(seguidos[0]));
  return seguidos;
}

async function status(req, res) {
  const mes = MES_RE.test(req.query.mes || '') ? req.query.mes : mesAtual();
  const lanc = await sql`select id, data::text as data, mes, tipo, categoria, centro, descricao, valor, apto, analitico, conferido,
      drive_ids, origem from cond_lancamentos where mes = ${mes} order by data, id`;
  const lerMes = async () => (await sql`select * from cond_meses where mes = ${mes}`)[0];
  let m = await lerMes();
  if (!m?.extrato_id && googleConfigurado()) {
    // O extrato pode já estar no Drive sem ter passado pelo app.
    try { if (await sincronizarExtratos(Number(mes.slice(0, 4)))) m = await lerMes(); } catch (e) { console.error('extratos', e); }
  }
  const aptos = (await sql`select distinct apto from cond_lancamentos where apto is not null order by apto`).map((r) => r.apto);
  const [a, n] = mes.split('-').map(Number);
  const proxMes = n === 12 ? `${a + 1}-01` : `${a}-${String(n + 1).padStart(2, '0')}`;
  const taxas = taxasDoMes(await sql`select mes, tipo, categoria, centro, descricao, valor, apto from cond_lancamentos
    where centro = 'Taxa' and mes >= ${prevMes(mes)} and mes <= ${proxMes}`, mes);
  const saidas = lanc.filter((l) => l.tipo === 'Saída' && l.analitico); // tarifas e estornos não têm comprovante
  const comComp = saidas.filter((l) => l.drive_ids.length).length;
  const saldoInicial = m?.saldo_inicial ?? null;
  const soma = lanc.reduce((s, l) => s + l.valor, 0);
  const saldoAnterior = await saldoInicialDoMes(mes);
  const saldoCalculado = (saldoInicial ?? saldoAnterior) + soma;
  const bate = m?.saldo_final != null ? saldoCalculado === m.saldo_final : null;

  const pendencias = [];
  if (saidas.length - comComp) pendencias.push(`${saidas.length - comComp} pagamento(s) sem comprovante`);
  if (taxas.pagas < TOTAL_APTOS) {
    const faltando = aptos.length === TOTAL_APTOS && taxas.aptos.length === taxas.pagas ? aptos.filter((x) => !taxas.aptos.includes(x)) : [];
    pendencias.push(`Faltam ${TOTAL_APTOS - taxas.pagas} de ${TOTAL_APTOS} taxas do mês${faltando.length ? `: ${faltando.map((x) => `Ap ${x}`).join(', ')}` : ''}`);
  }
  if (!m?.extrato_id) pendencias.push('Extrato do mês não enviado');
  if (bate === false) pendencias.push(`Saldo não bate: diferença de R$ ${((m.saldo_final - saldoCalculado) / 100).toFixed(2).replace('.', ',')}`);
  const naoConferidos = lanc.filter((l) => !l.conferido).length;
  if (m?.extrato_id && naoConferidos && !bate) pendencias.push(`${naoConferidos} lançamento(s) não conferidos com o extrato`);

  const meses = await sql`select mes, fechado from cond_meses order by mes`;
  const comDados = (await sql`select distinct mes from cond_lancamentos order by mes`).map((r) => r.mes);
  res.json({
    mes, mesAtual: mesAtual(), google: googleConfigurado(), totalAptos: TOTAL_APTOS, aptos, centros: CENTROS_SAIDA,
    recebimentos: { pagos: taxas.pagas, aptos: taxas.aptos },
    pagamentos: { total: saidas.length, comComprovante: comComp },
    extrato: { enviado: !!m?.extrato_id, link: m?.extrato_id ? linkDrive(m.extrato_id) : null, saldoInicial, saldoFinal: m?.saldo_final ?? null, saldoCalculado, bate, saldoAnterior },
    fechado: !!m?.fechado, ultimoFechado: await ultimoMesFechado(),
    pendencias, lancamentos: lanc.map((l) => ({ ...l, drive: l.drive_ids.map(linkDrive) })),
    meses: mesesSeguidos([...comDados, ...meses.map((x) => x.mes), mesAtual()])
      .map((x) => ({ mes: x, fechado: !!meses.find((y) => y.mes === x)?.fechado })),
  });
}

async function lancar(b) {
  const tipo = b.tipo === 'Entrada' ? 'Entrada' : 'Saída';
  const data = String(b.data || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw erro(400, 'Data inválida.');
  const valorAbs = Math.round(Number(b.valor) * 100);
  if (!(valorAbs > 0) || valorAbs > 1e9) throw erro(400, 'Valor inválido.');
  const apto = tipo === 'Entrada' ? (String(b.apto || '').replace(/\D/g, '') || null) : null;
  const mes = data.slice(0, 7);
  const ano = Number(data.slice(0, 4));
  const nomeMes = MESES[Number(mes.slice(5)) - 1].toLowerCase();
  let descricao = String(b.descricao || '').trim().slice(0, 200);
  let categoria;
  let centro;
  if (tipo === 'Entrada') {
    categoria = apto ? 'Taxa condominial' : (String(b.categoria || '').trim() || 'Crédito avulso');
    if (!descricao) descricao = apto ? `Ap ${apto} - taxa de ${nomeMes}` : 'Crédito avulso';
    centro = null;
  } else {
    if (!descricao) throw erro(400, 'Escreva uma descrição.');
    centro = CENTROS_SAIDA.includes(b.centro) ? b.centro : null;
    if (b.centro === 'Tarifas') centro = 'Tarifas';
    categoria = b.centro === 'Tarifas' ? 'Tarifas bancárias' : centro === 'Água' ? 'Água e esgoto' : (centro || classificar({ tipo, categoria: '', descricao }).centro);
  }
  const cls = classificar({ tipo, categoria, descricao, apto });
  if (centro) { cls.centro = centro; cls.analitico = centro !== 'Tarifas'; }
  const arquivos = arquivosDe(b.arquivos);
  if (tipo === 'Saída' && !arquivos.length && !b.semComprovante) throw erro(400, 'Anexe o comprovante.');

  // 1) Drive: 01 - Comprovantes / AAAA / MM_Mês / 01_Recebimentos | 02_Pagamentos
  const ids = [];
  if (arquivos.length) {
    const pasta = await pastaComprovantes(mes, tipo);
    const existentes = await nomesNaPasta(pasta);
    const base = tipo === 'Entrada'
      ? (apto ? `Ap${apto}` : `${data.slice(8, 10)}_${data.slice(5, 7)}-${nomeArquivo(descricao)}`)
      : `${data.slice(8, 10)}_${data.slice(5, 7)}-${nomeArquivo(descricao)}`;
    for (const a of arquivos) {
      const f = await subirArquivo(pasta, nomeLivre(base, a.ext, existentes), a.tipo, a.bytes);
      ids.push(f.id);
    }
  }
  // 2) Planilha do ano (cria a do ano novo se precisar)
  const valor = tipo === 'Saída' ? -valorAbs : valorAbs;
  const sheetId = await planilhaDoAno(ano);
  // O mês vai como data (dia 1): é assim que as fórmulas do Resumo somam.
  const linha = await acrescentarLinha(sheetId, [
    dataBR(data), dataBR(`${mes}-01`), tipo, categoria, descricao, valor / 100,
    ids.length ? `=HYPERLINK("${linkDrive(ids[0])}";"Ver")` : '',
  ]);
  // 3) Banco
  const [l] = await sql`insert into cond_lancamentos
    (data, mes, tipo, categoria, centro, descricao, valor, apto, analitico, drive_ids, ano_planilha, linha_planilha, origem)
    values (${data}, ${mes}, ${tipo}, ${categoria}, ${cls.centro}, ${descricao}, ${valor}, ${apto}, ${cls.analitico},
            ${ids}, ${ano}, ${linha}, 'app') returning id`;
  await atualizarAnoSeguinte(ano);
  return { id: l.id, linha, arquivos: ids.map(linkDrive) };
}

async function anexar(b) {
  const [l] = await sql`select * from cond_lancamentos where id = ${Number(b.id)}`;
  if (!l) throw erro(404, 'Lançamento não encontrado.');
  const arquivos = arquivosDe(b.arquivos);
  if (!arquivos.length) throw erro(400, 'Escolha o arquivo.');
  const pasta = await pastaComprovantes(l.mes, l.tipo);
  const existentes = await nomesNaPasta(pasta);
  const d = l.data instanceof Date ? l.data.toISOString().slice(0, 10) : String(l.data).slice(0, 10);
  const base = l.tipo === 'Entrada' && l.apto ? `Ap${l.apto}` : `${d.slice(8, 10)}_${d.slice(5, 7)}-${nomeArquivo(l.descricao)}`;
  const ids = [];
  for (const a of arquivos) ids.push((await subirArquivo(pasta, nomeLivre(base, a.ext, existentes), a.tipo, a.bytes)).id);
  await sql`update cond_lancamentos set drive_ids = drive_ids || ${ids} where id = ${l.id}`;
  if (!l.drive_ids.length && l.linha_planilha) {
    const [p] = await sql`select sheet_id from cond_planilhas where ano = ${l.ano_planilha}`;
    await escreverFaixa(p.sheet_id, ABA_LANC, `G${l.linha_planilha}`, [[`=HYPERLINK("${linkDrive(ids[0])}";"Ver")`]]);
  }
  return { ok: true };
}

async function extrato(b) {
  const mes = String(b.mes || '');
  if (!MES_RE.test(mes)) throw erro(400, 'Mês inválido.');
  const reais = (v) => (v === '' || v == null ? null : Math.round(Number(String(v).replace(',', '.')) * 100));
  const si = reais(b.saldoInicial);
  const sf = reais(b.saldoFinal);
  if ([si, sf].some((v) => v != null && !Number.isFinite(v))) throw erro(400, 'Saldo inválido.');
  let extratoId = null;
  const [arq] = arquivosDe(b.arquivo ? [b.arquivo] : []);
  if (arq) {
    // 02 - Extratos Mensais / AAAA / MM_Mês.ext
    const pastaAno = await pastaFilha(PASTAS.extratos, mes.slice(0, 4));
    const existentes = await nomesNaPasta(pastaAno);
    extratoId = (await subirArquivo(pastaAno, nomeLivre(nomePastaMes(mes), arq.ext, existentes), arq.tipo, arq.bytes)).id;
  }
  await sql`insert into cond_meses (mes, saldo_inicial, saldo_final, extrato_id) values (${mes}, ${si}, ${sf}, ${extratoId})
    on conflict (mes) do update set saldo_inicial = ${si}, saldo_final = ${sf},
      extrato_id = coalesce(${extratoId}, cond_meses.extrato_id)`;
  await atualizarAnoSeguinte(Number(mes.slice(0, 4)));
  return { ok: true };
}

async function excluir(b) {
  const [l] = await sql`delete from cond_lancamentos where id = ${Number(b.id)} returning *`;
  if (!l) throw erro(404, 'Lançamento não encontrado.');
  const avisos = [];
  try {
    if (l.linha_planilha) {
      const [p] = await sql`select sheet_id from cond_planilhas where ano = ${l.ano_planilha}`;
      // Esvazia a linha (não remove, para não deslocar as linhas seguintes)
      if (p) await limparFaixa(p.sheet_id, ABA_LANC, `A${l.linha_planilha}:G${l.linha_planilha}`);
    }
    if (b.apagarArquivos) for (const id of l.drive_ids) await apagarArquivo(id);
  } catch (e) { avisos.push(e.message); }
  await atualizarAnoSeguinte(Number(l.mes.slice(0, 4)));
  return { ok: true, avisos };
}

export default rota({
  GET: status,
  POST: async (req, res) => {
    const b = req.body || {};
    switch (b.acao) {
      case 'lancar': return res.json(await lancar(b));
      case 'anexar': return res.json(await anexar(b));
      case 'extrato': return res.json(await extrato(b));
      case 'excluir': return res.json(await excluir(b));
      case 'conferir':
        await sql`update cond_lancamentos set conferido = ${!!b.conferido} where id = ${Number(b.id)}`;
        return res.json({ ok: true });
      case 'editar': {
        const centros = [...CENTROS_SAIDA, 'Taxa', 'Tarifas', 'Avulso', 'Estorno'];
        if (!centros.includes(b.centro)) throw erro(400, 'Centro inválido.');
        await sql`update cond_lancamentos set centro = ${b.centro}, analitico = ${!!b.analitico} where id = ${Number(b.id)}`;
        return res.json({ ok: true });
      }
      case 'fechar': {
        if (!MES_RE.test(String(b.mes))) throw erro(400, 'Mês inválido.');
        await sql`insert into cond_meses (mes, fechado, fechado_em) values (${b.mes}, ${!!b.fechado}, now())
          on conflict (mes) do update set fechado = ${!!b.fechado}, fechado_em = now()`;
        return res.json({ ok: true });
      }
      case 'importar': return res.json(await importarAno(Number(b.ano) || 2026));
      case 'saldoInicialAno': {
        const v = Math.round(Number(String(b.valor).replace(',', '.')) * 100);
        if (!Number.isFinite(v)) throw erro(400, 'Valor inválido.');
        await sql`update cond_planilhas set saldo_inicial = ${v} where ano = ${Number(b.ano)}`;
        await atualizarAnoSeguinte(Number(b.ano));
        return res.json({ ok: true });
      }
      default: throw erro(400, 'Ação inválida.');
    }
  },
}, { papeis: ['admin'] });
