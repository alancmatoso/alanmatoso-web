import { sql } from './_lib/db.js';
import { rota, criarCookieSessao, cookieSair, conferirSenha, gerarHashSenha, ipDe, erro } from './_lib/http.js';

const MAX_FALHAS = 5;
const JANELA_MIN = 15;

async function dadosDe(nome) {
  const [u] = await sql`select usuario, nome, trocar_senha as "trocarSenha" from fin_usuarios where nome = ${nome}`;
  return u || null;
}

export default rota({
  GET: async (req, res) => {
    const usuario = req.eu ? await dadosDe(req.eu) : null;
    res.json({ logado: !!usuario, usuario });
  },

  POST: async (req, res) => {
    const { acao, usuario, senha, lembrar, senhaAtual, novaSenha } = req.body || {};

    if (acao === 'sair') {
      res.setHeader('Set-Cookie', cookieSair);
      return res.json({ ok: true });
    }

    // Troca de senha de quem está logado
    if (acao === 'senha') {
      if (!req.eu) throw erro(401, 'Faça login novamente.');
      const nova = String(novaSenha || '');
      if (nova.length < 6) throw erro(400, 'A nova senha precisa ter pelo menos 6 caracteres.');
      if (nova.length > 100) throw erro(400, 'Senha longa demais.');
      const [u] = await sql`select senha_hash from fin_usuarios where nome = ${req.eu}`;
      if (!u || !conferirSenha(String(senhaAtual || ''), u.senha_hash)) throw erro(400, 'A senha atual está incorreta.');
      if (conferirSenha(nova, u.senha_hash)) throw erro(400, 'A nova senha precisa ser diferente da atual.');
      await sql`update fin_usuarios set senha_hash = ${gerarHashSenha(nova)}, trocar_senha = false, atualizado_em = now()
                where nome = ${req.eu}`;
      return res.json({ ok: true });
    }

    if (acao !== 'entrar') throw erro(400, 'Ação inválida.');

    const ip = ipDe(req);
    const [{ n }] = await sql`
      select count(*)::int as n from fin_login_falhas
      where ip = ${ip} and criado_em > now() - interval '15 minutes'`;
    if (n >= MAX_FALHAS) throw erro(429, `Muitas tentativas. Espere ${JANELA_MIN} minutos.`);

    const login = String(usuario || '').trim().toLowerCase();
    const [u] = await sql`select nome, senha_hash, trocar_senha as "trocarSenha" from fin_usuarios where usuario = ${login}`;
    // Confere a senha mesmo sem usuário, para não revelar quais usuários existem pelo tempo de resposta
    const certo = conferirSenha(String(senha || ''), u?.senha_hash || 'scrypt$16384$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA') && !!u;
    if (!certo) {
      await sql`insert into fin_login_falhas (ip) values (${ip})`;
      await sql`delete from fin_login_falhas where criado_em < now() - interval '1 day'`;
      throw erro(401, 'Usuário ou senha incorretos.');
    }

    await sql`delete from fin_login_falhas where ip = ${ip}`;
    res.setHeader('Set-Cookie', criarCookieSessao(u.nome, lembrar !== false));
    res.json({ ok: true, usuario: { usuario: login, nome: u.nome, trocarSenha: u.trocarSenha } });
  },
}, { publico: true });
