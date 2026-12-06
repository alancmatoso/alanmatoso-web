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

const Comum = { brl, nomeMes, mesLongo, mesTitulo, fimDoMes, dm, br, rotuloCentro, corCentro };
