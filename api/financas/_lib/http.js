import { createHmac, timingSafeEqual, createHash, scryptSync, randomBytes } from 'node:crypto';
import { garantirSchema } from './db.js';

const COOKIE = 'gc_sessao';

function segredo() {
  // Se FINANCAS_SEGREDO não existir, deriva da variável antiga FINANCAS_SENHA + banco.
  // Trocar a senha derruba todas as sessões abertas.
  const s = process.env.FINANCAS_SEGREDO ||
    createHash('sha256').update(`gc|${process.env.FINANCAS_SENHA || ''}|${process.env.DATABASE_URL || process.env.POSTGRES_URL || ''}`).digest('hex');
  return s;
}

function assinar(texto) {
  return createHmac('sha256', segredo()).update(texto).digest('base64url');
}

export function iguais(a, b) {
  const ha = createHash('sha256').update(String(a)).digest();
  const hb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

export const PESSOAS_VALIDAS = ['Alan', 'Larissa'];

/** Senha → "scrypt$N$sal$hash" */
export function gerarHashSenha(senha) {
  const N = 16384;
  const sal = randomBytes(16);
  const h = scryptSync(String(senha), sal, 32, { N, r: 8, p: 1 });
  return `scrypt$${N}$${sal.toString('base64url')}$${h.toString('base64url')}`;
}

export function conferirSenha(senha, guardado) {
  const [alg, n, sal, hash] = String(guardado || '').split('$');
  if (alg !== 'scrypt' || !sal || !hash) return false;
  const esperado = Buffer.from(hash, 'base64url');
  const h = scryptSync(String(senha), Buffer.from(sal, 'base64url'), esperado.length, { N: Number(n), r: 8, p: 1 });
  return h.length === esperado.length && timingSafeEqual(h, esperado);
}

/**
 * A sessão guarda quem entrou (Alan ou Larissa).
 * lembrar = true → sessão de 180 dias (fica logado no aparelho).
 * lembrar = false → cookie de sessão: some ao fechar o navegador (validade máxima de 12h).
 */
export function criarCookieSessao(nome, lembrar = true) {
  const segundos = lembrar ? 180 * 86400 : 12 * 3600;
  const expira = Date.now() + segundos * 1000;
  const corpo = `${expira}.${nome}`;
  const token = `${corpo}.${assinar(corpo)}`;
  const base = `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict`;
  return lembrar ? `${base}; Max-Age=${segundos}` : base;
}

export const cookieSair = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

/** Devolve quem está logado ('Alan' | 'Larissa') ou null. Sessões antigas (sem nome) deixam de valer. */
export function sessaoValida(req) {
  const bruto = req.headers.cookie || '';
  const par = bruto.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
  if (!par) return null;
  const [expira, nome, assinatura] = par.slice(COOKIE.length + 1).split('.');
  if (!expira || !nome || !assinatura) return null;
  if (!PESSOAS_VALIDAS.includes(nome)) return null;
  if (Number(expira) < Date.now()) return null;
  return iguais(assinatura, assinar(`${expira}.${nome}`)) ? nome : null;
}

export function ipDe(req) {
  return String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '?').split(',')[0].trim();
}

/**
 * Envolve um handler: trata erros, exige login (a menos que publico=true),
 * exige JSON em escritas (proteção extra contra CSRF) e garante o schema.
 */
export function rota(handlers, { publico = false } = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const h = handlers[req.method];
      if (!h) return res.status(405).json({ erro: 'Método não permitido.' });
      if (req.method !== 'GET' && !String(req.headers['content-type'] || '').includes('application/json')) {
        return res.status(415).json({ erro: 'Envie JSON.' });
      }
      req.eu = sessaoValida(req); // 'Alan' | 'Larissa' | null
      if (!publico && !req.eu) return res.status(401).json({ erro: 'Faça login novamente.' });
      await garantirSchema();
      await h(req, res);
    } catch (e) {
      const status = e.status || 500;
      if (status === 500) console.error(e);
      res.status(status).json({ erro: status === 500 ? 'Erro no servidor. Tente de novo.' : e.message });
    }
  };
}

export function erro(status, mensagem) {
  const e = new Error(mensagem);
  e.status = status;
  return e;
}
