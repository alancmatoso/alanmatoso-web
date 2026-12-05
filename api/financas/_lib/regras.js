// Regras de negócio puras (sem banco) — fáceis de testar.
// Valores sempre em CENTAVOS (inteiros) para não ter erro de arredondamento.

export const PESSOAS = ['Alan', 'Larissa'];

/** 'YYYY-MM' + n meses → 'YYYY-MM' */
export function somarMeses(mes, n) {
  const [a, m] = mes.split('-').map(Number);
  const total = a * 12 + (m - 1) + n;
  const ano = Math.floor(total / 12);
  const mm = (total % 12) + 1;
  return `${ano}-${String(mm).padStart(2, '0')}`;
}

export function mesValido(mes) {
  return typeof mes === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes);
}

/** Divide um valor entre Alan e Larissa conforme a % do Alan. A soma sempre fecha. */
export function dividir(valor, pctAlan) {
  const alan = Math.round((valor * pctAlan) / 100);
  return { Alan: alan, Larissa: valor - alan };
}

/**
 * Gera as linhas de parcela (uma por pessoa por mês) a partir de uma despesa.
 * d = { tipo: 'unica'|'parcelada'|'recorrente', valorTotal (centavos), numParcelas,
 *       parcelaInicial, mesInicio, responsavel: 'Alan'|'Larissa'|'Dividir', pctAlan }
 * - parcelada: valorTotal é o valor da COMPRA inteira; dividido em numParcelas.
 *   Centavos que sobram vão para as primeiras parcelas (como a fatura do cartão faz).
 *   Se parcelaInicial > 1, gera só da parcela inicial em diante, a partir de mesInicio.
 * - recorrente: valorTotal é o valor de CADA mês; repete por numParcelas meses.
 * - unica: um lançamento só, em mesInicio.
 */
export function gerarParcelas(d) {
  const n = d.tipo === 'unica' ? 1 : d.numParcelas;
  const inicio = d.tipo === 'parcelada' ? d.parcelaInicial : 1;

  const valorDaParcela = (i) => {
    if (d.tipo !== 'parcelada') return d.valorTotal;
    const base = Math.floor(d.valorTotal / n);
    const sobra = d.valorTotal - base * n;
    return base + (i <= sobra ? 1 : 0);
  };

  const linhas = [];
  for (let i = inicio; i <= n; i++) {
    const mes = somarMeses(d.mesInicio, i - inicio);
    const v = valorDaParcela(i);
    const partes =
      d.responsavel === 'Dividir'
        ? dividir(v, d.pctAlan)
        : { [d.responsavel]: v };
    for (const pessoa of PESSOAS) {
      const valor = partes[pessoa];
      if (valor === undefined || valor === 0) continue;
      linhas.push({
        mes,
        numero: i,
        total: d.tipo === 'recorrente' ? 0 : n, // 0 = despesa fixa (sem "x de y")
        pessoa,
        valor,
      });
    }
  }
  return linhas;
}

/**
 * Valida e normaliza o corpo vindo do formulário. Lança Error com mensagem em PT.
 */
export function normalizarDespesa(b, eu = null) {
  const erro = (m) => { const e = new Error(m); e.status = 400; throw e; };
  const descricao = String(b.descricao || '').trim();
  if (!descricao) erro('Informe a descrição.');
  if (descricao.length > 120) erro('Descrição muito longa.');

  const tipo = b.tipo;
  if (!['unica', 'parcelada', 'recorrente'].includes(tipo)) erro('Tipo inválido.');

  const valorTotal = Math.round(Number(b.valorTotal));
  if (!Number.isFinite(valorTotal) || valorTotal <= 0) erro('Informe um valor maior que zero.');
  if (valorTotal > 100_000_000_00) erro('Valor alto demais.');

  let numParcelas = tipo === 'unica' ? 1 : Math.round(Number(b.numParcelas));
  if (!Number.isInteger(numParcelas) || numParcelas < 1 || numParcelas > 120) erro('Número de parcelas/meses deve ser entre 1 e 120.');

  let parcelaInicial = tipo === 'parcelada' ? Math.round(Number(b.parcelaInicial || 1)) : 1;
  if (!Number.isInteger(parcelaInicial) || parcelaInicial < 1 || parcelaInicial > numParcelas) erro('Parcela inicial inválida.');

  const mesInicio = b.mesInicio;
  if (!mesValido(mesInicio)) erro('Mês inválido.');

  // Despesa pessoal: é toda de quem está lançando, que também é quem paga. Não entra no acerto.
  const pessoal = b.pessoal === true;
  if (pessoal && !PESSOAS.includes(eu)) erro('Entre de novo para lançar despesa pessoal.');
  const responsavel = pessoal ? eu : b.responsavel;
  if (!['Alan', 'Larissa', 'Dividir'].includes(responsavel)) erro('Responsável inválido.');

  let pctAlan = responsavel === 'Dividir' ? Math.round(Number(b.pctAlan ?? 50)) : (responsavel === 'Alan' ? 100 : 0);
  if (!Number.isInteger(pctAlan) || pctAlan < 0 || pctAlan > 100) erro('Porcentagem inválida.');

  const pagoPor = pessoal ? eu : (b.pagoPor === 'Larissa' ? 'Larissa' : 'Alan');
  const centroCusto = String(b.centroCusto || 'CASA').trim().toUpperCase().slice(0, 40) || 'CASA';
  const origem = String(b.origem || '').trim().slice(0, 40);
  const observacao = String(b.observacao || '').trim().slice(0, 300);

  return { descricao, tipo, valorTotal, numParcelas, parcelaInicial, mesInicio, responsavel, pctAlan, pagoPor, centroCusto, origem, observacao,
           pessoal, dono: pessoal ? eu : null };
}

/**
 * Calcula o acerto do mês. Cada linha: { pessoa, valor, pagoPor }.
 * Quem não pagou a conta deve a parte dela para quem pagou.
 * Retorno positivo = Larissa transfere para Alan; negativo = Alan transfere para Larissa.
 */
export function calcularAcerto(linhas) {
  let saldo = 0;
  for (const l of linhas) {
    if (l.pessoal || l.pessoa === l.pagoPor) continue;
    saldo += l.pessoa === 'Larissa' ? l.valor : -l.valor;
  }
  return saldo;
}

/** Primeiro mês em que o saldo não acertado passa para o mês seguinte. */
export const SALDO_DESDE = '2026-12';

/**
 * Saldo do acerto que vem dos meses anteriores (mesma convenção do acerto: + = Larissa deve ao Alan).
 * meses: [{ mes, acerto, pago, legado }] em qualquer ordem, só meses < mês atual.
 * legado = mês marcado como "transferência feita" no sistema antigo, sem valores: conta como quitado.
 */
export function calcularSaldoAnterior(meses) {
  let saldo = 0;
  for (const m of [...meses].sort((a, b) => a.mes.localeCompare(b.mes))) {
    if (m.mes < SALDO_DESDE) continue;
    saldo += m.acerto || 0;
    if (m.legado && !m.pago) saldo = 0;
    else saldo -= m.pago || 0;
  }
  return saldo;
}

/**
 * Converte o banco do HTML antigo (localStorage 'casa2026_db_v3') em despesas para importar.
 * Cada groupId vira uma despesa; cada transação vira uma linha de parcela.
 */
const MESES_ANTIGOS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

export function converterDadosAntigos(antigo, ano = 2026) {
  if (!antigo || !Array.isArray(antigo.transactions)) {
    const e = new Error('Formato não reconhecido. Cole o conteúdo exportado da planilha antiga.');
    e.status = 400; throw e;
  }
  const grupos = new Map();
  for (const t of antigo.transactions) {
    const idx = MESES_ANTIGOS.indexOf(t.mes);
    if (idx < 0 || !['Alan', 'Larissa'].includes(t.resp)) continue;
    const valor = Math.round(Number(t.valor) * 100);
    if (!Number.isFinite(valor) || valor <= 0) continue;
    const mes = `${ano}-${String(idx + 1).padStart(2, '0')}`;
    let numero = 1, total = 1;
    const p = String(t.parcela || '');
    if (p.includes('/')) {
      const [a, b] = p.split('/').map(Number);
      if (a > 0 && b > 0) { numero = a; total = b; }
    } else if (p && p.toUpperCase() !== 'ÚNICA') {
      total = 0; // FIXA / MENSAL
    }
    const chave = String(t.groupId ?? t.id);
    if (!grupos.has(chave)) {
      grupos.set(chave, {
        descricao: String(t.desc || 'Sem descrição').slice(0, 120),
        centroCusto: String(t.cc || 'CASA').trim().toUpperCase().slice(0, 40) || 'CASA',
        origem: String(t.origem || '').slice(0, 40),
        compartilhada: !!t.isShared,
        responsavel: t.isShared ? 'Dividir' : t.resp,
        tipo: total === 0 ? 'recorrente' : total > 1 ? 'parcelada' : 'unica',
        linhas: [],
      });
    }
    grupos.get(chave).linhas.push({ mes, numero, total, pessoa: t.resp, valor, pago: !!t.pago });
  }

  const despesas = [...grupos.values()].map((g) => {
    g.linhas.sort((a, b) => a.mes.localeCompare(b.mes));
    const valorTotal = g.linhas.reduce((s, l) => s + l.valor, 0);
    const primeira = g.linhas[0];
    const alan = g.linhas.filter((l) => l.pessoa === 'Alan').reduce((s, l) => s + l.valor, 0);
    return {
      descricao: g.descricao,
      tipo: g.tipo,
      valorTotal,
      numParcelas: Math.max(1, primeira.total),
      parcelaInicial: primeira.numero,
      mesInicio: primeira.mes,
      responsavel: g.responsavel,
      pctAlan: valorTotal ? Math.round((alan / valorTotal) * 100) : 50,
      pagoPor: 'Alan',
      centroCusto: g.centroCusto,
      origem: g.origem,
      observacao: 'Importado da planilha antiga',
      linhas: g.linhas,
    };
  });

  const transferencias = [];
  for (const [nome, feita] of Object.entries(antigo.transferenciasPagas || {})) {
    const idx = MESES_ANTIGOS.indexOf(nome);
    if (idx >= 0 && feita) transferencias.push(`${ano}-${String(idx + 1).padStart(2, '0')}`);
  }
  return { despesas, transferencias };
}
