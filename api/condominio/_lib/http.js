import { createHmac, timingSafeEqual, createHash, scryptSync } from 'node:crypto';
import { garantirSchema, sql } from './db.js';

// Dois papéis, cada um com seu cookie: dá para estar logado como admin e como morador no mesmo aparelho.
export const PAPEIS = {
  morador: { cookie: 'cond_morador', env: 'COND_SENHA_HASH' },
  admin: { cookie: 'cond_admin', env: 'COND_ADMIN_HASH' },
};

function segredo() {
  const s = process.env.COND_SESSION_SECRET;
  if (!s || s.length < 16) throw erro(500, 'Falta a variável COND_SESSION_SECRET na Vercel.');
  return s;
}

const assinar = (texto) => createHmac('sha256', segredo()).update(texto).digest('base64url');

function iguais(a, b) {
  const ha = createHash('sha256').update(String(a)).digest();
  const hb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

/** Confere a senha contra um hash "scrypt$N$sal$hash" (gerado por scripts/gerar-hash-senha.mjs). */
export function conferirSenha(senha, guardado) {
  const [alg, n, sal, hash] = String(guardado || '').split('$');
  if (alg !== 'scrypt' || !sal || !hash) return false;
  const esperado = Buffer.from(hash, 'base64url');
  const h = scryptSync(String(senha), Buffer.from(sal, 'base64url'), esperado.length, { N: Number(n), r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return h.length === esperado.length && timingSafeEqual(h, esperado);
}

/** lembrar = true → 180 dias; false → cookie de sessão (validade máxima de 12h). */
export function criarCookie(papel, lembrar) {
  const segundos = lembrar ? 180 * 86400 : 12 * 3600;
  const expira = Date.now() + segundos * 1000;
  const corpo = `${expira}.${papel}`;
  const base = `${PAPEIS[papel].cookie}=${corpo}.${assinar(corpo)}; Path=/; HttpOnly; Secure; SameSite=Lax`;
  return lembrar ? `${base}; Max-Age=${segundos}` : base;
}

export const cookieSair = (papel) => `${PAPEIS[papel].cookie}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

/** O papel precisa estar dentro do token assinado: um token de morador nunca vale como admin. */
export function temSessao(req, papel) {
  const par = String(req.headers.cookie || '').split(';').map((c) => c.trim())
    .find((c) => c.startsWith(`${PAPEIS[papel].cookie}=`));
  if (!par) return false;
  const [expira, quem, assinatura] = par.slice(PAPEIS[papel].cookie.length + 1).split('.');
  if (!expira || quem !== papel || !assinatura || Number(expira) < Date.now()) return false;
  return iguais(assinatura, assinar(`${expira}.${quem}`));
}

export function ipDe(req) {
  return String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '?').split(',')[0].trim();
}

export function erro(status, mensagem) {
  const e = new Error(mensagem);
  e.status = status;
  return e;
}

/**
 * Envolve um handler. papeis = quem pode chamar (ex.: ['admin'] ou ['morador','admin']); [] = público.
 * Escritas exigem JSON (proteção extra contra CSRF).
 */
export function rota(handlers, { papeis = [] } = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const h = handlers[req.method];
      if (!h) return res.status(405).json({ erro: 'Método não permitido.' });
      if (req.method !== 'GET' && !String(req.headers['content-type'] || '').includes('application/json')) {
        return res.status(415).json({ erro: 'Envie JSON.' });
      }
      req.admin = temSessao(req, 'admin');
      req.morador = temSessao(req, 'morador');
      if (papeis.length && !papeis.some((p) => req[p])) return res.status(401).json({ erro: 'Faça login novamente.' });
      await garantirSchema();
      await h(req, res);
    } catch (e) {
      const status = e.status || 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) res.status(status).json({ erro: status === 500 ? (e.publico || 'Erro no servidor. Tente de novo.') : e.message });
    }
  };
}

export { sql };
