// Acesso ao Google Drive e Sheets com a conta do Alan (OAuth2 + refresh token).
// Conta pessoal do Gmail: service account não tem cota para subir arquivos, por isso OAuth.
import { erro } from './http.js';

export const PASTAS = {
  raiz: '1uLfNvyVw3OXTUBaqmRSD3ciVSVfi3EQ7',
  comprovantes: '17XN11Uf0lts_rLJjJJ3aGM_v6i2T70rV',
  extratos: '1nJezhNHcWaZ4SGumozCNO80FdiQezWO0',
};
export const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
export const ABA_LANC = 'Lançamentos';
export const ABA_RESUMO = 'Resumo mensal';

const FOLDER = 'application/vnd.google-apps.folder';
let token = null;

export const googleConfigurado = () =>
  !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REFRESH_TOKEN);

async function accessToken() {
  if (token && token.expira > Date.now() + 60_000) return token.valor;
  if (!googleConfigurado()) throw erro(503, 'Google Drive ainda não configurado (faltam GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REFRESH_TOKEN).');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      refresh_token: process.env.GOOGLE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  });
  const j = await r.json();
  if (!r.ok) {
    console.error('google token', j);
    throw erro(502, `O Google recusou o acesso (${j.error || r.status}${j.error_description ? ': ' + j.error_description : ''}). Confira GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REFRESH_TOKEN.`);
  }
  token = { valor: j.access_token, expira: Date.now() + j.expires_in * 1000 };
  return token.valor;
}

/** fetch autenticado; devolve JSON (ou a Response crua com bruto=true). */
export async function g(url, { metodo = 'GET', corpo, headers = {}, bruto = false } = {}) {
  const r = await fetch(url, {
    method: metodo,
    headers: {
      authorization: `Bearer ${await accessToken()}`,
      ...(corpo && !(corpo instanceof Uint8Array) && typeof corpo !== 'string' ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: corpo && !(corpo instanceof Uint8Array) && typeof corpo !== 'string' ? JSON.stringify(corpo) : corpo,
  });
  if (bruto) return r;
  const texto = await r.text();
  const j = texto ? JSON.parse(texto) : {};
  if (!r.ok) {
    console.error('google', metodo, url, r.status, texto.slice(0, 500));
    throw erro(502, `Erro do Google (${r.status}): ${j.error?.message || 'tente de novo'}`);
  }
  return j;
}

const DRIVE = 'https://www.googleapis.com/drive/v3';
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/** Procura uma pasta pelo nome dentro de outra; cria se não existir. */
export async function pastaFilha(pai, nome) {
  const q = `'${pai}' in parents and name = '${esc(nome)}' and mimeType = '${FOLDER}' and trashed = false`;
  const j = await g(`${DRIVE}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5`);
  if (j.files?.length) return j.files[0].id;
  const nova = await g(`${DRIVE}/files?fields=id`, { metodo: 'POST', corpo: { name: nome, mimeType: FOLDER, parents: [pai] } });
  return nova.id;
}

/** Procura um item pelo nome dentro de uma pasta, sem criar nada. Devolve o id ou null. */
export async function acharNaPasta(pai, nome) {
  const q = `'${pai}' in parents and name = '${esc(nome)}' and trashed = false`;
  const j = await g(`${DRIVE}/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=5`);
  return j.files?.[0]?.id || null;
}

export async function arquivosDaPasta(pasta) {
  const q = `'${pasta}' in parents and trashed = false`;
  const j = await g(`${DRIVE}/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType,createdTime)&orderBy=createdTime&pageSize=1000`);
  return j.files || [];
}

export const nomePastaMes = (mes) => `${mes.slice(5, 7)}_${MESES[Number(mes.slice(5, 7)) - 1]}`;

/** 01 - Comprovantes / AAAA / MM_Mês / 01_Recebimentos | 02_Pagamentos */
export async function pastaComprovantes(mes, tipo) {
  const ano = await pastaFilha(PASTAS.comprovantes, mes.slice(0, 4));
  const m = await pastaFilha(ano, nomePastaMes(mes));
  return pastaFilha(m, tipo === 'Entrada' ? '01_Recebimentos' : '02_Pagamentos');
}

export async function nomesNaPasta(pasta) {
  const q = `'${pasta}' in parents and trashed = false`;
  const j = await g(`${DRIVE}/files?q=${encodeURIComponent(q)}&fields=files(name)&pageSize=1000`);
  return new Set((j.files || []).map((f) => f.name));
}

/** Acrescenta _02, _03… se o nome já existe na pasta. */
export function nomeLivre(base, ext, existentes) {
  let nome = `${base}.${ext}`;
  for (let i = 2; existentes.has(nome); i++) nome = `${base}_${String(i).padStart(2, '0')}.${ext}`;
  existentes.add(nome);
  return nome;
}

export async function subirArquivo(pasta, nome, mimeType, bytes) {
  const limite = `cond${Date.now()}${Math.random().toString(36).slice(2)}`;
  const meta = JSON.stringify({ name: nome, parents: [pasta] });
  const corpo = Buffer.concat([
    Buffer.from(`--${limite}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${limite}\r\ncontent-type: ${mimeType}\r\n\r\n`),
    bytes,
    Buffer.from(`\r\n--${limite}--`),
  ]);
  return g('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', {
    metodo: 'POST', corpo: new Uint8Array(corpo), headers: { 'content-type': `multipart/related; boundary=${limite}` },
  });
}

export async function apagarArquivo(id) {
  // Vai para a lixeira (recuperável), não apaga de vez.
  await g(`${DRIVE}/files/${id}`, { metodo: 'PATCH', corpo: { trashed: true } });
}

export const linkDrive = (id) => `https://drive.google.com/file/d/${id}/view`;

/** Miniatura de um arquivo do Drive (imagem ou PDF) para o app mostrar sem o morador ter acesso ao Drive. */
export async function miniatura(id, tamanho = 1200) {
  const meta = await g(`${DRIVE}/files/${id}?fields=thumbnailLink,mimeType`);
  if (meta.thumbnailLink) {
    const r = await g(meta.thumbnailLink.replace(/=s\d+$/, `=s${tamanho}`), { bruto: true });
    if (r.ok) return { tipo: r.headers.get('content-type') || 'image/jpeg', bytes: Buffer.from(await r.arrayBuffer()) };
  }
  if (String(meta.mimeType).startsWith('image/')) {
    const r = await g(`${DRIVE}/files/${id}?alt=media`, { bruto: true });
    if (r.ok) return { tipo: meta.mimeType, bytes: Buffer.from(await r.arrayBuffer()) };
  }
  return null;
}

const TIPOS_ABRIR = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

/** Arquivo original (foto ou PDF) para abrir inteiro. Devolve null se for grande demais para a Vercel ou de outro tipo. */
export async function original(id) {
  const meta = await g(`${DRIVE}/files/${id}?fields=mimeType,size`);
  if (!TIPOS_ABRIR.includes(meta.mimeType) || Number(meta.size) > 4 * 1024 * 1024) return null;
  const r = await g(`${DRIVE}/files/${id}?alt=media`, { bruto: true });
  return r.ok ? { tipo: meta.mimeType, bytes: Buffer.from(await r.arrayBuffer()) } : null;
}

// ---------------- Planilha ----------------
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const faixa = (aba, r) => encodeURIComponent(`'${aba}'!${r}`);

export async function lerFaixa(sheetId, aba, r, render = 'FORMULA') {
  const j = await g(`${SHEETS}/${sheetId}/values/${faixa(aba, r)}?valueRenderOption=${render}&dateTimeRenderOption=FORMATTED_STRING`);
  return j.values || [];
}

/** Acrescenta uma linha na aba Lançamentos; devolve o número da linha. */
export async function acrescentarLinha(sheetId, linha) {
  const j = await g(`${SHEETS}/${sheetId}/values/${faixa(ABA_LANC, 'A:G')}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
    metodo: 'POST', corpo: { values: [linha] },
  });
  const m = /![A-Z]+(\d+)/.exec(j.updates?.updatedRange || '');
  return m ? Number(m[1]) : null;
}

export async function escreverFaixa(sheetId, aba, r, valores) {
  return g(`${SHEETS}/${sheetId}/values/${faixa(aba, r)}?valueInputOption=USER_ENTERED`, { metodo: 'PUT', corpo: { values: valores } });
}

export async function limparFaixa(sheetId, aba, r) {
  return g(`${SHEETS}/${sheetId}/values/${faixa(aba, r)}:clear`, { metodo: 'POST', corpo: {} });
}

/** Copia a formatação da primeira linha de um bloco para as linhas seguintes. linha começa em 1. */
export async function repetirFormato(sheetId, aba, linha, quantas, colunas) {
  const j = await g(`${SHEETS}/${sheetId}?fields=sheets.properties(sheetId,title)`);
  const gid = j.sheets.find((s) => s.properties.title === aba).properties.sheetId;
  const bloco = (n) => ({ sheetId: gid, startRowIndex: linha - 1, endRowIndex: linha - 1 + n, startColumnIndex: 0, endColumnIndex: colunas });
  await g(`${SHEETS}/${sheetId}:batchUpdate`, {
    metodo: 'POST', corpo: { requests: [{ copyPaste: { source: bloco(1), destination: bloco(quantas), pasteType: 'PASTE_FORMAT' } }] },
  });
}

/** Cria a planilha de um ano novo copiando a do ano anterior (mesma estrutura e formatação). */
export async function copiarPlanilha(sheetIdAnterior, ano) {
  return g(`${DRIVE}/files/${sheetIdAnterior}/copy?fields=id`, {
    metodo: 'POST', corpo: { name: `Controle Financeiro Monte Gargano ${ano}`, parents: [PASTAS.extratos] },
  });
}
