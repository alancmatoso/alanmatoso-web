// Gastos da Casa — front-end (Alpine.js + Chart.js)
const API = '/api/financas';
const NOMES_MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const ORIGENS_PADRAO = ['Cartão Nubank', 'Cartão Santander', 'Cartão Itaú', 'Débito Auto', 'Boleto', 'Pix'];
const CORES = { Alan: '#3b82f6', Larissa: '#ec4899' };
const PALETA = ['#6366f1', '#14b8a6', '#f59e0b', '#ef4444', '#8b5cf6', '#22c55e', '#0ea5e9', '#f97316', '#64748b', '#d946ef'];

// Gráficos ficam fora do estado reativo do Alpine
const graficos = {};

function mesAtual() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function somarMeses(mes, n) {
  const [a, m] = mes.split('-').map(Number);
  const t = a * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
function nomeMes(mes, curto = false) {
  const [a, m] = mes.split('-').map(Number);
  const n = NOMES_MESES[m - 1];
  return curto ? `${n.slice(0, 3)}/${String(a).slice(2)}` : `${n} ${a}`;
}
function brl(centavos) {
  return ((centavos || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
/** Aceita "1.234,56", "1234,56", "1234.56", "R$ 50" → centavos */
function lerValor(txt) {
  let s = String(txt || '').replace(/[R$\s]/g, '');
  if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}
function centavosParaTexto(c) {
  return (c / 100).toFixed(2).replace('.', ',');
}

async function api(caminho, { metodo = 'GET', corpo } = {}) {
  const r = await fetch(API + caminho, {
    method: metodo,
    headers: corpo ? { 'Content-Type': 'application/json' } : {},
    body: corpo ? JSON.stringify(corpo) : undefined,
    credentials: 'same-origin',
  });
  let dados = {};
  try { dados = await r.json(); } catch {}
  if (!r.ok) {
    const e = new Error(dados.erro || `Erro ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return dados;
}

function formVazio(mes) {
  return {
    descricao: '', tipo: 'unica', valor: '', modoValor: 'total', numParcelas: 2, parcelaInicial: 1,
    meses: 12, mesInicio: mes, responsavel: 'Dividir', pctAlan: 50, pagoPor: 'Alan',
    centroCusto: '', origem: '', observacao: '', maisOpcoes: false,
  };
}

document.addEventListener('alpine:init', () => {
  Alpine.data('app', () => ({
    // sessão
    carregando: true,
    logado: false,
    login: { usuario: '', senha: '', erro: '', enviando: false },

    // navegação
    aba: 'mes', // mes | analises | compras
    mes: mesAtual(),
    filtroPessoa: 'Alan', // só no celular

    // dados
    itens: [],
    acerto: 0,
    transferenciaFeita: false,
    sugestoes: { centros: [], origens: [] },
    analise: null,
    escopoCentro: 'mes',
    buscando: false,

    // modais
    modal: null, // 'nova' | 'editar' | 'excluir' | 'importar' | 'menu'
    form: formVazio(mesAtual()),
    salvando: false,
    alvo: null,
    edicao: {},
    importacao: { texto: '', ano: 2026, resultado: '' },
    aviso: { texto: '', tipo: 'ok', visivel: false },

    // helpers expostos ao HTML
    brl, nomeMes,

    async init() {
      try {
        const r = await api('/auth');
        this.logado = r.logado;
        if (this.logado) await this.carregar();
      } catch (e) {
        this.avisar(e.message, 'erro');
      } finally {
        this.carregando = false;
      }
      this.$watch('aba', () => this.carregarAba());
    },

    // ---------- sessão ----------
    async entrar() {
      this.login.erro = '';
      this.login.enviando = true;
      try {
        await api('/auth', { metodo: 'POST', corpo: { acao: 'entrar', usuario: this.login.usuario, senha: this.login.senha } });
        this.logado = true;
        this.login.senha = '';
        await this.carregar();
      } catch (e) {
        this.login.erro = e.message;
      } finally {
        this.login.enviando = false;
      }
    },
    async sair() {
      await api('/auth', { metodo: 'POST', corpo: { acao: 'sair' } }).catch(() => {});
      this.logado = false;
      this.modal = null;
    },
    tratarErro(e) {
      if (e.status === 401) { this.logado = false; this.avisar('Sua sessão expirou. Entre de novo.', 'erro'); return; }
      this.avisar(e.message, 'erro');
    },
    avisar(texto, tipo = 'ok') {
      this.aviso = { texto, tipo, visivel: true };
      clearTimeout(this._t);
      this._t = setTimeout(() => (this.aviso.visivel = false), 3500);
    },

    // ---------- carregamento ----------
    async carregar() {
      this.buscando = true;
      try {
        const r = await api(`/mes?mes=${this.mes}`);
        this.itens = r.itens;
        this.acerto = r.acerto;
        this.transferenciaFeita = r.transferenciaFeita;
        this.sugestoes = r.sugestoes;
        if (this.aba !== 'mes') await this.carregarAba();
      } catch (e) {
        this.tratarErro(e);
      } finally {
        this.buscando = false;
      }
    },
    async carregarAba() {
      if (this.aba === 'mes') return;
      try {
        this.analise = await api(`/analise?mes=${this.mes}`);
        this.$nextTick(() => this.desenharGraficos());
      } catch (e) { this.tratarErro(e); }
    },
    mudarMes(n) {
      this.mes = somarMeses(this.mes, n);
      this.carregar();
    },
    irParaHoje() {
      this.mes = mesAtual();
      this.carregar();
    },

    // ---------- cálculos da tela ----------
    itensDe(pessoa) { return this.itens.filter((i) => i.pessoa === pessoa); },
    totalDe(pessoa) { return this.itensDe(pessoa).reduce((s, i) => s + i.valor, 0); },
    pagoDe(pessoa) { return this.itensDe(pessoa).filter((i) => i.pago).reduce((s, i) => s + i.valor, 0); },
    pctPago(pessoa) { const t = this.totalDe(pessoa); return t ? Math.round((this.pagoDe(pessoa) / t) * 100) : 0; },
    get totalMes() { return this.itens.reduce((s, i) => s + i.valor, 0); },
    get mesLiquidado() {
      return this.itens.length > 0 && this.itens.every((i) => i.pago) && (this.acerto === 0 || this.transferenciaFeita);
    },
    get textoAcerto() {
      if (this.acerto > 0) return 'Larissa → Alan';
      if (this.acerto < 0) return 'Alan → Larissa';
      return 'Sem transferência';
    },
    rotuloParcela(i) {
      if (i.total === 0) return 'Fixa';
      if (i.total === 1) return 'À vista';
      return `${String(i.numero).padStart(2, '0')}/${String(i.total).padStart(2, '0')}`;
    },
    ehDividida(i) { return i.responsavel === 'Dividir'; },

    // ---------- ações rápidas ----------
    async alternarPago(i) {
      i.pago = !i.pago;
      try { await api('/parcelas', { metodo: 'PATCH', corpo: { id: i.id, pago: i.pago } }); }
      catch (e) { i.pago = !i.pago; this.tratarErro(e); }
    },
    async marcarTudo(pessoa) {
      const pago = !this.itensDe(pessoa).every((i) => i.pago);
      try {
        await api('/parcelas', { metodo: 'PATCH', corpo: { mes: this.mes, pessoa, pago } });
        this.itensDe(pessoa).forEach((i) => (i.pago = pago));
      } catch (e) { this.tratarErro(e); }
    },
    async alternarTransferencia() {
      const feita = !this.transferenciaFeita;
      this.transferenciaFeita = feita;
      try { await api('/transferencia', { metodo: 'POST', corpo: { mes: this.mes, feita } }); }
      catch (e) { this.transferenciaFeita = !feita; this.tratarErro(e); }
    },

    // ---------- nova despesa ----------
    abrirNova() {
      const anterior = this.form;
      this.form = formVazio(this.mes);
      // Lembra o último cartão usado — agiliza lançamentos em sequência
      this.form.origem = anterior.origem || '';
      this.modal = 'nova';
      this.$nextTick(() => document.getElementById('campo-descricao')?.focus());
    },
    get origensSugeridas() {
      return [...new Set([...this.sugestoes.origens, ...ORIGENS_PADRAO])];
    },
    get centrosSugeridos() {
      return [...new Set([...this.sugestoes.centros, 'CASA', 'MERCADO', 'CARRO', 'SAÚDE', 'LAZER'])];
    },
    get previa() {
      const f = this.form;
      const digitado = lerValor(f.valor);
      if (!digitado) return null;
      let n = 1, inicio = 1, porMes = digitado, total = digitado;
      if (f.tipo === 'parcelada') {
        n = Math.max(1, Number(f.numParcelas) || 1);
        inicio = Math.min(Math.max(1, Number(f.parcelaInicial) || 1), n);
        if (f.modoValor === 'parcela') { porMes = digitado; total = digitado * n; }
        else { total = digitado; porMes = Math.floor(digitado / n) + (digitado % n ? 1 : 0); }
      } else if (f.tipo === 'recorrente') {
        n = Math.max(1, Number(f.meses) || 1);
      }
      const qtd = f.tipo === 'parcelada' ? n - inicio + 1 : n;
      const pct = f.responsavel === 'Dividir' ? Number(f.pctAlan) : f.responsavel === 'Alan' ? 100 : 0;
      const alan = Math.round((porMes * pct) / 100);
      const fim = somarMeses(f.mesInicio, qtd - 1);
      return { total, porMes, alan, larissa: porMes - alan, qtd, n, inicio, fim, pct };
    },
    async salvarNova() {
      const f = this.form;
      const digitado = lerValor(f.valor);
      if (!f.descricao.trim()) return this.avisar('Informe a descrição.', 'erro');
      if (!digitado) return this.avisar('Informe o valor.', 'erro');
      let valorTotal = digitado, numParcelas = 1;
      if (f.tipo === 'parcelada') {
        numParcelas = Number(f.numParcelas);
        if (f.modoValor === 'parcela') valorTotal = digitado * numParcelas;
      } else if (f.tipo === 'recorrente') {
        numParcelas = Number(f.meses);
      }
      this.salvando = true;
      try {
        await api('/despesas', {
          metodo: 'POST',
          corpo: {
            descricao: f.descricao, tipo: f.tipo, valorTotal, numParcelas,
            parcelaInicial: Number(f.parcelaInicial), mesInicio: f.mesInicio,
            responsavel: f.responsavel, pctAlan: Number(f.pctAlan), pagoPor: f.pagoPor,
            centroCusto: f.centroCusto, origem: f.origem, observacao: f.observacao,
          },
        });
        this.modal = null;
        this.avisar('Despesa lançada!');
        await this.carregar();
      } catch (e) { this.tratarErro(e); }
      finally { this.salvando = false; }
    },

    // ---------- editar / excluir ----------
    abrirEditar(i) {
      this.alvo = i;
      this.edicao = {
        descricao: i.descricao, centroCusto: i.centroCusto, origem: i.origem, pagoPor: i.pagoPor,
        observacao: i.observacao || '', valor: centavosParaTexto(i.valor),
      };
      this.modal = 'editar';
    },
    async salvarEdicao() {
      const i = this.alvo, e = this.edicao;
      const novoValor = lerValor(e.valor);
      if (!novoValor) return this.avisar('Valor inválido.', 'erro');
      this.salvando = true;
      try {
        await api('/despesas', { metodo: 'PUT', corpo: { id: i.despesaId, descricao: e.descricao, centroCusto: e.centroCusto, origem: e.origem, pagoPor: e.pagoPor, observacao: e.observacao } });
        if (novoValor !== i.valor) await api('/parcelas', { metodo: 'PATCH', corpo: { id: i.id, valor: novoValor } });
        this.modal = null;
        this.avisar('Alterações salvas.');
        await this.carregar();
      } catch (err) { this.tratarErro(err); }
      finally { this.salvando = false; }
    },
    abrirExcluir(i) { this.alvo = i; this.modal = 'excluir'; },
    async excluir(modo) {
      this.salvando = true;
      try {
        await api('/despesas', { metodo: 'DELETE', corpo: { parcelaId: this.alvo.id, modo } });
        this.modal = null;
        this.avisar('Removido.');
        await this.carregar();
      } catch (e) { this.tratarErro(e); }
      finally { this.salvando = false; }
    },

    // ---------- importar planilha antiga ----------
    async importar() {
      this.salvando = true;
      this.importacao.resultado = '';
      try {
        const r = await api('/importar', { metodo: 'POST', corpo: { dados: this.importacao.texto.trim(), ano: this.importacao.ano } });
        this.importacao.resultado = `Importado: ${r.despesas} despesas, ${r.parcelas} lançamentos e ${r.transferencias} transferências.`;
        this.importacao.texto = '';
        await this.carregar();
      } catch (e) { this.tratarErro(e); }
      finally { this.salvando = false; }
    },

    // ---------- gráficos ----------
    desenharGraficos() {
      if (!this.analise || typeof Chart === 'undefined') return;
      const a = this.analise;
      Chart.defaults.font.family = 'Inter, system-ui, sans-serif';
      Chart.defaults.color = '#64748b';
      const moeda = (v) => brl(v);
      const tooltipMoeda = { callbacks: { label: (c) => ` ${c.dataset.label || c.label}: ${moeda(c.raw)}` } };
      const criar = (id, config) => {
        const el = document.getElementById(id);
        if (!el) return;
        graficos[id]?.destroy();
        graficos[id] = new Chart(el, config);
      };

      if (this.aba === 'analises') {
        criar('g-evolucao', {
          type: 'bar',
          data: {
            labels: a.evolucao.meses.map((m) => nomeMes(m, true)),
            datasets: ['Alan', 'Larissa'].map((p) => ({
              label: p, data: a.evolucao[p], backgroundColor: a.evolucao.meses.map((m) => (m === this.mes ? CORES[p] : CORES[p] + '99')),
              borderRadius: 6, stack: 's',
            })),
          },
          options: {
            maintainAspectRatio: false,
            plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } }, tooltip: tooltipMoeda },
            scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, ticks: { callback: (v) => 'R$ ' + (v / 100).toLocaleString('pt-BR') }, grid: { color: '#f1f5f9' } } },
          },
        });

        const centros = this.escopoCentro === 'mes'
          ? Object.values(a.centrosMes.reduce((acc, c) => { (acc[c.nome] ||= { nome: c.nome, valor: 0 }).valor += c.valor; return acc; }, {})).sort((x, y) => y.valor - x.valor)
          : a.centrosAno;
        criar('g-centros', {
          type: 'bar',
          data: { labels: centros.map((c) => c.nome), datasets: [{ label: 'Total', data: centros.map((c) => c.valor), backgroundColor: '#6366f1', borderRadius: 6, barThickness: 18 }] },
          options: {
            indexAxis: 'y', maintainAspectRatio: false,
            plugins: { legend: { display: false }, tooltip: tooltipMoeda },
            scales: { x: { ticks: { callback: (v) => 'R$ ' + (v / 100).toLocaleString('pt-BR') }, grid: { color: '#f1f5f9' } }, y: { grid: { display: false } } },
          },
        });

        criar('g-origens', {
          type: 'doughnut',
          data: { labels: a.origensMes.map((o) => o.nome), datasets: [{ data: a.origensMes.map((o) => o.valor), backgroundColor: PALETA, borderWidth: 3, borderColor: '#fff' }] },
          options: { maintainAspectRatio: false, cutout: '65%', plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } }, tooltip: tooltipMoeda } },
        });

        criar('g-divisao', {
          type: 'doughnut',
          data: { labels: ['Alan', 'Larissa'], datasets: [{ data: [this.totalDe('Alan'), this.totalDe('Larissa')], backgroundColor: [CORES.Alan, CORES.Larissa], borderWidth: 3, borderColor: '#fff' }] },
          options: { maintainAspectRatio: false, cutout: '65%', plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } }, tooltip: tooltipMoeda } },
        });
      }
    },
    trocarEscopoCentro(e) { this.escopoCentro = e; this.$nextTick(() => this.desenharGraficos()); },
    get totalComprometido() {
      return (this.analise?.compras || []).reduce((s, c) => s + (c.restante || 0), 0);
    },
  }));
});
