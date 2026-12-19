
const PROJECT_ID = "manzcodewebsite";
const FIREBASE_API_KEY = "AIzaSyDmAEREMEbxAFFBXGzwC25C6_Fty3_7x7h0";

const FALLBACK_IMAGE =
  "https://i.ibb.co.com/7DBm1h9/22b66074-36e7-4f22-b25a-ba0b91e39454.jpg";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function safeImageUrl(value) {
  try {
    const parsed = new URL(String(value || ""));
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return "";
    }
    return parsed.href;
  } catch {
    return "";
  }
}

function getField(fields, name) {
  const item = fields?.[name];
  if (!item) return "";

  if (item.stringValue !== undefined) return item.stringValue;
  if (item.booleanValue !== undefined) return item.booleanValue;

  return "";
}

function setMeta(html, key, value, attribute = "property") {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const pattern = new RegExp(
    `<meta\\s+${attribute}=["']${escapedKey}["']\\s+content=["'][^"']*["']\\s*\\/?>`,
    "i"
  );

  const replacement =
    `<meta ${attribute}="${key}" content="${escapeHtml(value)}">`;

  if (pattern.test(html)) {
    return html.replace(pattern, replacement);
  }

  return html.replace(
    /<\/head>/i,
    `${replacement}\n</head>`
  );
}

function setCanonical(html, url) {
  const pattern =
    /<link\s+rel=["']canonical["']\s+href=["'][^"']*["']\s*\/?>/i;

  const replacement =
    `<link rel="canonical" href="${escapeHtml(url)}">`;

  if (pattern.test(html)) {
    return html.replace(pattern, replacement);
  }

  return html.replace(
    /<\/head>/i,
    `${replacement}\n</head>`
  );
}

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);

  // Hanya menangani halaman reader KomiNovel.
  const parts = url.pathname.split("/").filter(Boolean);

  if (parts[0] !== "reader" || !parts[1]) {
    return context.next();
  }

  let workId;

  try {
    workId = decodeURIComponent(parts[1]);
  } catch {
    return context.next();
  }

  const originalResponse = await context.next();
  const fallbackResponse = originalResponse.clone();

  const contentType =
    originalResponse.headers.get("content-type") || "";

  if (
    !originalResponse.ok ||
    !contentType.includes("text/html")
  ) {
    return originalResponse;
  }

  try {
    // Mengambil data karya langsung dari Firestore.
    const endpoint = new URL(
      `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/works/${encodeURIComponent(workId)}`
    );

    endpoint.searchParams.set("key", FIREBASE_API_KEY);

    const fieldsToRead = [
      "title",
      "teaser",
      "type",
      "coverURL",
      "status",
      "takedown.active"
    ];

    for (const field of fieldsToRead) {
      endpoint.searchParams.append("mask.fieldPaths", field);
    }

    const dbResponse = await fetch(endpoint.toString(), {
      headers: {
        Accept: "application/json"
      },
      cf: {
        cacheTtl: 60,
        cacheEverything: true
      }
    });

    if (!dbResponse.ok) {
      return fallbackResponse;
    }

    const document = await dbResponse.json();
    const fields = document.fields || {};

    // Mengambil informasi karya.
    const title = String(
      getField(fields, "title") || "Karya KomiNovel"
    ).trim();

    const teaser = String(
      getField(fields, "teaser") ||
      "Baca komik dan novel gratis di KomiNovel."
    ).trim();

    const type = String(
      getField(fields, "type") || "komik"
    ).toLowerCase();

    const status = String(
      getField(fields, "status") || ""
    ).toLowerCase();

    const takedown =
      fields.takedown?.mapValue?.fields?.active?.booleanValue === true;

    const cover = safeImageUrl(
      getField(fields, "coverURL")
    );

    // Jangan tampilkan preview karya yang tidak dipublikasikan.
    if (
      (status && status !== "publish") ||
      takedown
    ) {
      return fallbackResponse;
    }

    const kind = type === "novel" ? "Novel" : "Komik";

    const pageTitle =
      `${title} — ${kind} di KomiNovel`;

    const description = teaser.slice(0, 240);

    // URL Open Graph mempertahankan query unik (?s=...)
    // agar preview yang dibagikan dapat menggunakan URL berbeda.
    const shareUrl = url.href;

    // Canonical tidak menggunakan query unik.
    const canonicalUrl = `${url.origin}${url.pathname}`;

    const imageUrl = cover || FALLBACK_IMAGE;

    let html = await originalResponse.text();

    // Judul halaman.
    html = html.replace(
      /<title>[\s\S]*?<\/title>/i,
      `<title>${escapeHtml(pageTitle)}</title>`
    );

    // Metadata Open Graph dan Twitter.
    const metadata = [
      ["og:site_name", "KomiNovel"],
      ["og:title", pageTitle],
      ["og:description", description],
      ["og:type", "article"],
      ["og:url", shareUrl],
      ["og:image", imageUrl],
      ["og:image:secure_url", imageUrl],
      ["og:image:alt", `Cover ${kind}: ${title}`],

      ["twitter:card", "summary_large_image", "name"],
      ["twitter:title", pageTitle, "name"],
      ["twitter:description", description, "name"],
      ["twitter:image", imageUrl, "name"],

      ["description", description, "name"]
    ];

    for (const [key, value, attribute] of metadata) {
      html = setMeta(
        html,
        key,
        value,
        attribute || "property"
      );
    }

    html = setCanonical(html, canonicalUrl);

    // Pastikan HTML dikirim dengan metadata yang sudah diperbarui.
    const headers = new Headers(originalResponse.headers);

    headers.set(
      "content-type",
      "text/html; charset=utf-8"
    );

    headers.set(
      "cache-control",
      "public, max-age=60, s-maxage=60"
    );

    return new Response(html, {
      status: originalResponse.status,
      statusText: originalResponse.statusText,
      headers
    });

  } catch (error) {
    // Jika preview gagal diproses, website tetap bisa dibuka.
    return fallbackResponse;
  }
}
