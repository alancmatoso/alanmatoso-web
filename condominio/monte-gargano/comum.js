// Funções comuns ao painel dos moradores e ao admin.
const MESES_PT = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

async function api(url, corpo) {
  const r = await fetch(url, corpo ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo), credentials: 'same-origin' } : { credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.erro || `Erro ${r.status}`); e.status = r.status; throw e; }
  return j;
}
const brl = (c) => ((c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const nomeMes = (mes) => (mes ? MESES_PT[Number(mes.slice(5, 7)) - 1] : '');
const mesLongo = (mes) => (mes ? `${nomeMes(mes).toLowerCase()}/${mes.slice(0, 4)}` : '');
const mesTitulo = (mes) => (mes ? `${nomeMes(mes)}/${mes.slice(0, 4)}` : '—');
const fimDoMes = (mes) => { if (!mes) return ''; const [a, m] = mes.split('-').map(Number); return `${new Date(a, m, 0).getDate()}/${String(m).padStart(2, '0')}`; };
const dm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const br = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const ROTULOS = { 'Energia': 'Energia (Energisa)', 'Água': 'Água (CAGEPA)' };
const rotuloCentro = (c) => ROTULOS[c] || c;
const CORES = { Limpeza: '#4338ca', Melhorias: '#6366f1', 'Água': '#0ea5e9', Energia: '#f59e0b', 'Manutenção': '#a855f7', Outros: '#94a3b8' };
const corCentro = (c) => CORES[c] || '#818cf8';

function registrarSW(base) {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register(base + 'sw.js', { scope: base }).catch(() => {});
}

/** Foto → JPEG de até 1800 px (cabe no limite de envio); PDF vai como está. */
async function prepararArquivo(f) {
  const ler = (blob) => new Promise((ok, falha) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = falha; r.readAsDataURL(blob); });
  if (f.type === 'application/pdf') {
    if (f.size > 3 * 1024 * 1024) throw new Error(`${f.name}: PDF grande demais (máx. 3 MB).`);
    return { nome: f.name, tipo: f.type, base64: await ler(f) };
  }
  if (!f.type.startsWith('image/')) throw new Error(`${f.name}: envie foto ou PDF.`);
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
    return { nome: f.name, tipo: 'image/jpeg', base64: await ler(blob) };
  } catch {
    if (f.size > 3 * 1024 * 1024) throw new Error(`${f.name}: imagem grande demais.`);
    return { nome: f.name, tipo: f.type, base64: await ler(f) };
  }
}

// ---------------- Instalar no aparelho ----------------
let conviteNavegador = null; // Android, Chrome e Edge: abre a instalação direto
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); conviteNavegador = e; });

const PASSOS_INSTALAR = {
  ios: {
    titulo: 'Instalar no iPhone ou iPad',
    passos: ['Toque em Compartilhar (quadrado com a seta para cima). Se não aparecer, toque antes nos três pontinhos.', 'Escolha “Adicionar à Tela de Início”.', 'Toque em “Adicionar”.'],
    nota: 'Se abriu pelo WhatsApp, abra antes esta página no Safari.',
  },
  android: {
    titulo: 'Instalar no Android',
    passos: ['Toque no menu do navegador (três pontinhos).', 'Escolha “Instalar app” ou “Adicionar à tela inicial”.', 'Confirme em “Instalar”.'],
    nota: 'Se abriu pelo WhatsApp, abra antes esta página no Chrome.',
  },
  computador: {
    titulo: 'Instalar no computador',
    passos: ['No Chrome ou no Edge, clique no ícone de instalar, no fim da barra de endereço.', 'Confirme em “Instalar”.'],
    nota: 'No Safari do Mac: menu Arquivo, “Adicionar ao Dock”.',
  },
};
function sistema() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  return /Android/.test(ua) ? 'android' : 'computador';
}
/** O iPhone não deixa o site abrir a instalação: mostramos o passo a passo. */
function ajudaInstalar() {
  const { titulo, passos, nota } = PASSOS_INSTALAR[sistema()];
  const d = document.createElement('dialog');
  d.className = 'ajuda-instalar';
  const el = (tag, texto, pai = d) => { const x = document.createElement(tag); x.textContent = texto; pai.append(x); return x; };
  el('h2', titulo);
  const ol = el('ol', '');
  passos.forEach((p) => el('li', p, ol));
  el('p', nota);
  el('button', 'Entendi').onclick = () => d.close();
  d.addEventListener('click', (ev) => { if (ev.target === d) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
}

const Instalacao = {
  instalado: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
  convidar: !localStorage.getItem('mg-sem-convite'),
  dispensarConvite() { this.convidar = false; localStorage.setItem('mg-sem-convite', '1'); },
  async instalar() {
    if (!conviteNavegador) return ajudaInstalar();
    const c = conviteNavegador;
    conviteNavegador = null; // cada convite só pode ser usado uma vez
    c.prompt();
    if ((await c.userChoice).outcome === 'accepted') this.instalado = true;
  },
};

const Comum = { ...Instalacao, brl, nomeMes, mesLongo, mesTitulo, fimDoMes, dm, br, rotuloCentro, corCentro };
