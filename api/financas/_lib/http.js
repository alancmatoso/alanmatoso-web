import { createHmac, timingSafeEqual, createHash } from 'node:crypto';
import { garantirSchema } from './db.js';

const COOKIE = 'gc_sessao';

function segredo() {
  // Se FINANCAS_SEGREDO não existir, deriva da senha + banco.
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

/**
 * lembrar = true → sessão de 180 dias (fica logado no aparelho).
 * lembrar = false → cookie de sessão: some ao fechar o navegador (validade máxima de 12h).
 */
export function criarCookieSessao(lembrar = true) {
  const segundos = lembrar ? 180 * 86400 : 12 * 3600;
  const expira = Date.now() + segundos * 1000;
  const token = `${expira}.${assinar(String(expira))}`;
  const base = `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict`;
  return lembrar ? `${base}; Max-Age=${segundos}` : base;
}

export const cookieSair = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

export function sessaoValida(req) {
  const bruto = req.headers.cookie || '';
  const par = bruto.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
  if (!par) return false;
  const [expira, assinatura] = par.slice(COOKIE.length + 1).split('.');
  if (!expira || !assinatura) return false;
  if (Number(expira) < Date.now()) return false;
  return iguais(assinatura, assinar(expira));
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
      if (!publico && !sessaoValida(req)) return res.status(401).json({ erro: 'Faça login novamente.' });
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
