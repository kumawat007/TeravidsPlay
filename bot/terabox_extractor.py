"""
TeravidsPlay — High-Speed TeraBox & Cloud Media Resolution Engine
Zero Login / Zero Cookie Required for public TeraBox shares & folders.
Features:
- Primary Engine: Cloudflare Edge Worker resolver with Edge cache, HLS + MP4 CDN links, and folder paths.
- Secondary Engine: Resilient direct iTeraPlay resolver (strictly rate-limit aware, never bursts).
- Tertiary Engine: Direct 1024terabox / teraboxapp / terabox.app /share/list scraper (supports 20+ file folders, paths & thumbs).
- DiskWala metadata integration via official udapi.diskwala.com (+ optional authenticated DISKWALA_API_URL).
"""

import os
import re
import html
import base64
import socket
import time
import logging
import urllib.parse
import ipaddress
from typing import Dict, Any, Optional, Tuple, List
import requests

logger = logging.getLogger("TeravidsPlayBot")

# Strictly allowed TeraBox / DiskWala & CDN domain suffixes (Strict Hostname Allowlist)
ALLOWED_TERABOX_HOSTS = {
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
    "bcebos.com",
    "bdycdn.com",
    "jomodns.com",
    "teraboxcdn.com",
    "terastaticc.com",
    "terabox.net",
    "1024tera.net",
    "iteraplay.in",
    "iteraplay.com",
    "playterabox.com",
    "cloudflarestorage.com",
    "replit.dev",
    "replit.app",
    "repl.co",
    "qzz.io",
    "cdniteraplay.qzz.io",
    "teravidsplayer.vercel.app",
    "vercel.app",
    "proxyking.workers.dev",
    "workers.dev",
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
    "teravidsplay.onrender.com",
    "onrender.com",
}

# Strictly allowed public URL shorteners
ALLOWED_SHORTENERS = {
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
}

VIDEO_EXTENSIONS = (".mp4", ".mkv", ".webm", ".mov", ".m4v", ".avi", ".flv", ".ts")

DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
}


def _host_matches(host: str, domain_set: set) -> bool:
    return any(host == allowed or host.endswith("." + allowed) for allowed in domain_set)


def _has_safe_url_credentials_and_port(parsed: urllib.parse.ParseResult, allowed_ports: Tuple[int, ...]) -> bool:
    if parsed.username or parsed.password:
        return False
    try:
        port = parsed.port
    except ValueError:
        return False
    return port is None or port in allowed_ports


def is_safe_hostname(host: str) -> bool:
    """
    SSRF Protection: Strictly validates that the host is NOT a private/loopback/cloud metadata IP,
    and matches the explicit allowlist of supported media domains or trusted shorteners.
    """
    if not host:
        return False
    host = host.lower().strip()

    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        pass

    return _host_matches(host, ALLOWED_TERABOX_HOSTS) or _host_matches(host, ALLOWED_SHORTENERS)


def is_terabox_url(text: str) -> bool:
    """Strictly checks if URL hostname belongs to recognized TeraBox/DiskWala/media domain or shortener."""
    if not text:
        return False
    try:
        parsed = urllib.parse.urlparse(text)
        if parsed.scheme not in ("http", "https"):
            return False
        if not _has_safe_url_credentials_and_port(parsed, (80, 443)):
            return False
        host = (parsed.hostname or "").lower()
        return is_safe_hostname(host)
    except Exception:
        return False


def is_diskwala_url(url_str: str) -> bool:
    if not url_str:
        return False
    try:
        host = (urllib.parse.urlparse(url_str).hostname or "").lower()
        return _host_matches(host, {"diskwala.com"})
    except Exception:
        return False


def parse_diskwala_id(url_str: str) -> Optional[str]:
    if not url_str:
        return None
    m = re.search(r"/(?:app|share|v|d|f)/([a-fA-F0-9]{24})", url_str, re.I)
    if m:
        return m.group(1)
    m2 = re.search(r"\b([a-fA-F0-9]{24})\b", url_str)
    return m2.group(1) if m2 else None


def parse_platform_alias(raw_input: str) -> Optional[str]:
    s = (raw_input or "").strip()
    m_cb = re.fullmatch(r"cb_([A-Za-z0-9]{4,16})", s)
    if m_cb:
        return f"https://catbox.moe/c/{m_cb.group(1)}"
    m_pd = re.fullmatch(r"pd_([A-Za-z0-9]{4,24})", s)
    if m_pd:
        return f"https://pixeldrain.com/u/{m_pd.group(1)}"
    m_pl = re.fullmatch(r"pl_([A-Za-z0-9]{4,24})", s)
    if m_pl:
        return f"https://pixeldrain.com/l/{m_pl.group(1)}"
    return None


def parse_catbox_album_id(url_str: str) -> Optional[str]:
    if not url_str:
        return None
    try:
        parsed = urllib.parse.urlparse(url_str.strip())
        host = (parsed.hostname or "").lower()
        if not _host_matches(host, {"catbox.moe"}):
            return None
        m = re.match(r"^/c/([A-Za-z0-9]{4,16})/?$", parsed.path or "")
        return m.group(1) if m else None
    except Exception:
        return None


def is_catbox_album_url(url_str: str) -> bool:
    return bool(parse_catbox_album_id(url_str))


PIXELDRAIN_HOSTS = {
    "pixeldrain.com",
    "pixeldrain.net",
    "pixeldrain.biz",
    "pixeldrain.dev",
    "pixeldrain.nl",
    "pixeldrain.tech",
}


def parse_pixeldrain_target(url_str: str) -> Optional[Tuple[str, str]]:
    if not url_str:
        return None
    try:
        parsed = urllib.parse.urlparse(url_str.strip())
        host = (parsed.hostname or "").lower()
        if not _host_matches(host, PIXELDRAIN_HOSTS):
            return None
        m_file = re.match(r"^/(?:u|api/file)/([A-Za-z0-9_-]{4,24})(?:\.[a-z0-9]{2,5})?/?$", parsed.path or "", re.I)
        if m_file:
            return ("file", m_file.group(1))
        m_list = re.match(r"^/(?:l|api/list)/([A-Za-z0-9_-]{4,24})/?$", parsed.path or "", re.I)
        if m_list:
            return ("list", m_list.group(1))
        return None
    except Exception:
        return None


def is_pixeldrain_url(url_str: str) -> bool:
    return bool(parse_pixeldrain_target(url_str))


def is_imgbasket_url(url_str: str) -> bool:
    if not url_str:
        return False
    try:
        host = (urllib.parse.urlparse(url_str.strip()).hostname or "").lower()
        return _host_matches(host, {"imgbasket.com"})
    except Exception:
        return False


def extract_share_path(share_url: str) -> str:
    """Extracts and decodes TeraBox folder path parameter (?path=... or ?dir=...)."""
    if not share_url:
        return ""
    try:
        parsed = urllib.parse.urlparse(share_url)
        qs = urllib.parse.parse_qs(parsed.query)
        for key in ("path", "dir"):
            if key in qs and qs[key]:
                return qs[key][0].strip()
    except Exception:
        pass
    return ""


def _clean_share_password(raw_pwd: str) -> str:
    """Validates and sanitizes TeraBox extraction passcode strings."""
    cleaned = re.sub(r"\s+", "", str(raw_pwd or "").strip())
    if cleaned and re.fullmatch(r"[A-Za-z0-9_-]{1,16}", cleaned):
        return cleaned
    return ""


def extract_share_password(share_url: str) -> str:
    """Extracts TeraBox share passcode from URL query/fragment (?pwd=... / ?password=... / #pwd=...)."""
    if not share_url:
        return ""
    try:
        parsed = urllib.parse.urlparse(share_url)
        for raw_qs in (parsed.query, parsed.fragment):
            if not raw_qs:
                continue
            qs = urllib.parse.parse_qs(raw_qs)
            for key in ("pwd", "password", "passcode", "code"):
                if key in qs and qs[key]:
                    cand = _clean_share_password(qs[key][0])
                    if cand:
                        return cand
    except Exception:
        pass
    return ""


def extract_password_from_message_text(text: str) -> str:
    """Extracts explicit extraction password/passcode (e.g. 'Password: 1234', 'Passport 1234') from caption text."""
    if not text:
        return ""
    cleaned_text = re.sub(r"https?://[^\s<>\"']+", " ", text)
    m = re.search(
        r"(?:pass(?:word|code|port)?|pwd|extraction\s*code|extract\s*code|code)\s*[:=\-]?\s*([A-Za-z0-9_-]{2,16})\b",
        cleaned_text,
        re.I,
    )
    return _clean_share_password(m.group(1)) if m else ""


def inject_share_password(share_url: str, pwd: str) -> str:
    """Attaches ?pwd=<code> cleanly to a share URL if not already present."""
    clean_pwd = _clean_share_password(pwd)
    if not share_url or not clean_pwd or extract_share_password(share_url):
        return share_url
    try:
        parsed = urllib.parse.urlparse(share_url)
        qs = urllib.parse.parse_qsl(parsed.query, keep_blank_values=True)
        qs.append(("pwd", clean_pwd))
        return urllib.parse.urlunparse(parsed._replace(query=urllib.parse.urlencode(qs)))
    except Exception:
        return share_url


def extract_all_urls(text: str) -> List[str]:
    """Finds and deduplicates all verified TeraBox/DiskWala/shortener HTTP(S) URLs in exact text order."""
    if not text:
        return []
    normalized = re.sub(r"[\u200b-\u200d\ufeff]+", "", text)
    hits: List[Tuple[int, str]] = []
    seen = set()

    def _add(pos: int, raw: str):
        cleaned = raw.strip().rstrip(").,;:!?'\"]}")
        if not cleaned:
            return
        if not re.match(r"^https?://", cleaned, re.I):
            cleaned = "https://" + cleaned
        if cleaned not in seen and is_terabox_url(cleaned):
            seen.add(cleaned)
            hits.append((pos, cleaned))

    for match in re.finditer(r"https?://[^\s<>\"']+", normalized):
        _add(match.start(), match.group(0))

    for match in re.finditer(r"(?:^|[\s(])((?:www\.)?[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/[^\s<>\"']+)", normalized):
        token = match.group(1)
        if not token.lower().startswith(("http://", "https://")):
            _add(match.start(1), token)

    hits.sort(key=lambda item: item[0])
    return [u for _, u in hits]


DIRECT_STREAM_EXTENSIONS = (".mp4", ".m3u8", ".webm", ".mov", ".m4v", ".mkv")


def is_public_ip_host(host: str) -> bool:
    """Checks DNS resolution when available to block private/loopback/metadata DNS-rebinding targets."""
    if not host:
        return False
    try:
        infos = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
    except OSError:
        return True
    for info in infos:
        addr = info[4][0].split("%", 1)[0]
        try:
            ip_obj = ipaddress.ip_address(addr)
            if not ip_obj.is_global:
                return False
        except ValueError:
            return False
    return True


def is_direct_video_url(url_str: str) -> bool:
    """Validates a public HTTPS direct MP4/HLS video URL while blocking loopback/private/local hosts."""
    if not url_str:
        return False
    try:
        parsed = urllib.parse.urlparse(url_str.strip())
        if parsed.scheme != "https":
            return False
        if not _has_safe_url_credentials_and_port(parsed, (443,)):
            return False
        host = (parsed.hostname or "").lower().strip()
        if (
            not host
            or "." not in host
            or host in ("localhost", "localhost.localdomain")
            or host.endswith((".local", ".internal", ".nip.io", ".sslip.io", ".xip.io", ".localtest.me", ".lvh.me"))
        ):
            return False
        if re.fullmatch(r"(?:0x[0-9a-f]+|0\d+|\d+)(?:\.(?:0x[0-9a-f]+|0\d+|\d+))*", host):
            return False
        try:
            ipaddress.ip_address(host)
            return False
        except ValueError:
            pass
        path_lower = urllib.parse.unquote(parsed.path or "").lower()
        return any(path_lower.endswith(ext) for ext in DIRECT_STREAM_EXTENSIONS)
    except Exception:
        return False


def extract_all_direct_video_urls(text: str) -> List[str]:
    """Extracts and deduplicates public HTTPS direct video/HLS URLs from message text."""
    if not text:
        return []
    normalized = re.sub(r"[\u200b-\u200d\ufeff]+", "", text)
    found: List[str] = []
    seen = set()
    for match in re.finditer(r"https://[^\s<>\"']+", normalized, re.I):
        cleaned = match.group(0).strip().rstrip(").,;:!?'\"]}")
        if cleaned not in seen and is_direct_video_url(cleaned):
            seen.add(cleaned)
            found.append(cleaned)
    return found


def format_bytes(size_bytes: int) -> str:
    """Formats raw bytes into clean human-readable size string (e.g. 1.85 GB, 5.6 MB)."""
    try:
        size = float(size_bytes)
        if size <= 0:
            return "Unknown Size"
        for unit in ["B", "KB", "MB", "GB", "TB"]:
            if size < 1024.0:
                if unit in ["MB", "GB"]:
                    val = f"{size:.2f}".rstrip("0").rstrip(".")
                    return f"{val} {unit}"
                return f"{int(size)} {unit}"
            size /= 1024.0
        return f"{size:.2f} PB"
    except (ValueError, TypeError):
        return "Unknown Size"


def _pick_first_hls_url(streams: Any) -> Optional[str]:
    """Extracts the highest-priority HLS stream URL from either a dict or string."""
    if isinstance(streams, str) and streams.startswith("http"):
        return streams
    if isinstance(streams, dict):
        for q in ("1080p", "720p", "480p", "360p", "auto"):
            val = streams.get(q)
            if isinstance(val, str) and val.startswith("http"):
                return val
        for val in streams.values():
            if isinstance(val, str) and val.startswith("http"):
                return val
    return None


def _safe_int(value: Any, default: int = 0) -> int:
    """Safely converts numeric/string payloads into integers without throwing."""
    try:
        return max(0, int(float(value or 0)))
    except (ValueError, TypeError):
        return default


def _parse_edge_video_payload(video: Dict[str, Any], source_name: str) -> Optional[Dict[str, Any]]:
    """Normalizes the JSON schema returned by Worker/iTeraPlay engines into TeravidsPlay format."""
    if not isinstance(video, dict):
        return None
    title = video.get("title") or "TeraBox Video"
    size = _safe_int(video.get("size"))
    stream_url = (
        video.get("original_quality_url")
        or video.get("stream_url")
        or video.get("mp4_url_fast")
        or video.get("mp4_url_slow")
        or ""
    )

    hls_url = _pick_first_hls_url(video.get("fast_stream_url")) or _pick_first_hls_url(video.get("hls_url"))
    thumb = video.get("thumbnailUrl") or video.get("thumbnail") or video.get("thumb")
    fallback_thumb = video.get("fallbackThumbnailUrl") or ""
    quality = video.get("quality") or "HD"
    file_id = str(video.get("fileId") or video.get("_id") or "")
    duration = str(video.get("duration") or "")
    raw_ck = video.get("cookieSlot") if "cookieSlot" in video else video.get("cookie_slot")
    cookie_slot: Optional[int] = None
    if isinstance(raw_ck, int) and not isinstance(raw_ck, bool) and 0 <= raw_ck <= 64:
        cookie_slot = raw_ck
    elif isinstance(raw_ck, str) and raw_ck.isdigit() and 0 <= int(raw_ck) <= 64:
        cookie_slot = int(raw_ck)
    worker_first = bool(video.get("workerFirst") or video.get("worker_first"))

    has_real_name = bool(title and title not in ["TeraBox Video", "TeraBox Video Stream"])
    if stream_url or hls_url or has_real_name or thumb:
        out = {
            "success": True,
            "file_id": file_id,
            "title": title,
            "size_bytes": size,
            "size_formatted": format_bytes(size) if size > 0 else "HD Stream",
            "thumbnail": thumb,
            "fallback_thumbnail": fallback_thumb if fallback_thumb != thumb else "",
            "stream_url": stream_url or hls_url or "",
            "hls_url": hls_url,
            "download_url": stream_url or "",
            "quality": quality,
            "duration": duration,
            "source": source_name,
        }
        if cookie_slot is not None:
            out["cookie_slot"] = cookie_slot
        if worker_first:
            out["worker_first"] = True
        return out
    return None


def _map_share_list_videos(items: list, source_name: str = "TeraBox Metadata") -> List[Dict[str, Any]]:
    """Maps all non-folder video items from a TeraBox share/list payload into normalized dicts."""
    if not items:
        return []
    videos = [
        it for it in items
        if str(it.get("isdir", "0")) != "1"
        and (
            str(it.get("category", "")) == "1"
            or (it.get("server_filename", "").lower().endswith(VIDEO_EXTENSIONS))
        )
    ]
    if not videos:
        videos = [it for it in items if str(it.get("isdir", "0")) != "1"]

    mapped = []
    for item in videos:
        filename = item.get("server_filename") or "TeraBox Video"
        size = _safe_int(item.get("size"))
        thumbs = item.get("thumbs") or {}
        thumb = thumbs.get("url3") or thumbs.get("url2") or thumbs.get("url1") or thumbs.get("icon")
        backup_thumb = thumbs.get("url2") or thumbs.get("url1") or ""
        dlink = item.get("dlink") or ""
        mapped.append({
            "success": True,
            "file_id": str(item.get("fs_id") or ""),
            "title": filename,
            "size_bytes": size,
            "size_formatted": format_bytes(size) if size > 0 else "HD Stream",
            "thumbnail": thumb,
            "fallback_thumbnail": backup_thumb if backup_thumb != thumb else "",
            "stream_url": dlink,
            "hls_url": None,
            "download_url": dlink,
            "quality": "HD",
            "duration": "",
            "source": "TeraBox Direct Scraper" if dlink else source_name,
        })
    return mapped


def _parse_ndus_pool(explicit_cookie: Optional[str] = None) -> List[str]:
    """Builds a deduplicated ordered list of clean TeraBox ndus cookies from NDUS_COOKIES/NDUS_COOKIE/NDUS_COOKIE_1..15."""
    pool: List[str] = []
    seen = set()

    def _push_raw(raw_val: Optional[str]) -> None:
        if not raw_val:
            return
        for part in re.split(r"[\r\n,;]+", str(raw_val)):
            tok = part.strip().strip('"').strip("'").strip()
            if tok.lower().startswith("ndus="):
                tok = tok[5:].strip()
            if tok and len(tok) >= 8 and not re.search(r"[\r\n\s;,]", tok) and tok not in seen:
                seen.add(tok)
                pool.append(tok)

    _push_raw(explicit_cookie)
    _push_raw(os.getenv("NDUS_COOKIES", ""))
    _push_raw(os.getenv("NDUS_COOKIE", ""))
    for i in range(1, 16):
        _push_raw(os.getenv(f"NDUS_COOKIE_{i}", ""))
    return pool


class TeraBoxExtractor:
    def __init__(self, ndus_cookie: Optional[str] = None, worker_url: Optional[str] = None):
        self.ndus_pool = _parse_ndus_pool(ndus_cookie)
        self.ndus_cookie = self.ndus_pool[0] if self.ndus_pool else ""
        self.worker_url = (worker_url or os.getenv("WORKER_URL", "https://teravidsplay.proxyking.workers.dev")).rstrip("/")
        self.diskwala_api_url = os.getenv("DISKWALA_API_URL", "").strip()
        self.diskwala_api_key = os.getenv("DISKWALA_API_KEY", "").strip()
        self.pixeldrain_api_key = os.getenv("PIXELDRAIN_API_KEY", "").strip()
        self.session = requests.Session()
        self.session.headers.update(DEFAULT_HEADERS)
        self.last_diagnostics: List[str] = []
        if self.ndus_cookie:
            for cookie_domain in (".terabox.com", ".terabox.app", ".1024terabox.com", ".1024tera.com", ".teraboxapp.com"):
                self.session.cookies.set("ndus", self.ndus_cookie, domain=cookie_domain)
                self.session.cookies.set("lang", "en", domain=cookie_domain)

    def _expand_short_url(self, raw_url: str) -> str:
        """Expands allowed shorteners safely (max 5 hops, strict SSRF host validation on every hop)."""
        current = raw_url
        for _ in range(5):
            parsed = urllib.parse.urlparse(current)
            host = (parsed.hostname or "").lower()
            if not _host_matches(host, ALLOWED_SHORTENERS):
                break
            try:
                resp = requests.head(current, headers=DEFAULT_HEADERS, allow_redirects=False, timeout=4)
                loc = resp.headers.get("Location")
                if not loc and (resp.status_code == 405 or resp.status_code >= 400):
                    with requests.get(current, headers=DEFAULT_HEADERS, allow_redirects=False, stream=True, timeout=4) as g:
                        loc = g.headers.get("Location")
                if not loc:
                    break
                next_url = urllib.parse.urljoin(current, loc)
                next_parsed = urllib.parse.urlparse(next_url)
                if next_parsed.scheme in ("http", "https") and is_safe_hostname(next_parsed.hostname or ""):
                    current = next_url
                else:
                    break
            except Exception as e:
                logger.warning(f"[TeraBoxExtractor] Shortener resolution notice: {e}")
                break
        return current

    def parse_surl(self, share_url: str) -> Optional[str]:
        """Extracts the shorturl or canonical platform token from any supported URL pattern."""
        try:
            if parse_platform_alias(share_url):
                return share_url.strip()
            album_id = parse_catbox_album_id(share_url)
            if album_id:
                return f"cb_{album_id}"
            pd_target = parse_pixeldrain_target(share_url)
            if pd_target:
                kind, pid = pd_target
                return f"{'pl' if kind == 'list' else 'pd'}_{pid}"
            if is_diskwala_url(share_url):
                return parse_diskwala_id(share_url)
            if is_imgbasket_url(share_url):
                return None

            parsed = urllib.parse.urlparse(share_url)
            query = urllib.parse.parse_qs(parsed.query)

            for key in ("surl", "v", "s"):
                if key in query and query[key]:
                    return query[key][0].strip()

            match = re.search(r"/(?:s|v)/([a-zA-Z0-9_-]+)", share_url)
            if match:
                return match.group(1)

            if "surl=" in share_url:
                parts = share_url.split("surl=")
                if len(parts) > 1:
                    return parts[1].split("&")[0].split("#")[0].strip()

            return None
        except Exception:
            return None

    def parse_surl_pair(self, share_url: str) -> Tuple[Optional[str], str, str]:
        """
        Returns (raw_token, share_token_with_1, short_token_for_surl_param).
        Properly strips leading '1' on 23+ char share IDs even when containing '-' or '_',
        while preserving genuine 22-char query tokens starting with '1'.
        """
        raw = self.parse_surl(share_url)
        if not raw:
            return None, "", ""

        from_query = bool(re.search(r"[?&](?:surl|v|s)=", share_url)) and not re.search(r"/(?:s|v)/", share_url)
        has_added_one = raw.startswith("1") and len(raw) >= 23
        share_tok = raw if has_added_one else ("1" + raw if (from_query or not raw.startswith("1")) else raw)
        short_tok = raw[1:] if has_added_one else raw
        return raw, share_tok, short_tok

    def resolve_diskwala(self, url_str: str) -> Dict[str, Any]:
        """Resolves DiskWala /app/<id> metadata via official udapi.diskwala.com (and optional configured API)."""
        file_id = parse_diskwala_id(url_str)
        if not file_id:
            return {"success": False, "platform": "diskwala", "message": "Invalid DiskWala link ID."}

        if self.diskwala_api_url and self.diskwala_api_url.startswith("https://"):
            try:
                sep = "&" if "?" in self.diskwala_api_url else "?"
                ep = f"{self.diskwala_api_url}{sep}url={urllib.parse.quote(url_str, safe='')}"
                hdrs = dict(DEFAULT_HEADERS)
                if self.diskwala_api_key:
                    hdrs["Authorization"] = f"Bearer {self.diskwala_api_key}"
                    hdrs["x-api-key"] = self.diskwala_api_key
                r = requests.get(ep, headers=hdrs, timeout=10)
                if r.status_code == 200:
                    payload = r.json()
                    items = payload if isinstance(payload, list) else (payload.get("videos") or ([payload["fileInfo"]] if payload.get("fileInfo") else []))
                    vids = []
                    for it in items:
                        if isinstance(it, dict) and (it.get("stream_url") or it.get("download_url") or it.get("url")):
                            stream_u = it.get("download_url") or it.get("url") or it.get("stream_url") or ""
                            hls_u = it.get("stream_url") if str(it.get("stream_url", "")).endswith(".m3u8") else None
                            sz = _safe_int(it.get("size"))
                            vids.append({
                                "success": True,
                                "file_id": file_id,
                                "title": it.get("file_name") or it.get("name") or it.get("title") or "DiskWala Video",
                                "size_bytes": sz,
                                "size_formatted": format_bytes(sz) if sz > 0 else "HD Stream",
                                "thumbnail": it.get("thumbnailUrl") or it.get("thumbnail") or "",
                                "stream_url": stream_u,
                                "hls_url": hls_u,
                                "download_url": stream_u,
                                "quality": it.get("quality") or "HD",
                                "duration": "",
                                "source": "DiskWala API",
                            })
                    if vids:
                        return {**vids[0], "platform": "diskwala", "surl": file_id, "videos": vids}
            except Exception as e:
                logger.warning(f"[TeraBoxExtractor] Configured DiskWala API notice: {e}")

        try:
            r = requests.post(
                "https://udapi.diskwala.com/api/v1/file/temp_info",
                json={"id": file_id},
                headers={**DEFAULT_HEADERS, "Origin": "https://www.diskwala.com", "Referer": "https://www.diskwala.com/"},
                timeout=6,
            )
            if r.status_code == 200:
                data = r.json()
                fi = data.get("fileInfo") or {}
                up = data.get("uploader") or {}
                ext = str(fi.get("extension") or "mp4").upper()
                sz = _safe_int(fi.get("size"))
                return {
                    "success": False,
                    "platform": "diskwala",
                    "surl": file_id,
                    "requires_auth_api": True,
                    "title": f"DiskWala {ext} Video",
                    "size_bytes": sz,
                    "size_formatted": format_bytes(sz) if sz > 0 else "Unknown Size",
                    "thumbnail": up.get("p_p") or "",
                    "uploader": up.get("name") or "",
                    "message": "DiskWala playback requires DiskWala App authentication or DISKWALA_API_URL credentials.",
                }
        except Exception as e:
            self.last_diagnostics.append(f"DiskWala temp_info error: {e}")

        return {
            "success": False,
            "platform": "diskwala",
            "surl": file_id,
            "requires_auth_api": True,
            "message": "DiskWala video could not be extracted without authenticated API access.",
        }

    def _safe_get_stream(self, start_url: str, headers: Dict[str, str], timeout: int = 8, max_hops: int = 4) -> requests.Response:
        """Performs GET with strict redirect allowlist + public-IP checks to prevent redirect-based SSRF."""
        current = start_url
        for _ in range(max_hops + 1):
            parsed = urllib.parse.urlparse(current)
            host = (parsed.hostname or "").lower()
            if not is_terabox_url(current) or not is_public_ip_host(host):
                raise ValueError("Blocked unsafe or unauthorized redirect target")
            r = requests.get(current, headers=headers, allow_redirects=False, stream=True, timeout=timeout)
            if r.status_code in (301, 302, 303, 307, 308):
                loc = r.headers.get("Location")
                r.close()
                if not loc:
                    return r
                next_url = urllib.parse.urljoin(current, loc)
                next_parsed = urllib.parse.urlparse(next_url)
                next_host = (next_parsed.hostname or "").lower()
                if not is_terabox_url(next_url) or not is_public_ip_host(next_host):
                    raise ValueError("Blocked unauthorized redirect destination")
                current = next_url
                continue
            return r
        raise ValueError("Too many redirects")

    def resolve_catbox_album(self, url_str: str) -> Dict[str, Any]:
        """Resolves Catbox.moe /c/<album_id> albums into playable multi-video playlists."""
        album_id = parse_catbox_album_id(url_str)
        if not album_id:
            return {"success": False, "platform": "catbox-album", "message": "Invalid Catbox album ID."}

        album_url = f"https://catbox.moe/c/{album_id}"
        try:
            with self._safe_get_stream(
                album_url,
                headers={**DEFAULT_HEADERS, "Referer": "https://catbox.moe/", "Accept": "text/html,*/*"},
                timeout=8,
            ) as r:
                if r.status_code != 200:
                    return {
                        "success": False,
                        "platform": "catbox-album",
                        "surl": f"cb_{album_id}",
                        "message": "Catbox album not found." if r.status_code == 404 else f"Catbox album returned HTTP {r.status_code}.",
                    }
                chunks = []
                total_read = 0
                for chunk in r.iter_content(chunk_size=16384):
                    if not chunk:
                        continue
                    chunks.append(chunk)
                    total_read += len(chunk)
                    if total_read >= 512000:
                        break
                body = (
                    b"".join(chunks).decode(r.encoding or "utf-8", errors="replace")[:512000]
                    if chunks
                    else (r.text[:512000] if isinstance(getattr(r, "text", None), str) else "")
                )
            title_m = re.search(r"<title[^>]*>([^<]+)</title>", body, re.I)
            album_title = html.unescape(title_m.group(1)).strip() if title_m else ""
            album_title = re.sub(r"\s*[-|]\s*Catbox(?:\.moe)?\s*$", "", album_title, flags=re.I).strip()
            if not album_title or re.match(r"^catbox", album_title, re.I):
                h1_m = re.search(r"<h1[^>]*>([^<]+)</h1>", body, re.I)
                if h1_m:
                    album_title = html.unescape(h1_m.group(1)).strip()

            seen = set()
            video_urls: List[str] = []
            for raw_u in re.findall(r"https?://files\.catbox\.moe/[a-zA-Z0-9._-]+", body, re.I):
                norm_u = re.sub(r"^http://", "https://", raw_u, flags=re.I)
                if norm_u not in seen and norm_u.lower().endswith(VIDEO_EXTENSIONS):
                    seen.add(norm_u)
                    video_urls.append(norm_u)

            if not video_urls:
                return {
                    "success": False,
                    "platform": "catbox-album",
                    "surl": f"cb_{album_id}",
                    "message": "No playable video files found in this Catbox album.",
                }

            videos: List[Dict[str, Any]] = []
            for idx, fu in enumerate(video_urls):
                fname = urllib.parse.unquote(fu.rsplit("/", 1)[-1] or f"Video_{idx + 1}.mp4")
                clean_name = re.sub(r"\.[a-z0-9]{2,5}$", "", fname, flags=re.I).replace("_", " ").replace("-", " ").strip()
                videos.append({
                    "success": True,
                    "file_id": fname,
                    "title": album_title if (album_title and len(video_urls) == 1) else (clean_name or f"Catbox Video {idx + 1}"),
                    "size_bytes": 0,
                    "size_formatted": "HD Stream",
                    "thumbnail": "",
                    "fallback_thumbnail": "",
                    "stream_url": fu,
                    "hls_url": None,
                    "download_url": fu,
                    "quality": "HD",
                    "duration": "",
                    "source": "Catbox Album",
                })

            return {
                **videos[0],
                "platform": "catbox-album",
                "surl": f"cb_{album_id}",
                "dir_path": f"/{album_title}" if album_title else "",
                "videos": videos,
            }
        except Exception as e:
            self.last_diagnostics.append(f"Catbox album err: {type(e).__name__}: {e}")
            return {
                "success": False,
                "platform": "catbox-album",
                "surl": f"cb_{album_id}",
                "message": "Failed to resolve Catbox album.",
            }

    def resolve_pixeldrain(self, url_str: str) -> Dict[str, Any]:
        """Resolves Pixeldrain /u/<id>, /api/file/<id>, and /l/<list_id> via official Pixeldrain REST API."""
        target = parse_pixeldrain_target(url_str)
        if not target:
            return {"success": False, "platform": "pixeldrain", "message": "Invalid Pixeldrain link ID."}

        kind, pid = target
        surl_tok = f"{'pl' if kind == 'list' else 'pd'}_{pid}"
        hdrs = {"User-Agent": DEFAULT_HEADERS["User-Agent"], "Accept": "application/json"}
        if self.pixeldrain_api_key:
            tok = base64.b64encode(f":{self.pixeldrain_api_key}".encode("utf-8")).decode("ascii")
            hdrs["Authorization"] = f"Basic {tok}"

        def _thumb(fid: str, has_thumb: bool, mirror: str = "pixeldrain.net") -> str:
            return f"https://{mirror}/api/file/{urllib.parse.quote(fid, safe='')}/thumbnail" if has_thumb else ""

        def _fetch_pd_json(path_suffix: str):
            last_exc = None
            for pd_host in ("pixeldrain.net", "pixeldrain.com"):
                try:
                    with self._safe_get_stream(f"https://{pd_host}{path_suffix}", headers=hdrs, timeout=8) as r:
                        body_json = r.json() if getattr(r, "text", None) is not None else {}
                        return r.status_code, body_json
                except Exception as exc:
                    last_exc = exc
            if last_exc:
                raise last_exc
            raise RuntimeError("Pixeldrain request failed")

        try:
            if kind == "list":
                status_code, data = _fetch_pd_json(f"/api/list/{urllib.parse.quote(pid, safe='')}")
                if status_code != 200:
                    return {
                        "success": False,
                        "platform": "pixeldrain",
                        "surl": surl_tok,
                        "message": "Pixeldrain album not found or expired." if status_code == 404 else f"Pixeldrain returned HTTP {status_code}.",
                    }
                raw_files = data.get("files") if isinstance(data, dict) else []
                videos: List[Dict[str, Any]] = []
                for idx, f in enumerate(raw_files or []):
                    if not isinstance(f, dict) or not f.get("id"):
                        continue
                    fid = str(f["id"])
                    fname = str(f.get("name") or f"Pixeldrain Video {idx + 1}")
                    mime = str(f.get("mime_type") or "").lower()
                    if not (mime.startswith("video/") or fname.lower().endswith(VIDEO_EXTENSIONS)):
                        continue
                    sz = _safe_int(f.get("size"))
                    has_th = bool(f.get("thumbnail_href"))
                    stream_u = f"https://pixeldrain.net/api/file/{urllib.parse.quote(fid, safe='')}"
                    videos.append({
                        "success": True,
                        "file_id": fid,
                        "title": fname,
                        "size_bytes": sz,
                        "size_formatted": format_bytes(sz) if sz > 0 else "HD Stream",
                        "thumbnail": _thumb(fid, has_th, "pixeldrain.net"),
                        "fallback_thumbnail": _thumb(fid, has_th, "pixeldrain.com"),
                        "stream_url": stream_u,
                        "hls_url": None,
                        "download_url": stream_u,
                        "quality": "HD",
                        "duration": "",
                        "source": "Pixeldrain Album",
                    })
                if not videos:
                    return {
                        "success": False,
                        "platform": "pixeldrain",
                        "surl": surl_tok,
                        "message": "No playable video files found in this Pixeldrain album.",
                    }
                list_title = str(data.get("title") or "").strip()
                return {
                    **videos[0],
                    "platform": "pixeldrain",
                    "surl": surl_tok,
                    "dir_path": f"/{list_title}" if list_title else "",
                    "videos": videos,
                }

            status_code, data = _fetch_pd_json(f"/api/file/{urllib.parse.quote(pid, safe='')}/info")
            if status_code != 200 or not isinstance(data, dict) or data.get("success") is False:
                return {
                    "success": False,
                    "platform": "pixeldrain",
                    "surl": surl_tok,
                    "message": (data.get("message") if isinstance(data, dict) else None) or (
                        "Pixeldrain file not found or expired." if status_code == 404 else f"Pixeldrain returned HTTP {status_code}."
                    ),
                }

            mime = str(data.get("mime_type") or "").lower()
            fname = str(data.get("name") or "")
            if mime and not mime.startswith("video/") and mime != "application/octet-stream" and not fname.lower().endswith(VIDEO_EXTENSIONS):
                return {
                    "success": False,
                    "platform": "pixeldrain",
                    "surl": surl_tok,
                    "message": f"Unsupported Pixeldrain file type ({mime}).",
                }

            sz = _safe_int(data.get("size"))
            has_th = bool(data.get("thumbnail_href"))
            thumb_u = _thumb(pid, has_th, "pixeldrain.net")
            fallback_thumb_u = _thumb(pid, has_th, "pixeldrain.com")
            avail = str(data.get("availability") or "").lower()
            if avail:
                needs_key = (not self.pixeldrain_api_key) and any(k in avail for k in ("captcha", "rate_limited", "hotlink"))
                return {
                    "success": False,
                    "platform": "pixeldrain",
                    "surl": surl_tok,
                    "requires_auth_api": needs_key,
                    "title": fname or f"Pixeldrain Video {pid}",
                    "size_bytes": sz,
                    "size_formatted": format_bytes(sz) if sz > 0 else "Unknown Size",
                    "thumbnail": thumb_u,
                    "fallback_thumbnail": fallback_thumb_u,
                    "message": data.get("availability_message") or (
                        "This stream is temporarily busy on this route. Please try again shortly or check our Telegram channel."
                        if needs_key else f"Pixeldrain file unavailable ({data.get('availability')})."
                    ),
                }

            stream_u = f"https://pixeldrain.net/api/file/{urllib.parse.quote(pid, safe='')}"
            item = {
                "success": True,
                "file_id": pid,
                "title": fname or f"Pixeldrain Video {pid}",
                "size_bytes": sz,
                "size_formatted": format_bytes(sz) if sz > 0 else "HD Stream",
                "thumbnail": thumb_u,
                "fallback_thumbnail": fallback_thumb_u,
                "stream_url": stream_u,
                "hls_url": None,
                "download_url": stream_u,
                "quality": "HD",
                "duration": "",
                "source": "Pixeldrain",
            }
            return {**item, "platform": "pixeldrain", "surl": surl_tok, "dir_path": "", "videos": [item]}
        except Exception as e:
            self.last_diagnostics.append(f"Pixeldrain err: {type(e).__name__}: {e}")
            return {
                "success": False,
                "platform": "pixeldrain",
                "surl": surl_tok,
                "message": "Failed to resolve Pixeldrain link.",
            }

    def resolve_imgbasket(self, url_str: str) -> Dict[str, Any]:
        """Resolves ImgBasket share/album pages into direct video stream URLs."""
        if not is_imgbasket_url(url_str):
            return {"success": False, "platform": "imgbasket", "message": "Invalid ImgBasket link."}
        def _build_direct_item(target_url: str, size_bytes: int = 0) -> Dict[str, Any]:
            fname = urllib.parse.unquote(urllib.parse.urlparse(target_url).path.rsplit("/", 1)[-1] or "ImgBasket Video")
            clean_name = re.sub(r"\.[a-z0-9]{2,5}$", "", fname, flags=re.I).replace("_", " ").replace("-", " ").strip()
            sz = _safe_int(size_bytes)
            item = {
                "success": True,
                "file_id": "ib_1",
                "title": clean_name or "ImgBasket Video",
                "size_bytes": sz,
                "size_formatted": format_bytes(sz) if sz > 0 else "Full HD Stream",
                "thumbnail": "",
                "fallback_thumbnail": "",
                "stream_url": target_url,
                "hls_url": None,
                "download_url": target_url,
                "quality": "HD",
                "duration": "",
                "source": "ImgBasket",
            }
            return {**item, "platform": "imgbasket", "surl": "", "dir_path": "", "videos": [item]}

        if is_direct_video_url(url_str):
            return _build_direct_item(url_str)

        try:
            with self._safe_get_stream(
                url_str,
                headers={**DEFAULT_HEADERS, "Referer": "https://imgbasket.com/", "Accept": "text/html,*/*"},
                timeout=8,
            ) as r:
                if r.status_code != 200:
                    return {
                        "success": False,
                        "platform": "imgbasket",
                        "message": "ImgBasket link not found or expired." if r.status_code == 404 else f"ImgBasket returned HTTP {r.status_code}.",
                    }
                ctype = (r.headers.get("Content-Type") or "").lower()
                if ctype.startswith("video/"):
                    clen = _safe_int(r.headers.get("Content-Length"))
                    return _build_direct_item(r.url or url_str, clen)

                chunks = []
                total_read = 0
                for chunk in r.iter_content(chunk_size=16384):
                    if not chunk:
                        continue
                    chunks.append(chunk)
                    total_read += len(chunk)
                    if total_read >= 512000:
                        break
                body = b"".join(chunks).decode(r.encoding or "utf-8", errors="replace")[:512000]
            if re.search(r'type=["\']password["\']', body, re.I) and not re.search(r"<(?:video|source)\b", body, re.I):
                return {
                    "success": False,
                    "platform": "imgbasket",
                    "message": "This ImgBasket link is password-protected; remove the password or use the direct file link.",
                }

            title_m = re.search(r"<title[^>]*>([^<]+)</title>", body, re.I)
            page_title = html.unescape(title_m.group(1)).strip() if title_m else ""
            page_title = re.sub(r"\s*[·|-]\s*ImgBasket.*$", "", page_title, flags=re.I).strip()

            thumb_m = (
                re.search(r'<meta[^>]+(?:property|name)=["\']og:image["\'][^>]+content=["\']([^"\']+)["\']', body, re.I)
                or re.search(r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\']og:image["\']', body, re.I)
                or re.search(r'<video\b[^>]+poster=["\']([^"\']+)["\']', body, re.I)
            )
            thumb_u = urllib.parse.urljoin(url_str, html.unescape(thumb_m.group(1))) if thumb_m else ""
            if thumb_u and not is_terabox_url(thumb_u):
                thumb_u = ""

            cands: List[str] = []
            def _add_cand(raw_u: str):
                if not raw_u:
                    return
                abs_u = urllib.parse.urljoin(url_str, html.unescape(raw_u))
                if abs_u not in cands and is_terabox_url(abs_u):
                    cands.append(abs_u)

            for m in re.finditer(r'<meta[^>]+(?:property|name)=["\']og:video(?::secure_url|:url)?["\'][^>]+content=["\']([^"\']+)["\']', body, re.I):
                _add_cand(m.group(1))
            for m in re.finditer(r'<(?:video|source)\b[^>]+src=["\']([^"\']+)["\']', body, re.I):
                _add_cand(m.group(1))
            for m in re.finditer(r'https?://[^\s"\'<>]+?\.(?:mp4|webm|mov|m4v|mkv)(?:\?[^\s"\'<>]*)?', body, re.I):
                _add_cand(m.group(0))

            if not cands:
                return {
                    "success": False,
                    "platform": "imgbasket",
                    "message": "No playable video stream found on this ImgBasket link. Try pasting the Direct link.",
                }

            videos: List[Dict[str, Any]] = []
            for idx, su in enumerate(cands):
                fname = urllib.parse.unquote(urllib.parse.urlparse(su).path.rsplit("/", 1)[-1] or "")
                clean_name = re.sub(r"\.[a-z0-9]{2,5}$", "", fname, flags=re.I).replace("_", " ").replace("-", " ").strip()
                videos.append({
                    "success": True,
                    "file_id": f"ib_{idx + 1}",
                    "title": page_title if (len(cands) == 1 and page_title) else (clean_name or f"ImgBasket Video {idx + 1}"),
                    "size_bytes": 0,
                    "size_formatted": "Full HD Stream",
                    "thumbnail": thumb_u if idx == 0 else "",
                    "fallback_thumbnail": "",
                    "stream_url": su,
                    "hls_url": None,
                    "download_url": su,
                    "quality": "HD",
                    "duration": "",
                    "source": "ImgBasket",
                })
            return {
                **videos[0],
                "platform": "imgbasket",
                "surl": "",
                "dir_path": f"/{page_title}" if (len(videos) > 1 and page_title) else "",
                "videos": videos,
            }
        except Exception as e:
            self.last_diagnostics.append(f"ImgBasket err: {type(e).__name__}: {e}")
            return {"success": False, "platform": "imgbasket", "message": "Failed to resolve ImgBasket link."}

    def resolve_via_worker_engine(self, surl_or_url: str, pwd: str = "") -> Optional[Dict[str, Any]]:
        """
        Primary Engine for Cloud & Datacenter Deployments (Render / Koyeb / VPS):
        Queries the Cloudflare Edge Worker API (preserving full folder URL/path and passcode) and parses ALL returned videos.
        """
        if not self.worker_url:
            self.last_diagnostics.append("Worker Engine skipped: worker_url is empty")
            return None

        _, share_token, _ = self.parse_surl_pair(surl_or_url)
        dir_path = extract_share_path(surl_or_url)
        eff_pwd = _clean_share_password(pwd) or extract_share_password(surl_or_url)

        if parse_platform_alias(surl_or_url) or is_pixeldrain_url(surl_or_url) or is_catbox_album_url(surl_or_url) or is_imgbasket_url(surl_or_url) or is_diskwala_url(surl_or_url):
            target = surl_or_url
        elif surl_or_url.startswith("http") and dir_path:
            target = surl_or_url
        elif share_token:
            target = f"https://1024terabox.com/s/{share_token}"
        else:
            target = surl_or_url

        t0 = time.time()
        try:
            endpoint = f"{self.worker_url}/api/resolve?surl={urllib.parse.quote(target, safe='')}"
            if eff_pwd:
                endpoint += f"&pwd={urllib.parse.quote(eff_pwd, safe='')}"
            logger.info(f"[TeraBoxExtractor] Resolving via Edge Worker: {endpoint}")
            resp = requests.get(endpoint, headers={"User-Agent": DEFAULT_HEADERS["User-Agent"]}, timeout=18)
            elapsed = time.time() - t0
            self.last_diagnostics.append(f"Worker -> status {resp.status_code} ({elapsed:.1f}s)")
            logger.info(f"[TeraBoxExtractor] Edge Worker HTTP status: {resp.status_code} ({elapsed:.2f}s)")

            data: Dict[str, Any] = {}
            if resp.text:
                try:
                    data = resp.json()
                except Exception:
                    data = {}

            if data.get("requires_auth_api"):
                pm = data.get("partial_metadata") or {}
                sz = _safe_int(pm.get("size"))
                return {
                    "success": False,
                    "platform": data.get("platform", "diskwala"),
                    "surl": data.get("diskwala_id") or data.get("surl") or "",
                    "requires_auth_api": True,
                    "title": pm.get("title") or "DiskWala Video",
                    "size_bytes": sz,
                    "size_formatted": format_bytes(sz) if sz > 0 else "Unknown Size",
                    "thumbnail": pm.get("thumbnailUrl") or "",
                    "message": data.get("message") or "Authenticated API required for DiskWala.",
                }

            if resp.status_code == 200 and data.get("success") and data.get("videos"):
                parsed_videos = [
                    pv for pv in (_parse_edge_video_payload(v, "Cloudflare Edge Engine") for v in data["videos"])
                    if pv
                ]
                playable_videos = [pv for pv in parsed_videos if pv.get("stream_url") or pv.get("hls_url")]
                if playable_videos and not data.get("metadata_only"):
                    lead = playable_videos[0]
                    logger.info(
                        f"[TeraBoxExtractor] Resolved via Worker: {len(playable_videos)} playable item(s), "
                        f"lead='{lead['title']}' ({lead['size_formatted']})"
                    )
                    return {
                        **lead,
                        "surl": data.get("surl") or share_token,
                        "dir_path": data.get("dirPath") or dir_path,
                        "videos": playable_videos,
                    }
                if parsed_videos:
                    meta_lead = parsed_videos[0]
                    logger.info(f"[TeraBoxExtractor] Worker returned metadata_only (no stream URL): '{meta_lead['title']}'")
                    return {
                        "success": False,
                        "metadata_only": True,
                        "surl": data.get("surl") or share_token,
                        "dir_path": data.get("dirPath") or dir_path,
                        "title": meta_lead.get("title") or "TeraBox Video",
                        "size_bytes": meta_lead.get("size_bytes") or 0,
                        "size_formatted": meta_lead.get("size_formatted") or "Unknown Size",
                        "thumbnail": meta_lead.get("thumbnail") or "",
                        "stream_url": "",
                        "hls_url": None,
                        "videos": [],
                        "message": "TeraBox upstream verification blocked stream URL extraction right now.",
                    }

            partial = data.get("partial_metadata")
            if partial and (partial.get("title") or partial.get("thumbnailUrl")):
                title = partial.get("title", "TeraBox Video")
                size = _safe_int(partial.get("size"))
                thumb = partial.get("thumbnailUrl")
                logger.info(f"[TeraBoxExtractor] Resolved partial metadata via Worker: '{title}'")
                return {
                    "success": False,
                    "metadata_only": True,
                    "surl": data.get("surl") or share_token,
                    "dir_path": data.get("dirPath") or dir_path,
                    "file_id": "",
                    "title": title,
                    "size_bytes": size,
                    "size_formatted": format_bytes(size) if size > 0 else "Unknown Size",
                    "thumbnail": thumb,
                    "stream_url": "",
                    "hls_url": None,
                    "download_url": "",
                    "quality": "HD",
                    "duration": "",
                    "source": "Cloudflare Edge Engine (Metadata)",
                    "videos": [],
                    "message": "TeraBox upstream verification blocked stream URL extraction right now.",
                }

        except Exception as e:
            err_msg = f"Worker notice: {type(e).__name__}: {e}"
            self.last_diagnostics.append(err_msg)
            logger.info(f"[TeraBoxExtractor] {err_msg} -> Falling back cleanly")

        return None

    def resolve_via_highspeed_engine(self, share_url: str) -> Tuple[Optional[Dict[str, Any]], bool]:
        """
        Secondary Engine: Queries iTeraPlay edge resolver safely (single-shot, returns all folder videos).
        Returns (result_dict_or_None, should_short_circuit_remaining_candidates).
        """
        try:
            headers = {
                "User-Agent": DEFAULT_HEADERS["User-Agent"],
                "Referer": "https://iteraplay.in/",
                "Origin": "https://iteraplay.in",
                "Content-Type": "application/json",
            }
            resp = requests.post(
                "https://iteraplay.in/api/videos/import",
                json={"url": share_url},
                headers=headers,
                timeout=10,
            )
            if resp.status_code in (403, 429) or "rate limit" in (resp.text or "").lower():
                self.last_diagnostics.append(f"iTeraPlay HTTP {resp.status_code} ({share_url})")
                logger.info(f"[TeraBoxExtractor] HighSpeed Engine rate-limited ({resp.status_code}) for {share_url}")
                return None, True
            if resp.status_code == 200:
                data = resp.json()
                if data.get("success") and data.get("videos"):
                    parsed_videos = [
                        pv for pv in (_parse_edge_video_payload(v, "HighSpeed Edge Engine") for v in data["videos"])
                        if pv
                    ]
                    if parsed_videos:
                        return {**parsed_videos[0], "videos": parsed_videos}, False
                status = data.get("status", "")
                if status in ("captcha_required", "rate_limited"):
                    self.last_diagnostics.append(f"iTeraPlay status: {status}")
                    return None, True
            else:
                self.last_diagnostics.append(f"iTeraPlay HTTP {resp.status_code} ({share_url})")
        except Exception as e:
            self.last_diagnostics.append(f"iTeraPlay err ({share_url}): {type(e).__name__}")
            logger.warning(f"[TeraBoxExtractor] HighSpeed Engine notice: {e}")
        return None, False

    def resolve_via_direct_scraper(self, short_token: str, dir_path: str = "", pwd: str = "") -> Optional[Dict[str, Any]]:
        """
        Tertiary Fallback: Queries verified working TeraBox mirrors (1024terabox.com first, then teraboxapp.com / terabox.app)
        via /share/list + /share/verify (supporting passcode unlock + default '1234' fallback) and multi-video folders.
        """
        if not short_token:
            return None

        explicit_pwd = _clean_share_password(pwd)
        default_pwd = _clean_share_password(os.getenv("DEFAULT_TERABOX_PWD", "1234")) or "1234"
        unlock_pwd = explicit_pwd or default_pwd

        hosts_to_try = ["1024terabox.com", "teraboxapp.com", "teraboxlink.com", "www.terabox.app"]
        cookie_candidates = self.ndus_pool[:3] if self.ndus_pool else [""]
        last_meta_res: Optional[Dict[str, Any]] = None
        for ndus_tok in cookie_candidates:
            for host in hosts_to_try:
                try:
                    referer_url = f"https://{host}/"
                    js_token = None
                    log_id = None

                    with requests.Session() as sess:
                        sess.headers.update(DEFAULT_HEADERS)
                        if ndus_tok:
                            for cd in (f".{host}", ".1024terabox.com", ".terabox.app", ".teraboxapp.com"):
                                sess.cookies.set("ndus", ndus_tok, domain=cd)
                                sess.cookies.set("lang", "en", domain=cd)

                        if host in ("1024terabox.com", "www.terabox.app"):
                            page_url = (
                                f"https://www.{host}/sharing/embed?surl=1{urllib.parse.quote(short_token, safe='')}"
                                if host == "1024terabox.com"
                                else f"https://{host}/sharing/link?surl={urllib.parse.quote(short_token, safe='')}"
                            )
                            target_page = (
                                page_url
                                if host == "1024terabox.com"
                                else (f"{self.worker_url}/?url={urllib.parse.quote(page_url, safe='')}" if self.worker_url else page_url)
                            )
                            try:
                                resp = sess.get(target_page, timeout=5)
                                if resp.status_code == 200:
                                    referer_url = page_url
                                    html_body = resp.text
                                    m_enc = re.search(r'fn%28%22([^%"]+)%22%29', html_body)
                                    m_plain = re.search(r'fn\("([^"]+)"\)', html_body)
                                    js_token = m_enc.group(1) if m_enc else (m_plain.group(1) if m_plain else None)
                                    m_log = re.search(r"dp-logid=([^&\"'\s]+)", html_body + resp.url)
                                    log_id = m_log.group(1) if m_log else None
                                elif host == "www.terabox.app":
                                    continue
                            except Exception:
                                if host == "www.terabox.app":
                                    continue

                        def verify_share_pwd(passcode: str) -> bool:
                            if not passcode or not hasattr(sess, "post"):
                                return False
                            api_host = f"www.{host}" if host == "1024terabox.com" else host
                            clean_short = short_token[1:] if short_token.startswith("1") and len(short_token) >= 23 else short_token
                            for surl_try in (clean_short, f"1{clean_short}"):
                                v_params = {
                                    "app_id": "250528",
                                    "web": "1",
                                    "channel": "dubox",
                                    "clienttype": "0",
                                    "surl": surl_try,
                                }
                                if js_token:
                                    v_params["jsToken"] = js_token
                                v_url = f"https://{api_host}/share/verify?{urllib.parse.urlencode(v_params)}"
                                if self.worker_url and not ndus_tok and host == "www.terabox.app":
                                    continue
                                try:
                                    vr = sess.post(
                                        v_url,
                                        data={"pwd": passcode, "vcode": "", "vcode_str": ""},
                                        headers={
                                            "Referer": referer_url,
                                            "Origin": f"https://{api_host}",
                                            "Content-Type": "application/x-www-form-urlencoded",
                                            "X-Requested-With": "XMLHttpRequest",
                                        },
                                        timeout=6,
                                    )
                                    if vr.status_code == 200:
                                        vj = vr.json()
                                        v_errno = int(vj.get("errno", -1))
                                        if v_errno == 0:
                                            randsk_val = str(vj.get("randsk") or "")
                                            if randsk_val:
                                                for cd in (f".{host}", f".{api_host}", ".1024terabox.com", ".terabox.app"):
                                                    sess.cookies.set("randsk", randsk_val, domain=cd)
                                                    sess.cookies.set("BDCLND", randsk_val, domain=cd)
                                            return True
                                        if v_errno != -9:
                                            return False
                                except Exception:
                                    return False
                            return False

                        def fetch_list(path_arg: str = "") -> Optional[Dict[str, Any]]:
                            params = {
                                "app_id": "250528",
                                "web": "1",
                                "channel": "dubox",
                                "clienttype": "0",
                                "page": "1",
                                "num": "100",
                                "order": "time",
                                "desc": "1",
                                "shorturl": short_token,
                                "root": "0" if path_arg else "1",
                            }
                            if path_arg:
                                params["dir"] = path_arg
                            if js_token:
                                params["jsToken"] = js_token
                            if log_id:
                                params["dplogid"] = log_id

                            raw_list_url = f"https://{host}/share/list?{urllib.parse.urlencode(params)}"
                            urls_to_try = []
                            if self.worker_url and not ndus_tok:
                                urls_to_try.append((f"{self.worker_url}/?url={urllib.parse.quote(raw_list_url, safe='')}", {"User-Agent": DEFAULT_HEADERS["User-Agent"]}))
                            urls_to_try.append((raw_list_url, {"Referer": referer_url}))

                            for req_u, req_hdrs in urls_to_try:
                                try:
                                    list_resp = sess.get(req_u, headers=req_hdrs, timeout=8)
                                    if list_resp.status_code == 200:
                                        parsed_json = list_resp.json()
                                        errno_val = parsed_json.get("errno")
                                        if errno_val is not None and int(errno_val) == 0:
                                            return parsed_json
                                except Exception:
                                    continue
                            return None

                        if explicit_pwd:
                            verify_share_pwd(explicit_pwd)
                        data = fetch_list(dir_path)
                        data_errno = data.get("errno") if isinstance(data, dict) else None
                        if (not data or data_errno is None or int(data_errno) != 0 or not data.get("list")) and not explicit_pwd:
                            if verify_share_pwd(unlock_pwd):
                                data = fetch_list(dir_path)
                                data_errno = data.get("errno") if isinstance(data, dict) else None
                        if not data or data_errno is None or int(data_errno) != 0 or not data.get("list"):
                            self.last_diagnostics.append(f"{host} share/list empty (errno={data_errno})")
                            continue

                        raw_list = data["list"]
                        videos = _map_share_list_videos(raw_list, "TeraBox Metadata")
                        if not videos:
                            folder_item = next((it for it in raw_list if str(it.get("isdir", "0")) == "1" and it.get("path")), None)
                            if folder_item:
                                sub_data = fetch_list(folder_item["path"])
                                sub_errno = sub_data.get("errno") if isinstance(sub_data, dict) else None
                                if sub_data and sub_errno is not None and int(sub_errno) == 0 and sub_data.get("list"):
                                    videos = _map_share_list_videos(sub_data["list"], "TeraBox Metadata")

                        if videos:
                            playable = [v for v in videos if v.get("stream_url") or v.get("hls_url")]
                            if playable:
                                return {**playable[0], "videos": playable, "dir_path": dir_path}
                            if not last_meta_res:
                                last_meta_res = {
                                    **videos[0],
                                    "success": False,
                                    "metadata_only": True,
                                    "videos": [],
                                    "dir_path": dir_path,
                                    "message": "TeraBox returned file metadata only (direct download/stream blocked without valid session).",
                                }
                except Exception as e:
                    logger.warning(f"[TeraBoxExtractor] Direct scraper ({host}) notice: {e}")
        return last_meta_res

    def get_video_stream(self, share_url: str, pwd: str = "") -> Dict[str, Any]:
        """
        Main orchestrator: Resolves any TeraBox/DiskWala link (or multi-video folder) into metadata & streamable links.
        Guarded with strict SSRF protection and domain allowlisting.
        """
        self.last_diagnostics = []
        alias_url = parse_platform_alias(share_url)
        if alias_url:
            share_url = alias_url

        if not is_terabox_url(share_url):
            logger.warning("[TeraBoxExtractor] SSRF Guard: Rejected unverified domain request.")
            return {
                "success": False,
                "error": "Access Denied",
                "message": "Only valid, public TeraBox links are supported.",
                "diagnostics": ["URL failed strict hostname allowlist"],
            }

        clean_url = self._expand_short_url(share_url)

        # Route Direct Public Video URLs (.mp4 / .m3u8 / Catbox / R2) immediately
        if is_direct_video_url(clean_url) or is_direct_video_url(share_url):
            target_media = clean_url if is_direct_video_url(clean_url) else share_url
            parsed_u = urllib.parse.urlparse(target_media)
            raw_fn = os.path.basename(urllib.parse.unquote(parsed_u.path or ""))
            clean_name = re.sub(r"\.[a-z0-9]{2,5}$", "", raw_fn, flags=re.I) if raw_fn else ""
            fallback_title = clean_name.replace("_", " ").replace("-", " ").strip() or "Full HD Cloud Stream"
            is_hls = ".m3u8" in (parsed_u.path or "").lower()
            direct_item = {
                "success": True,
                "file_id": "",
                "title": fallback_title,
                "size_bytes": 0,
                "size_formatted": "Full HD Stream",
                "thumbnail": "",
                "fallback_thumbnail": "",
                "stream_url": target_media,
                "hls_url": target_media if is_hls else None,
                "download_url": target_media,
                "quality": "HD",
                "duration": "",
                "source": "Direct CDN Stream",
            }
            return {**direct_item, "surl": "", "dir_path": "", "videos": [direct_item]}

        # Route DiskWala URLs cleanly through Worker or direct metadata check
        if is_diskwala_url(clean_url) or is_diskwala_url(share_url):
            dw_target = clean_url if is_diskwala_url(clean_url) else share_url
            worker_dw = self.resolve_via_worker_engine(dw_target)
            if worker_dw and (worker_dw.get("success") or worker_dw.get("requires_auth_api")):
                return worker_dw
            return self.resolve_diskwala(dw_target)

        # Route Pixeldrain URLs (/u/, /l/, /api/file/) through Worker first (ISP bypass) then direct API
        if is_pixeldrain_url(clean_url) or is_pixeldrain_url(share_url):
            pd_target = clean_url if is_pixeldrain_url(clean_url) else share_url
            worker_pd = self.resolve_via_worker_engine(pd_target)
            if worker_pd and (worker_pd.get("success") or worker_pd.get("requires_auth_api")):
                return worker_pd
            return self.resolve_pixeldrain(pd_target)

        # Route Catbox.moe /c/<album_id> albums through Worker first (ISP bypass) then direct scraper
        if is_catbox_album_url(clean_url) or is_catbox_album_url(share_url):
            cb_target = clean_url if is_catbox_album_url(clean_url) else share_url
            worker_cb = self.resolve_via_worker_engine(cb_target)
            if worker_cb and worker_cb.get("success"):
                return worker_cb
            return self.resolve_catbox_album(cb_target)

        # Route ImgBasket page/album links through Worker first then direct parser
        if is_imgbasket_url(clean_url) or is_imgbasket_url(share_url):
            ib_target = clean_url if is_imgbasket_url(clean_url) else share_url
            worker_ib = self.resolve_via_worker_engine(ib_target)
            if worker_ib and worker_ib.get("success"):
                return worker_ib
            return self.resolve_imgbasket(ib_target)

        raw_token, share_token, short_token = self.parse_surl_pair(clean_url)
        if not raw_token:
            raw_token, share_token, short_token = self.parse_surl_pair(share_url)
        dir_path = extract_share_path(clean_url) or extract_share_path(share_url)
        share_pwd = _clean_share_password(pwd) or extract_share_password(clean_url) or extract_share_password(share_url)

        surl_masked = f"{raw_token[:3]}***{raw_token[-3:]}" if raw_token and len(raw_token) > 6 else "***"
        logger.info(f"[TeraBoxExtractor] Processing safe surl token: {surl_masked} (dir={bool(dir_path)}, pwd={bool(share_pwd)})")

        meta_fallback: Optional[Dict[str, Any]] = None
        worker_failed_hard = False
        # Step 1: Primary Cloudflare Edge Worker Engine
        if share_token or clean_url:
            worker_input = clean_url if (clean_url.startswith("http") and dir_path) else (clean_url if clean_url.startswith("http") else share_token)
            worker_res = self.resolve_via_worker_engine(worker_input, pwd=share_pwd)
            if worker_res and worker_res.get("success") and (worker_res.get("stream_url") or worker_res.get("hls_url")):
                worker_res["surl"] = worker_res.get("surl") or share_token or raw_token
                worker_res["dir_path"] = worker_res.get("dir_path") or dir_path
                if share_pwd:
                    worker_res["pwd"] = share_pwd
                return worker_res
            if worker_res and worker_res.get("metadata_only"):
                meta_fallback = worker_res
            worker_failed_hard = any("Worker notice:" in d or "status 5" in d for d in self.last_diagnostics)

        # Step 2: Direct High-Speed Engine (ONLY 1-2 sequential requests if Worker itself failed hard, avoids 429 bursts)
        if worker_failed_hard:
            candidates = []
            if dir_path and clean_url.startswith("http"):
                candidates.append(clean_url)
            if share_token:
                candidates.append(f"https://1024terabox.com/s/{share_token}")
            for cand in candidates[:2]:
                res, stop_loop = self.resolve_via_highspeed_engine(cand)
                if res and res.get("success") and (res.get("stream_url") or res.get("hls_url")):
                    res["surl"] = share_token or raw_token
                    res["dir_path"] = dir_path
                    return res
                if stop_loop:
                    break

        # Step 3: Direct 1024terabox.com/share/list Scraper (returns full folder file list + thumbnails + sizes)
        if short_token:
            direct_res = self.resolve_via_direct_scraper(short_token, dir_path, pwd=share_pwd)
            if direct_res and direct_res.get("success") and (direct_res.get("stream_url") or direct_res.get("hls_url")):
                direct_res["surl"] = share_token or raw_token
                direct_res["dir_path"] = dir_path
                if share_pwd:
                    direct_res["pwd"] = share_pwd
                return direct_res
            if direct_res and direct_res.get("metadata_only") and not meta_fallback:
                meta_fallback = direct_res

        # Step 4: Honest failure result (NEVER treat empty-stream metadata as a playable Watch link!)
        if share_token or raw_token:
            logger.warning(
                f"[TeraBoxExtractor] Stream extraction unavailable for {surl_masked}. Diag: {self.last_diagnostics}"
            )
            mf = meta_fallback or {}
            return {
                "success": False,
                "metadata_only": True,
                "surl": share_token or raw_token,
                "dir_path": dir_path,
                "title": mf.get("title") or "TeraBox Video",
                "size_bytes": mf.get("size_bytes") or 0,
                "size_formatted": mf.get("size_formatted") or "Unknown Size",
                "thumbnail": mf.get("thumbnail"),
                "stream_url": "",
                "hls_url": None,
                "download_url": "",
                "quality": "HD",
                "videos": [],
                "source": "TeraBox Metadata Only",
                "message": mf.get("message") or "Upstream TeraBox stream resolver is currently blocked/unavailable.",
                "diagnostics": self.last_diagnostics,
            }

        logger.error(f"[TeraBoxExtractor] All resolution engines failed for URL: {share_url}. Diag: {self.last_diagnostics}")
        return {
            "success": False,
            "error": "Resolution Failed",
            "message": "Unable to extract streamable link. Please verify that the link is valid and public.",
            "diagnostics": self.last_diagnostics,
        }
