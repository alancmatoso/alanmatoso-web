// Gera o GOOGLE_REFRESH_TOKEN (uma vez só) com a conta Google dona da pasta do condomínio.
// Uso (PowerShell):
//   $env:GOOGLE_CLIENT_ID="..."; $env:GOOGLE_CLIENT_SECRET="..."; node scripts/google-auth.mjs
// Abre o navegador, você autoriza, e o token aparece no terminal.
import http from 'node:http';
import { exec } from 'node:child_process';

const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: segredo } = process.env;
if (!id || !segredo) {
  console.error('Defina GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET antes (veja LEIAME-condominio.md).');
  process.exit(1);
}
const PORTA = 53682;
const redirect = `http://127.0.0.1:${PORTA}/`;
const escopos = ['https://www.googleapis.com/auth/drive', 'https://www.googleapis.com/auth/spreadsheets'];
const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
  client_id: id, redirect_uri: redirect, response_type: 'code', scope: escopos.join(' '),
  access_type: 'offline', prompt: 'consent',
});

const servidor = http.createServer(async (req, res) => {
  const code = new URL(req.url, redirect).searchParams.get('code');
  if (!code) { res.end('Sem código.'); return; }
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: id, client_secret: segredo, redirect_uri: redirect, grant_type: 'authorization_code' }),
  });
  const j = await r.json();
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  if (!j.refresh_token) {
    res.end('Não veio refresh_token. Veja o terminal.');
    console.error(j);
  } else {
    res.end('Pronto! Pode fechar esta aba e voltar ao terminal.');
    console.log('\nGOOGLE_REFRESH_TOKEN=\n' + j.refresh_token + '\n');
  }
  servidor.close();
});
servidor.listen(PORTA, '127.0.0.1', () => {
  console.log('Abrindo o navegador. Se não abrir, copie este link:\n' + url + '\n');
  const abrir = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(abrir);
});
