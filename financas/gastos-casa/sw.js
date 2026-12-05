// Service worker do Gastos da Casa.
// - Tela (HTML/JS): rede primeiro, cópia guardada se estiver sem internet.
// - Bibliotecas e fontes (CDN): usa a cópia guardada e atualiza em segundo plano.
// - Dados (/api): nunca guardados — sempre vêm do servidor.
const VERSAO = 'gc-v2';
const BASE = '/financas/gastos-casa/';
const ESSENCIAIS = [
  BASE,
  BASE + 'app.js',
  BASE + 'manifest.webmanifest',
  BASE + 'icones/icone-192.png',
  BASE + 'icones/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ESSENCIAIS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n.startsWith('gc-') && n !== VERSAO).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.pathname.startsWith('/api/')) return; // dados: só rede

  const mesmaOrigem = url.origin === self.location.origin;
  if (mesmaOrigem && url.pathname.startsWith(BASE)) {
    // Rede primeiro (pega atualizações na hora); sem internet, usa a cópia
    e.respondWith(
      fetch(req)
        .then((r) => {
          if (r.ok) { const copia = r.clone(); caches.open(VERSAO).then((c) => c.put(req, copia)); }
          return r;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match(BASE)))
    );
    return;
  }

  const cdn = ['cdn.tailwindcss.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];
  if (cdn.includes(url.hostname)) {
    e.respondWith(
      caches.open(VERSAO).then(async (c) => {
        const guardada = await c.match(req);
        const daRede = fetch(req)
          .then((r) => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; })
          .catch(() => guardada);
        return guardada || daRede;
      })
    );
  }
});
