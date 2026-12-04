import { sql } from './_lib/db.js';
import { rota, sessaoValida, criarCookieSessao, cookieSair, iguais, ipDe, erro } from './_lib/http.js';

const MAX_FALHAS = 5;
const JANELA_MIN = 15;

export default rota({
  GET: async (req, res) => {
    res.json({ logado: sessaoValida(req) });
  },

  POST: async (req, res) => {
    const { acao, usuario, senha, lembrar } = req.body || {};

    if (acao === 'sair') {
      res.setHeader('Set-Cookie', cookieSair);
      return res.json({ ok: true });
    }
    if (acao !== 'entrar') throw erro(400, 'Ação inválida.');

    const usuarioOk = process.env.FINANCAS_USUARIO;
    const senhaOk = process.env.FINANCAS_SENHA;
    if (!usuarioOk || !senhaOk) throw erro(500, 'Login não configurado: crie FINANCAS_USUARIO e FINANCAS_SENHA na Vercel.');

    const ip = ipDe(req);
    const [{ n }] = await sql`
      select count(*)::int as n from fin_login_falhas
      where ip = ${ip} and criado_em > now() - interval '15 minutes'`;
    if (n >= MAX_FALHAS) throw erro(429, `Muitas tentativas. Espere ${JANELA_MIN} minutos.`);

    const certo = iguais(String(usuario || '').trim().toLowerCase(), usuarioOk.trim().toLowerCase()) & iguais(String(senha || ''), senhaOk);
    if (!certo) {
      await sql`insert into fin_login_falhas (ip) values (${ip})`;
      await sql`delete from fin_login_falhas where criado_em < now() - interval '1 day'`;
      throw erro(401, 'Usuário ou senha incorretos.');
    }

    await sql`delete from fin_login_falhas where ip = ${ip}`;
    res.setHeader('Set-Cookie', criarCookieSessao(lembrar !== false));
    res.json({ ok: true });
  },
}, { publico: true });
