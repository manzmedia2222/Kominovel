// Cloudflare Pages Function: dynamic Open Graph metadata for KomiNovel reader URLs.
// Handles /reader/:workId and /reader/:workId/:chapterId.
// The normal SPA response is preserved; only server-delivered metadata is personalized.

const PROJECT_ID = "manzcodewebsite";
const FIREBASE_API_KEY = "AIzaSyDmAEREMEbxAFFBXGzwC25C6_Fty_3x7h0";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function safeImageUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function field(fields, name) {
  const item = fields?.[name];
  if (!item) return "";
  if (item.stringValue !== undefined) return item.stringValue;
  if (item.booleanValue !== undefined) return item.booleanValue;
  return "";
}

function setMeta(html, key, value, attribute = "property") {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tag = new RegExp(
    `<meta\\s+${attribute}=["']${escapedKey}["']\\s+content=["'][^"']*["']\\s*\\/?>`,
    "i"
  );
  const replacement = `<meta ${attribute}="${key}" content="${escapeHtml(value)}">`;
  if (tag.test(html)) return html.replace(tag, replacement);
  return html.replace(/<\\/head>/i, `${replacement}\n</head>`);
}

function setCanonical(html, url) {
  const tag = /<link\s+rel=["']canonical["']\s+href=["'][^"']*["']\s*\/?>/i;
  const replacement = `<link rel="canonical" href="${escapeHtml(url)}">`;
  if (tag.test(html)) return html.replace(tag, replacement);
  return html.replace(/<\\/head>/i, `${replacement}\n</head>`);
}

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  const parts = url.pathname.split("/").filter(Boolean);

  // Only personalize reader pages. All other routes use the normal static response.
  if (parts[0] !== "reader" || !parts[1]) return context.next();

  let workId;
  try {
    workId = decodeURIComponent(parts[1]);
  } catch {
    return context.next();
  }

  const originalResponse = await context.next();
  const fallbackResponse = originalResponse.clone();
  const contentType = originalResponse.headers.get("content-type") || "";
  if (!originalResponse.ok || !contentType.includes("text/html")) return originalResponse;

  try {
    const endpoint = new URL(
      `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/works/${encodeURIComponent(workId)}`
    );
    endpoint.searchParams.set("key", FIREBASE_API_KEY);
    // Request only public fields needed for a share card.
    for (const path of ["title", "teaser", "type", "coverURL", "status", "takedown.active"]) {
      endpoint.searchParams.append("mask.fieldPaths", path);
    }

    const dbResponse = await fetch(endpoint.toString(), {
      headers: { "Accept": "application/json" },
      cf: { cacheTtl: 60, cacheEverything: true }
    });
    if (!dbResponse.ok) return originalResponse;

    const document = await dbResponse.json();
    const fields = document.fields || {};
    const title = String(field(fields, "title") || "Karya KomiNovel").trim();
    const teaser = String(field(fields, "teaser") || "Baca komik dan novel gratis di KomiNovel.").trim();
    const type = String(field(fields, "type") || "komik").toLowerCase();
    const status = String(field(fields, "status") || "").toLowerCase();
    const takedown = fields.takedown?.mapValue?.fields?.active?.booleanValue === true;
    const cover = safeImageUrl(field(fields, "coverURL"));

    // Do not expose a preview for unpublished or removed works.
    if ((status && status !== "publish") || takedown) return originalResponse;

    const kind = type === "novel" ? "Novel" : "Komik";
    const pageTitle = `${title} — ${kind} di KomiNovel`;
    const description = teaser.slice(0, 240);
    const shareUrl = `${url.origin}${url.pathname}`;

    let html = await originalResponse.text();
    html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(pageTitle)}</title>`);

    const metas = [
      ["og:site_name", "KomiNovel"],
      ["og:title", pageTitle],
      ["og:description", description],
      ["og:type", "article"],
      ["og:url", shareUrl],
      ["og:image", cover || "https://i.ibb.co.com/7DBm1h9/22b66074-36e7-4f22-b25a-ba0b91e39454.jpg"],
      ["og:image:secure_url", cover || "https://i.ibb.co.com/7DBm1h9/22b66074-36e7-4f22-b25a-ba0b91e39454.jpg"],
      ["og:image:alt", `Cover ${kind}: ${title}`],
      ["twitter:card", "summary_large_image", "name"],
      ["twitter:title", pageTitle, "name"],
      ["twitter:description", description, "name"],
      ["twitter:image", cover || "https://i.ibb.co.com/7DBm1h9/22b66074-36e7-4f22-b25a-ba0b91e39454.jpg", "name"],
      ["description", description, "name"]
    ];
    for (const [key, value, attribute] of metas) {
      html = setMeta(html, key, value, attribute || "property");
    }
    html = setCanonical(html, shareUrl);

    const headers = new Headers(originalResponse.headers);
    headers.set("content-type", "text/html; charset=utf-8");
    // Avoid serving a stale card for a different work ID.
    headers.set("cache-control", "public, max-age=60, s-maxage=60");
    return new Response(html, {
      status: originalResponse.status,
      statusText: originalResponse.statusText,
      headers
    });
  } catch (error) {
    // A preview failure must never prevent the actual KomiNovel page from loading.
    return fallbackResponse;
  }
}
