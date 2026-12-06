import { rota, sql, criarCookie, cookieSair, conferirSenha, ipDe, erro, PAPEIS } from './_lib/http.js';

const MAX_FALHAS = 8;

export default rota({
  // GET ?papel=morador|admin → está logado?
  GET: async (req, res) => {
    const papel = req.query?.papel === 'admin' ? 'admin' : 'morador';
    res.json({ logado: !!req[papel] || (papel === 'morador' && req.admin) });
  },

  POST: async (req, res) => {
    const { acao, senha, lembrar } = req.body || {};
    const papel = req.body?.papel === 'admin' ? 'admin' : 'morador';

    if (acao === 'sair') {
      res.setHeader('Set-Cookie', cookieSair(papel));
      return res.json({ ok: true });
    }
    if (acao !== 'entrar') throw erro(400, 'Ação inválida.');

    const ip = ipDe(req);
    const [{ n }] = await sql`select count(*)::int as n from cond_login_falhas
      where ip = ${ip} and criado_em > now() - interval '15 minutes'`;
    if (n >= MAX_FALHAS) throw erro(429, 'Muitas tentativas. Espere 15 minutos.');

    const hash = process.env[PAPEIS[papel].env];
    if (!hash) throw erro(500, `Falta a variável ${PAPEIS[papel].env} na Vercel.`);
    if (!conferirSenha(String(senha || ''), hash)) {
      await sql`insert into cond_login_falhas (ip) values (${ip})`;
      await sql`delete from cond_login_falhas where criado_em < now() - interval '1 day'`;
      throw erro(401, 'Senha incorreta.');
    }
    await sql`delete from cond_login_falhas where ip = ${ip}`;
    res.setHeader('Set-Cookie', criarCookie(papel, !!lembrar));
    res.json({ ok: true });
  },
});
