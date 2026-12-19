// Cloudflare Pages Function: preview link per karya (cover + teaser saja)
// Crawler (WhatsApp/Telegram/FB/dll) menerima halaman mini berisi meta tag saja agar cepat.
const PROJECT = 'manzcodewebsite';
const API_KEY = 'AIzaSyDmAEREMEbxAFFBXGzwC25C6_Fty_3x7h0';
const BOT = /whatsapp|telegrambot|facebookexternalhit|facebot|twitterbot|discordbot|slackbot|linkedinbot|skypeuripreview|viber|line|pinterest|redditbot|googlebot|bingbot|embedly|vkshare|signal|preview/i;

const esc = s => String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const fv = f => (f && f.stringValue) || '';

export async function onRequest(context) {
  const { request, next, params } = context;
  const ua = request.headers.get('user-agent') || '';
  if (!BOT.test(ua)) return next();

  try {
    const workId = [].concat(params.path || [])[0];
    if (!workId || !/^[A-Za-z0-9_-]{5,60}$/.test(workId)) return next();

    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    const api = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/works/${workId}?key=${API_KEY}`;
    const r = await fetch(api, { signal: ctrl.signal, cf: { cacheTtl: 600, cacheEverything: true } });
    clearTimeout(t);
    if (!r.ok) return next();
    const f = (await r.json()).fields || {};

    const type = fv(f.type) === 'novel' ? 'Novel' : 'Komik';
    const title = `${fv(f.title) || 'KomiNovel'} - ${type} di KomiNovel`;
    const teaser = (fv(f.teaser) || 'Baca di KomiNovel').trim().slice(0, 200);
    const cover = fv(f.coverURL) || fv(f.bannerURL);
    const origin = new URL(request.url).origin;
    const pageUrl = `${origin}/reader/${workId}`;

    const html = `<!doctype html><html lang="id"><head><meta charset="utf-8">
<title>${esc(title)}</title>
<meta property="og:site_name" content="KomiNovel">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(teaser)}">
<meta property="og:url" content="${esc(pageUrl)}">
${cover ? `<meta property="og:image" content="${esc(cover)}">
<meta property="og:image:secure_url" content="${esc(cover)}">
<meta property="og:image:alt" content="Cover ${esc(fv(f.title))}">
<meta name="twitter:image" content="${esc(cover)}">` : ''}
<meta name="twitter:card" content="${cover ? 'summary_large_image' : 'summary'}">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(teaser)}">
<meta name="description" content="${esc(teaser)}">
</head><body><a href="${esc(pageUrl)}">${esc(title)}</a></body></html>`;
    return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });
  } catch (e) { return next(); }
}
