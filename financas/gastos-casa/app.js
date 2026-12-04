// Gastos da Casa — front-end (Alpine.js + Chart.js)
const API = '/api/financas';
const NOMES_MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const ORIGENS_PADRAO = ['Cartão Nubank', 'Cartão Santander', 'Cartão Itaú', 'Débito Auto', 'Boleto', 'Pix'];
const CORES = { Alan: '#3b82f6', Larissa: '#ec4899' };
const PALETA = ['#6366f1', '#14b8a6', '#f59e0b', '#ef4444', '#8b5cf6', '#22c55e', '#0ea5e9', '#f97316', '#64748b', '#d946ef'];

// Gráficos ficam fora do estado reativo do Alpine
const graficos = {};
let promptInstalar = null; // evento do Android para instalar (fora do Alpine)

function temaInicial() {
  try { const t = localStorage.getItem('gc_tema'); if (t === 'escuro' || t === 'claro') return t; } catch {}
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro';
}
function aplicarTema(t) {
  document.documentElement.classList.toggle('dark', t === 'escuro');
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', t === 'escuro' ? '#0b1120' : '#4f46e5');
}
const TIPOS = { parcelada: 'Parcelado', recorrente: 'Fixo mensal', unica: 'À vista' };
const somar = (arr, f = (x) => x.valor) => arr.reduce((s, x) => s + (f(x) || 0), 0);
function agrupar(linhas, chave) {
  const m = {};
  for (const l of linhas) { const k = l[chave]; (m[k] ||= { nome: k, valor: 0, Alan: 0, Larissa: 0 }); m[k].valor += l.valor; m[k][l.pessoa] += l.valor; }
  return Object.values(m).sort((a, b) => b.valor - a.valor);
}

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
    login: { usuario: '', senha: '', erro: '', enviando: false, lembrar: true },
    tema: temaInicial(),
    // PWA
    online: navigator.onLine,
    instalado: window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true,
    ehIOS: /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),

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
    anPeriodo: 'mes', // mes | ano
    anPerfil: 'Casa', // Casa | Alan | Larissa
    parcPerfil: 'Casa',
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
    brl, nomeMes, somarMesesF: somarMeses,

    async init() {
      aplicarTema(this.tema);
      this.prepararPWA();
      try {
        const r = await api('/auth');
        this.logado = r.logado;
        if (this.logado) await this.carregar();
        // Atalho do ícone do app: "Nova despesa"
        if (this.logado && new URLSearchParams(location.search).has('nova')) {
          history.replaceState(null, '', location.pathname);
          this.abrirNova();
        }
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
        await api('/auth', { metodo: 'POST', corpo: { acao: 'entrar', usuario: this.login.usuario, senha: this.login.senha, lembrar: this.login.lembrar } });
        // Pede ao navegador para salvar usuário e senha (Chrome/Edge/Android)
        try {
          if (window.PasswordCredential && navigator.credentials) {
            await navigator.credentials.store(new PasswordCredential({ id: this.login.usuario, password: this.login.senha, name: 'Gastos da Casa' }));
          }
        } catch {}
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
        this._ultimaCarga = Date.now();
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

    // ---------- PWA ----------
    prepararPWA() {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/financas/gastos-casa/sw.js', { scope: '/financas/gastos-casa/' }).catch(() => {});
      }
      window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); promptInstalar = e; });
      window.addEventListener('appinstalled', () => { this.instalado = true; promptInstalar = null; this.avisar('App instalado! 🎉'); });
      window.addEventListener('online', () => { this.online = true; if (this.logado) this.carregar(); });
      window.addEventListener('offline', () => { this.online = false; });
      // Ao voltar para o app depois de um tempo, atualiza os dados
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.logado && Date.now() - (this._ultimaCarga || 0) > 60_000) this.carregar();
      });
    },
    async instalarApp() {
      if (promptInstalar) {
        this.modal = null;
        promptInstalar.prompt();
        await promptInstalar.userChoice.catch(() => {});
        promptInstalar = null;
      } else {
        this.modal = 'instalar';
      }
    },

    // ---------- tema ----------
    alternarTema() {
      this.tema = this.tema === 'escuro' ? 'claro' : 'escuro';
      aplicarTema(this.tema);
      try { localStorage.setItem('gc_tema', this.tema); } catch {}
      this.$nextTick(() => this.desenharGraficos());
    },

    // ---------- análises (tudo calculado aqui a partir das linhas somadas) ----------
    get anLinhas() {
      const p = this.anPerfil;
      return (this.analise?.linhas || []).filter((l) => p === 'Casa' || l.pessoa === p);
    },
    get anMeses() {
      // Mês: 6 para trás e 6 para frente. Ano: jan a dez.
      if (this.anPeriodo === 'ano') {
        const ano = this.mes.slice(0, 4);
        return Array.from({ length: 12 }, (_, i) => `${ano}-${String(i + 1).padStart(2, '0')}`);
      }
      return Array.from({ length: 13 }, (_, i) => somarMeses(this.mes, i - 6));
    },
    get anEscopo() {
      // linhas do período escolhido (o mês atual ou o ano todo)
      const ano = this.mes.slice(0, 4);
      return this.anLinhas.filter((l) => (this.anPeriodo === 'mes' ? l.mes === this.mes : l.mes.startsWith(ano)));
    },
    totalNoMes(m) { return somar(this.anLinhas.filter((l) => l.mes === m)); },
    get anResumo() {
      const escopo = this.anEscopo;
      const total = somar(escopo);
      const pago = somar(escopo, (l) => l.pago);
      const qtd = somar(escopo, (l) => l.qtd);
      if (this.anPeriodo === 'mes') {
        const anterior = this.totalNoMes(somarMeses(this.mes, -1));
        const ult6 = [1, 2, 3, 4, 5, 6].map((n) => this.totalNoMes(somarMeses(this.mes, -n))).filter((v) => v > 0);
        const media = ult6.length ? Math.round(ult6.reduce((a, b) => a + b, 0) / ult6.length) : 0;
        const proximo = this.totalNoMes(somarMeses(this.mes, 1));
        return { total, pago, qtd, anterior, media, proximo,
          varAnterior: anterior ? Math.round(((total - anterior) / anterior) * 100) : null,
          varMedia: media ? Math.round(((total - media) / media) * 100) : null };
      }
      const porMes = this.anMeses.map((m) => ({ m, v: this.totalNoMes(m) }));
      const comGasto = porMes.filter((x) => x.v > 0);
      const maior = comGasto.reduce((a, b) => (b.v > (a?.v || 0) ? b : a), null);
      const futuro = somar(porMes.filter((x) => x.m > this.mes), (x) => x.v);
      return { total, pago, qtd, media: comGasto.length ? Math.round(total / comGasto.length) : 0, maior, futuro };
    },
    get anCentros() { return agrupar(this.anEscopo, 'centro'); },
    get anOrigens() { return agrupar(this.anEscopo, 'origem'); },
    get anTipos() { return agrupar(this.anEscopo.map((l) => ({ ...l, tipoNome: TIPOS[l.tipo] || l.tipo })), 'tipoNome'); },
    get anMaiores() {
      // Maiores despesas do mês aberto (soma as duas partes quando é Casa)
      const p = this.anPerfil;
      const m = {};
      for (const i of this.itens) {
        if (p !== 'Casa' && i.pessoa !== p) continue;
        (m[i.despesaId] ||= { ...i, valor: 0 }).valor += i.valor;
      }
      return Object.values(m).sort((a, b) => b.valor - a.valor).slice(0, 8);
    },
    pctDe(v, total) { return total ? Math.round((v / total) * 100) : 0; },
    variacao(v) {
      if (v === null || v === undefined) return '—';
      return (v > 0 ? '▲ ' : v < 0 ? '▼ ' : '') + Math.abs(v) + '%';
    },
    corPerfil(p = this.anPerfil) { return p === 'Alan' ? CORES.Alan : p === 'Larissa' ? CORES.Larissa : '#6366f1'; },
    mudarAnalise(campo, valor) { this[campo] = valor; this.$nextTick(() => this.desenharGraficos()); },

    // ---------- parcelamentos por pessoa ----------
    get parcLista() {
      const p = this.parcPerfil;
      return (this.analise?.compras || [])
        .map((c) => ({
          ...c,
          meuRestante: p === 'Casa' ? c.restante : c['restante' + p] || 0,
          meuMes: p === 'Casa' ? c.valorMes : c['valorMes' + p] || 0,
        }))
        .filter((c) => c.meuRestante > 0);
    },
    get parcTotais() {
      const l = this.parcLista;
      return { restante: somar(l, (c) => c.meuRestante), mes: somar(l, (c) => c.meuMes), qtd: l.length };
    },
    rotuloDivisao(c) {
      if (c.responsavel !== 'Dividir') return c.responsavel;
      return `Dividido ${c.pctAlan}/${100 - c.pctAlan}`;
    },

    // ---------- gráficos ----------
    desenharGraficos() {
      if (!this.analise || typeof Chart === 'undefined' || this.aba !== 'analises') return;
      const escuro = this.tema === 'escuro';
      const corGrade = escuro ? '#1e293b' : '#f1f5f9';
      const corBorda = escuro ? '#0f172a' : '#ffffff';
      Chart.defaults.font.family = 'Inter, system-ui, sans-serif';
      Chart.defaults.color = escuro ? '#94a3b8' : '#64748b';
      const eixoMoeda = { ticks: { callback: (v) => 'R$ ' + (v / 100).toLocaleString('pt-BR') }, grid: { color: corGrade } };
      const tooltip = { callbacks: { label: (c) => ` ${c.dataset.label || c.label}: ${brl(c.raw)}` } };
      const legenda = { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } };
      const criar = (id, config) => {
        const el = document.getElementById(id);
        if (!el) return;
        graficos[id]?.destroy();
        graficos[id] = new Chart(el, config);
      };
      const perfil = this.anPerfil;
      const pessoas = perfil === 'Casa' ? ['Alan', 'Larissa'] : [perfil];
      const meses = this.anMeses;

      // Evolução
      criar('g-evolucao', {
        type: 'bar',
        data: {
          labels: meses.map((m) => nomeMes(m, true)),
          datasets: pessoas.map((p) => ({
            label: p,
            data: meses.map((m) => somar(this.anLinhas.filter((l) => l.mes === m && l.pessoa === p))),
            backgroundColor: meses.map((m) => (m === this.mes ? CORES[p] : CORES[p] + (m > this.mes ? '40' : '99'))),
            borderRadius: 6, stack: 's',
          })),
        },
        options: {
          maintainAspectRatio: false,
          plugins: { legend: { ...legenda, display: pessoas.length > 1 }, tooltip },
          scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, ...eixoMoeda } },
        },
      });

      // Centros de custo (empilhado por pessoa quando é Casa)
      const centros = this.anCentros.slice(0, 10);
      criar('g-centros', {
        type: 'bar',
        data: {
          labels: centros.map((c) => c.nome),
          datasets: pessoas.map((p) => ({ label: p, data: centros.map((c) => c[p]), backgroundColor: CORES[p], borderRadius: 4, barThickness: 16, stack: 's' })),
        },
        options: {
          indexAxis: 'y', maintainAspectRatio: false,
          plugins: { legend: { ...legenda, display: pessoas.length > 1 }, tooltip },
          scales: { x: { stacked: true, ...eixoMoeda }, y: { stacked: true, grid: { display: false } } },
        },
      });

      const rosca = (id, lista, cores) => criar(id, {
        type: 'doughnut',
        data: { labels: lista.map((o) => o.nome), datasets: [{ data: lista.map((o) => o.valor), backgroundColor: cores || PALETA, borderWidth: 3, borderColor: corBorda }] },
        options: { maintainAspectRatio: false, cutout: '65%', plugins: { legend: legenda, tooltip } },
      });
      rosca('g-origens', this.anOrigens);
      rosca('g-tipos', this.anTipos, ['#6366f1', '#14b8a6', '#f59e0b']);
      if (perfil === 'Casa') {
        rosca('g-divisao', ['Alan', 'Larissa'].map((p) => ({ nome: p, valor: somar(this.anEscopo.filter((l) => l.pessoa === p)) })), [CORES.Alan, CORES.Larissa]);
      }
    },
  }));
});
