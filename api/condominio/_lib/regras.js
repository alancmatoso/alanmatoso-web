// Regras de negócio do condomínio: classificação, conversão da planilha e números do painel.
import { sql } from './db.js';

export const APTOS = ['101', '102', '201', '202', '203', '301', '302', '303'];
export const TOTAL_APTOS = APTOS.length;
export const DRIVE_PASTA_URL = 'https://drive.google.com/drive/folders/1uLfNvyVw3OXTUBaqmRSD3ciVSVfi3EQ7';
export const CENTROS_SAIDA = ['Limpeza', 'Manutenção', 'Melhorias', 'Energia', 'Água', 'Outros'];

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Centro de custo e se o lançamento entra nas análises dos moradores.
 * Tarifas bancárias, créditos avulsos e estornos/duplicados ficam fora das análises, mas entram no saldo.
 */
// Categorias exatas da coluna D da planilha (têm prioridade sobre as palavras-chave).
const MAPA = {
  'taxa condominial': ['Taxa', true], 'taxa condominial (agosto)': ['Taxa', true],
  'taxa condominial + rateio portao': ['Taxa', true], 'rateio portao': ['Rateio', true], 'rendimentos': ['Rendimentos', true],
  'servico de limpeza': ['Limpeza', true], 'material de limpeza': ['Limpeza', true], 'manutencao': ['Manutenção', true],
  'melhorias': ['Melhorias', true], 'obra piso': ['Melhorias', true], 'energia': ['Energia', true], 'agua e esgoto': ['Água', true],
  'tarifas bancarias': ['Tarifas', false], 'tarifa bancaria': ['Tarifas', false],
  'credito avulso': ['Avulso', false], 'credito em duplicidade': ['Estorno', false],
};

export function classificar({ tipo, categoria, descricao, apto }) {
  const m = MAPA[semAcento(categoria).trim()];
  if (m) return { centro: m[0], analitico: m[1] };
  const t = semAcento(`${categoria} ${descricao}`);
  if (/estorno|duplicad|devolu|cancelad/.test(t)) return { centro: 'Estorno', analitico: false };
  if (/tarifa|taxa banc|pacote de serv|cesta de serv|\biof\b|manutencao de conta/.test(t)) return { centro: 'Tarifas', analitico: false };
  if (tipo === 'Entrada') {
    if (apto || /taxa|condomin|mensalidade/.test(t)) return { centro: 'Taxa', analitico: true };
    return { centro: 'Avulso', analitico: false };
  }
  if (/limp/.test(t)) return { centro: 'Limpeza', analitico: true };
  if (/energisa|energia|\bluz\b/.test(t)) return { centro: 'Energia', analitico: true };
  if (/cagepa|\bagua\b/.test(t)) return { centro: 'Água', analitico: true };
  if (/melhori|obra|piso|reforma|pintura/.test(t)) return { centro: 'Melhorias', analitico: true };
  if (/manuten|conserto|reparo|eletricista|encanador/.test(t)) return { centro: 'Manutenção', analitico: true };
  return { centro: 'Outros', analitico: true };
}

export function aptoDe(texto) {
  const m = /\bap(?:to|artamento)?\.?\s*(\d{2,4})\b/i.exec(String(texto || ''));
  return m ? m[1] : null;
}

/** "R$ -1.234,56", "-1234.56" ou número → centavos */
export function centavos(v) {
  if (typeof v === 'number') return Math.round(v * 100);
  let s = String(v || '').replace(/[R$\s]/g, '');
  if (!s) return NaN;
  const neg = /^-|^\(.*\)$|-$/.test(s);
  s = s.replace(/[-()]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Math.round(Number(s) * 100);
  return neg ? -n : n;
}

/** "dd/mm/aaaa" ou número de série do Sheets → "aaaa-mm-dd" */
export function dataISO(v) {
  if (typeof v === 'number') {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(v || '').trim());
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(String(v))) return String(v).slice(0, 10);
  return null;
}

export const dataBR = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Extrai o id do Drive de =HYPERLINK("https://drive.google.com/file/d/ID/view";"Ver") e variações. */
export function idDrive(celula) {
  const s = String(celula || '');
  const m = /\/d\/([A-Za-z0-9_-]{20,})/.exec(s) || /[?&]id=([A-Za-z0-9_-]{20,})/.exec(s);
  return m ? m[1] : null;
}

/** Converte uma linha da aba Lançamentos (A..G) em lançamento. Devolve null se não for lançamento. */
export function linhaParaLancamento(linha, numero, ano) {
  const [a, b, c, d, e, f, gcol] = linha;
  const data = dataISO(a);
  const valor = centavos(f);
  if (!data || !Number.isFinite(valor) || valor === 0) return null;
  const tipoTxt = semAcento(c);
  const tipo = tipoTxt.startsWith('entr') ? 'Entrada' : tipoTxt.startsWith('sa') ? 'Saída' : (valor > 0 ? 'Entrada' : 'Saída');
  const mb = /^(\d{4})-(\d{1,2})$/.exec(String(b ?? '').trim());
  const mes = mb ? `${mb[1]}-${mb[2].padStart(2, '0')}` : (b ? dataISO(b) : null)?.slice(0, 7) || data.slice(0, 7);
  const categoria = String(d || '').trim();
  const descricao = String(e || '').trim();
  const apto = tipo === 'Entrada' ? aptoDe(`${descricao} ${categoria} ${gcol || ''}`) : null;
  const id = idDrive(gcol);
  return {
    data, mes, tipo, categoria, descricao, apto,
    valor: tipo === 'Saída' ? -Math.abs(valor) : Math.abs(valor),
    ...classificar({ tipo, categoria, descricao, apto }),
    drive_ids: id ? [id] : [],
    ano_planilha: ano, linha_planilha: numero, origem: 'planilha',
  };
}

export function prevMes(mes) {
  const [a, m] = mes.split('-').map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
}

const NOMES_MES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** Mês a que a taxa se refere: "Taxa condominial (agosto)" paga em 31/07 conta como agosto. */
export function competencia({ mes, categoria }) {
  const i = NOMES_MES.indexOf(/\(([a-z]+)\)/.exec(semAcento(categoria))?.[1]);
  if (i < 0) return mes;
  const [a, m] = mes.split('-').map(Number);
  const dif = i + 1 - m;
  const ano = dif < -6 ? a + 1 : dif > 6 ? a - 1 : a;
  return `${ano}-${String(i + 1).padStart(2, '0')}`;
}

/** Quem pagou: o apartamento, se informado; senão o nome que está na planilha. */
const pagador = (l) => (l.apto ? `ap${l.apto}` : semAcento(l.descricao).replace(/\s+/g, ' ').trim());

/** Taxas de um mês: uma por pagador (no máximo 1 por unidade). Recebe os lançamentos dos meses vizinhos também. */
export function taxasDoMes(linhas, mes) {
  const taxas = linhas.filter((l) => l.centro === 'Taxa' && l.tipo === 'Entrada' && competencia(l) === mes);
  return {
    pagas: Math.min(TOTAL_APTOS, new Set(taxas.map(pagador)).size),
    valor: taxas.reduce((s, l) => s + l.valor, 0),
    aptos: [...new Set(taxas.map((l) => l.apto).filter(Boolean))],
  };
}

export async function saldoInicialAno(ano) {
  const [p] = await sql`select saldo_inicial from cond_planilhas where ano = ${ano}`;
  if (p) return p.saldo_inicial;
  // Ano ainda sem planilha: começa com o que sobrou do anterior.
  const [ant] = await sql`select ano from cond_planilhas where ano < ${ano} limit 1`;
  return ant ? saldoAte(`${ano - 1}-12`) : 0;
}

/** Saldo no fim de um mês: o do extrato, se informado; senão saldo inicial do ano + lançamentos. */
export async function saldoAte(mes) {
  const [m] = await sql`select saldo_final from cond_meses where mes = ${mes}`;
  if (m?.saldo_final != null) return m.saldo_final;
  const ano = Number(mes.slice(0, 4));
  const [{ soma }] = await sql`select coalesce(sum(valor),0)::int as soma from cond_lancamentos
    where mes >= ${`${ano}-01`} and mes <= ${mes}`;
  return (await saldoInicialAno(ano)) + soma;
}

/** Saldo com que o mês começa. Em janeiro (ou no 1º mês do controle) é o saldo inicial do ano. */
export async function saldoInicialDoMes(mes) {
  const ant = prevMes(mes);
  return ant.slice(0, 4) === mes.slice(0, 4) ? saldoAte(ant) : saldoInicialAno(Number(mes.slice(0, 4)));
}

export async function ultimoMesFechado() {
  const [r] = await sql`select max(mes) as mes from cond_meses where fechado`;
  return r?.mes || null;
}
