// Cloudflare Pages Function: preview link per karya (cover + teaser saja)
const PROJECT = 'manzcodewebsite';
const API_KEY = 'AIzaSyDmAEREMEbxAFFBXGzwC25C6_Fty_3x7h0';

const esc = s => String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const fv = f => f && (f.stringValue ?? '');

export async function onRequest(context) {
  const { request, next, params } = context;
  const res = await next(); // index.html (SPA fallback)
  try {
    const parts = [].concat(params.path || []);
    const workId = parts[0];
    if (!workId || !/^[A-Za-z0-9_-]{5,60}$/.test(workId)) return res;

    const api = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/works/${workId}?key=${API_KEY}`;
    const r = await fetch(api, { cf: { cacheTtl: 300, cacheEverything: true } });
    if (!r.ok) return res;
    const f = (await r.json()).fields || {};
    if (fv(f.status) === 'nonpublish') { /* tetap tampilkan cover & teaser */ }

    const title = fv(f.title) || 'KomiNovel';
    const teaser = (fv(f.teaser) || 'Baca di KomiNovel').trim().slice(0, 200); // teaser saja, tanpa sinopsis
    const cover = fv(f.coverURL) || fv(f.bannerURL);
    const url = new URL(request.url); const pageUrl = `${url.origin}/reader/${workId}`;
    const type = fv(f.type) === 'novel' ? 'Novel' : 'Komik';

    const setC = v => ({ element(e) { e.setAttribute('content', v); } });
    let rw = new HTMLRewriter()
      .on('meta[property="og:title"]', setC(`${title} - ${type} di KomiNovel`))
      .on('meta[name="twitter:title"]', setC(`${title} - ${type} di KomiNovel`))
      .on('meta[property="og:description"]', setC(teaser))
      .on('meta[name="twitter:description"]', setC(teaser))
      .on('meta[property="og:url"]', setC(pageUrl))
      .on('meta[property="og:type"]', setC('article'))
      .on('title', { element(e) { e.setInnerContent(`${title} - KomiNovel`); } });
    if (cover) {
      rw = rw
        .on('meta[property="og:image"]', setC(cover))
        .on('meta[property="og:image:secure_url"]', setC(cover))
        .on('meta[name="twitter:image"]', setC(cover))
        .on('meta[property="og:image:alt"]', setC(`Cover ${title}`))
        .on('meta[property="og:image:type"]', { element(e) { e.remove(); } });
    }
    const out = rw.transform(res);
    const h = new Headers(out.headers); h.set('Cache-Control', 'public, max-age=300');
    return new Response(out.body, { status: 200, headers: h });
  } catch (e) { return res; }
}
