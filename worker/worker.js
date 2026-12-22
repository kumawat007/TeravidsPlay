/**
 * TeravidsPlay — Production Cloudflare Worker: Streaming Proxy + Resolver + 24/7 Webhook Engine
 *
 * Capabilities:
 * 1. Multi-Engine TeraBox Resolver (/api/resolve): Iteraplay Edge + direct terabox.app/share/list + shorturlinfo fallback.
 * 2. High-Speed Byte-Range Streaming Proxy (/?url=...): Full 206 Partial Content, CORS *,
 *    dynamic HLS M3U8 rewriting, ISP-block bypass (Stream-Only Mode — no attachment downloads).
 * 3. Legacy /dl/:surl Redirect Route: Converts any legacy download links into direct TeravidsPlay streams.
 * 4. 24/7 Serverless Telegram Bot Webhook (/webhook) guarded by ENABLE_WORKER_BOT.
 */

const DEFAULT_PLAYER_URL = "https://teravidsplayer.vercel.app";
const DEFAULT_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

// Strictly allowed TeraBox domains & CDN hosts (SSRF & Open-Proxy Prevention)
const ALLOWED_TERABOX_HOSTS = [
  "terabox.com",
  "terabox.app",
  "teraboxapp.com",
  "1024tera.com",
  "1024terabox.com",
  "1024tera.co",
  "1024terabox.co",
  "tera1024.com",
  "4funbox.com",
  "mirrobox.com",
  "mirrorbox.com",
  "nephobox.com",
  "freeterabox.com",
  "teraboxlink.com",
  "terasharelink.com",
  "terasharefile.com",
  "terafileshare.com",
  "teraboxurl.com",
  "teraboxshare.com",
  "teraboxsharefile.com",
  "terabox.fun",
  "terabox.link",
  "terabox.me",
  "terabox.club",
  "teraboxdl.com",
  "terabox1.com",
  "teraboxpage.com",
  "1024terabox.app",
  "teraboxfileshare.com",
  "terashareus.com",
  "1024tenbox.com",
  "1024teradl.com",
  "teraboxlinks.com",
  "teraboxfast.com",
  "tibibox.com",
  "momerybox.com",
  "memorybox.com",
  "tribox.com",
  "dubox.com",
  "diskwala.com",
  "diskwala.net",
  "diskwala-secure-dl.com",
  "udapi.diskwala.com",
  "tn1.diskwala.com",
  "bdydns.com",
  "baidu.com",
  "baidupcs.com",
  "teraboxcdn.com",
  "bcebos.com",
  "bdycdn.com",
  "jomodns.com",
  "terastaticc.com",
  "terabox.net",
  "1024tera.net",
  "iteraplay.in",
  "iteraplay.com",
  "playterabox.com",
  "cloudflarestorage.com",
  "qzz.io",
  "cdniteraplay.qzz.io",
  "replit.dev",
  "replit.app",
  "repl.co",
  "catbox.moe",
  "files.catbox.moe",
  "litter.catbox.moe",
  "litterbox.catbox.moe",
  "qu.ax",
  "uguu.se",
  "pixeldrain.com",
  "pixeldrain.net",
  "pixeldrain.biz",
  "pixeldrain.dev",
  "pixeldrain.nl",
  "pixeldrain.tech",
  "imgbasket.com",
  "archive.org",
  "r2.dev",
  "b-cdn.net",
  "teravidsplayer.vercel.app",
  "vercel.app",
  "workers.dev",
  "proxyking.workers.dev",
];

// Public URL shorteners allowed for single-chain safe expansion
const ALLOWED_SHORTENERS = [
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "cutt.ly",
  "dub.sh",
  "t.ly",
  "rb.gy",
  "is.gd",
  "v.gd",
  "shorturl.at",
  "tiny.cc",
  "ow.ly",
  "rebrand.ly",
  "s.id",
];

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Range, Content-Type, Authorization, User-Agent, Accept",
  "X-Content-Type-Options": "nosniff",
};

function hostMatchesList(hostname, list) {
  const host = (hostname || "").toLowerCase().trim();
  if (!host) return false;
  if (
    /^(\d{1,3}\.){3}\d{1,3}$/.test(host) ||
    host === "localhost" ||
    host.includes("[") ||
    host.includes(":")
  ) {
    return false;
  }
  return list.some((allowed) => host === allowed || host.endsWith("." + allowed));
}

function hasSafeUrlPortAndNoCredentials(u) {
  if (!u) return false;
  if (u.username || u.password) return false;
  if (u.port && u.port !== "80" && u.port !== "443") return false;
  return true;
}

function isAllowedProxyUrl(urlString) {
  if (!urlString) return false;
  try {
    const u = new URL(urlString);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    if (!hasSafeUrlPortAndNoCredentials(u)) return false;
    return hostMatchesList(u.hostname, ALLOWED_TERABOX_HOSTS);
  } catch (e) {
    return false;
  }
}

function isTeraBoxOrShortenerUrl(urlString) {
  if (!urlString) return false;
  try {
    const u = new URL(urlString);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    if (!hasSafeUrlPortAndNoCredentials(u)) return false;
    return (
      hostMatchesList(u.hostname, ALLOWED_TERABOX_HOSTS) ||
      hostMatchesList(u.hostname, ALLOWED_SHORTENERS)
    );
  } catch (e) {
    return false;
  }
}

function isShortenerUrl(urlString) {
  try {
    const u = new URL(urlString);
    return hostMatchesList(u.hostname, ALLOWED_SHORTENERS);
  } catch (e) {
    return false;
  }
}

/**
 * Extracts the first TeraBox, DiskWala, or shortener URL from text AND Telegram entities.
 * Also normalizes scheme-less recognized domains (e.g. terabox.com/s/...).
 */
function extractTeraBoxUrl(msg) {
  const hits = [];
  const rawText = (msg.text || msg.caption || "").replace(/[\u200B-\u200D\uFEFF]+/g, "");
  const cleanTrim = (s) => (s || "").replace(/[).,;:!?'\]}]+$/, "").trim();

  const urlRegex = /https?:\/\/[^\s<>"']+/g;
  let m;
  while ((m = urlRegex.exec(rawText)) !== null) {
    hits.push({ pos: m.index, url: cleanTrim(m[0]) });
  }

  const schemeLessRegex = /(?:^|[\s(])((?:www\.)?[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\/[^\s<>"']+)/g;
  while ((m = schemeLessRegex.exec(rawText)) !== null) {
    const cleaned = cleanTrim(m[1]);
    if (!/^https?:\/\//i.test(cleaned)) {
      hits.push({ pos: m.index, url: "https://" + cleaned });
    }
  }

  const entities = [...(msg.entities || []), ...(msg.caption_entities || [])];
  for (const ent of entities) {
    if (ent && ent.url) {
      hits.push({ pos: Number(ent.offset || 0), url: cleanTrim(ent.url) });
    }
  }

  hits.sort((a, b) => a.pos - b.pos);
  for (const h of hits) {
    if (isTeraBoxOrShortenerUrl(h.url)) {
      return h.url;
    }
  }
  return null;
}

/**
 * Expands allowed URL shorteners safely (up to 5 hops with 4s per-hop timeout).
 */
async function expandShortUrl(rawUrl) {
  let current = rawUrl;
  for (let hop = 0; hop < 5; hop++) {
    if (!isShortenerUrl(current)) break;
    try {
      const resp = await fetchWithTimeout(
        current,
        {
          method: "HEAD",
          headers: { "User-Agent": DEFAULT_UA },
          redirect: "manual",
        },
        4000
      );
      let loc = resp.headers.get("Location");
      try { await resp.body?.cancel(); } catch (e) {}
      if (!loc && (resp.status === 405 || resp.status >= 400)) {
        const getResp = await fetchWithTimeout(
          current,
          {
            method: "GET",
            headers: { "User-Agent": DEFAULT_UA },
            redirect: "manual",
          },
          4000
        );
        loc = getResp.headers.get("Location");
        try { await getResp.body?.cancel(); } catch (e) {}
      }
      if (!loc) break;
      const nextUrl = new URL(loc, current).toString();
      if (!isTeraBoxOrShortenerUrl(nextUrl)) break;
      current = nextUrl;
    } catch (e) {
      break;
    }
  }
  return current;
}

function isDiskWalaUrl(urlString) {
  try {
    const u = new URL(urlString);
    return hostMatchesList(u.hostname, ["diskwala.com"]);
  } catch (e) {
    return false;
  }
}

function parseDiskWalaId(input) {
  const str = (input || "").trim();
  const pathMatch = str.match(/\/(?:app|share|v|d|f)\/([a-fA-F0-9]{24})/i);
  if (pathMatch) return pathMatch[1];
  const hexMatch = str.match(/\b([a-fA-F0-9]{24})\b/);
  return hexMatch ? hexMatch[1] : null;
}

function extractSharePath(input) {
  const str = (input || "").trim();
  if (!str) return "";
  try {
    const u = new URL(str);
    return (u.searchParams.get("path") || u.searchParams.get("dir") || "").trim();
  } catch (e) {
    const m = str.match(/[?&](?:path|dir)=([^&#]+)/i);
    if (m) {
      try {
        return decodeURIComponent(m[1]).trim();
      } catch (err) {
        return m[1].trim();
      }
    }
    return "";
  }
}

function cleanSharePwd(raw = "") {
  const s = String(raw || "").replace(/\s+/g, "").trim();
  return /^[A-Za-z0-9_-]{1,16}$/.test(s) ? s : "";
}

function extractSharePwdFromInput(input = "") {
  const str = String(input || "").trim();
  if (!str) return "";
  try {
    const u = new URL(str);
    for (const key of ["pwd", "password", "passcode", "code"]) {
      const val = cleanSharePwd(u.searchParams.get(key) || "");
      if (val) return val;
    }
    if (u.hash && u.hash.length > 1) {
      const hParams = new URLSearchParams(u.hash.replace(/^#/, ""));
      for (const key of ["pwd", "password", "passcode", "code"]) {
        const val = cleanSharePwd(hParams.get(key) || "");
        if (val) return val;
      }
    }
  } catch (e) {
    const m = str.match(/[?&#](?:pwd|password|passcode|code)=([A-Za-z0-9_-]{1,16})/i);
    if (m && m[1]) return cleanSharePwd(m[1]);
  }
  return "";
}

function extractMessagePasscode(msg = {}) {
  const text = String(msg?.text || msg?.caption || "").replace(/https?:\/\/[^\s<>"']+/g, " ");
  const m = text.match(/(?:pass(?:word|code|port)?|pwd|extraction\s*code|extract\s*code|code)\s*[:=\-]?\s*([A-Za-z0-9_-]{2,16})\b/i);
  return m && m[1] ? cleanSharePwd(m[1]) : "";
}

/**
 * Extracts raw token, normalized TeraBox share (/s/1...) + shorturl (?surl=...), and folder path.
 * Properly strips the leading '1' from 23+ char share IDs (even with '-' or '_'),
 * while preserving genuine 22-char query tokens that happen to begin with '1'.
 */
function parseSurlTokens(input) {
  let str = (input || "").trim();
  if (/^https?:\/+/i.test(str)) {
    str = str.replace(/^https?:\/+/i, "https://");
  }
  if (
    isImgBasketUrl(str) ||
    isPixeldrainUrl(str) ||
    isCatboxAlbumUrl(str) ||
    isDiskWalaUrl(str) ||
    isDirectMediaUrl(str)
  ) {
    return null;
  }
  let rawToken = "";

  const pathMatch = str.match(/\/(?:s|v)\/([a-zA-Z0-9_-]+)/);
  const queryMatch = str.match(/[?&](?:surl|v|s)=([a-zA-Z0-9_-]+)/);

  const cameFromPath = Boolean(pathMatch);
  const cameFromQuery = !cameFromPath && Boolean(queryMatch);

  if (pathMatch) {
    rawToken = pathMatch[1];
  } else if (queryMatch) {
    rawToken = queryMatch[1];
  } else if (/^[a-zA-Z0-9_-]{6,}$/.test(str)) {
    rawToken = str;
  } else {
    return null;
  }

  if (!rawToken) return null;

  const hasAddedOnePrefix = rawToken.startsWith("1") && rawToken.length >= 23;
  const shareToken = hasAddedOnePrefix
    ? rawToken
    : (cameFromQuery || !rawToken.startsWith("1") ? "1" + rawToken : rawToken);
  const shortToken = hasAddedOnePrefix ? rawToken.slice(1) : rawToken;
  const dirPath = extractSharePath(str);
  const pwd = extractSharePwdFromInput(str);

  return { rawToken, shareToken, shortToken, dirPath, pwd };
}

function formatBytes(bytes) {
  try {
    let size = Number(bytes);
    if (!size || size <= 0) return "Unknown Size";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let i = 0;
    while (size >= 1024 && i < units.length - 1) {
      size /= 1024;
      i++;
    }
    return `${size.toFixed(1)} ${units[i]}`;
  } catch (e) {
    return "Unknown Size";
  }
}

function getContextualHeaders(targetUrl, env = {}) {
  let referer = "https://www.terabox.com/";
  let origin = "https://www.terabox.com";
  let authHeader = "";
  try {
    const host = new URL(targetUrl).hostname.toLowerCase();
    if (
      hostMatchesList(host, [
        "replit.dev",
        "replit.app",
        "repl.co",
        "iteraplay.in",
        "iteraplay.com",
        "qzz.io",
        "pterabox.com",
      ])
    ) {
      referer = "https://iteraplay.in/";
      origin = "https://iteraplay.in";
    } else if (hostMatchesList(host, ["terabox.app"])) {
      referer = "https://www.terabox.app/";
      origin = "https://www.terabox.app";
    } else if (hostMatchesList(host, ["catbox.moe"])) {
      referer = "https://catbox.moe/";
      origin = "https://catbox.moe";
    } else if (hostMatchesList(host, ["qu.ax"])) {
      referer = "https://qu.ax/";
      origin = "https://qu.ax";
    } else if (hostMatchesList(host, ["uguu.se"])) {
      referer = "https://uguu.se/";
      origin = "https://uguu.se";
    } else if (hostMatchesList(host, ["imgbasket.com"])) {
      referer = "https://imgbasket.com/";
      origin = "https://imgbasket.com";
    } else if (hostMatchesList(host, ["pixeldrain.com", "pixeldrain.net", "pixeldrain.biz", "pixeldrain.dev", "pixeldrain.nl", "pixeldrain.tech"])) {
      // Omit cross-origin Referer/Origin for Pixeldrain API; attach optional Basic Auth if configured
      referer = "";
      origin = "";
      const pdKey = String(env.PIXELDRAIN_API_KEY || "").trim().replace(/^["']|["']$/g, "");
      if (pdKey) {
        authHeader = `Basic ${btoa(":" + pdKey)}`;
      }
    } else if (
      hostMatchesList(host, [
        "bcebos.com",
        "bdycdn.com",
        "terastaticc.com",
        "jomodns.com",
        "baidupcs.com",
        "bdydns.com",
        "teraboxcdn.com",
        "1024terabox.com",
        "teraboxlink.com",
      ])
    ) {
      referer = "https://www.1024terabox.com/";
      origin = "https://www.1024terabox.com";
    } else if (hostMatchesList(host, ["archive.org"])) {
      referer = "https://archive.org/";
      origin = "https://archive.org";
    }
  } catch (e) {}
  return { referer, origin, authHeader };
}

function isDirectMediaUrl(urlString) {
  if (!isAllowedProxyUrl(urlString)) return false;
  try {
    const u = new URL(urlString);
    const p = decodeURIComponent(u.pathname || "").toLowerCase();
    return /\.(mp4|m3u8|webm|mov|m4v|mkv)$/.test(p);
  } catch (e) {
    return false;
  }
}

function resolveDirectMediaPayload(urlString) {
  try {
    const u = new URL(urlString);
    const rawSeg = decodeURIComponent((u.pathname || "").split("/").filter(Boolean).pop() || "");
    const cleanTitle = rawSeg.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[_-]+/g, " ").trim() || "Cloud HD Stream";
    const isM3u8 = (u.pathname || "").toLowerCase().includes(".m3u8");
    return {
      success: true,
      surl: "",
      dirPath: "",
      videos: [
        {
          title: cleanTitle,
          size: 0,
          quality: "HD",
          thumbnailUrl: "",
          stream_url: urlString,
          hls_url: isM3u8 ? urlString : "",
          source: "direct-cdn",
        },
      ],
    };
  } catch (e) {
    return null;
  }
}

function pickBestMediaItem(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const videoRegex = /\.(mp4|mkv|webm|mov|m4v|avi|flv|ts)$/i;
  const videos = list.filter(
    (item) =>
      String(item.isdir) !== "1" &&
      (String(item.category) === "1" || videoRegex.test(item.server_filename || ""))
  );
  if (videos.length > 0) {
    return videos.sort((a, b) => Number(b.size || 0) - Number(a.size || 0))[0];
  }
  const files = list.filter((item) => String(item.isdir) !== "1");
  return files[0] || list[0];
}

function pickFirstPlayableVideo(videos) {
  if (!Array.isArray(videos) || videos.length === 0) return null;
  const playable = videos.filter(
    (v) => v && (v.stream_url || v.original_quality_url || v.mp4_url_fast || v.mp4_url_slow || v.fast_stream_url || v.hls_url)
  );
  if (playable.length === 0) return videos[0];
  if (playable.length === 1) return playable[0];
  return playable.sort((a, b) => Number(b.size || 0) - Number(a.size || 0))[0];
}

async function fetchWithTimeout(resource, options = {}, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(resource, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAllowedPage(startUrl, options = {}, timeoutMs = 8000, maxRedirects = 4) {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!isAllowedProxyUrl(currentUrl)) {
      throw new Error("Blocked unauthorized URL");
    }
    const resp = await fetchWithTimeout(currentUrl, { ...options, redirect: "manual" }, timeoutMs);
    if ([301, 302, 303, 307, 308].includes(resp.status)) {
      const loc = resp.headers.get("Location");
      try { await resp.body?.cancel(); } catch (e) {}
      if (!loc) return resp;
      const nextUrl = new URL(loc, currentUrl).toString();
      if (!isAllowedProxyUrl(nextUrl)) {
        throw new Error("Blocked redirect target");
      }
      currentUrl = nextUrl;
      continue;
    }
    return resp;
  }
  throw new Error("Too many redirects");
}

function extractCookiesFromResponse(resp, ndus = "") {
  const cookieMap = new Map();
  try {
    const rawList = typeof resp?.headers?.getSetCookie === "function"
      ? resp.headers.getSetCookie()
      : [];
    const entries = rawList.length > 0
      ? rawList
      : (resp?.headers?.get("set-cookie") || "").split(/,(?=\s*[a-zA-Z0-9_-]+=)/);
    for (const rawCookie of entries) {
      const kv = String(rawCookie || "").split(";")[0].trim();
      const eq = kv.indexOf("=");
      if (eq > 0) {
        cookieMap.set(kv.slice(0, eq).trim(), kv.slice(eq + 1).trim());
      }
    }
  } catch (e) {}
  if (ndus && !cookieMap.has("ndus")) {
    cookieMap.set("ndus", ndus);
    cookieMap.set("lang", "en");
  }
  return Array.from(cookieMap.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
}

const BAD_NDUS_UNTIL = new Map();

function cleanSingleNdus(raw = "") {
  let s = String(raw || "").trim().replace(/^["']+|["']+$/g, "");
  if (!s) return "";
  const pairMatch = s.match(/(?:^|[;\s])ndus=([^;\r\n\s]+)/i);
  if (pairMatch && pairMatch[1]) {
    s = pairMatch[1].trim();
  } else if (/^ndus=/i.test(s)) {
    s = s.slice(5).trim();
  }
  s = s.replace(/^["']+|["']+$/g, "");
  if (!s || s.length < 12 || s.length > 512 || /[\r\n\0]/.test(s)) {
    return "";
  }
  return s;
}

function getNdusPool(env = {}) {
  const candidates = [];
  const rawPool = String(env.NDUS_COOKIES || "");
  if (rawPool) {
    for (const part of rawPool.split(/[\r\n,]+/)) {
      const cleaned = cleanSingleNdus(part);
      if (cleaned) candidates.push(cleaned);
    }
  }
  const rawSingle = String(env.NDUS_COOKIE || "");
  if (rawSingle) {
    for (const part of rawSingle.split(/[\r\n,]+/)) {
      const cleaned = cleanSingleNdus(part);
      if (cleaned) candidates.push(cleaned);
    }
  }
  for (let i = 1; i <= 15; i += 1) {
    const nth = cleanSingleNdus(env[`NDUS_COOKIE_${i}`] || "");
    if (nth) candidates.push(nth);
  }
  const seen = new Set();
  const pool = [];
  for (const ck of candidates) {
    if (!seen.has(ck)) {
      seen.add(ck);
      pool.push(ck);
    }
  }
  return pool;
}

function isNdusOnCooldown(ndus, now = Date.now()) {
  if (!ndus) return false;
  const until = BAD_NDUS_UNTIL.get(ndus) || 0;
  if (until <= now) {
    if (until > 0) BAD_NDUS_UNTIL.delete(ndus);
    return false;
  }
  return true;
}

function markNdusCooldown(ndus, cooldownMs = 5 * 60 * 1000) {
  if (!ndus) return;
  BAD_NDUS_UNTIL.set(ndus, Date.now() + cooldownMs);
}

function hashTokenSeed(str = "") {
  let h = 2166136261;
  const input = String(str || "");
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mergeSetCookiesIntoJar(headers, jar) {
  if (!headers || !jar) return;
  let list = [];
  try {
    if (typeof headers.getSetCookie === "function") {
      list = headers.getSetCookie();
    } else {
      const combined = headers.get("set-cookie");
      if (combined) {
        list = combined.split(/,\s*(?=[^;,=\s]+=)/);
      }
    }
  } catch (e) {}
  for (const rawCookie of list) {
    const firstPart = String(rawCookie || "").split(";")[0].trim();
    const eqIdx = firstPart.indexOf("=");
    if (eqIdx > 0) {
      const k = firstPart.slice(0, eqIdx).trim();
      const v = firstPart.slice(eqIdx + 1).trim();
      if (k && v) jar.set(k, v);
    }
  }
}

function formatJarCookieHeader(jar) {
  const parts = [];
  for (const [k, v] of jar.entries()) {
    parts.push(`${k}=${v}`);
  }
  return parts.join("; ");
}

function isVideoShareEntry(item) {
  if (!item || Number(item.isdir || 0) === 1) return false;
  if (Number(item.category) === 1) return true;
  const name = String(item.server_filename || item.filename || "").toLowerCase();
  return /\.(mp4|mkv|webm|mov|m4v|avi|ts|m3u8|flv|wmv|3gp)$/i.test(name);
}

async function fetchShareDownloadDlinks({
  baseHost = "https://www.1024terabox.com",
  jsToken = "",
  sign = "",
  timestamp = "",
  shareid = "",
  uk = "",
  randsk = "",
  fidList = [],
  cookieHeader = "",
  timeoutMs = 7000,
}) {
  const out = { dlinks: new Map(), authError: false, errno: null, rawError: "" };
  if (!shareid || !uk || !Array.isArray(fidList) || fidList.length === 0) return out;
  const query = new URLSearchParams({
    app_id: "250528",
    web: "1",
    channel: "dubox",
    clienttype: "0",
  });
  if (jsToken) query.set("jsToken", jsToken);
  if (sign) query.set("sign", sign);
  if (timestamp) query.set("timestamp", String(timestamp));

  let decodedSekey = String(randsk || "");
  try {
    if (decodedSekey.includes("%")) decodedSekey = decodeURIComponent(decodedSekey);
  } catch (e) {}

  const formBody = new URLSearchParams({
    app_id: "250528",
    web: "1",
    channel: "dubox",
    clienttype: "0",
    encrypt: "0",
    product: "share",
    uk: String(uk),
    primaryid: String(shareid),
    fid_list: JSON.stringify(fidList),
    extra: JSON.stringify({ sekey: decodedSekey }),
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${baseHost}/share/download?${query.toString()}`, {
      method: "POST",
      headers: {
        "User-Agent": DEFAULT_UA,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json, text/plain, */*",
        Referer: `${baseHost}/`,
        Origin: baseHost,
        Cookie: cookieHeader,
        "X-Requested-With": "XMLHttpRequest",
      },
      body: formBody.toString(),
      signal: controller.signal,
    });
    if (resp.status === 401 || resp.status === 403 || resp.status === 429) {
      out.authError = true;
      out.rawError = `http_${resp.status}`;
      return out;
    }
    const data = await resp.json().catch(() => null);
    if (!data || typeof data !== "object") return out;
    out.errno = Number(data.errno ?? -1);
    if (out.errno === -6 || out.errno === 401 || out.errno === 403) {
      out.authError = true;
      out.rawError = `errno_${out.errno}`;
      return out;
    }
    if (Array.isArray(data.list)) {
      for (const entry of data.list) {
        if (entry && entry.fs_id && entry.dlink && isAllowedProxyUrl(entry.dlink)) {
          out.dlinks.set(String(entry.fs_id), String(entry.dlink));
        }
      }
    }
    if (data.dlink && fidList.length === 1 && isAllowedProxyUrl(data.dlink)) {
      out.dlinks.set(String(fidList[0]), String(data.dlink));
    }
    if (out.errno !== 0 && out.dlinks.size === 0) {
      out.rawError = `errno_${out.errno}`;
    }
    return out;
  } catch (e) {
    out.rawError = e?.name === "AbortError" ? "timeout" : "fetch_err";
    return out;
  } finally {
    clearTimeout(timer);
  }
}

function cleanShareKey(raw = "") {
  const cleaned = String(raw || "").trim();
  if (!cleaned || cleaned.length < 4 || cleaned.length > 220) return "";
  if (/[\s;,"'`\\<>]/.test(cleaned)) return "";
  return /^[A-Za-z0-9%_~+./=-]{4,220}$/.test(cleaned) ? cleaned : "";
}

function isHlsStreamUrl(rawUrl = "") {
  const lower = String(rawUrl || "").toLowerCase();
  return (
    lower.includes(".m3u8") ||
    lower.includes("/hls") ||
    lower.includes("m3u8_auto") ||
    lower.includes("/share/streaming")
  );
}

async function probeAuthenticatedHlsStream({
  baseHost = "https://www.1024terabox.com",
  uk = "",
  shareid = "",
  fsId = "",
  sign = "",
  timestamp = "",
  jsToken = "",
  randsk = "",
  cookieHeader = "",
  timeoutMs = 5500,
}) {
  if (!uk || !shareid || !fsId) return "";
  for (const streamType of ["M3U8_AUTO_720", "M3U8_AUTO_480"]) {
    const q = new URLSearchParams({
      app_id: "250528",
      web: "1",
      channel: "dubox",
      clienttype: "0",
      uk: String(uk),
      shareid: String(shareid),
      type: streamType,
      fid: String(fsId),
      esl: "1",
      isplayer: "1",
      ehps: "1",
    });
    if (sign) q.set("sign", sign);
    if (timestamp) q.set("timestamp", String(timestamp));
    if (jsToken) q.set("jsToken", jsToken);
    if (randsk) q.set("randsk", String(randsk));
    const streamUrl = `${baseHost}/share/streaming?${q.toString()}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(streamUrl, {
        headers: {
          "User-Agent": DEFAULT_UA,
          Referer: `${baseHost}/`,
          Origin: baseHost,
          Cookie: cookieHeader,
        },
        signal: controller.signal,
      });
      if (resp.ok) {
        const text = await resp.text();
        if (text && text.includes("#EXTM3U") && !text.trim().startsWith("{")) {
          return streamUrl;
        }
      }
    } catch (e) {
    } finally {
      clearTimeout(timer);
    }
  }
  return "";
}

async function verifyTeraBoxSharePassword({
  baseHost = "https://www.1024terabox.com",
  cleanShort = "",
  surlParam = "",
  jsToken = "",
  pwd = "",
  jar = null,
  cleanNdus = "",
  cookieSlot = 0,
  debugLogs = [],
}) {
  const out = { verified: false, wrongPwd: false, authError: false, randsk: "" };
  const passcode = cleanSharePwd(pwd);
  if (!passcode || !cleanShort) return out;

  const surlCandidates = [cleanShort, surlParam].filter((v, idx, arr) => v && arr.indexOf(v) === idx);
  for (const surlTry of surlCandidates) {
    const query = new URLSearchParams({
      app_id: "250528",
      web: "1",
      channel: "dubox",
      clienttype: "0",
      surl: surlTry,
    });
    if (jsToken) query.set("jsToken", jsToken);
    const body = new URLSearchParams({ pwd: passcode, vcode: "", vcode_str: "" });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const resp = await fetch(`${baseHost}/share/verify?${query.toString()}`, {
        method: "POST",
        headers: {
          "User-Agent": DEFAULT_UA,
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json, text/plain, */*",
          Referer: `${baseHost}/sharing/init?surl=${encodeURIComponent(cleanShort)}`,
          Origin: baseHost,
          Cookie: formatJarCookieHeader(jar),
          "X-Requested-With": "XMLHttpRequest",
        },
        body: body.toString(),
        signal: controller.signal,
      });
      mergeSetCookiesIntoJar(resp.headers, jar);
      if (cleanNdus) jar.set("ndus", cleanNdus);
      if (resp.status === 401 || resp.status === 403 || resp.status === 429) {
        out.authError = true;
        debugLogs.push(`pool-${cookieSlot + 1}:verify_http_${resp.status}`);
        return out;
      }
      const data = await resp.json().catch(() => null);
      if (!data || typeof data !== "object") continue;
      const errno = Number(data.errno ?? -1);
      if (errno === -6) {
        out.authError = true;
        debugLogs.push(`pool-${cookieSlot + 1}:verify_errno_-6`);
        return out;
      }
      if (errno === 0) {
        const randskVal = String(data.randsk || jar.get("randsk") || jar.get("BDCLND") || jar.get("BOXCLND") || "");
        if (randskVal) {
          jar.set("randsk", randskVal);
          jar.set("BDCLND", randskVal);
          jar.set("BOXCLND", randskVal);
        }
        out.verified = true;
        out.randsk = randskVal;
        debugLogs.push(`pool-${cookieSlot + 1}:verify_ok`);
        return out;
      }
      if (errno === -12 || errno === -62) {
        out.wrongPwd = true;
        debugLogs.push(`pool-${cookieSlot + 1}:verify_wrong_pwd_${errno}`);
        return out;
      }
      debugLogs.push(`pool-${cookieSlot + 1}:verify_errno_${errno}`);
      if (errno !== -9) return out;
    } catch (e) {
      debugLogs.push(`pool-${cookieSlot + 1}:verify_err`);
    } finally {
      clearTimeout(timer);
    }
  }
  return out;
}

async function resolveTeraBoxWithAccountCookie(
  shareToken,
  shortToken,
  dirPath,
  ndus,
  cookieSlot,
  debugLogs = [],
  sharePwd = "",
  defaultPwd = "1234"
) {
  const result = {
    success: false,
    metadata_only: true,
    authError: false,
    wrongPwd: false,
    slot: cookieSlot,
    videos: [],
  };
  const cleanNdus = cleanSingleNdus(ndus);
  if (!cleanNdus) return result;

  const cleanShort = String(shortToken || shareToken || "").replace(/^1(?=.{22,}$)/, "");
  const surlParam = "1" + cleanShort;
  const baseHost = "https://www.1024terabox.com";

  const jar = new Map([
    ["ndus", cleanNdus],
    ["lang", "en"],
  ]);

  let jsToken = "";
  let sign = "";
  let timestamp = "";
  let shareid = "";
  let uk = "";
  let rawItems = [];
  let lastErrno = null;
  let sawPwdLock = false;

  // Step A: /sharing/embed with authenticated ndus cookie to mint jsToken + session cookies
  const embedController = new AbortController();
  const embedTimer = setTimeout(() => embedController.abort(), 6500);
  try {
    const embedResp = await fetch(`${baseHost}/sharing/embed?surl=${encodeURIComponent(surlParam)}`, {
      headers: {
        "User-Agent": DEFAULT_UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        Referer: `${baseHost}/`,
        Cookie: formatJarCookieHeader(jar),
      },
      redirect: "follow",
      signal: embedController.signal,
    });
    mergeSetCookiesIntoJar(embedResp.headers, jar);
    jar.set("ndus", cleanNdus);
    if (embedResp.status === 401 || embedResp.status === 403 || embedResp.status === 429) {
      result.authError = true;
      debugLogs.push(`pool-${cookieSlot + 1}:embed_http_${embedResp.status}`);
      return result;
    }
    const html = await embedResp.text().catch(() => "");
    let decodedScript = "";
    const evalMatch = html.match(/decodeURIComponent\(["']([^"']{20,})["']\)/i);
    if (evalMatch && evalMatch[1]) {
      try {
        decodedScript = decodeURIComponent(evalMatch[1]);
      } catch (e) {}
    }
    const combinedText = `${html}\n${decodedScript}`;
    const jsTokenMatch =
      combinedText.match(/fn\(["']([A-Za-z0-9]{20,128})["']\)/) ||
      combinedText.match(/["']jsToken["']\s*[:=]\s*["']([A-Za-z0-9]{20,128})["']/i);
    if (jsTokenMatch) jsToken = jsTokenMatch[1];

    const signMatch = combinedText.match(/["']sign["']\s*[:=]\s*["']([A-Za-z0-9+/=%_-]{16,})["']/);
    if (signMatch) sign = signMatch[1];
    const tsMatch = combinedText.match(/["']timestamp["']\s*[:=]\s*["']?(\d{9,13})["']?/);
    if (tsMatch) timestamp = tsMatch[1];
    const shareIdMatch = combinedText.match(/["']shareid["']\s*[:=]\s*["']?(\d{4,24})["']?/i);
    if (shareIdMatch) shareid = shareIdMatch[1];
    const ukMatch = combinedText.match(/["']uk["']\s*[:=]\s*["']?(\d{4,24})["']?/i);
    if (ukMatch) uk = ukMatch[1];
  } catch (e) {
    debugLogs.push(`pool-${cookieSlot + 1}:embed_err`);
  } finally {
    clearTimeout(embedTimer);
  }

  const runShortUrlInfoStep = async () => {
    const infoQuery = new URLSearchParams({
      app_id: "250528",
      web: "1",
      channel: "dubox",
      clienttype: "0",
      shorturl: surlParam,
      root: "1",
    });
    if (jsToken) infoQuery.set("jsToken", jsToken);
    const activeRandsk = jar.get("randsk") || jar.get("BDCLND") || jar.get("BOXCLND") || "";
    if (activeRandsk) infoQuery.set("randsk", activeRandsk);

    const infoController = new AbortController();
    const infoTimer = setTimeout(() => infoController.abort(), 6500);
    try {
      const infoResp = await fetch(`${baseHost}/api/shorturlinfo?${infoQuery.toString()}`, {
        headers: {
          "User-Agent": DEFAULT_UA,
          Accept: "application/json, text/plain, */*",
          Referer: `${baseHost}/sharing/embed?surl=${encodeURIComponent(surlParam)}`,
          Cookie: formatJarCookieHeader(jar),
          "X-Requested-With": "XMLHttpRequest",
        },
        signal: infoController.signal,
      });
      mergeSetCookiesIntoJar(infoResp.headers, jar);
      jar.set("ndus", cleanNdus);
      if (infoResp.status === 401 || infoResp.status === 403 || infoResp.status === 429) {
        result.authError = true;
        debugLogs.push(`pool-${cookieSlot + 1}:shorturlinfo_http_${infoResp.status}`);
        return false;
      }
      const infoData = await infoResp.json().catch(() => null);
      if (infoData && typeof infoData === "object") {
        const infoErrno = Number(infoData.errno ?? 0);
        lastErrno = infoErrno;
        if (infoErrno === -6) {
          result.authError = true;
          debugLogs.push(`pool-${cookieSlot + 1}:shorturlinfo_errno_-6`);
          return false;
        }
        if ([400141, -9, -12, 12, 2].includes(infoErrno) || infoData.need_pwd) {
          sawPwdLock = true;
        }
        if (infoData.sign) sign = String(infoData.sign);
        if (infoData.timestamp) timestamp = String(infoData.timestamp);
        if (infoData.shareid) shareid = String(infoData.shareid);
        if (infoData.uk) uk = String(infoData.uk);
        if (infoData.randsk && !jar.get("randsk")) jar.set("randsk", String(infoData.randsk));
        if (Array.isArray(infoData.list) && infoData.list.length > 0 && !dirPath) {
          rawItems = infoData.list;
        }
      }
    } catch (e) {
      debugLogs.push(`pool-${cookieSlot + 1}:shorturlinfo_err`);
    } finally {
      clearTimeout(infoTimer);
    }
    return true;
  };

  const runShareListStep = async () => {
    const firstDir = !dirPath && rawItems.length === 1 && Number(rawItems[0]?.isdir) === 1 ? rawItems[0].path : "";
    const targetDir = dirPath || firstDir || "/";
    const listQuery = new URLSearchParams({
      app_id: "250528",
      web: "1",
      channel: "dubox",
      clienttype: "0",
      shorturl: cleanShort,
      dir: targetDir,
      page: "1",
      num: "100",
      by: "name",
      order: "asc",
      root: targetDir === "/" ? "1" : "0",
      site_referer: `${baseHost}/`,
    });
    if (jsToken) listQuery.set("jsToken", jsToken);
    const activeRandsk = jar.get("randsk") || jar.get("BDCLND") || "";
    if (activeRandsk) listQuery.set("randsk", activeRandsk);

    const listController = new AbortController();
    const listTimer = setTimeout(() => listController.abort(), 6500);
    try {
      const listResp = await fetch(`${baseHost}/share/list?${listQuery.toString()}`, {
        headers: {
          "User-Agent": DEFAULT_UA,
          Accept: "application/json, text/plain, */*",
          Referer: `${baseHost}/sharing/link?surl=${encodeURIComponent(surlParam)}`,
          Cookie: formatJarCookieHeader(jar),
          "X-Requested-With": "XMLHttpRequest",
        },
        signal: listController.signal,
      });
      mergeSetCookiesIntoJar(listResp.headers, jar);
      jar.set("ndus", cleanNdus);
      if (listResp.status === 401 || listResp.status === 403 || listResp.status === 429) {
        result.authError = true;
        debugLogs.push(`pool-${cookieSlot + 1}:sharelist_http_${listResp.status}`);
        return false;
      }
      const listData = await listResp.json().catch(() => null);
      if (listData && typeof listData === "object") {
        const listErrno = Number(listData.errno ?? 0);
        lastErrno = listErrno;
        if (listErrno === -6) {
          result.authError = true;
          debugLogs.push(`pool-${cookieSlot + 1}:sharelist_errno_-6`);
          return false;
        }
        if ([400141, -9, -12, 12, 2].includes(listErrno)) {
          sawPwdLock = true;
        }
        if (listData.share_id && !shareid) shareid = String(listData.share_id);
        if (listData.uk && !uk) uk = String(listData.uk);
        if ((listData.sekey || listData.randsk) && !jar.get("randsk")) {
          jar.set("randsk", String(listData.sekey || listData.randsk));
        }
        if (Array.isArray(listData.list) && listData.list.length > 0) {
          rawItems = listData.list;
        }
      }
    } catch (e) {
      debugLogs.push(`pool-${cookieSlot + 1}:sharelist_err`);
    } finally {
      clearTimeout(listTimer);
    }
    return true;
  };

  // If caller already supplied an explicit passcode (?pwd=...), unlock BEFORE first info/list fetch
  const explicitPwd = cleanSharePwd(sharePwd);
  const autoFallbackPwd = cleanSharePwd(defaultPwd) || "1234";
  let unlockedPwd = explicitPwd;
  if (explicitPwd) {
    const vExplicit = await verifyTeraBoxSharePassword({
      baseHost,
      cleanShort,
      surlParam,
      jsToken,
      pwd: explicitPwd,
      jar,
      cleanNdus,
      cookieSlot,
      debugLogs,
    });
    if (vExplicit.authError) {
      result.authError = true;
      return result;
    }
    if (vExplicit.wrongPwd) {
      result.wrongPwd = true;
      return result;
    }
  }

  // Step B: /api/shorturlinfo
  if (!(await runShortUrlInfoStep())) return result;

  // Step C: /share/list -> ensure complete video entries (folders/dirPath)
  if (rawItems.length === 0 || dirPath || !rawItems.some((it) => isVideoShareEntry(it))) {
    if (!(await runShareListStep())) return result;
  }

  // Step D: Password-protected link fallback (auto-unlock using default passcode e.g. '1234' when locked/empty)
  if (!explicitPwd && autoFallbackPwd && (rawItems.length === 0 || !sign || !shareid || sawPwdLock)) {
    const vAuto = await verifyTeraBoxSharePassword({
      baseHost,
      cleanShort,
      surlParam,
      jsToken,
      pwd: autoFallbackPwd,
      jar,
      cleanNdus,
      cookieSlot,
      debugLogs,
    });
    if (vAuto.authError) {
      result.authError = true;
      return result;
    }
    if (vAuto.wrongPwd) {
      result.wrongPwd = true;
    } else if (vAuto.verified) {
      unlockedPwd = autoFallbackPwd;
      rawItems = [];
      if (!(await runShortUrlInfoStep())) return result;
      if (rawItems.length === 0 || dirPath || !rawItems.some((it) => isVideoShareEntry(it))) {
        if (!(await runShareListStep())) return result;
      }
    }
  }

  let videoItems = rawItems.filter((it) => isVideoShareEntry(it));
  if (videoItems.length === 0) {
    videoItems = rawItems.filter((it) => it && Number(it.isdir || 0) !== 1);
  }
  if (videoItems.length === 0) return result;

  const cookieHeader = formatJarCookieHeader(jar);
  const randsk = cleanShareKey(jar.get("randsk") || jar.get("BDCLND") || jar.get("BOXCLND") || "");
  if (unlockedPwd) result.pwd = unlockedPwd;
  const needDownloadCall = videoItems.some((it) => !it.dlink || !isAllowedProxyUrl(it.dlink));

  let dlRes = { dlinks: new Map(), authError: false, errno: null, rawError: "" };
  if (needDownloadCall && shareid && uk) {
    const fids = videoItems.map((it) => it.fs_id).filter(Boolean).slice(0, 20);
    dlRes = await fetchShareDownloadDlinks({
      baseHost,
      jsToken,
      sign,
      timestamp,
      shareid,
      uk,
      randsk,
      fidList: fids,
      cookieHeader,
    });
    if (dlRes.authError) {
      result.authError = true;
      debugLogs.push(`pool-${cookieSlot + 1}:download_${dlRes.rawError}`);
      return result;
    }
  }

  const isUnlockedShare = Boolean(unlockedPwd || sawPwdLock || randsk);
  const mapped = [];
  for (let idx = 0; idx < videoItems.length; idx += 1) {
    const it = videoItems[idx];
    const fsId = String(it.fs_id || "");
    const rawThumb = it.thumbs?.url3 || it.thumbs?.url2 || it.thumbs?.url1 || "";
    const thumb = rawThumb && isAllowedProxyUrl(rawThumb) ? rawThumb : "";
    let dlink = dlRes.dlinks.get(fsId) || (it.dlink && isAllowedProxyUrl(it.dlink) ? String(it.dlink) : "");
    let hlsUrl = "";
    // Always probe authenticated HLS on index 0 when dlink is absent OR when share required password unlock
    if (idx === 0 && shareid && uk && fsId && (!dlink || isUnlockedShare)) {
      hlsUrl = await probeAuthenticatedHlsStream({
        baseHost,
        uk,
        shareid,
        fsId,
        sign,
        timestamp,
        jsToken,
        randsk,
        cookieHeader,
        timeoutMs: dlink ? 3800 : 5500,
      });
    }
    mapped.push({
      title: String(it.server_filename || it.filename || "TeraBox Video"),
      size: Number(it.size || 0),
      fs_id: fsId,
      stream_url: dlink,
      hls_url: hlsUrl,
      thumbnailUrl: thumb,
      cookieSlot,
      ...(randsk ? { shareKey: randsk } : {}),
      workerFirst: true,
    });
  }

  const hasPlayable = mapped.some((v) => v.stream_url || v.hls_url);
  result.success = true;
  result.metadata_only = !hasPlayable;
  result.videos = mapped;
  debugLogs.push(
    `pool-${cookieSlot + 1}:${hasPlayable ? "ok" : `meta_only(${dlRes.rawError || "no_dlink"})`}:${mapped.length}`
  );
  return result;
}

/**
 * Queries 1024terabox / terabox.app directly using sharing/embed (anonymous session cookies + jsToken) + share/list + shorturlinfo.
 */
async function getTeraBoxEmbedSession(shortToken, ndus = "") {
  const cleanNdus = cleanSingleNdus(ndus);
  const tryEmbedUrls = [
    `https://www.1024terabox.com/sharing/embed?surl=${encodeURIComponent("1" + shortToken.replace(/^1(?=.{22,}$)/, ""))}`,
    `https://www.terabox.app/sharing/embed?surl=${encodeURIComponent(shortToken)}`,
    `https://www.terabox.app/sharing/link?surl=${encodeURIComponent(shortToken)}`,
  ];
  for (const pageUrl of tryEmbedUrls) {
    try {
      const resp = await fetchWithTimeout(
        pageUrl,
        {
          headers: {
            "User-Agent": DEFAULT_UA,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
            ...(ndus ? { Cookie: `ndus=${ndus}; lang=en` } : {}),
          },
        },
        5000
      );
      const html = resp.ok ? await resp.text() : "";
      const cookieHeader = extractCookiesFromResponse(resp, ndus);
      let jsToken = "";
      const fnEncodedMatch = html.match(/fn%28%22([^%"]+)%22%29/);
      const fnPlainMatch = html.match(/fn\("([^"]+)"\)/);
      if (fnEncodedMatch) jsToken = fnEncodedMatch[1];
      else if (fnPlainMatch) jsToken = fnPlainMatch[1];
      let logId = resp.headers.get("Logid") || "";
      const logMatch = (html + resp.url).match(/dp-logid=([^&"'\s]+)/);
      if (!logId && logMatch) logId = logMatch[1];

      if (resp.ok && html.length >= 1000 && (jsToken || cookieHeader)) {
        const origin = new URL(resp.url || pageUrl).origin;
        return { origin, referer: resp.url || pageUrl, cookieHeader, jsToken, logId };
      }
    } catch (e) {}
  }
  return null;
}

async function resolveViaTeraBoxApp(shortToken, env = {}, embedSessionPromise = null) {
  if (!shortToken) return null;
  const ndus = (env.NDUS_COOKIE || "").trim();
  try {
    const sess = embedSessionPromise ? await embedSessionPromise : await getTeraBoxEmbedSession(shortToken, ndus);
    if (!sess) return null;

    const fetchList = async (dirPath = "") => {
      const qs = new URLSearchParams({
        app_id: "250528",
        web: "1",
        channel: "dubox",
        clienttype: "0",
        page: "1",
        num: "50",
        order: "time",
        desc: "1",
        site_referer: sess.referer,
        shorturl: shortToken,
        root: dirPath ? "0" : "1",
      });
      if (dirPath) qs.set("dir", dirPath);
      if (sess.jsToken) qs.set("jsToken", sess.jsToken);
      if (sess.logId) qs.set("dplogid", sess.logId);

      const listHeaders = {
        "User-Agent": DEFAULT_UA,
        "Referer": sess.referer,
        "Accept": "application/json, text/plain, */*",
      };
      if (sess.cookieHeader) listHeaders["Cookie"] = sess.cookieHeader;

      const listResp = await fetchWithTimeout(
        `${sess.origin}/share/list?${qs.toString()}`,
        { headers: listHeaders },
        5000
      );
      if (!listResp.ok) return null;
      return await listResp.json();
    };

    const data = await fetchList();
    if (!data || !Array.isArray(data.list) || data.list.length === 0) return null;

    let item = pickBestMediaItem(data.list);
    // Traverse 1 folder level if the share root contains a folder
    if (item && String(item.isdir) === "1" && item.path) {
      const subData = await fetchList(item.path);
      if (subData && Array.isArray(subData.list) && subData.list.length > 0) {
        const subItem = pickBestMediaItem(subData.list);
        if (subItem && String(subItem.isdir) !== "1") item = subItem;
      }
    }

    if (!item) return null;
    const thumbs = item.thumbs || {};
    const thumb = thumbs.url3 || thumbs.url2 || thumbs.url1 || thumbs.icon || "";
    return {
      title: item.server_filename || "TeraBox Video",
      size: Number(item.size || 0),
      thumbnailUrl: thumb,
      stream_url: item.dlink || "",
      source: sess.origin.includes("1024terabox") ? "1024terabox" : "terabox.app",
    };
  } catch (e) {
    return null;
  }
}

function mapShareListVideos(list) {
  if (!Array.isArray(list) || list.length === 0) return [];
  const videoRegex = /\.(mp4|mkv|webm|mov|m4v|avi|flv|ts)$/i;
  let items = list.filter(
    (item) =>
      String(item.isdir) !== "1" &&
      (String(item.category) === "1" || videoRegex.test(item.server_filename || ""))
  );
  if (items.length === 0) {
    items = list.filter((item) => String(item.isdir) !== "1");
  }
  return items.map((item) => {
    const thumbs = item.thumbs || {};
    const thumb = thumbs.url3 || thumbs.url2 || thumbs.url1 || thumbs.icon || "";
    return {
      fileId: item.fs_id ? String(item.fs_id) : "",
      md5: item.md5 || "",
      title: item.server_filename || "TeraBox Video",
      size: Number(item.size || 0),
      quality: "HD",
      thumbnailUrl: thumb,
      stream_url: item.dlink || "",
      source: "1024terabox",
    };
  });
}

/**
 * Fetches full file/folder metadata via direct 1024terabox-family /share/list mirrors (works cleanly for folders & paths).
 */
async function fetchShareListVideos(shortToken, dirPath = "", env = {}, embedSessionPromise = null) {
  if (!shortToken) return [];
  const ndus = (env.NDUS_COOKIE || "").trim();
  const sess = embedSessionPromise ? await embedSessionPromise.catch(() => null) : null;
  const hosts = ["1024terabox.com", "teraboxapp.com", "teraboxlink.com"];

  const queryHostList = async (host, pathArg = "") => {
    const qs = new URLSearchParams({
      app_id: "250528",
      web: "1",
      channel: "dubox",
      clienttype: "0",
      page: "1",
      num: "100",
      order: "time",
      desc: "1",
      shorturl: shortToken,
      root: pathArg ? "0" : "1",
    });
    if (pathArg) qs.set("dir", pathArg);
    if (sess?.jsToken) qs.set("jsToken", sess.jsToken);
    if (sess?.logId) qs.set("dplogid", sess.logId);

    const headers = {
      "User-Agent": DEFAULT_UA,
      "Referer": (sess?.origin?.includes(host) ? sess.referer : `https://${host}/`),
      "Accept": "application/json, text/plain, */*",
    };
    const cookieStr = sess?.cookieHeader || (ndus ? `ndus=${ndus}; lang=en` : "");
    if (cookieStr) headers["Cookie"] = cookieStr;

    const resp = await fetchWithTimeout(`https://${host}/share/list?${qs.toString()}`, { headers }, 4500);
    if (!resp.ok) return null;
    const data = await resp.json();
    if (!data || Number(data.errno) !== 0 || !Array.isArray(data.list) || data.list.length === 0) {
      return null;
    }
    return data.list;
  };

  for (const host of hosts) {
    try {
      const list = await queryHostList(host, dirPath);
      if (!list) continue;
      let videos = mapShareListVideos(list);
      if (videos.length > 0) return videos;

      const folderItem = list.find((it) => String(it.isdir) === "1" && it.path);
      if (folderItem) {
        const subList = await queryHostList(host, folderItem.path);
        if (subList) {
          videos = mapShareListVideos(subList);
          if (videos.length > 0) return videos;
        }
      }
    } catch (e) {}
  }
  return [];
}

async function fetchShortUrlInfoMeta(shareToken, shortToken, fallbackThumb = "", embedSessionPromise = null) {
  const sess = embedSessionPromise ? await embedSessionPromise.catch(() => null) : null;
  const tokenCandidates = [shareToken, shortToken].filter((v, idx, arr) => v && arr.indexOf(v) === idx);
  for (const tok of tokenCandidates) {
    try {
      const qs = new URLSearchParams({ shorturl: tok, root: "1" });
      if (sess?.jsToken) qs.set("jsToken", sess.jsToken);
      const headers = {
        "User-Agent": DEFAULT_UA,
        "Referer": sess?.referer || "https://www.1024terabox.com/",
        "Accept": "application/json",
      };
      if (sess?.cookieHeader) headers["Cookie"] = sess.cookieHeader;
      const infoResp = await fetchWithTimeout(
        `https://www.1024terabox.com/api/shorturlinfo?${qs.toString()}`,
        { headers },
        4500
      );
      if (!infoResp.ok) continue;
      const infoData = await infoResp.json();
      if (Number(infoData.errno) !== 0 || !Array.isArray(infoData.list) || infoData.list.length === 0) continue;
      const videos = mapShareListVideos(infoData.list);
      if (videos.length > 0) {
        if (!videos[0].thumbnailUrl && fallbackThumb) videos[0].thumbnailUrl = fallbackThumb;
        return videos;
      }
    } catch (e) {}
  }
  return [];
}

/**
 * Resolves DiskWala /app/:id metadata safely via official public endpoint (or configured API).
 */
async function resolveDiskWalaLink(diskwalaUrl, env = {}) {
  const fileId = parseDiskWalaId(diskwalaUrl);
  if (!fileId) {
    return { success: false, platform: "diskwala", message: "Invalid DiskWala file ID." };
  }

  // Optional configured authenticated API if operator supplies DISKWALA_API_URL
  const customApi = (env.DISKWALA_API_URL || "").trim();
  const customKey = (env.DISKWALA_API_KEY || "").trim();
  if (customApi && /^https:\/\//i.test(customApi)) {
    try {
      const apiEndpoint = customApi.includes("?")
        ? `${customApi}&url=${encodeURIComponent(diskwalaUrl)}`
        : `${customApi}?url=${encodeURIComponent(diskwalaUrl)}`;
      const headers = { "User-Agent": DEFAULT_UA, "Accept": "application/json" };
      if (customKey) {
        headers["Authorization"] = `Bearer ${customKey}`;
        headers["x-api-key"] = customKey;
      }
      const apiResp = await fetchWithTimeout(apiEndpoint, { headers }, 8000);
      if (apiResp.ok) {
        const apiData = await apiResp.json();
        const items = Array.isArray(apiData) ? apiData : (apiData.videos || (apiData.fileInfo ? [apiData.fileInfo] : []));
        const mapped = items
          .filter((it) => it && (it.stream_url || it.download_url || it.url))
          .map((it) => ({
            fileId,
            title: it.file_name || it.name || it.title || "DiskWala Video",
            size: Number(it.size || 0),
            quality: it.quality || "HD",
            thumbnailUrl: it.thumbnailUrl || it.thumbnail || "",
            stream_url: it.download_url || it.url || it.stream_url || "",
            hls_url: it.stream_url && String(it.stream_url).includes(".m3u8") ? it.stream_url : "",
            source: "diskwala-api",
          }));
        if (mapped.length > 0) {
          return { success: true, platform: "diskwala", diskwala_id: fileId, surl: fileId, videos: mapped };
        }
      }
    } catch (e) {}
  }

  // Official public metadata endpoint (temp_info provides size/type/uploader avatar without stream auth)
  try {
    const infoResp = await fetchWithTimeout(
      "https://udapi.diskwala.com/api/v1/file/temp_info",
      {
        method: "POST",
        headers: {
          "User-Agent": DEFAULT_UA,
          "Content-Type": "application/json",
          "Origin": "https://www.diskwala.com",
          "Referer": "https://www.diskwala.com/",
        },
        body: JSON.stringify({ id: fileId }),
      },
      5000
    );
    if (infoResp.ok) {
      const data = await infoResp.json();
      const fi = data?.fileInfo || {};
      const up = data?.uploader || {};
      const ext = (fi.extension || "mp4").toUpperCase();
      return {
        success: false,
        platform: "diskwala",
        diskwala_id: fileId,
        surl: fileId,
        requires_auth_api: true,
        message: "DiskWala video streaming requires authenticated DiskWala API credentials (public playback is restricted to the DiskWala app).",
        partial_metadata: {
          title: `DiskWala ${ext} Video`,
          masked_name: fi.name || "",
          size: Number(fi.size || 0),
          thumbnailUrl: up.p_p || "",
          type: fi.type || "video/mp4",
          uploader: up.name || "",
        },
      };
    }
  } catch (e) {}

  return {
    success: false,
    platform: "diskwala",
    diskwala_id: fileId,
    surl: fileId,
    requires_auth_api: true,
    message: "DiskWala video could not be resolved.",
  };
}

function decodeHtmlEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function isVideoFilename(name) {
  return /\.(mp4|mkv|webm|mov|m4v|avi|flv|ts)$/i.test(String(name || "").trim());
}

function parsePlatformAlias(rawInput) {
  const s = String(rawInput || "").trim();
  const cbMatch = s.match(/^cb_([a-zA-Z0-9]{4,16})$/);
  if (cbMatch) return `https://catbox.moe/c/${cbMatch[1]}`;
  const pdMatch = s.match(/^pd_([a-zA-Z0-9]{4,24})$/);
  if (pdMatch) return `https://pixeldrain.com/u/${pdMatch[1]}`;
  const plMatch = s.match(/^pl_([a-zA-Z0-9]{4,24})$/);
  if (plMatch) return `https://pixeldrain.com/l/${plMatch[1]}`;
  return "";
}

function parseCatboxAlbumId(urlString) {
  if (!urlString) return null;
  try {
    const u = new URL(urlString);
    if (!hostMatchesList(u.hostname, ["catbox.moe"])) return null;
    const m = u.pathname.match(/^\/c\/([a-zA-Z0-9]{4,16})\/?$/);
    return m ? m[1] : null;
  } catch (e) {
    return null;
  }
}

function isCatboxAlbumUrl(urlString) {
  return Boolean(parseCatboxAlbumId(urlString));
}

async function resolveCatboxAlbum(albumUrl, ctx = null, bypassCache = false) {
  const albumId = parseCatboxAlbumId(albumUrl);
  if (!albumId) {
    return { success: false, platform: "catbox-album", message: "Invalid Catbox album ID." };
  }

  const cacheKeyUrl = `https://teravidsplay-cache.internal/v2/catbox-album?id=${encodeURIComponent(albumId)}`;
  if (!bypassCache && typeof caches !== "undefined" && caches.default) {
    try {
      const cached = await caches.default.match(cacheKeyUrl);
      if (cached) {
        const cachedData = await cached.json();
        if (cachedData && cachedData.success && Array.isArray(cachedData.videos) && cachedData.videos.length > 0) {
          return cachedData;
        }
      }
    } catch (e) {}
  }

  try {
    const resp = await fetchAllowedPage(
      `https://catbox.moe/c/${encodeURIComponent(albumId)}`,
      {
        headers: {
          "User-Agent": DEFAULT_UA,
          "Referer": "https://catbox.moe/",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
      },
      8000
    );
    if (!resp.ok) {
      return {
        success: false,
        platform: "catbox-album",
        surl: `cb_${albumId}`,
        message: resp.status === 404 ? "Catbox album not found." : `Catbox album returned HTTP ${resp.status}.`,
      };
    }

    const html = await resp.text();
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    let albumTitle = titleMatch ? decodeHtmlEntities(titleMatch[1]).replace(/\s*[-|]\s*Catbox(?:\.moe)?\s*$/i, "").trim() : "";
    if (!albumTitle || /^catbox/i.test(albumTitle)) {
      const h1Match = html.match(/<h1[^>]*>([^<]+)<\/h1>/i);
      if (h1Match) albumTitle = decodeHtmlEntities(h1Match[1]).trim();
    }

    const fileUrlMatches = html.match(/https?:\/\/files\.catbox\.moe\/[a-zA-Z0-9._-]+/gi) || [];
    const seen = new Set();
    const videoUrls = [];
    for (const rawUrl of fileUrlMatches) {
      const normalized = rawUrl.replace(/^http:\/\//i, "https://");
      if (!seen.has(normalized) && isVideoFilename(normalized)) {
        seen.add(normalized);
        videoUrls.push(normalized);
      }
    }

    if (videoUrls.length === 0) {
      return {
        success: false,
        platform: "catbox-album",
        surl: `cb_${albumId}`,
        message: "No playable video files found in this Catbox album.",
      };
    }

    const videos = videoUrls.map((fileUrl, idx) => {
      const fname = decodeURIComponent(fileUrl.split("/").pop() || `Video_${idx + 1}.mp4`);
      const cleanName = fname.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[_-]+/g, " ").trim() || `Catbox Video ${idx + 1}`;
      return {
        fileId: fname,
        title: albumTitle && videoUrls.length === 1 ? albumTitle : cleanName,
        size: 0,
        quality: "HD",
        thumbnailUrl: "",
        stream_url: fileUrl,
        hls_url: "",
        source: "catbox-album",
      };
    });

    const payload = {
      success: true,
      platform: "catbox-album",
      surl: `cb_${albumId}`,
      dirPath: albumTitle ? `/${albumTitle}` : "",
      videos,
    };

    if (typeof caches !== "undefined" && caches.default) {
      const cacheResp = new Response(JSON.stringify(payload), {
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=180" },
      });
      if (ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(caches.default.put(cacheKeyUrl, cacheResp));
      } else {
        caches.default.put(cacheKeyUrl, cacheResp).catch(() => {});
      }
    }

    return payload;
  } catch (e) {
    return {
      success: false,
      platform: "catbox-album",
      surl: `cb_${albumId}`,
      message: "Failed to fetch Catbox album.",
    };
  }
}

const PIXELDRAIN_HOST_LIST = [
  "pixeldrain.com",
  "pixeldrain.net",
  "pixeldrain.biz",
  "pixeldrain.dev",
  "pixeldrain.nl",
  "pixeldrain.tech",
];

function parsePixeldrainTarget(urlString) {
  if (!urlString) return null;
  try {
    const u = new URL(urlString);
    if (!hostMatchesList(u.hostname, PIXELDRAIN_HOST_LIST)) return null;
    const fileMatch = u.pathname.match(/^\/(?:u|api\/file)\/([a-zA-Z0-9_-]{4,24})(?:\.[a-z0-9]{2,5})?\/?$/i);
    if (fileMatch) return { kind: "file", id: fileMatch[1] };
    const listMatch = u.pathname.match(/^\/(?:l|api\/list)\/([a-zA-Z0-9_-]{4,24})\/?$/i);
    if (listMatch) return { kind: "list", id: listMatch[1] };
    return null;
  } catch (e) {
    return null;
  }
}

function isPixeldrainUrl(urlString) {
  return Boolean(parsePixeldrainTarget(urlString));
}

async function resolvePixeldrainLink(pixeldrainUrl, env = {}, ctx = null, bypassCache = false) {
  const target = parsePixeldrainTarget(pixeldrainUrl);
  if (!target) {
    return { success: false, platform: "pixeldrain", message: "Invalid Pixeldrain link ID." };
  }

  const pdKey = String(env.PIXELDRAIN_API_KEY || "").trim().replace(/^["']|["']$/g, "");
  const surlToken = `${target.kind === "list" ? "pl" : "pd"}_${target.id}`;
  const cacheKeyUrl = `https://teravidsplay-cache.internal/v4/pixeldrain?kind=${target.kind}&id=${encodeURIComponent(target.id)}&auth=${pdKey ? 1 : 0}`;
  if (!bypassCache && typeof caches !== "undefined" && caches.default) {
    try {
      const cached = await caches.default.match(cacheKeyUrl);
      if (cached) {
        const cachedData = await cached.json();
        if (cachedData && cachedData.success && Array.isArray(cachedData.videos) && cachedData.videos.length > 0) {
          return cachedData;
        }
      }
    } catch (e) {}
  }

  const headers = {
    "User-Agent": DEFAULT_UA,
    "Accept": "application/json",
  };
  if (pdKey) {
    headers["Authorization"] = `Basic ${btoa(":" + pdKey)}`;
  }

  const canWorkerProxyPixeldrain = async (sampleId) => {
    if (!pdKey || !sampleId) return false;
    try {
      const pResp = await fetchWithTimeout(
        `https://pixeldrain.com/api/file/${encodeURIComponent(sampleId)}`,
        {
          method: "GET",
          headers: {
            "User-Agent": DEFAULT_UA,
            "Range": "bytes=0-0",
            "Authorization": headers["Authorization"],
          },
          redirect: "manual",
        },
        4500
      );
      try { await pResp.body?.cancel(); } catch (e) {}
      return pResp.status === 200 || pResp.status === 206;
    } catch (e) {
      return false;
    }
  };

  const buildThumbUrl = (fileId, hasThumb, mirror = "pixeldrain.net") =>
    hasThumb ? `https://${mirror}/api/file/${encodeURIComponent(fileId)}/thumbnail` : "";

  try {
    if (target.kind === "list") {
      const resp = await fetchAllowedPage(
        `https://pixeldrain.com/api/list/${encodeURIComponent(target.id)}`,
        { headers },
        8000
      );
      if (!resp.ok) {
        return {
          success: false,
          platform: "pixeldrain",
          surl: surlToken,
          message: resp.status === 404 ? "Pixeldrain list not found or expired." : `Pixeldrain returned HTTP ${resp.status}.`,
        };
      }
      const data = await resp.json();
      const rawFiles = Array.isArray(data?.files) ? data.files : [];
      const videoFiles = rawFiles.filter(
        (f) =>
          f &&
          f.id &&
          (String(f.mime_type || "").toLowerCase().startsWith("video/") || isVideoFilename(f.name || ""))
      );
      if (videoFiles.length === 0) {
        return {
          success: false,
          platform: "pixeldrain",
          surl: surlToken,
          message: "No playable video files found in this Pixeldrain album.",
        };
      }
      const workerAllowed = await canWorkerProxyPixeldrain(videoFiles[0].id);
      const videos = videoFiles.map((f, idx) => ({
        fileId: String(f.id),
        title: f.name || `Pixeldrain Video ${idx + 1}`,
        size: Number(f.size || 0),
        quality: "HD",
        thumbnailUrl: buildThumbUrl(f.id, Boolean(f.thumbnail_href), "pixeldrain.net"),
        fallbackThumbnailUrl: buildThumbUrl(f.id, Boolean(f.thumbnail_href), "pixeldrain.com"),
        stream_url: `https://pixeldrain.net/api/file/${encodeURIComponent(f.id)}`,
        hls_url: "",
        workerFirst: workerAllowed,
        source: "pixeldrain-list",
      }));

      const payload = {
        success: true,
        platform: "pixeldrain",
        surl: surlToken,
        dirPath: data?.title ? `/${data.title}` : "",
        videos,
      };
      if (typeof caches !== "undefined" && caches.default) {
        const cacheResp = new Response(JSON.stringify(payload), {
          headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=180" },
        });
        if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(caches.default.put(cacheKeyUrl, cacheResp));
        else caches.default.put(cacheKeyUrl, cacheResp).catch(() => {});
      }
      return payload;
    }

    const resp = await fetchAllowedPage(
      `https://pixeldrain.com/api/file/${encodeURIComponent(target.id)}/info`,
      { headers },
      8000
    );
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data || data.success === false) {
      return {
        success: false,
        platform: "pixeldrain",
        surl: surlToken,
        message: data?.message || (resp.status === 404 ? "Pixeldrain file not found or expired." : `Pixeldrain returned HTTP ${resp.status}.`),
      };
    }

    const mime = String(data.mime_type || "").toLowerCase();
    const fname = String(data.name || "");
    if (mime && !mime.startsWith("video/") && mime !== "application/octet-stream" && !isVideoFilename(fname)) {
      return {
        success: false,
        platform: "pixeldrain",
        surl: surlToken,
        message: `Unsupported Pixeldrain file type (${mime || "non-video"}).`,
      };
    }

    const thumbUrl = buildThumbUrl(target.id, Boolean(data.thumbnail_href), "pixeldrain.net");
    const fallbackThumbUrl = buildThumbUrl(target.id, Boolean(data.thumbnail_href), "pixeldrain.com");
    const availability = String(data.availability || "").toLowerCase();
    if (availability) {
      const needsKey = !pdKey && (availability.includes("captcha") || availability.includes("rate_limited") || availability.includes("hotlink"));
      return {
        success: false,
        platform: "pixeldrain",
        surl: surlToken,
        requires_auth_api: needsKey,
        message:
          data.availability_message ||
          (needsKey
            ? "This stream is temporarily busy on this route. Please try again shortly or check our Telegram channel."
            : `Pixeldrain file unavailable (${data.availability}).`),
        partial_metadata: {
          title: fname || `Pixeldrain Video ${target.id}`,
          size: Number(data.size || 0),
          thumbnailUrl: thumbUrl,
          fallbackThumbnailUrl: fallbackThumbUrl,
        },
      };
    }

    const workerAllowed = await canWorkerProxyPixeldrain(target.id);
    const payload = {
      success: true,
      platform: "pixeldrain",
      surl: surlToken,
      dirPath: "",
      videos: [
        {
          fileId: String(target.id),
          title: fname || `Pixeldrain Video ${target.id}`,
          size: Number(data.size || 0),
          quality: "HD",
          thumbnailUrl: thumbUrl,
          fallbackThumbnailUrl: fallbackThumbUrl,
          stream_url: `https://pixeldrain.net/api/file/${encodeURIComponent(target.id)}`,
          hls_url: "",
          workerFirst: workerAllowed,
          source: "pixeldrain",
        },
      ],
    };

    if (typeof caches !== "undefined" && caches.default) {
      const cacheResp = new Response(JSON.stringify(payload), {
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=180" },
      });
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(caches.default.put(cacheKeyUrl, cacheResp));
      else caches.default.put(cacheKeyUrl, cacheResp).catch(() => {});
    }
    return payload;
  } catch (e) {
    return {
      success: false,
      platform: "pixeldrain",
      surl: surlToken,
      message: "Failed to resolve Pixeldrain link.",
    };
  }
}

function isImgBasketUrl(urlString) {
  if (!urlString) return false;
  try {
    const u = new URL(urlString);
    return hostMatchesList(u.hostname, ["imgbasket.com"]);
  } catch (e) {
    return false;
  }
}

async function resolveImgBasketLink(imgBasketUrl, ctx = null, bypassCache = false) {
  let parsed;
  try {
    parsed = new URL(imgBasketUrl);
  } catch (e) {
    return { success: false, platform: "imgbasket", message: "Invalid ImgBasket link." };
  }
  if (!hostMatchesList(parsed.hostname, ["imgbasket.com"])) {
    return { success: false, platform: "imgbasket", message: "Invalid ImgBasket domain." };
  }
  if (isDirectMediaUrl(imgBasketUrl)) {
    return resolveDirectMediaPayload(imgBasketUrl);
  }

  const cacheKeyUrl = `https://teravidsplay-cache.internal/v2/imgbasket?u=${encodeURIComponent(parsed.href)}`;
  if (!bypassCache && typeof caches !== "undefined" && caches.default) {
    try {
      const cached = await caches.default.match(cacheKeyUrl);
      if (cached) {
        const cachedData = await cached.json();
        if (cachedData && cachedData.success && Array.isArray(cachedData.videos) && cachedData.videos.length > 0) {
          return cachedData;
        }
      }
    } catch (e) {}
  }

  try {
    const resp = await fetchAllowedPage(
      parsed.href,
      {
        headers: {
          "User-Agent": DEFAULT_UA,
          "Referer": "https://imgbasket.com/",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
      },
      8000
    );
    if (!resp.ok) {
      try { await resp.body?.cancel(); } catch (e) {}
      return {
        success: false,
        platform: "imgbasket",
        message: resp.status === 404 ? "ImgBasket link not found or expired." : `ImgBasket returned HTTP ${resp.status}.`,
      };
    }

    const ctype = (resp.headers.get("Content-Type") || "").toLowerCase();
    if (ctype.startsWith("video/")) {
      const contentLen = Number(resp.headers.get("Content-Length") || 0);
      try { await resp.body?.cancel(); } catch (e) {}
      const payload = resolveDirectMediaPayload(resp.url || parsed.href);
      if (payload && contentLen > 0 && payload.videos?.[0]) {
        payload.videos[0].size = contentLen;
      }
      return payload;
    }

    const html = (await resp.text()).slice(0, 512000);
    if (/type=["']password["']/i.test(html) && !/<(?:video|source)\b/i.test(html)) {
      return {
        success: false,
        platform: "imgbasket",
        message: "This ImgBasket link is password-protected; remove the password or use the direct file link.",
      };
    }

    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    let pageTitle = titleMatch ? decodeHtmlEntities(titleMatch[1]).replace(/\s*[·|-]\s*ImgBasket.*$/i, "").trim() : "";

    const thumbMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    const thumbUrl = thumbMatch ? new URL(decodeHtmlEntities(thumbMatch[1]), parsed.href).toString() : "";

    const mediaCandidates = [];
    const pushCand = (raw) => {
      if (!raw) return;
      try {
        const abs = new URL(decodeHtmlEntities(raw), parsed.href).toString();
        if (isAllowedProxyUrl(abs) && !mediaCandidates.includes(abs)) {
          mediaCandidates.push(abs);
        }
      } catch (e) {}
    };

    const ogVidRe = /<meta[^>]+(?:property|name)=["']og:video(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/gi;
    let m;
    while ((m = ogVidRe.exec(html)) !== null) pushCand(m[1]);

    const srcTagRe = /<(?:video|source)\b[^>]+src=["']([^"']+)["']/gi;
    while ((m = srcTagRe.exec(html)) !== null) pushCand(m[1]);

    const directExtRe = /https?:\/\/[^\s"'<>]+?\.(?:mp4|webm|mov|m4v|mkv)(?:\?[^\s"'<>]*)?/gi;
    while ((m = directExtRe.exec(html)) !== null) pushCand(m[0]);

    if (mediaCandidates.length === 0) {
      return {
        success: false,
        platform: "imgbasket",
        message: "No playable video stream found on this ImgBasket link. Try pasting the Direct link from ImgBasket.",
      };
    }

    const videos = mediaCandidates.map((streamUrl, idx) => {
      const cleanName = decodeURIComponent(new URL(streamUrl).pathname.split("/").pop() || "")
        .replace(/\.[a-z0-9]{2,5}$/i, "")
        .replace(/[_-]+/g, " ")
        .trim();
      return {
        fileId: `ib_${idx + 1}`,
        title: (mediaCandidates.length === 1 && pageTitle) ? pageTitle : (cleanName || `ImgBasket Video ${idx + 1}`),
        size: 0,
        quality: "HD",
        thumbnailUrl: idx === 0 && isAllowedProxyUrl(thumbUrl) ? thumbUrl : "",
        stream_url: streamUrl,
        hls_url: "",
        source: "imgbasket",
      };
    });

    const payload = {
      success: true,
      platform: "imgbasket",
      surl: "",
      dirPath: mediaCandidates.length > 1 && pageTitle ? `/${pageTitle}` : "",
      videos,
    };

    if (typeof caches !== "undefined" && caches.default) {
      const cacheResp = new Response(JSON.stringify(payload), {
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=180" },
      });
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(caches.default.put(cacheKeyUrl, cacheResp));
      else caches.default.put(cacheKeyUrl, cacheResp).catch(() => {});
    }

    return payload;
  } catch (e) {
    return {
      success: false,
      platform: "imgbasket",
      message: "Failed to resolve ImgBasket link.",
    };
  }
}

function mergeVideoMetadataFallbacks(videos, fallbackList) {
  if (!Array.isArray(videos) || !Array.isArray(fallbackList) || fallbackList.length === 0) return videos;
  const byTitle = new Map();
  for (const fb of fallbackList) {
    if (fb && fb.title) byTitle.set(fb.title.trim().toLowerCase(), fb);
  }
  return videos.map((v, idx) => {
    if (!v) return v;
    const match = (v.title && byTitle.get(v.title.trim().toLowerCase())) || (idx < fallbackList.length ? fallbackList[idx] : null);
    if (!match || !match.thumbnailUrl) return v;
    if (!v.thumbnailUrl) {
      return { ...v, thumbnailUrl: match.thumbnailUrl };
    }
    if (match.thumbnailUrl !== v.thumbnailUrl && !v.fallbackThumbnailUrl) {
      return { ...v, fallbackThumbnailUrl: match.thumbnailUrl };
    }
    return v;
  });
}

/**
 * Shared stream & metadata resolver used by /api/resolve, /dl/:surl, and /webhook.
 * Eliminates the 4x Iteraplay burst (1 candidate first + 1 backup on non-429 failure)
 * and leverages parallel 1024terabox /share/list + Cloudflare Cache API.
 */
async function resolveTeraBoxStream(surlOrUrl, env = {}, ctx = null, bypassCache = false, explicitPwd = "") {
  const rawInput = (surlOrUrl || "").trim();
  const aliasUrl = parsePlatformAlias(rawInput);
  const inputToProcess = aliasUrl || rawInput;
  const looksLikeUrl = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(inputToProcess) || /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\//.test(inputToProcess);
  let normalizedUrl = inputToProcess;
  if (/^https?:\/+/i.test(normalizedUrl)) {
    normalizedUrl = normalizedUrl.replace(/^https?:\/+/i, "https://");
  } else if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\//.test(normalizedUrl)) {
    normalizedUrl = `https://${normalizedUrl}`;
  }
  if (looksLikeUrl && !isTeraBoxOrShortenerUrl(normalizedUrl)) {
    return {
      success: false,
      rejected: true,
      message: "Unsupported or unauthorized domain.",
      debug: [],
    };
  }

  const candidateInput = looksLikeUrl ? normalizedUrl : inputToProcess;
  const expanded = isShortenerUrl(candidateInput) ? await expandShortUrl(candidateInput) : candidateInput;

  if (/^https?:\/\//i.test(expanded) && !isTeraBoxOrShortenerUrl(expanded)) {
    return {
      success: false,
      rejected: true,
      message: "Redirect target domain is not permitted.",
      debug: [],
    };
  }

  if (isDiskWalaUrl(expanded) || isDiskWalaUrl(candidateInput)) {
    return await resolveDiskWalaLink(isDiskWalaUrl(expanded) ? expanded : candidateInput, env);
  }

  if (isPixeldrainUrl(expanded) || isPixeldrainUrl(candidateInput)) {
    return await resolvePixeldrainLink(isPixeldrainUrl(expanded) ? expanded : candidateInput, env, ctx, bypassCache);
  }

  if (isCatboxAlbumUrl(expanded) || isCatboxAlbumUrl(candidateInput)) {
    return await resolveCatboxAlbum(isCatboxAlbumUrl(expanded) ? expanded : candidateInput, ctx, bypassCache);
  }

  if (isImgBasketUrl(expanded) || isImgBasketUrl(candidateInput)) {
    return await resolveImgBasketLink(isImgBasketUrl(expanded) ? expanded : candidateInput, ctx, bypassCache);
  }

  if (/^https?:\/\//i.test(expanded) && isDirectMediaUrl(expanded)) {
    const directRes = resolveDirectMediaPayload(expanded);
    if (directRes) return directRes;
  }

  const tokens = parseSurlTokens(expanded) || parseSurlTokens(candidateInput);
  if (!tokens) {
    return { success: false, rejected: true, message: "Invalid TeraBox link or token", debug: [] };
  }

  const { shareToken, shortToken, dirPath, pwd: urlPwd } = tokens;
  const sharePwd = cleanSharePwd(explicitPwd || urlPwd || "");
  const defaultPwd = cleanSharePwd(env.DEFAULT_TERABOX_PWD || "1234") || "1234";
  const cacheKeyUrl = `https://teravidsplay-cache.internal/v3/resolve?surl=${encodeURIComponent(shareToken)}&dir=${encodeURIComponent(dirPath || "")}&pwd=${encodeURIComponent(sharePwd)}`;

  if (!bypassCache && typeof caches !== "undefined" && caches.default) {
    try {
      const cached = await caches.default.match(cacheKeyUrl);
      if (cached) {
        const cachedData = await cached.json();
        if (
          cachedData &&
          cachedData.success &&
          !cachedData.metadata_only &&
          Array.isArray(cachedData.videos) &&
          cachedData.videos.some((v) => v && (v.stream_url || v.hls_url))
        ) {
          return cachedData;
        }
      }
    } catch (e) {}
  }

  const debugLogs = [];
  const ndusPool = getNdusPool(env);
  let poolMetaFallback = null;
  let sawWrongPwd = false;
  if (ndusPool.length > 0) {
    const startIdx = hashTokenSeed(shareToken) % ndusPool.length;
    const healthySlots = [];
    for (let offset = 0; offset < ndusPool.length; offset += 1) {
      const slot = (startIdx + offset) % ndusPool.length;
      const ck = ndusPool[slot];
      if (!isNdusOnCooldown(ck)) {
        healthySlots.push({ slot, ndus: ck });
      }
    }
    const maxAttempts = Math.min(healthySlots.length, 4);
    for (let a = 0; a < maxAttempts; a += 1) {
      const { slot, ndus } = healthySlots[a];
      const attempt = await resolveTeraBoxWithAccountCookie(
        shareToken,
        shortToken,
        dirPath,
        ndus,
        slot,
        debugLogs,
        sharePwd,
        defaultPwd
      );
      if (attempt.authError) {
        markNdusCooldown(ndus);
        continue;
      }
      if (attempt.wrongPwd) {
        sawWrongPwd = true;
        if (sharePwd) break;
        continue;
      }
      const hasPlayable =
        attempt.success &&
        !attempt.metadata_only &&
        Array.isArray(attempt.videos) &&
        attempt.videos.some((v) => v && (v.stream_url || v.hls_url));
      if (hasPlayable) {
        const effectivePwd = attempt.pwd || sharePwd;
        const poolResult = {
          success: true,
          surl: shareToken,
          dirPath: dirPath || "",
          ...(effectivePwd ? { pwd: effectivePwd } : {}),
          videos: attempt.videos,
          source: `terabox-account-pool-${slot + 1}`,
          debug: debugLogs,
        };
        if (typeof caches !== "undefined" && caches.default) {
          try {
            const cacheResp = new Response(JSON.stringify(poolResult), {
              headers: {
                "Content-Type": "application/json",
                "Cache-Control": "public, max-age=120",
              },
            });
            if (ctx && typeof ctx.waitUntil === "function") {
              ctx.waitUntil(caches.default.put(cacheKeyUrl, cacheResp));
            } else {
              await caches.default.put(cacheKeyUrl, cacheResp);
            }
          } catch (e) {}
        }
        return poolResult;
      }
      if (!poolMetaFallback && attempt.success && Array.isArray(attempt.videos) && attempt.videos.length > 0) {
        poolMetaFallback = attempt.videos;
      }
    }
  }

  const candidates = [];
  const pushUnique = (u) => {
    if (u && !candidates.includes(u)) candidates.push(u);
  };

  if (dirPath && /^https?:\/\//i.test(expanded) && isAllowedProxyUrl(expanded)) {
    pushUnique(expanded);
  }
  const pwdQuery = sharePwd ? `?pwd=${encodeURIComponent(sharePwd)}` : "";
  pushUnique(`https://1024terabox.com/s/${shareToken}${pwdQuery}`);
  pushUnique(`https://terabox.com/s/${shareToken}${pwdQuery}`);
  if (/^https?:\/\//i.test(expanded) && isAllowedProxyUrl(expanded)) {
    pushUnique(expanded);
  }

  const fallbackNdus = ndusPool.find((ck) => !isNdusOnCooldown(ck)) || cleanSingleNdus(env.NDUS_COOKIE || "");
  const embedSessionPromise = getTeraBoxEmbedSession(shortToken, fallbackNdus);
  const shareListPromise = fetchShareListVideos(shortToken, dirPath, env, embedSessionPromise);
  const shortInfoPromise = fetchShortUrlInfoMeta(shareToken, shortToken, "", embedSessionPromise);
  const tbAppPromise = resolveViaTeraBoxApp(shortToken, env, embedSessionPromise);

  const queryIteraplaySingle = async (candidate, timeoutMs = 8000) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resolveResp = await fetch("https://iteraplay.in/api/videos/import", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": DEFAULT_UA,
          "Referer": "https://iteraplay.in/",
          "Origin": "https://iteraplay.in",
        },
        body: JSON.stringify({ url: candidate }),
        signal: controller.signal,
      });

      const respText = await resolveResp.text();
      debugLogs.push({ candidate, status: resolveResp.status, body: respText.slice(0, 200) });

      if (resolveResp.status === 429 || resolveResp.status === 403 || /rate limit/i.test(respText)) {
        return { rateLimited: true, result: null };
      }

      if (resolveResp.ok) {
        const data = JSON.parse(respText);
        if (data && data.success && Array.isArray(data.videos) && data.videos.length > 0) {
          const best = pickFirstPlayableVideo(data.videos);
          if (best && best !== data.videos[0]) {
            data.videos = [best, ...data.videos.filter((v) => v !== best)];
          }
          const needsPrimaryThumb = data.videos.some((v) => v && !v.thumbnailUrl);
          const metaRace = Promise.all([shareListPromise, shortInfoPromise, tbAppPromise]);
          const metaResult = needsPrimaryThumb
            ? await metaRace
            : await Promise.race([
                metaRace,
                new Promise((resolve) => setTimeout(() => resolve(null), 900)),
              ]);
          if (Array.isArray(metaResult)) {
            const [slList, siList, tbMeta] = metaResult;
            const fbList = slList.length > 0 ? slList : (siList.length > 0 ? siList : (tbMeta ? [tbMeta] : []));
            data.videos = mergeVideoMetadataFallbacks(data.videos, fbList);
          }
          return { rateLimited: false, result: { ...data, surl: shareToken, dirPath } };
        }
      }
      return { rateLimited: false, result: null };
    } catch (err) {
      debugLogs.push({ candidate, error: err.message });
      return { rateLimited: false, result: null };
    } finally {
      clearTimeout(timer);
    }
  };

  // 1. Primary Engine: Query 1 primary candidate first, and at most 1 fallback ONLY on non-429 failure
  let resolvedPayload = null;
  for (const cand of candidates.slice(0, 2)) {
    const attempt = await queryIteraplaySingle(cand, 7500);
    if (attempt.result) {
      resolvedPayload = attempt.result;
      break;
    }
    if (attempt.rateLimited) break;
  }

  if (resolvedPayload) {
    if (typeof caches !== "undefined" && caches.default) {
      const cacheResp = new Response(JSON.stringify(resolvedPayload), {
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=180" },
      });
      if (ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(caches.default.put(cacheKeyUrl, cacheResp));
      } else {
        caches.default.put(cacheKeyUrl, cacheResp).catch(() => {});
      }
    }
    return resolvedPayload;
  }

  // 2. Metadata & Folder Fallbacks (1024terabox /share/list -> /api/shorturlinfo -> terabox.app)
  const [shareListVideos, shortInfoVideos, tbAppMeta] = await Promise.all([
    shareListPromise,
    shortInfoPromise,
    tbAppPromise,
  ]);

  const combinedVideos =
    shareListVideos.length > 0
      ? shareListVideos
      : shortInfoVideos.length > 0
      ? shortInfoVideos
      : tbAppMeta
      ? [tbAppMeta]
      : [];

  if (combinedVideos.length > 0) {
    const hasPlayableStream = combinedVideos.some((v) => v && (v.stream_url || v.hls_url));
    const lead = combinedVideos[0] || {};
    return {
      success: true,
      surl: shareToken,
      dirPath,
      videos: combinedVideos,
      metadata_only: !hasPlayableStream,
      ...(!hasPlayableStream ? {
        message: "TeraBox upstream resolver returned metadata only (stream URL blocked without session/verification).",
        partial_metadata: {
          title: lead.title || "TeraBox Video",
          size: Number(lead.size || 0),
          thumbnailUrl: lead.thumbnailUrl || "",
        },
      } : {}),
    };
  }

  if (poolMetaFallback && poolMetaFallback.length > 0) {
    const lead = poolMetaFallback[0] || {};
    return {
      success: true,
      surl: shareToken,
      dirPath,
      videos: poolMetaFallback,
      metadata_only: true,
      message: "TeraBox upstream verification blocked stream URL extraction right now.",
      partial_metadata: {
        title: lead.title || "TeraBox Video",
        size: Number(lead.size || 0),
        thumbnailUrl: lead.thumbnailUrl || "",
      },
      debug: debugLogs,
    };
  }

  if (sawWrongPwd) {
    return {
      success: false,
      requires_pwd: true,
      surl: shareToken,
      dirPath,
      message: sharePwd
        ? "Incorrect extraction code for this TeraBox link. Verify ?pwd=XXXX and try again."
        : "This TeraBox link requires a custom extraction password (?pwd=XXXX).",
      partial_metadata: null,
      debug: debugLogs,
    };
  }

  return {
    success: false,
    surl: shareToken,
    dirPath,
    message: "Stream extraction failed",
    partial_metadata: null,
    debug: debugLogs,
  };
}

/**
 * Fetches upstream response while enforcing SSRF allowlist on all redirect hops.
 */
async function fetchAllowedUpstream(targetUrl, method = "GET", rangeHeader = null, env = {}, cookieSlot = -1, shareKey = "") {
  const upstreamHeaders = new Headers();
  const isPlaylistRequest = isHlsStreamUrl(targetUrl);
  const cleanRange = (rangeHeader || "").trim();
  if (cleanRange && cleanRange.length <= 64 && /^bytes=\d*-\d*$/i.test(cleanRange) && !isPlaylistRequest) {
    upstreamHeaders.set("Range", cleanRange);
  }

  let effectiveShareKey = cleanShareKey(shareKey);
  if (!effectiveShareKey) {
    try {
      effectiveShareKey = cleanShareKey(new URL(targetUrl).searchParams.get("randsk") || "");
    } catch (e) {}
  }

  const pool = getNdusPool(env);
  const slotNum = Number(cookieSlot);
  const ndus =
    pool.length > 0
      ? Number.isInteger(slotNum) && slotNum >= 0
        ? pool[slotNum % pool.length]
        : pool[0]
      : cleanSingleNdus(env.NDUS_COOKIE || "");
  const applyCtxHeaders = (u) => {
    const { referer, origin, authHeader } = getContextualHeaders(u, env);
    if (referer) upstreamHeaders.set("Referer", referer);
    else upstreamHeaders.delete("Referer");
    if (origin) upstreamHeaders.set("Origin", origin);
    else upstreamHeaders.delete("Origin");
    if (authHeader) upstreamHeaders.set("Authorization", authHeader);
    else upstreamHeaders.delete("Authorization");
    try {
      const h = new URL(u).hostname.toLowerCase();
      if (
        (ndus || effectiveShareKey) &&
        hostMatchesList(h, [
          "terabox.com",
          "1024terabox.com",
          "teraboxapp.com",
          "terabox.app",
          "1024tera.com",
          "teraboxlink.com",
          "baidupcs.com",
          "bdydns.com",
          "bcebos.com",
          "bdycdn.com",
          "teraboxcdn.com",
        ])
      ) {
        const cookieParts = [];
        if (ndus) cookieParts.push(`ndus=${ndus}`);
        cookieParts.push("lang=en");
        if (effectiveShareKey) {
          cookieParts.push(`BDCLND=${effectiveShareKey}`);
          cookieParts.push(`BOXCLND=${effectiveShareKey}`);
          cookieParts.push(`randsk=${effectiveShareKey}`);
        }
        upstreamHeaders.set("Cookie", cookieParts.join("; "));
      } else {
        upstreamHeaders.delete("Cookie");
      }
    } catch (e) {}
  };

  upstreamHeaders.set("User-Agent", DEFAULT_UA);
  upstreamHeaders.set("Accept", "*/*");
  applyCtxHeaders(targetUrl);

  let currentUrl = targetUrl;
  let redirectCount = 0;
  const maxRedirects = 6;
  let upstreamResponse = null;

  while (redirectCount < maxRedirects) {
    upstreamResponse = await fetchWithTimeout(
      currentUrl,
      {
        method: method === "HEAD" ? "HEAD" : "GET",
        headers: upstreamHeaders,
        redirect: "manual",
      },
      15000
    );

    if ([301, 302, 303, 307, 308].includes(upstreamResponse.status)) {
      const location = upstreamResponse.headers.get("Location");
      try { await upstreamResponse.body?.cancel(); } catch (e) {}
      if (!location) break;
      const nextUrl = new URL(location, currentUrl).toString();
      if (!isAllowedProxyUrl(nextUrl)) {
        return { errorStatus: 403, errorBody: "Access Denied: Redirected domain is not permitted." };
      }
      applyCtxHeaders(nextUrl);
      currentUrl = nextUrl;
      redirectCount++;
      continue;
    }
    break;
  }

  return { upstreamResponse, finalUrl: currentUrl };
}

/**
 * Builds proxied streaming / download Response (handling HLS M3U8 rewrites, Range 206, images, and attachments).
 */
async function serveProxiedMedia(request, workerOrigin, targetUrl, env = {}, cookieSlot = -1, shareKey = "") {
  let effectiveShareKey = cleanShareKey(shareKey);
  if (!effectiveShareKey) {
    try {
      effectiveShareKey = cleanShareKey(new URL(targetUrl).searchParams.get("randsk") || "");
    } catch (e) {}
  }
  const range = request.headers.get("Range");
  const { upstreamResponse, finalUrl, errorStatus, errorBody } = await fetchAllowedUpstream(
    targetUrl,
    request.method === "HEAD" ? "HEAD" : "GET",
    range,
    env,
    cookieSlot,
    effectiveShareKey
  );

  if (errorStatus) {
    return new Response(JSON.stringify({ error: errorBody }), {
      status: errorStatus,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const rawCt = upstreamResponse.headers.get("Content-Type") || "";
  const cleanCt = rawCt.split(",")[0].trim();
  const contentType = cleanCt.toLowerCase();
  const isM3U8 =
    isHlsStreamUrl(finalUrl) ||
    contentType.includes("application/vnd.apple.mpegurl") ||
    contentType.includes("application/x-mpegurl");

  // Guard against TeraBox /share/streaming returning JSON error bodies with HTTP 200
  if (isM3U8 && (!upstreamResponse.ok || contentType.includes("application/json"))) {
    try { await upstreamResponse.body?.cancel(); } catch (e) {}
    return new Response(
      JSON.stringify({ error: "Upstream HLS manifest unavailable." }),
      {
        status: upstreamResponse.ok ? 502 : upstreamResponse.status,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json", "Cache-Control": "no-cache, no-store" },
      }
    );
  }

  // Block executable web document/script proxying to prevent Stored/Reflected XSS on Worker origin
  if (
    !isM3U8 &&
    /(text\/html|application\/xhtml\+xml|image\/svg\+xml|text\/javascript|application\/javascript|application\/x-javascript|text\/ecmascript|application\/ecmascript|text\/xml|application\/xml|application\/xslt\+xml)/i.test(
      contentType
    )
  ) {
    try { await upstreamResponse.body?.cancel(); } catch (e) {}
    return new Response(
      JSON.stringify({ error: "Unsupported Media Type: Active HTML/SVG/XML/JS documents cannot be proxied." }),
      {
        status: 415,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      }
    );
  }

  // HLS Playlist Rewriter (handles 200 and 206 GET responses cleanly; capped at 2MB to protect isolate RAM)
  if (request.method !== "HEAD" && isM3U8 && (upstreamResponse.status === 200 || upstreamResponse.status === 206)) {
    const rawLen = Number(upstreamResponse.headers.get("Content-Length") || 0);
    if (rawLen > 2 * 1024 * 1024) {
      try { await upstreamResponse.body?.cancel(); } catch (e) {}
      return new Response(JSON.stringify({ error: "HLS playlist exceeds 2MB safety cap." }), {
        status: 413,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      });
    }
    const originalText = await upstreamResponse.text();
    if (originalText.length > 2 * 1024 * 1024) {
      return new Response(JSON.stringify({ error: "HLS playlist exceeds 2MB safety cap." }), {
        status: 413,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      });
    }
    const trimmedPlaylist = originalText.trimStart();
    if (!trimmedPlaylist.startsWith("#EXTM3U") && (trimmedPlaylist.startsWith("{") || isHlsStreamUrl(finalUrl))) {
      return new Response(JSON.stringify({ error: "Upstream returned invalid HLS playlist." }), {
        status: 502,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json", "Cache-Control": "no-cache, no-store" },
      });
    }
    const ckParts = [];
    if (Number.isInteger(cookieSlot) && cookieSlot >= 0) ckParts.push(`ck=${cookieSlot}`);
    if (effectiveShareKey) ckParts.push(`rk=${encodeURIComponent(effectiveShareKey)}`);
    const ckQuery = ckParts.length > 0 ? `&${ckParts.join("&")}` : "";
    const lines = originalText.split(/\r?\n/);
    const rewritten = lines.map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith("#")) {
        if (
          trimmed.startsWith("#EXT-X-KEY") ||
          trimmed.startsWith("#EXT-X-MAP") ||
          trimmed.startsWith("#EXT-X-MEDIA") ||
          trimmed.startsWith("#EXT-X-I-FRAME-STREAM-INF")
        ) {
          return trimmed.replace(/URI="([^"]+)"/g, (match, uri) => {
            try {
              const absolute = new URL(uri, finalUrl).toString();
              if (!isAllowedProxyUrl(absolute)) return match;
              return `URI="${workerOrigin}/?url=${encodeURIComponent(absolute)}${ckQuery}"`;
            } catch (e) {
              return match;
            }
          });
        }
        return line;
      }

      try {
        const absoluteSegment = new URL(trimmed, finalUrl).toString();
        if (!isAllowedProxyUrl(absoluteSegment)) return line;
        return `${workerOrigin}/?url=${encodeURIComponent(absoluteSegment)}${ckQuery}`;
      } catch (e) {
        return line;
      }
    });

    return new Response(rewritten.join("\n"), {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        "Content-Type": "application/vnd.apple.mpegurl",
        "Cache-Control": "no-cache, no-store, must-revalidate",
      },
    });
  }

  // Allowlist only safe media/caching headers from upstream (prevents upstream header smuggling)
  const responseHeaders = new Headers();
  for (const hName of ["Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified"]) {
    const hVal = upstreamResponse.headers.get(hName);
    if (hVal) responseHeaders.set(hName, hVal);
  }
  // Stream-Only enforcement: Remove attachment download triggers and enforce inline playback
  responseHeaders.set("Content-Disposition", "inline");
  if (cleanCt) {
    responseHeaders.set("Content-Type", cleanCt);
  }
  responseHeaders.set("X-Content-Type-Options", "nosniff");
  responseHeaders.set("Content-Security-Policy", "sandbox; default-src 'none'");
  responseHeaders.set("Access-Control-Allow-Origin", "*");
  responseHeaders.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  responseHeaders.set("Access-Control-Allow-Headers", "Range, Content-Type, User-Agent, Accept");
  responseHeaders.set(
    "Access-Control-Expose-Headers",
    "Content-Range, Content-Length, Accept-Ranges, Content-Type"
  );

  const isThumbOrImage =
    finalUrl.includes("/thumbnail") ||
    /\.(jpg|jpeg|png|webp|gif|avif)(\?|$)/i.test(finalUrl) ||
    contentType.startsWith("image/");

  const isSegment = finalUrl.includes("/segment") || /\.ts(\?|$)/i.test(finalUrl);

  const isOkUpstream = upstreamResponse.status < 400;

  if (isOkUpstream && (!responseHeaders.get("Content-Type") || contentType === "application/octet-stream")) {
    if (isThumbOrImage) {
      responseHeaders.set("Content-Type", "image/jpeg");
    } else if (isSegment) {
      responseHeaders.set("Content-Type", "video/mp2t");
    } else if (/\.webm(\?|$)/i.test(finalUrl)) {
      responseHeaders.set("Content-Type", "video/webm");
    } else {
      responseHeaders.set("Content-Type", "video/mp4");
    }
  }

  const isCacheableStaticHost = /(^|\.)(catbox\.moe|qu\.ax|uguu\.se|pixeldrain\.(?:com|net|biz|dev|nl|tech)|imgbasket\.com|archive\.org|r2\.dev|b-cdn\.net)$/i.test(
    (() => { try { return new URL(finalUrl).hostname; } catch (e) { return ""; } })()
  );

  if (!isOkUpstream) {
    responseHeaders.set("Cache-Control", "no-cache, no-store, must-revalidate");
  } else if (isThumbOrImage) {
    responseHeaders.set("Cache-Control", "public, max-age=3600");
  } else if (isCacheableStaticHost || isSegment) {
    responseHeaders.set("Accept-Ranges", "bytes");
    responseHeaders.set("Cache-Control", "public, max-age=300");
  } else {
    responseHeaders.set("Accept-Ranges", "bytes");
    responseHeaders.set("Cache-Control", "no-cache, no-store, must-revalidate");
  }

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}

const DEFAULT_BOT_USERNAME = "Teravidsplayerbot";
const DEFAULT_MINI_APP_NAME = "";
const DEFAULT_TARGET_CHANNEL = "";
const DEFAULT_CHANNEL_INVITE_URL = "https://t.me/+DFD7QTVynJ01NGFl";

function toBase64Url(str) {
  const bytes = new TextEncoder().encode(String(str || ""));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function encodeCompactStartToken({ surl = "", dirPath = "", idx = 0, streamUrl = "", pwd = "" } = {}) {
  const idxNum = Number.isFinite(Number(idx)) && Number(idx) > 0 ? Math.floor(Number(idx)) : 0;
  const cleanPwd = cleanSharePwd(pwd);
  if (surl && /^[a-zA-Z0-9_-]{6,50}$/.test(surl)) {
    const cleanDir = (dirPath || "").trim().replace(/^\/+/, "");
    if (cleanPwd) {
      if (cleanDir) {
        const kDirTok = `k${String(surl.length).padStart(2, "0")}${String(cleanPwd.length).padStart(2, "0")}${idxNum}_${surl}${cleanPwd}${toBase64Url(cleanDir)}`;
        if (kDirTok.length <= 64) return kDirTok;
      }
      const kTok = `k${String(surl.length).padStart(2, "0")}${String(cleanPwd.length).padStart(2, "0")}${idxNum}_${surl}${cleanPwd}`;
      if (kTok.length <= 64) return kTok;
    }
    if (cleanDir) {
      const b64Dir = toBase64Url(cleanDir);
      const folderTok = `f${String(surl.length).padStart(2, "0")}${idxNum}_${surl}${b64Dir}`;
      if (folderTok.length <= 64) return folderTok;
    }
    if (idxNum > 0) {
      const idxTok = `i_${idxNum}_${surl}`;
      if (idxTok.length <= 64) return idxTok;
    }
    const baseTok = `w_${surl}`;
    if (baseTok.length <= 64) return baseTok;
  }
  if (streamUrl) {
    try {
      const u = new URL(streamUrl);
      const fname = u.pathname.replace(/^\/+/, "");
      if (u.hostname === "files.catbox.moe" && fname) {
        const cTok = `c_${toBase64Url(fname)}`;
        if (cTok.length <= 64) return cTok;
      }
      if (u.hostname === "litter.catbox.moe" && fname) {
        const lTok = `l_${toBase64Url(fname)}`;
        if (lTok.length <= 64) return lTok;
      }
      if (u.hostname === "qu.ax" && fname) {
        const qTok = `q_${toBase64Url(fname)}`;
        if (qTok.length <= 64) return qTok;
      }
      if ((u.hostname === "uguu.se" || u.hostname.endsWith(".uguu.se")) && fname) {
        const gTok = `g_${toBase64Url(`${u.hostname}/${fname}`)}`;
        if (gTok.length <= 64) return gTok;
      }
      if ((u.hostname === "imgbasket.com" || u.hostname === "www.imgbasket.com") && fname && !fname.includes("..")) {
        const ibTok = `ib_${toBase64Url(fname)}`;
        if (ibTok.length <= 64) return ibTok;
      }
      if (hostMatchesList(u.hostname, PIXELDRAIN_HOST_LIST) && fname) {
        const mPdFile = fname.match(/^(?:u|api\/file)\/([a-zA-Z0-9_-]{4,32})(?:\.[a-z0-9]{2,5})?$/i);
        if (mPdFile) {
          const pTok = `p_${mPdFile[1]}`;
          if (pTok.length <= 64) return pTok;
        }
        const mPdList = fname.match(/^l\/([a-zA-Z0-9_-]{4,32})$/);
        if (mPdList) {
          const plTok = idxNum > 0 ? `pl_${idxNum}_${mPdList[1]}` : `pl_${mPdList[1]}`;
          if (plTok.length <= 64) return plTok;
        }
      }
      const uTok = `u_${toBase64Url(streamUrl)}`;
      if (uTok.length <= 64) return uTok;
    } catch (e) {}
  }
  return "open";
}

function buildMiniAppDeepLink(compactToken, env = {}) {
  const botUser = (env.BOT_USERNAME || DEFAULT_BOT_USERNAME).replace(/^@/, "");
  const miniApp = (env.MINI_APP_NAME !== undefined ? env.MINI_APP_NAME : DEFAULT_MINI_APP_NAME).trim();
  const tok = (compactToken || "open").slice(0, 64);
  if (miniApp && miniApp.toLowerCase() !== "main") {
    return `https://t.me/${botUser}/${miniApp}?startapp=${encodeURIComponent(tok)}`;
  }
  return `https://t.me/${botUser}?startapp=${encodeURIComponent(tok)}`;
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || a.length === 0) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyTelegramInitData(initDataString, botToken) {
  if (!initDataString || !botToken) return { ok: false, reason: "missing_credentials" };
  try {
    const params = new URLSearchParams(initDataString);
    const incomingHash = (params.get("hash") || "").toLowerCase();
    const authDate = Number(params.get("auth_date") || 0);
    if (!incomingHash || !authDate) return { ok: false, reason: "invalid_payload" };

    const nowSec = Math.floor(Date.now() / 1000);
    if (nowSec - authDate > 86400 || authDate - nowSec > 300) {
      return { ok: false, reason: "expired_init_data" };
    }

    params.delete("hash");
    const pairs = Array.from(params.entries()).sort(([a], [b]) => a.localeCompare(b));
    const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join("\n");

    const enc = new TextEncoder();
    const webAppKey = await crypto.subtle.importKey(
      "raw",
      enc.encode("WebAppData"),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const secretKeyBytes = await crypto.subtle.sign("HMAC", webAppKey, enc.encode(botToken));
    const hmacKey = await crypto.subtle.importKey(
      "raw",
      secretKeyBytes,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const sigBytes = await crypto.subtle.sign("HMAC", hmacKey, enc.encode(dataCheckString));
    const calculatedHash = Array.from(new Uint8Array(sigBytes))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    if (!timingSafeEqualHex(calculatedHash, incomingHash)) {
      return { ok: false, reason: "invalid_signature" };
    }

    const userRaw = params.get("user");
    const userObj = userRaw ? JSON.parse(userRaw) : null;
    const uid = userObj?.id;
    if (!userObj || typeof uid !== "number" || !Number.isSafeInteger(uid) || uid <= 0) {
      return { ok: false, reason: "missing_user" };
    }
    return {
      ok: true,
      user: {
        id: uid,
        first_name: String(userObj.first_name || ""),
        username: String(userObj.username || ""),
      },
    };
  } catch (e) {
    return { ok: false, reason: "verification_error" };
  }
}

async function checkTelegramChannelMembership(botToken, channelId, userId) {
  if (!botToken || !channelId || !userId) return { ok: false, member: false, transient: true };
  try {
    const resp = await fetchWithTimeout(
      `https://api.telegram.org/bot${botToken}/getChatMember?chat_id=${encodeURIComponent(channelId)}&user_id=${encodeURIComponent(String(userId))}`,
      { method: "GET" },
      6000
    );
    const data = await resp.json();
    if (data && data.ok && data.result) {
      const status = String(data.result.status || "").toLowerCase();
      const isMember =
        ["creator", "administrator", "member"].includes(status) ||
        (status === "restricted" && data.result.is_member !== false);
      return { ok: true, member: isMember, status, transient: false };
    }
    const desc = String(data?.description || "").toLowerCase();
    if (
      desc.includes("user_not_participant") ||
      desc.includes("participant_id_invalid") ||
      desc.includes("kicked") ||
      desc.includes("left")
    ) {
      return { ok: true, member: false, status: "left", transient: false };
    }
    return { ok: false, member: false, transient: true, error: data?.description || "Telegram API error" };
  } catch (e) {
    return { ok: false, member: false, transient: true, error: e.message };
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const botToken = env.BOT_TOKEN || "";
    const playerBase = (env.PLAYER_URL || DEFAULT_PLAYER_URL).replace(/\/+$/, "");

    // 1. CORS Preflight
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          ...CORS_HEADERS,
          "Access-Control-Max-Age": "86400",
        },
      });
    }

    // 2. Health Check
    if (
      url.pathname === "/" &&
      !url.searchParams.has("url") &&
      !url.searchParams.has("b64") &&
      request.method === "GET"
    ) {
      return new Response(
        JSON.stringify(
          {
            status: "online",
            service: "TeravidsPlay Edge Streaming & 24/7 Webhook Engine",
            timestamp: new Date().toISOString(),
            webhook_endpoint: `${url.origin}/webhook`,
            resolve_endpoint: `${url.origin}/api/resolve?surl=<token>`,
            stream_mode: "stream-only",
            ndus_pool_size: getNdusPool(env).length,
          },
          null,
          2
        ),
        {
          headers: {
            ...CORS_HEADERS,
            "Content-Type": "application/json",
          },
        }
      );
    }

    // 2.1 Own Short URL Redirect Endpoint (/v/:id or /s/:id)
    if (url.pathname.startsWith("/v/") || url.pathname.startsWith("/s/")) {
      const parts = url.pathname.split("/").filter(Boolean);
      const surl = parts[1] || "";
      if (!surl) {
        return Response.redirect(`${playerBase}/`, 302);
      }
      const params = new URLSearchParams(url.search);
      params.delete("tg");
      params.delete("from");
      params.set("v", surl);
      return Response.redirect(`${playerBase}/?${params.toString()}`, 302);
    }

    // 2.2 Legacy /dl/:id Redirect Route -> Always redirects to Web Player Stream (Stream-Only Mode)
    if (url.pathname.startsWith("/dl/")) {
      const parts = url.pathname.split("/").filter(Boolean);
      const rawTail = parts.length > 2 ? parts.slice(1).join("/") : (parts[1] || "");
      const surl = (url.searchParams.get("url") || url.searchParams.get("surl") || url.searchParams.get("v") || rawTail).trim();
      if (!surl) {
        return Response.redirect(`${playerBase}/`, 302);
      }

      const pathParam = url.searchParams.get("path") || "";
      const pwdParam = cleanSharePwd(
        url.searchParams.get("pwd") || url.searchParams.get("password") || url.searchParams.get("code") || ""
      );
      const idxRaw = parseInt(url.searchParams.get("idx") || "0", 10);
      const fidParam = (url.searchParams.get("fid") || "").trim();
      const streamParams = new URLSearchParams();

      if (/^[a-z][a-z0-9+.-]*:/i.test(surl) || /^[a-z0-9.-]+\.[a-z]{2,}\//i.test(surl)) {
        let normalizedUrl = surl;
        if (/^https?:\/+/i.test(normalizedUrl)) {
          normalizedUrl = normalizedUrl.replace(/^https?:\/+/i, "https://");
        } else {
          normalizedUrl = `https://${normalizedUrl}`;
        }
        if (!isTeraBoxOrShortenerUrl(normalizedUrl)) {
          return new Response(JSON.stringify({ error: "Unsupported or unauthorized URL" }), {
            status: 400,
            headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
          });
        }
        const parsedTokens = parseSurlTokens(normalizedUrl);
        if (isDirectMediaUrl(normalizedUrl)) {
          streamParams.set("stream", normalizedUrl);
        } else if (parsedTokens?.shareToken) {
          streamParams.set("v", parsedTokens.shareToken);
          if (parsedTokens.dirPath && !pathParam) {
            streamParams.set("path", parsedTokens.dirPath);
          }
          if (parsedTokens.pwd && !pwdParam) {
            streamParams.set("pwd", parsedTokens.pwd);
          }
        } else {
          streamParams.set("url", normalizedUrl);
        }
      } else {
        streamParams.set("v", surl);
      }

      if (pathParam) streamParams.set("path", pathParam);
      if (pwdParam) streamParams.set("pwd", pwdParam);
      if (Number.isFinite(idxRaw) && idxRaw > 0) streamParams.set("idx", String(idxRaw));
      if (fidParam) streamParams.set("fid", fidParam);

      return Response.redirect(`${playerBase}/?${streamParams.toString()}`, 302);
    }

    // 2.3 High-Speed Metadata & Stream Resolution API (/api/resolve?surl=...)
    if (url.pathname === "/api/resolve") {
      const surl =
        url.searchParams.get("surl") ||
        url.searchParams.get("s") ||
        url.searchParams.get("v") ||
        url.searchParams.get("url") ||
        "";
      if (!surl) {
        return new Response(JSON.stringify({ success: false, message: "Missing surl parameter" }), {
          status: 400,
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        });
      }

      const pathParam = url.searchParams.get("path") || "";
      const pwdParam = cleanSharePwd(
        url.searchParams.get("pwd") || url.searchParams.get("password") || url.searchParams.get("code") || ""
      );
      const isNonTeraBoxTarget =
        Boolean(parsePlatformAlias(surl)) ||
        isPixeldrainUrl(surl) ||
        isCatboxAlbumUrl(surl) ||
        isImgBasketUrl(surl) ||
        isDiskWalaUrl(surl) ||
        isDirectMediaUrl(surl);
      const fullInput = pathParam && !/path=/i.test(surl) && !isNonTeraBoxTarget
        ? `https://1024tera.com/wap/share/filelist?surl=${encodeURIComponent(surl)}&path=${encodeURIComponent(pathParam)}`
        : surl;
      const bypassCache = url.searchParams.get("fresh") === "1";

      const result = await resolveTeraBoxStream(fullInput, env, ctx, bypassCache, pwdParam);
      const hasMeta = result.partial_metadata && (result.partial_metadata.title || result.partial_metadata.thumbnailUrl);
      if (!result.success && !result.requires_auth_api && hasMeta) {
        result.success = true;
        result.videos = [
          {
            title: result.partial_metadata.title || "TeraBox Video",
            size: Number(result.partial_metadata.size || 0),
            thumbnailUrl: result.partial_metadata.thumbnailUrl || "",
            stream_url: "",
            source: "terabox.app",
          },
        ];
      }
      return new Response(JSON.stringify(result), {
        status: result.rejected ? 400 : ((result.success || hasMeta) ? (result.requires_auth_api ? 422 : 200) : 404),
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      });
    }

    // 2.4 Telegram Mini App Cryptographic Channel Membership Verification (/api/verify-member)
    if (url.pathname === "/api/verify-member" && request.method === "POST") {
      try {
        const body = await request.json().catch(() => ({}));
        const initData = typeof body?.initData === "string" ? body.initData : "";
        if (!initData) {
          return new Response(
            JSON.stringify({
              verified: false,
              member: false,
              channel: "Official Channel",
              reason: "missing_init_data",
              message: "Open inside Telegram Mini App to verify membership.",
            }),
            { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }
          );
        }

        const rawTargetChannel = (env.TARGET_CHANNEL_ID || DEFAULT_TARGET_CHANNEL).trim();
        const targetChannel = rawTargetChannel.startsWith("https://t.me/") ? "" : rawTargetChannel;
        const publicChannelLabel = "Official Channel";
        if (!botToken) {
          // Seamless Edge fallback: forward initData securely to Render Bot instance where BOT_TOKEN is hosted
          const renderUrl = (env.RENDER_URL || "https://teravidsplay.onrender.com").replace(/\/+$/, "");
          try {
            const renderResp = await fetchWithTimeout(
              `${renderUrl}/verify-member`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json", "User-Agent": "TeravidsPlay-Worker/2027" },
                body: JSON.stringify({ initData }),
              },
              10000
            );
            const renderData = await renderResp.json().catch(() => null);
            if (renderData && typeof renderData.verified === "boolean") {
              if ("channel" in renderData && /^-100\d+/.test(String(renderData.channel))) {
                renderData.channel = publicChannelLabel;
              }
              return new Response(JSON.stringify(renderData), {
                status: renderResp.ok ? 200 : renderResp.status,
                headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
              });
            }
          } catch (e) {}

          return new Response(
            JSON.stringify({
              verified: false,
              member: false,
              channel: publicChannelLabel,
              reason: "verifier_unavailable",
              message: "Membership verifier is temporarily busy. Please try again in a few seconds.",
            }),
            { status: 503, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }
          );
        }

        const check = await verifyTelegramInitData(initData, botToken);
        if (!check.ok || !check.user?.id) {
          return new Response(
            JSON.stringify({
              verified: false,
              member: false,
              channel: publicChannelLabel,
              reason: check.reason || "unauthorized",
              message: "Invalid or expired Telegram Mini App session. Please reopen from @Teravidsplayerbot.",
            }),
            { status: 403, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }
          );
        }

        if (!targetChannel) {
          return new Response(
            JSON.stringify({
              verified: true,
              member: true,
              transient: false,
              status: "open",
              channel: publicChannelLabel,
              user: check.user,
            }),
            { status: 200, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }
          );
        }

        const mem = await checkTelegramChannelMembership(botToken, targetChannel, check.user.id);
        return new Response(
          JSON.stringify({
            verified: true,
            member: Boolean(mem.member),
            transient: Boolean(mem.transient),
            status: mem.status || "unknown",
            channel: publicChannelLabel,
            user: check.user,
          }),
          { status: 200, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }
        );
      } catch (err) {
        return new Response(
          JSON.stringify({ verified: false, member: false, reason: "server_error", message: "Verification service error." }),
          { status: 500, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }
        );
      }
    }

    // 3. 24/7 Serverless Telegram Bot Webhook
    if (url.pathname === "/webhook" && request.method === "POST") {
      try {
        const webhookSecret = env.WEBHOOK_SECRET;
        if (webhookSecret) {
          const secretHeader = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
          if (!timingSafeEqualHex(secretHeader, webhookSecret)) {
            return new Response("Unauthorized", { status: 401 });
          }
        }

        const isWorkerBotActive = env.ENABLE_WORKER_BOT === "true" || !!webhookSecret;
        if (!isWorkerBotActive) {
          return new Response(
            JSON.stringify({
              status: "inactive",
              message:
                "Worker webhook is inactive. Polling mode is running on Render. Set ENABLE_WORKER_BOT=true to enable.",
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }
          );
        }

        const update = await request.json();
        const msg =
          update.message || update.channel_post || update.edited_message || update.edited_channel_post;

        if (!msg || !msg.chat?.id) {
          return new Response("OK", { status: 200 });
        }
        if (!botToken) {
          return new Response(JSON.stringify({ error: "BOT_TOKEN is not configured on Worker" }), {
            status: 500,
            headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
          });
        }

        const chatId = msg.chat.id;
        const chatType = msg.chat.type || "";
        const rawWhTarget = (env.TARGET_CHANNEL_ID || DEFAULT_TARGET_CHANNEL).trim();
        const whTarget = rawWhTarget.startsWith("https://t.me/") ? "" : rawWhTarget;
        if (chatType === "channel") {
          const unameMatch =
            msg.chat.username && whTarget.startsWith("@") && `@${msg.chat.username}`.toLowerCase() === whTarget.toLowerCase();
          if (!whTarget || (String(chatId) !== whTarget && !unameMatch)) {
            return new Response("OK", { status: 200 });
          }
        } else if (chatType !== "private") {
          return new Response("OK", { status: 200 });
        } else if (whTarget && msg.from?.id) {
          const subCheck = await checkTelegramChannelMembership(botToken, whTarget, msg.from.id);
          if (subCheck.ok && !subCheck.member) {
            return new Response("OK", { status: 200 });
          }
        }
        const extracted = extractTeraBoxUrl(msg);
        if (!extracted) {
          return new Response("OK", { status: 200 });
        }

        const msgPwd = extractSharePwdFromInput(extracted) || extractMessagePasscode(msg);
        const resolved = await resolveTeraBoxStream(extracted, env, ctx, false, msgPwd);
        if (resolved?.requires_auth_api) {
          return new Response("OK", { status: 200 });
        }

        const tokens = parseSurlTokens(extracted);
        const surl = resolved?.surl || tokens?.shareToken || "";
        const dirPath = resolved?.dirPath || tokens?.dirPath || "";
        const resolvedPwd = resolved?.pwd || msgPwd || "";

        let videoData = null;
        if (
          resolved?.success &&
          !resolved?.metadata_only &&
          Array.isArray(resolved.videos) &&
          resolved.videos.some((v) => v && (v.stream_url || v.hls_url))
        ) {
          videoData = resolved.videos.find((v) => v && (v.stream_url || v.hls_url)) || resolved.videos[0];
        } else {
          return new Response("OK", { status: 200 });
        }

        const title = videoData.title || "TeraBox Video";
        const sizeFormatted = videoData.size ? formatBytes(videoData.size) : "";
        const streamUrl = videoData.stream_url || "";
        const thumbUrl = videoData.thumbnailUrl || "";

        const playerParams = new URLSearchParams();
        if (surl) {
          playerParams.set("v", surl);
        } else {
          playerParams.set("stream", streamUrl);
          playerParams.set("title", title);
        }
        if (dirPath) playerParams.set("path", dirPath);
        if (resolvedPwd) playerParams.set("pwd", resolvedPwd);
        if (Array.isArray(resolved?.videos) && resolved.videos.length > 1) {
          playerParams.set("list", "1");
        }
        const shortPlayerUrl = `${playerBase}/?${playerParams.toString()}`;

        const escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        const totalCount = Array.isArray(resolved?.videos) ? resolved.videos.length : 1;
        const cleanTitle = escapeHtml((totalCount > 1 ? `[${totalCount} Videos] ${title}` : title).slice(0, 120));
        const sizeLabel = escapeHtml(
          sizeFormatted && sizeFormatted !== "HD Stream" && sizeFormatted !== "0 B" && sizeFormatted !== "Unknown Size"
            ? sizeFormatted
            : (videoData.quality || "HD Stream")
        );
        const caption = `🎬 <b>${cleanTitle}</b>\n\n📦 <b>Size:</b> ${sizeLabel}`;

        const isPrivateChat = msg.chat?.type === "private";
        const compactSourceUrl =
          totalCount > 1 && /pixeldrain\.com\/l\//i.test(extracted) ? extracted : streamUrl;
        const compactTok = encodeCompactStartToken({ surl, dirPath, streamUrl: compactSourceUrl, pwd: resolvedPwd });
        const channelBtnUrl = buildMiniAppDeepLink(compactTok, env);
        const btnText = totalCount > 1
          ? `🟢 ▶️ WATCH PLAYLIST (${totalCount} VIDEOS) 🍿`
          : "🟢 ▶️ WATCH IN MINI APP (HD) 🍿";
        const replyMarkup = {
          inline_keyboard: [
            [isPrivateChat ? { text: btnText, web_app: { url: shortPlayerUrl } } : { text: btnText, url: channelBtnUrl }],
          ],
        };

        try {
          await fetch(`https://api.telegram.org/bot${botToken}/deleteMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, message_id: msg.message_id }),
          });
        } catch (e) {}

        let published = false;
        // Upload real thumbnail binary via FormData (primary -> backup; zero fake/random stock photos)
        const thumbCandidates = [thumbUrl, videoData.fallbackThumbnailUrl || ""].filter(
          (u, idx, arr) => u && u.startsWith("http") && isAllowedProxyUrl(u) && arr.indexOf(u) === idx
        );
        for (const candidateThumb of thumbCandidates) {
          if (published) break;
          try {
            const { referer, authHeader } = getContextualHeaders(candidateThumb, env);
            const thumbHeaders = {
              "User-Agent": DEFAULT_UA,
              "Accept": "image/jpeg,image/png,image/*,*/*;q=0.8",
            };
            if (referer) thumbHeaders["Referer"] = referer;
            if (authHeader) thumbHeaders["Authorization"] = authHeader;
            const imgResp = await fetchWithTimeout(
              candidateThumb,
              {
                headers: thumbHeaders,
              },
              8000
            );
            if (imgResp.ok) {
              const imgBlob = await imgResp.blob();
              if (imgBlob.size > 500 && imgBlob.size <= 8 * 1024 * 1024) {
                const form = new FormData();
                form.append("chat_id", String(chatId));
                form.append("caption", caption);
                form.append("parse_mode", "HTML");
                form.append("reply_markup", JSON.stringify(replyMarkup));
                form.append("photo", imgBlob, "preview.jpg");
                const upResp = await fetch(`https://api.telegram.org/bot${botToken}/sendPhoto`, {
                  method: "POST",
                  body: form,
                });
                const upData = await upResp.json();
                if (upData.ok) published = true;
              }
            }
          } catch (e) {}
        }

        if (!published) {
          await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: chatId,
              text: caption,
              parse_mode: "HTML",
              reply_markup: replyMarkup,
            }),
          });
        }

        return new Response("OK", { status: 200 });
      } catch (err) {
        return new Response(JSON.stringify({ error: "Webhook processing error." }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
    }

    // 4. Video Stream, Thumbnail & HLS Proxy (/?url=...)
    let targetUrl = url.searchParams.get("url");
    const b64Url = url.searchParams.get("b64");

    if (!targetUrl && b64Url) {
      try {
        const normalizedB64 = b64Url.replace(/-/g, "+").replace(/_/g, "/");
        targetUrl = atob(normalizedB64);
      } catch (e) {
        return new Response("Invalid base64 URL parameter", { status: 400 });
      }
    }

    if (!targetUrl) {
      return new Response(
        JSON.stringify({ error: "Missing 'url' query parameter. Usage: /?url=<stream_url>" }),
        { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }
      );
    }

    if (!isAllowedProxyUrl(targetUrl)) {
      return new Response(
        JSON.stringify({ error: "Access Denied: Requested domain is not permitted by proxy allowlist." }),
        { status: 403, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }
      );
    }

    try {
      const rawCk = url.searchParams.get("ck");
      const cookieSlot = rawCk !== null && /^\d+$/.test(rawCk) ? Math.min(Number(rawCk), 64) : -1;
      const shareKey = cleanShareKey(url.searchParams.get("rk") || "");

      // Legacy ?dl=1 links now redirect directly into Web Player Stream instead of triggering a file download
      if (url.searchParams.get("dl") === "1") {
        const customFn = url.searchParams.get("filename") || "";
        const streamParams = new URLSearchParams({ stream: targetUrl });
        if (customFn) streamParams.set("title", customFn);
        if (cookieSlot >= 0) streamParams.set("ck", String(cookieSlot));
        if (shareKey) streamParams.set("rk", shareKey);
        return Response.redirect(`${playerBase}/?${streamParams.toString()}`, 302);
      }
      return await serveProxiedMedia(request, url.origin, targetUrl, env, cookieSlot, shareKey);
    } catch (err) {
      return new Response(
        JSON.stringify({ error: "Gateway Stream Error", message: "Upstream media stream unavailable." }),
        {
          status: 502,
          headers: {
            ...CORS_HEADERS,
            "Content-Type": "application/json",
          },
        }
      );
    }
  },

  async scheduled(event, env, ctx) {
    const renderUrl = env.RENDER_URL || "https://teravidsplay.onrender.com";
    try {
      await fetch(renderUrl, { headers: { "User-Agent": "TeravidsPlay-KeepAlive/2027" } });
    } catch (e) {}
  },
};
