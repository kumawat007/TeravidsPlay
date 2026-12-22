"""
TeravidsPlay — Production Telegram Channel Bot
Optimized for Telegram Channels & Direct Messaging:
- Multi-Engine Stream & Thumbnail Extraction with Cloudflare Worker Proxy-first thumbnails.
- Multi-Video Folder Playlist Support (Playlist summary + all individual video cards with real thumbnails/sizes).
- Multi-URL Channel Post Extraction (never drops URLs #2..N when deleting raw posts).
- Strict Channel Admin Guard for DM auto-publishing + Mandatory FSub for private DMs.
- Honest DiskWala detection (metadata + auth requirement clarity, zero external site redirects).
"""

import os
import re
import io
import sys
import hmac
import hashlib
import base64
import json
import time
import html
import shutil
import logging
import subprocess
import threading
import urllib.parse
import concurrent.futures
from http.server import HTTPServer, BaseHTTPRequestHandler
from typing import Dict, Any, List, Optional, Tuple
import requests
from dotenv import load_dotenv
import telebot
from telebot import types

# Always load .env and module paths from the bot folder regardless of execution cwd
bot_dir = os.path.dirname(__file__)
if bot_dir not in sys.path:
    sys.path.insert(0, bot_dir)

dotenv_path = os.path.join(bot_dir, ".env")
load_dotenv(dotenv_path)

BOT_TOKEN = os.getenv("BOT_TOKEN")
PLAYER_URL = (os.getenv("PLAYER_URL") or "https://teravidsplayer.vercel.app").rstrip("/")
_raw_target_channel = os.getenv("TARGET_CHANNEL_ID", "").strip()
if _raw_target_channel.startswith("https://t.me/"):
    print(
        "[WARNING] TARGET_CHANNEL_ID was set to an invite URL instead of a numeric -100... chat ID. "
        "Using it as CHANNEL_INVITE_URL; set numeric -100... channel ID in TARGET_CHANNEL_ID for FSub & auto-posting."
    )
TARGET_CHANNEL_ID = "" if _raw_target_channel.startswith("https://t.me/") else _raw_target_channel
CHANNEL_INVITE_URL = (
    os.getenv("CHANNEL_INVITE_URL")
    or os.getenv("TARGET_CHANNEL_INVITE_URL")
    or (_raw_target_channel if _raw_target_channel.startswith("https://t.me/") else "")
    or "https://t.me/+DFD7QTVynJ01NGFl"
).strip()


def _mask_channel_id(raw_id: Any) -> str:
    """Masks private channel IDs in logs so raw -100... identifiers are never exposed."""
    s = str(raw_id or "").strip()
    if not s:
        return "unset"
    if len(s) <= 6:
        return "***"
    return f"{s[:4]}***{s[-2:]}"


def _matches_target_channel(chat) -> bool:
    """Allows channel post processing ONLY for the configured TARGET_CHANNEL_ID."""
    target = (TARGET_CHANNEL_ID or "").strip()
    if not target or not chat:
        return False
    if str(getattr(chat, "id", "")) == target:
        return True
    uname = (getattr(chat, "username", "") or "").strip()
    if uname and target.startswith("@") and f"@{uname}".lower() == target.lower():
        return True
    return False
_env_mini_app = os.getenv("MINI_APP_NAME")
MINI_APP_NAME = (_env_mini_app if _env_mini_app is not None else "").strip()
BOT_USERNAME_ENV = os.getenv("BOT_USERNAME", "").strip().lstrip("@")
BOT_USERNAME = BOT_USERNAME_ENV
ADMIN_USER_IDS = {
    x.strip() for x in os.getenv("ADMIN_USER_IDS", "").split(",") if x.strip()
}
MAX_FOLDER_CARDS = max(1, int(os.getenv("MAX_FOLDER_CARDS", "25") or "25"))

logging.basicConfig(
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
    level=logging.INFO,
)
logger = logging.getLogger("TeravidsPlayBot")

if not BOT_TOKEN:
    print(f"\n[CRITICAL ERROR] BOT_TOKEN is missing in {dotenv_path}!\n")
    sys.exit(1)

bot = telebot.TeleBot(BOT_TOKEN, parse_mode="HTML", num_threads=6)


def _reply_or_send(message: types.Message, text: str, **kwargs):
    """Replies to a message cleanly, falling back to send_message if the original message was deleted."""
    try:
        return bot.reply_to(message, text, **kwargs)
    except telebot.apihelper.ApiTelegramException as e:
        err_l = str(e).lower()
        if "message to reply not found" in err_l or "reply message not found" in err_l or "message to be replied not found" in err_l:
            return bot.send_message(message.chat.id, text, **kwargs)
        raise

from terabox_extractor import (
    TeraBoxExtractor,
    is_terabox_url,
    extract_all_urls,
    extract_password_from_message_text,
    extract_share_password,
    inject_share_password,
    is_direct_video_url,
    is_public_ip_host,
    extract_all_direct_video_urls,
    format_bytes,
)

extractor = TeraBoxExtractor()

DEFAULT_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)


def _collect_message_urls(message: types.Message, text_extractor, validator) -> List[str]:
    """Shared helper to extract deduplicated verified URLs from text, caption, and Telegram entities."""
    text = message.text or message.caption or ""
    urls: List[str] = []
    seen = set()

    for u in text_extractor(text):
        if u not in seen:
            seen.add(u)
            urls.append(u)

    entities = (message.entities or []) + (message.caption_entities or [])
    for ent in entities:
        ent_url = (getattr(ent, "url", None) or "").strip()
        if ent_url and ent_url not in seen and validator(ent_url):
            seen.add(ent_url)
            urls.append(ent_url)

    return urls


def extract_urls_from_message(message: types.Message) -> List[str]:
    """Extracts ALL verified TeraBox/DiskWala/shortener URLs cleanly in order without duplicates."""
    return _collect_message_urls(message, extract_all_urls, is_terabox_url)


def extract_direct_video_urls_from_message(message: types.Message) -> List[str]:
    """Extracts ALL verified public HTTPS direct video/HLS URLs (.mp4, .m3u8, etc.) from a message."""
    return _collect_message_urls(message, extract_all_direct_video_urls, is_direct_video_url)


def _build_direct_stream_bundle(direct_url: str, title_hint: str = "") -> Dict[str, Any]:
    """Builds a stream-only playlist payload for a direct public HTTPS .mp4/.m3u8 URL (zero server upload)."""
    parsed_u = urllib.parse.urlparse(direct_url)
    raw_fn = os.path.basename(urllib.parse.unquote(parsed_u.path or ""))
    clean_name = re.sub(r"\.[a-z0-9]{2,5}$", "", raw_fn, flags=re.I) if raw_fn else ""
    fallback_title = clean_name.replace("_", " ").replace("-", " ").strip() or "Full HD Cloud Stream"
    final_title = title_hint or fallback_title
    is_hls = ".m3u8" in (parsed_u.path or "").lower()
    size_bytes = 0
    if not is_hls and parsed_u.scheme == "https" and is_public_ip_host(parsed_u.hostname or ""):
        try:
            ref = _referer_for_url(direct_url)
            hdrs = {"User-Agent": DEFAULT_UA}
            if ref:
                hdrs["Referer"] = ref
            head_r = requests.head(direct_url, headers=hdrs, timeout=4, allow_redirects=False)
            if head_r.status_code in (200, 206):
                cl = head_r.headers.get("Content-Length") or ""
                if cl.isdigit():
                    size_bytes = int(cl)
        except Exception:
            pass
    return {
        "success": True,
        "surl": "",
        "dir_path": "",
        "videos": [
            {
                "title": final_title,
                "size_bytes": size_bytes,
                "size_formatted": format_bytes(size_bytes) if size_bytes > 0 else "Full HD Stream",
                "thumbnail": "",
                "stream_url": direct_url,
                "hls_url": direct_url if is_hls else None,
                "quality": "HD",
            }
        ],
    }


def extract_title_hint_from_message(message: types.Message, urls: List[str]) -> str:
    """Extracts custom video title or caption written by the user alongside the link(s)."""
    text = (message.text or message.caption or "").strip()
    if not text:
        return ""
    cleaned = text
    for u in urls:
        cleaned = cleaned.replace(u, "")
    cleaned = re.sub(r"https?://\S+", "", cleaned)
    cleaned = re.sub(r"[\r\n]+", " ", cleaned).strip()
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if len(cleaned) >= 3 and not cleaned.startswith("http"):
        return cleaned[:120]
    return ""


def _referer_for_url(target_url: str) -> str:
    try:
        host = (urllib.parse.urlparse(target_url or "").hostname or "").lower()
    except Exception:
        host = ""
    if not host:
        return "https://www.terabox.com/"
    if any(host == h or host.endswith("." + h) for h in ("replit.dev", "replit.app", "repl.co", "iteraplay.in", "iteraplay.com", "qzz.io")):
        return "https://iteraplay.in/"
    if host == "1024terabox.com" or host.endswith(".1024terabox.com"):
        return "https://1024terabox.com/"
    if host == "1024tera.com" or host.endswith(".1024tera.com"):
        return "https://www.1024tera.com/"
    if host == "terabox.app" or host.endswith(".terabox.app"):
        return "https://www.terabox.app/"
    if host == "diskwala.com" or host.endswith(".diskwala.com"):
        return "https://www.diskwala.com/"
    if host == "catbox.moe" or host.endswith(".catbox.moe"):
        return "https://catbox.moe/"
    if host == "qu.ax" or host.endswith(".qu.ax"):
        return "https://qu.ax/"
    if host == "uguu.se" or host.endswith(".uguu.se"):
        return "https://uguu.se/"
    if host == "imgbasket.com" or host.endswith(".imgbasket.com"):
        return "https://imgbasket.com/"
    if host == "archive.org" or host.endswith(".archive.org"):
        return "https://archive.org/"
    if any(host == d or host.endswith("." + d) for d in ("pixeldrain.com", "pixeldrain.net", "pixeldrain.biz", "pixeldrain.dev", "pixeldrain.nl", "pixeldrain.tech")):
        return ""
    return "https://www.terabox.com/"


def _detect_image_filename(content: bytes) -> Optional[str]:
    """Detects real image extension from binary magic bytes; returns None if payload isn't a safe raster image."""
    if not content or len(content) < 12:
        return None
    if content[:3] == b"\xff\xd8\xff":
        return "preview.jpg"
    if content[:8] == b"\x89PNG\r\n\x1a\n":
        return "preview.png"
    if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return "preview.webp"
    if content[:4] == b"GIF8":
        return "preview.gif"
    return None


def _normalize_photo_bytes(raw_bytes: bytes, content_type: str = "") -> Optional[io.BytesIO]:
    """Validates raster bytes and converts WebP/non-standard images to JPEG so Telegram sendPhoto never fails."""
    if not raw_bytes or len(raw_bytes) <= 500 or len(raw_bytes) > 8 * 1024 * 1024:
        return None
    ctype = (content_type or "").lower()
    if "text/html" in ctype or "svg" in ctype or "application/json" in ctype:
        return None

    img_name = _detect_image_filename(raw_bytes)
    if img_name in ("preview.jpg", "preview.png", "preview.gif"):
        bio = io.BytesIO(raw_bytes)
        bio.name = img_name
        return bio

    if img_name == "preview.webp" or ctype.startswith("image/"):
        try:
            from PIL import Image
            with Image.open(io.BytesIO(raw_bytes)) as im:
                rgb = im.convert("RGB")
                out = io.BytesIO()
                rgb.save(out, format="JPEG", quality=88)
                out.seek(0)
                out.name = "preview.jpg"
                return out
        except Exception as e:
            logger.debug(f"Pillow image conversion notice: {e}")
    return None


def _host_needs_worker_first(target_url: str) -> bool:
    try:
        host = (urllib.parse.urlparse(target_url or "").hostname or "").lower()
    except Exception:
        return False
    if not host:
        return False
    proxy_first_suffixes = (
        "replit.dev", "replit.app", "repl.co", "iteraplay.in", "iteraplay.com", "qzz.io",
        "1024terabox.com", "1024terabox.co", "1024tera.com", "1024tera.co", "terabox.com",
        "terabox.app", "teraboxapp.com", "teraboxcdn.com", "terastaticc.com", "jomodns.com", "diskwala.com", "bdydns.com", "baidupcs.com", "bcebos.com", "bdycdn.com",
        "catbox.moe", "qu.ax", "uguu.se", "pixeldrain.com", "pixeldrain.net", "pixeldrain.biz", "pixeldrain.dev", "pixeldrain.nl", "pixeldrain.tech", "imgbasket.com", "archive.org",
        "r2.dev", "b-cdn.net", "cloudflarestorage.com",
    )
    return any(host == s or host.endswith("." + s) for s in proxy_first_suffixes)


def _build_proxy_first_attempts(target_url: str, timeout: int, accept: str) -> List[Tuple[str, Dict[str, str], int]]:
    use_worker_first = _host_needs_worker_first(target_url)
    attempts: List[Tuple[str, Dict[str, str], int]] = []
    ref = _referer_for_url(target_url)
    direct_hdrs = {"User-Agent": DEFAULT_UA, "Accept": accept}
    if ref:
        direct_hdrs["Referer"] = ref
    if extractor.worker_url and not target_url.startswith(extractor.worker_url):
        proxied = f"{extractor.worker_url}/?url={urllib.parse.quote(target_url, safe='')}"
        proxy_hdrs = {"User-Agent": DEFAULT_UA, "Accept": accept}
        if use_worker_first:
            attempts.append((proxied, proxy_hdrs, timeout))
            attempts.append((target_url, direct_hdrs, min(timeout, 6)))
        else:
            attempts.append((target_url, direct_hdrs, min(timeout, 6)))
            attempts.append((proxied, proxy_hdrs, timeout))
    else:
        attempts.append((target_url, direct_hdrs, timeout))
    return attempts


def download_image_bytes(thumb_url: str, timeout: int = 10, fallback_url: str = "") -> Optional[io.BytesIO]:
    """
    Downloads real thumbnail bytes with proxy-first routing and backup URL support,
    converting WebP/unusual formats cleanly to JPEG for reliable Telegram binary upload.
    """
    img_accept = "image/avif,image/webp,image/apng,image/jpeg,image/*,*/*;q=0.8"
    candidate_urls = [u for u in (thumb_url, fallback_url) if u and u.startswith("http")]
    if not candidate_urls:
        return None

    for candidate in candidate_urls:
        for fetch_url, hdrs, req_timeout in _build_proxy_first_attempts(candidate, timeout, img_accept):
            try:
                resp = requests.get(fetch_url, headers=hdrs, timeout=req_timeout)
                if resp.status_code == 200:
                    bio = _normalize_photo_bytes(resp.content, resp.headers.get("Content-Type", ""))
                    if bio:
                        return bio
            except Exception as e:
                logger.debug(f"Thumbnail fetch notice for {fetch_url[:80]}: {e}")
    return None


def _get_ffmpeg_exe() -> Optional[str]:
    sys_ffmpeg = shutil.which("ffmpeg")
    if sys_ffmpeg:
        return sys_ffmpeg
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def _prefers_worker_first_media(target_url: str) -> bool:
    """Uses Worker-first for TeraBox/DiskWala/Iteraplay proxies, and direct-first for public CDNs during FFmpeg frame capture."""
    try:
        host = (urllib.parse.urlparse(target_url or "").hostname or "").lower()
    except Exception:
        return False
    if not host:
        return False
    worker_first_media_suffixes = (
        "replit.dev", "replit.app", "repl.co", "iteraplay.in", "iteraplay.com", "qzz.io",
        "1024terabox.com", "1024terabox.co", "1024tera.com", "1024tera.co", "terabox.com",
        "terabox.app", "teraboxapp.com", "teraboxcdn.com", "terastaticc.com", "jomodns.com", "diskwala.com", "bdydns.com", "baidupcs.com", "bcebos.com", "bdycdn.com",
        "r2.dev", "b-cdn.net", "cloudflarestorage.com",
    )
    return any(host == s or host.endswith("." + s) for s in worker_first_media_suffixes)


_FRAME_CACHE: Dict[str, Tuple[float, bytes]] = {}
_FRAME_CACHE_LOCK = threading.Lock()


def extract_video_frame_bytes(stream_url: str, hls_url: str = "", cookie_slot: Optional[int] = None) -> Optional[io.BytesIO]:
    """
    Extracts a real JPEG preview frame directly from the video stream via HTTP Range seeking.
    Never generates fake/random stock photos; returns None if extraction is unsupported or times out.
    """
    media_url = stream_url or hls_url
    if not media_url or not media_url.startswith("http"):
        return None
    cache_key = f"{media_url}#ck={cookie_slot}" if isinstance(cookie_slot, int) and cookie_slot >= 0 else media_url
    now_ts = time.time()
    with _FRAME_CACHE_LOCK:
        cached = _FRAME_CACHE.get(cache_key)
        if cached and (now_ts - cached[0]) < 120:
            bio_cached = io.BytesIO(cached[1])
            bio_cached.name = "preview.jpg"
            return bio_cached

    parsed_media = urllib.parse.urlparse(media_url)
    media_host = (parsed_media.hostname or "").lower()
    if parsed_media.scheme not in ("http", "https") or not media_host or not is_public_ip_host(media_host):
        return None
    ffmpeg_exe = _get_ffmpeg_exe()
    if not ffmpeg_exe:
        return None

    has_worker = bool(extractor.worker_url) and not media_url.startswith(extractor.worker_url)
    ck_suffix = f"&ck={cookie_slot}" if isinstance(cookie_slot, int) and 0 <= cookie_slot <= 64 else ""
    proxied_url = f"{extractor.worker_url}/?url={urllib.parse.quote(media_url, safe='')}{ck_suffix}" if has_worker else ""
    if has_worker and _prefers_worker_first_media(media_url):
        target_urls = [proxied_url, media_url]
    elif has_worker and _host_needs_worker_first(media_url):
        target_urls = [media_url, proxied_url]
    else:
        target_urls = [media_url]

    last_err = ""
    for cand_url in target_urls:
        is_worker_cand = bool(extractor.worker_url) and cand_url.startswith(extractor.worker_url)
        ref = "" if is_worker_cand else _referer_for_url(cand_url)
        for seek_sec in ("1", "0"):
            try:
                cmd = [
                    ffmpeg_exe,
                    "-hide_banner",
                    "-loglevel", "error",
                    "-rw_timeout", "12000000",
                    "-user_agent", DEFAULT_UA,
                ]
                if ref:
                    cmd.extend(["-headers", f"Referer: {ref}\r\n"])
                cmd.extend([
                    "-ss", seek_sec,
                    "-i", cand_url,
                    "-frames:v", "1",
                    "-vf", "scale='min(1280,iw)':-2",
                    "-f", "image2pipe",
                    "-vcodec", "mjpeg",
                    "-q:v", "3",
                    "pipe:1",
                ])
                proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=20)
                if proc.returncode == 0 and proc.stdout and len(proc.stdout) > 500:
                    bio = _normalize_photo_bytes(proc.stdout, "image/jpeg")
                    if bio:
                        frame_bytes = bio.getvalue()
                        with _FRAME_CACHE_LOCK:
                            if len(_FRAME_CACHE) >= 16:
                                _FRAME_CACHE.clear()
                            _FRAME_CACHE[media_url] = (time.time(), frame_bytes)
                        bio.seek(0)
                        return bio
                elif proc.stderr:
                    last_err = proc.stderr.decode("utf-8", errors="replace").strip()[:160]
            except subprocess.TimeoutExpired:
                last_err = f"timeout after 20s (seek={seek_sec}s)"
            except Exception as e:
                last_err = f"{type(e).__name__}: {str(e)[:120]}"
    if last_err:
        logger.warning(f"Thumbnail frame extraction unavailable for {media_host}: {last_err}")
    return None


def _b64url_encode(raw_str: str) -> str:
    return base64.urlsafe_b64encode((raw_str or "").encode("utf-8")).decode("ascii").rstrip("=")


def _b64url_decode(b64_str: str) -> str:
    s = (b64_str or "").strip()
    pad = "=" * ((4 - len(s) % 4) % 4)
    return base64.urlsafe_b64decode(s + pad).decode("utf-8")


def encode_compact_start_token(
    surl: str = "",
    dir_path: str = "",
    idx: Optional[int] = None,
    stream_url: str = "",
    pwd: str = "",
) -> str:
    """Encodes video parameters into a <=64-char [A-Za-z0-9_-] Telegram start/startapp payload."""
    idx_num = idx if (idx is not None and idx > 0) else 0
    clean_pwd = re.sub(r"\s+", "", (pwd or "").strip())
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,16}", clean_pwd):
        clean_pwd = ""
    if surl and re.fullmatch(r"[A-Za-z0-9_-]{6,50}", surl):
        clean_dir = (dir_path or "").strip().lstrip("/")
        if clean_pwd:
            if clean_dir:
                k_dir_tok = f"k{len(surl):02d}{len(clean_pwd):02d}{idx_num}_{surl}{clean_pwd}{_b64url_encode(clean_dir)}"
                if len(k_dir_tok) <= 64:
                    return k_dir_tok
            k_tok = f"k{len(surl):02d}{len(clean_pwd):02d}{idx_num}_{surl}{clean_pwd}"
            if len(k_tok) <= 64:
                return k_tok
        if clean_dir:
            b64_dir = _b64url_encode(clean_dir)
            tok = f"f{len(surl):02d}{idx_num}_{surl}{b64_dir}"
            if len(tok) <= 64:
                return tok
        if idx_num > 0:
            tok = f"i_{idx_num}_{surl}"
            if len(tok) <= 64:
                return tok
        tok = f"w_{surl}"
        if len(tok) <= 64:
            return tok

    if stream_url:
        try:
            u = urllib.parse.urlparse(stream_url)
            fname = (u.path or "").lstrip("/")
            if u.hostname == "files.catbox.moe" and fname:
                tok = f"c_{_b64url_encode(fname)}"
                if len(tok) <= 64:
                    return tok
            if u.hostname == "litter.catbox.moe" and fname:
                tok = f"l_{_b64url_encode(fname)}"
                if len(tok) <= 64:
                    return tok
            if u.hostname == "qu.ax" and fname:
                tok = f"q_{_b64url_encode(fname)}"
                if len(tok) <= 64:
                    return tok
            if u.hostname and (u.hostname == "uguu.se" or u.hostname.endswith(".uguu.se")) and fname:
                tok = f"g_{_b64url_encode(f'{u.hostname}/{fname}')}"
                if len(tok) <= 64:
                    return tok
            if u.hostname in ("imgbasket.com", "www.imgbasket.com") and fname and ".." not in fname:
                tok = f"ib_{_b64url_encode(fname)}"
                if len(tok) <= 64:
                    return tok
            if any(u.hostname in (d, f"www.{d}") for d in ("pixeldrain.com", "pixeldrain.net", "pixeldrain.biz", "pixeldrain.dev", "pixeldrain.nl", "pixeldrain.tech")) and fname:
                m_pd_file = re.fullmatch(r"(?:u|api/file)/([A-Za-z0-9_-]{4,32})(?:\.[a-z0-9]{2,5})?", fname, re.I)
                if m_pd_file:
                    tok = f"p_{m_pd_file.group(1)}"
                    if len(tok) <= 64:
                        return tok
                m_pd_list = re.fullmatch(r"l/([A-Za-z0-9_-]{4,32})", fname)
                if m_pd_list:
                    tok = f"pl_{idx_num}_{m_pd_list.group(1)}" if idx_num > 0 else f"pl_{m_pd_list.group(1)}"
                    if len(tok) <= 64:
                        return tok
            tok = f"u_{_b64url_encode(stream_url)}"
            if len(tok) <= 64:
                return tok
        except Exception:
            pass
    return "open"


def decode_compact_start_token(payload: str) -> Dict[str, Any]:
    """Decodes a compact start/startapp payload cleanly into surl/dir_path/idx/stream_url."""
    tok = (payload or "").strip()
    if not tok or tok == "open":
        return {"open": True}
    try:
        if tok.startswith("w_"):
            return {"surl": tok[2:]}
        if tok.startswith("i_"):
            parts = tok.split("_", 2)
            if len(parts) == 3 and parts[1].isdigit():
                return {"surl": parts[2], "idx": int(parts[1])}
        if tok.startswith("k"):
            m_k = re.fullmatch(r"k(\d{2})(\d{2})(\d+)_(.+)", tok)
            if m_k:
                surl_len = int(m_k.group(1))
                pwd_len = int(m_k.group(2))
                idx_val = int(m_k.group(3))
                rest = m_k.group(4)
                if surl_len > 0 and pwd_len > 0 and len(rest) >= surl_len + pwd_len:
                    surl_val = rest[:surl_len]
                    pwd_val = rest[surl_len : surl_len + pwd_len]
                    dir_b64 = rest[surl_len + pwd_len :]
                    dir_val = "/" + _b64url_decode(dir_b64).lstrip("/") if dir_b64 else ""
                    return {"surl": surl_val, "pwd": pwd_val, "dir_path": dir_val, "idx": idx_val}
        if tok.startswith("f"):
            m_f = re.fullmatch(r"f(\d{2})(\d+)_(.+)", tok)
            if m_f:
                surl_len = int(m_f.group(1))
                idx_val = int(m_f.group(2))
                rest = m_f.group(3)
                surl_val = rest[:surl_len]
                dir_b64 = rest[surl_len:]
                dir_val = "/" + _b64url_decode(dir_b64).lstrip("/") if dir_b64 else ""
                return {"surl": surl_val, "dir_path": dir_val, "idx": idx_val}
        if tok.startswith("c_"):
            return {"stream_url": f"https://files.catbox.moe/{_b64url_decode(tok[2:]).lstrip('/')}"}
        if tok.startswith("l_"):
            return {"stream_url": f"https://litter.catbox.moe/{_b64url_decode(tok[2:]).lstrip('/')}"}
        if tok.startswith("q_"):
            return {"stream_url": f"https://qu.ax/{_b64url_decode(tok[2:]).lstrip('/')}"}
        if tok.startswith("g_"):
            dec_g = _b64url_decode(tok[2:]).lstrip("/")
            if re.fullmatch(r"(?:[a-z0-9-]+\.)?uguu\.se/[^\s<>\"']+", dec_g, re.I):
                return {"stream_url": f"https://{dec_g}"}
            return {"open": True}
        if tok.startswith("ib_"):
            dec_ib = _b64url_decode(tok[3:]).lstrip("/")
            if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._/-]{0,119}", dec_ib) and ".." not in dec_ib and "//" not in dec_ib:
                target_ib = f"https://imgbasket.com/{dec_ib}"
                if re.search(r"\.(mp4|m4v|webm|mkv|mov|m3u8)$", dec_ib, re.I):
                    return {"stream_url": target_ib}
                return {"url": target_ib}
            return {"open": True}
        if tok.startswith("p_"):
            pid = tok[2:]
            if re.fullmatch(r"[A-Za-z0-9_-]{4,32}", pid):
                return {"surl": f"pd_{pid}"}
            return {"open": True}
        if tok.startswith("pl_"):
            m_pl = re.fullmatch(r"pl_(?:(\d+)_)?([A-Za-z0-9_-]{4,32})", tok)
            if m_pl:
                res_pl: Dict[str, Any] = {"url": f"https://pixeldrain.com/l/{m_pl.group(2)}"}
                if m_pl.group(1):
                    res_pl["idx"] = int(m_pl.group(1))
                return res_pl
            return {"open": True}
        if tok.startswith("u_"):
            u = _b64url_decode(tok[2:])
            if u.startswith("https://"):
                return {"stream_url": u}
            return {"open": True}
        if re.fullmatch(r"[A-Za-z0-9_-]{12,50}", tok):
            return {"surl": tok}
    except Exception:
        pass
    return {"open": True}


def get_resolved_bot_username() -> str:
    global BOT_USERNAME
    if BOT_USERNAME:
        return BOT_USERNAME
    if BOT_USERNAME_ENV:
        BOT_USERNAME = BOT_USERNAME_ENV
        return BOT_USERNAME
    try:
        BOT_USERNAME = bot.get_me().username or "Teravidsplayerbot"
    except Exception:
        BOT_USERNAME = "Teravidsplayerbot"
    return BOT_USERNAME


def build_miniapp_deep_link(compact_token: str) -> str:
    bot_user = get_resolved_bot_username().lstrip("@")
    tok = (compact_token or "open")[:64]
    if MINI_APP_NAME and MINI_APP_NAME.lower() != "main":
        return f"https://t.me/{bot_user}/{MINI_APP_NAME}?startapp={urllib.parse.quote(tok, safe='')}"
    return f"https://t.me/{bot_user}?startapp={urllib.parse.quote(tok, safe='')}"


def build_player_url_from_compact_token(payload: str) -> str:
    info = decode_compact_start_token(payload)
    base = PLAYER_URL or "https://teravidsplayer.vercel.app"
    if info.get("surl"):
        params = [f"v={urllib.parse.quote(info['surl'], safe='')}"]
        if info.get("dir_path"):
            params.append(f"path={urllib.parse.quote(info['dir_path'], safe='')}")
        if info.get("pwd"):
            params.append(f"pwd={urllib.parse.quote(info['pwd'], safe='')}")
        if info.get("idx", 0) > 0:
            params.append(f"idx={info['idx']}")
        return f"{base}/?{'&'.join(params)}"
    if info.get("url"):
        params = [f"url={urllib.parse.quote(info['url'], safe='')}"]
        if info.get("idx", 0) > 0:
            params.append(f"idx={info['idx']}")
        return f"{base}/?{'&'.join(params)}"
    if info.get("stream_url"):
        return f"{base}/?stream={urllib.parse.quote(info['stream_url'], safe='')}"
    return f"{base}/"


def build_channel_markup(
    stream_url: str,
    title: str,
    size: str,
    surl: str = "",
    thumb: str = "",
    dir_path: str = "",
    idx: Optional[int] = None,
    playlist_count: int = 1,
    is_summary: bool = False,
    for_channel: bool = True,
    pwd: str = "",
) -> tuple[types.InlineKeyboardMarkup, str]:
    """Builds Mini App buttons (web_app in private DMs; Bot/MiniApp deep-link URL in channels)."""
    markup = types.InlineKeyboardMarkup(row_width=1)

    if PLAYER_URL and surl:
        params: List[str] = [f"v={urllib.parse.quote(surl, safe='')}"]
        if dir_path:
            params.append(f"path={urllib.parse.quote(dir_path, safe='')}")
        if pwd:
            params.append(f"pwd={urllib.parse.quote(pwd, safe='')}")
        if playlist_count > 1:
            params.append("list=1")
        if idx is not None and idx >= 0 and not is_summary:
            params.append(f"idx={idx}")
        player_link = f"{PLAYER_URL}/?{'&'.join(params)}"
    elif PLAYER_URL and stream_url:
        encoded_stream = urllib.parse.quote(stream_url, safe="")
        params = [f"stream={encoded_stream}"]
        if title:
            params.append(f"title={urllib.parse.quote(title)}")
        if size:
            params.append(f"size={urllib.parse.quote(size)}")
        if thumb and thumb.startswith("http"):
            params.append(f"thumb={urllib.parse.quote(thumb)}")
        player_link = f"{PLAYER_URL}/?{'&'.join(params)}"
    else:
        player_link = stream_url or get_channel_invite_link()

    if is_summary and playlist_count > 1:
        watch_label = f"🟢 ▶️ WATCH ALL ({playlist_count} VIDEOS) 🍿"
    elif idx is not None and playlist_count > 1:
        watch_label = f"🟢 ▶️ WATCH PART {idx + 1}/{playlist_count} (HD) 🍿"
    else:
        watch_label = "🟢 ▶️ WATCH IN MINI APP (HD) 🍿"

    if not for_channel and player_link.startswith("https://"):
        markup.add(types.InlineKeyboardButton(text=watch_label, web_app=types.WebAppInfo(url=player_link)))
    else:
        compact_tok = encode_compact_start_token(
            surl=surl,
            dir_path=dir_path,
            idx=0 if is_summary else idx,
            stream_url=stream_url,
            pwd=pwd,
        )
        deep_link = build_miniapp_deep_link(compact_tok)
        markup.add(types.InlineKeyboardButton(text=watch_label, url=deep_link))
        player_link = deep_link

    return markup, player_link


def _send_telegram_with_retry(fn, *args, **kwargs):
    """Calls a Telegram Bot API method with automatic RetryAfter flood-wait handling."""
    for attempt in range(3):
        try:
            return fn(*args, **kwargs)
        except telebot.apihelper.ApiTelegramException as e:
            if e.error_code == 429 and attempt < 2:
                retry_after = 5
                try:
                    retry_after = int(e.result_json.get("parameters", {}).get("retry_after", 5))
                except Exception:
                    pass
                time.sleep(min(max(retry_after, 1), 15) + 0.5)
                continue
            raise


def publish_card(
    chat_id,
    title: str,
    size: str,
    quality: str,
    thumb_url: str,
    markup: types.InlineKeyboardMarkup,
    prefetched_bio: Optional[io.BytesIO] = None,
    fallback_thumb: str = "",
    stream_url: str = "",
    allow_frame_capture: bool = True,
    cookie_slot: Optional[int] = None,
):
    """Sends formatted video card with REAL video thumbnail or captured frame (zero random stock photos)."""
    safe_title = html.escape(title[:120])
    fallback_q = quality if (quality and quality not in ("Unknown", "")) else "HD Stream"
    size_label = size if (size and size not in ("0 B", "Unknown Size", "HD Stream")) else fallback_q
    safe_size = html.escape(str(size_label))
    caption = f"🎬 <b>{safe_title}</b>\n\n📦 <b>Size:</b> {safe_size}"

    # 1. Real binary thumbnail (prefetched or downloaded via proxy/backup URL)
    img_bio = prefetched_bio
    owns_bio = False
    try:
        if img_bio is not None:
            img_bio.seek(0)
        elif thumb_url or fallback_thumb:
            img_bio = download_image_bytes(thumb_url, fallback_url=fallback_thumb)
            owns_bio = img_bio is not None

        # 2. Extract real video frame if CDN provided no thumbnail (e.g. Catbox / direct MP4 links)
        if img_bio is None and allow_frame_capture and stream_url:
            img_bio = extract_video_frame_bytes(stream_url, cookie_slot=cookie_slot)
            owns_bio = img_bio is not None

        if img_bio:
            try:
                return _send_telegram_with_retry(
                    bot.send_photo,
                    chat_id=chat_id,
                    photo=img_bio,
                    caption=caption,
                    reply_markup=markup,
                )
            except Exception as e:
                logger.warning(f"Real photo upload failed for {chat_id}: {e}")

        # 3. Real direct URL photo delivery if short enough (no unrelated random stock images)
        for real_u in (thumb_url, fallback_thumb):
            if real_u and real_u.startswith("http") and len(real_u) < 900:
                try:
                    return _send_telegram_with_retry(
                        bot.send_photo,
                        chat_id=chat_id,
                        photo=real_u,
                        caption=caption,
                        reply_markup=markup,
                    )
                except Exception as e:
                    logger.warning(f"Direct URL photo delivery failed for {chat_id}: {e}")

        # 4. Clean watch-card message fallback (NEVER show fake/random stock photos)
        return _send_telegram_with_retry(
            bot.send_message,
            chat_id=chat_id,
            text=caption,
            reply_markup=markup,
        )
    finally:
        if owns_bio and img_bio is not None:
            try:
                img_bio.close()
            except Exception:
                pass


def _prefetch_thumbnails(videos: List[Dict[str, Any]]) -> Dict[int, Optional[io.BytesIO]]:
    """Concurrently fetches real thumbnails (with backup URL & small-batch frame fallback) for folders."""
    results: Dict[int, Optional[io.BytesIO]] = {}
    targets = [
        (i, v.get("thumbnail") or "", v.get("fallback_thumbnail") or "", v.get("stream_url") or v.get("hls_url") or "", v.get("cookie_slot"))
        for i, v in enumerate(videos)
        if v.get("thumbnail") or v.get("fallback_thumbnail") or (len(videos) <= 3 and (v.get("stream_url") or v.get("hls_url")))
    ]
    if not targets:
        return results

    def _fetch_one(t_url: str, b_url: str, s_url: str, ck_slot: Optional[int]) -> Optional[io.BytesIO]:
        bio = download_image_bytes(t_url, fallback_url=b_url)
        if bio is None and len(videos) <= 3 and s_url:
            bio = extract_video_frame_bytes(s_url, cookie_slot=ck_slot)
        return bio

    with concurrent.futures.ThreadPoolExecutor(max_workers=min(5, len(targets))) as ex:
        fut_map = {ex.submit(_fetch_one, t_u, b_u, s_u, ck_s): idx for idx, t_u, b_u, s_u, ck_s in targets}
        for fut in concurrent.futures.as_completed(fut_map):
            idx = fut_map[fut]
            try:
                results[idx] = fut.result()
            except Exception:
                results[idx] = None
    return results


def publish_resolved_bundle(chat_id, data: Dict[str, Any], title_hint: str = "") -> int:
    """
    Publishes either a single video card OR a Playlist Summary + all individual folder cards
    (with real thumbnails/frames, titles, and sizes). Returns number of cards published.
    """
    surl = data.get("surl") or ""
    dir_path = data.get("dir_path") or ""
    share_pwd = data.get("pwd") or ""
    videos = data.get("videos") or []

    if not videos and (data.get("title") or surl):
        videos = [data]

    total = len(videos)
    if total == 0:
        return 0

    chat_str = str(chat_id).strip()
    is_channel_chat = chat_str.startswith("@") or chat_str.startswith("-")

    if total == 1:
        vid = videos[0]
        raw_title = vid.get("title") or ""
        title = raw_title if raw_title not in ("TeraBox Video", "TeraBox Video Stream", "Cloud HD Stream", "Full HD Cloud Stream") else (title_hint or raw_title or "TeraBox Video")
        size = vid.get("size_formatted", "")
        quality = vid.get("quality", "HD")
        stream_url = vid.get("stream_url") or vid.get("hls_url") or ""
        thumb_url = vid.get("thumbnail") or ""
        backup_thumb = vid.get("fallback_thumbnail") or ""

        markup, _ = build_channel_markup(
            stream_url=stream_url,
            title=title,
            size=size,
            surl=surl,
            thumb=thumb_url or backup_thumb,
            dir_path=dir_path,
            for_channel=is_channel_chat,
            pwd=share_pwd,
        )
        publish_card(
            chat_id,
            title,
            size,
            quality,
            thumb_url,
            markup,
            fallback_thumb=backup_thumb,
            stream_url=stream_url,
            allow_frame_capture=True,
            cookie_slot=vid.get("cookie_slot"),
        )
        return 1

    # Multi-video folder collection!
    publish_subset = videos[:MAX_FOLDER_CARDS]
    thumbs_cache = _prefetch_thumbnails(publish_subset)

    try:
        total_bytes = sum(int(v.get("size_bytes") or 0) for v in videos)
        folder_label = dir_path.strip("/").split("/")[-1] if dir_path else ""
        summary_title = f"📁 {folder_label or 'Collection'} ({total} Videos)"
        summary_size = f"{format_bytes(total_bytes)} Total ({total} Files)" if total_bytes > 0 else f"{total} Videos (Playlist)"
        lead_thumb = next((v.get("thumbnail") or v.get("fallback_thumbnail") for v in publish_subset if v.get("thumbnail") or v.get("fallback_thumbnail")), "")

        summary_markup, _ = build_channel_markup(
            stream_url=publish_subset[0].get("stream_url") or publish_subset[0].get("hls_url") or "",
            title=summary_title,
            size=summary_size,
            surl=surl,
            thumb=lead_thumb,
            dir_path=dir_path,
            playlist_count=total,
            is_summary=True,
            for_channel=is_channel_chat,
            pwd=share_pwd,
        )
        publish_card(
            chat_id,
            summary_title,
            summary_size,
            "Playlist",
            lead_thumb,
            summary_markup,
            prefetched_bio=thumbs_cache.get(0),
            fallback_thumb=publish_subset[0].get("fallback_thumbnail") or "",
            stream_url=publish_subset[0].get("stream_url") or publish_subset[0].get("hls_url") or "",
            allow_frame_capture=len(publish_subset) <= 3,
            cookie_slot=publish_subset[0].get("cookie_slot"),
        )

        sent_count = 1
        for i, vid in enumerate(publish_subset):
            time.sleep(0.45)
            raw_title = vid.get("title") or f"Video {i + 1}"
            item_title = f"[{i + 1}/{total}] {raw_title}"
            item_size = vid.get("size_formatted", "")
            item_quality = vid.get("quality", "HD")
            item_stream = vid.get("stream_url") or vid.get("hls_url") or ""
            item_thumb = vid.get("thumbnail") or ""
            item_backup = vid.get("fallback_thumbnail") or ""

            item_markup, _ = build_channel_markup(
                stream_url=item_stream,
                title=raw_title,
                size=item_size,
                surl=surl,
                thumb=item_thumb or item_backup,
                dir_path=dir_path,
                idx=i,
                playlist_count=total,
                is_summary=False,
                for_channel=is_channel_chat,
                pwd=share_pwd,
            )
            publish_card(
                chat_id,
                item_title,
                item_size,
                item_quality,
                item_thumb,
                item_markup,
                prefetched_bio=thumbs_cache.get(i),
                fallback_thumb=item_backup,
                stream_url=item_stream,
                allow_frame_capture=len(publish_subset) <= 3,
                cookie_slot=vid.get("cookie_slot"),
            )
            sent_count += 1

        return sent_count
    finally:
        for bio in thumbs_cache.values():
            if bio is not None:
                try:
                    bio.close()
                except Exception:
                    pass


# ==============================================================
# 1. CHANNEL POST HANDLERS (Automatic Channel Processing)
# ==============================================================
@bot.channel_post_handler(func=lambda msg: True, content_types=telebot.util.content_type_media)
@bot.edited_channel_post_handler(func=lambda msg: True, content_types=telebot.util.content_type_media)
def handle_channel_post(message: types.Message):
    """Catches all supported links posted in the configured channel and replaces them with rich TeravidsPlay stream cards."""
    if not _matches_target_channel(message.chat):
        logger.warning(f"Ignoring post from unauthorized channel ({_mask_channel_id(getattr(message.chat, 'id', ''))})")
        return
    logger.info(f"Incoming channel post in configured channel ({_mask_channel_id(message.chat.id)})")
    all_resolved_urls = extract_urls_from_message(message)
    pixeldrain_domains = (
        "pixeldrain.com", "www.pixeldrain.com",
        "pixeldrain.net", "www.pixeldrain.net",
        "pixeldrain.biz", "www.pixeldrain.biz",
        "pixeldrain.dev", "www.pixeldrain.dev",
        "pixeldrain.nl", "www.pixeldrain.nl",
        "pixeldrain.tech", "www.pixeldrain.tech",
    )
    pixeldrain_urls = {
        u for u in all_resolved_urls
        if (urllib.parse.urlparse(u).hostname or "").lower() in pixeldrain_domains
    }
    direct_urls = [u for u in extract_direct_video_urls_from_message(message) if u not in pixeldrain_urls]
    urls = [u for u in all_resolved_urls if u not in direct_urls]
    if not urls and not direct_urls:
        return

    title_hint = extract_title_hint_from_message(message, urls + direct_urls)
    msg_pwd = extract_password_from_message_text((message.text or message.caption or ""))
    any_published = False

    for raw_url in urls:
        eff_url = inject_share_password(raw_url, msg_pwd) if (msg_pwd and not extract_share_password(raw_url)) else raw_url
        surl_preview = extractor.parse_surl(eff_url) or ""
        masked_token = f"{surl_preview[:3]}***{surl_preview[-3:]}" if len(surl_preview) > 6 else "***"
        logger.info(f"Processing verified channel link: surl={masked_token}")

        data = extractor.get_video_stream(eff_url)
        if data.get("requires_auth_api"):
            plat = str(data.get("platform") or "restricted")
            logger.warning(f"Skipping {plat} channel post (requires API auth/limit): {data.get('message')}")
            continue

        videos = data.get("videos") or []
        has_playable_or_real = bool(
            data.get("success")
            and (
                any(v.get("stream_url") or v.get("hls_url") for v in videos)
                or (data.get("title") and data["title"] not in ("TeraBox Video", "TeraBox Video Stream"))
                or any(v.get("title") and v["title"] not in ("TeraBox Video", "TeraBox Video Stream") for v in videos)
            )
        )

        if not has_playable_or_real:
            logger.warning(f"Resolution unavailable for channel link {masked_token}; skipping empty card publish.")
            continue

        count = publish_resolved_bundle(message.chat.id, data, title_hint=title_hint)
        if count > 0:
            any_published = True
            logger.info(f"Successfully published {count} card(s) to configured channel ({_mask_channel_id(message.chat.id)})!")

    for direct_url in direct_urls:
        bundle = _build_direct_stream_bundle(direct_url, title_hint=title_hint)
        count = publish_resolved_bundle(message.chat.id, bundle, title_hint=title_hint)
        if count > 0:
            any_published = True
            logger.info(f"Successfully published direct stream card to channel {message.chat.id}!")

    if any_published:
        try:
            bot.delete_message(chat_id=message.chat.id, message_id=message.message_id)
            logger.info(f"Deleted raw post {message.message_id} in channel.")
        except Exception as e:
            logger.info(f"Could not delete original post: {e}")


# ==============================================================
# 2. FORCE SUBSCRIPTION (FSub) & CHANNEL ACCESS GUARD
# ==============================================================
def get_channel_invite_link() -> str:
    """Returns the official channel invite link (supports private invite URLs and public @usernames)."""
    explicit = (CHANNEL_INVITE_URL or "").strip()
    if explicit.startswith("https://t.me/"):
        return explicit
    target = (TARGET_CHANNEL_ID or "").strip()
    if target.startswith("@"):
        return f"https://t.me/{target[1:]}"
    return "https://t.me/+DFD7QTVynJ01NGFl"


def is_channel_admin(user_id: Optional[int]) -> bool:
    """Checks whether a DM user is an authorized channel owner/admin allowed to publish to TARGET_CHANNEL_ID."""
    if user_id is None:
        return False
    if str(user_id) in ADMIN_USER_IDS:
        return True
    if not TARGET_CHANNEL_ID:
        return False
    try:
        member = bot.get_chat_member(TARGET_CHANNEL_ID, user_id)
        return member.status in ("creator", "administrator")
    except Exception:
        return False


def is_user_subscribed(user_id: int) -> bool:
    """
    Checks if a user is subscribed to the official target channel.
    Only locks users out on explicit non-member API responses; transient errors fail open.
    """
    if not TARGET_CHANNEL_ID:
        return True
    try:
        member = bot.get_chat_member(TARGET_CHANNEL_ID, user_id)
        status = getattr(member, "status", "")
        if status in ("creator", "administrator", "member"):
            return True
        if status == "restricted":
            return bool(getattr(member, "is_member", True))
        return False
    except telebot.apihelper.ApiTelegramException as e:
        err_msg = str(e).lower()
        if any(tok in err_msg for tok in ("user_not_participant", "participant_id_invalid", "kicked", "left")):
            return False
        logger.warning(f"Transient FSub API error for user {user_id} (channel={_mask_channel_id(TARGET_CHANNEL_ID)}): {e}")
        return True
    except Exception as e:
        logger.warning(f"Unexpected FSub error for user {user_id}: {e}")
        return True


FORCE_SUB_TEXT = (
    "🔒 <b>Access Restricted — Channel Members Only!</b>\n\n"
    "To use <b>TeravidsPlay Bot</b> and stream videos with:\n"
    "• ⚡ Instant Full HD Streaming\n"
    "• 🚫 Zero Ads &amp; Zero Popups\n"
    "• 📱 Smooth Mobile &amp; Theater Playback\n\n"
    "👉 You must join our <b>Official Channel</b> first!\n\n"
    "👇 <b>Steps to Unlock:</b>\n"
    "1️⃣ Click <b>📢 Join Official Channel</b> below.\n"
    "2️⃣ Tap <b>Join</b> in the channel.\n"
    "3️⃣ Return here and tap <b>🔄 Verify Membership</b>!"
)


def get_force_sub_markup(pending_payload: str = "") -> types.InlineKeyboardMarkup:
    """Generates the modern 2-step inline keyboard for Force Subscription, preserving deep-link payload."""
    markup = types.InlineKeyboardMarkup(row_width=1)
    channel_url = get_channel_invite_link()
    btn_join = types.InlineKeyboardButton("📢 1. Join Official Channel ✨", url=channel_url)
    cb_data = f"vf:{pending_payload}" if (pending_payload and len(pending_payload) <= 60) else "verify_fsub"
    btn_verify = types.InlineKeyboardButton("🔄 2. Verify Membership 🚀", callback_data=cb_data)
    markup.add(btn_join, btn_verify)
    return markup


@bot.callback_query_handler(func=lambda call: (call.data or "") == "verify_fsub" or (call.data or "").startswith(("verify_fsub:", "vf:")))
def handle_verify_fsub(call: types.CallbackQuery):
    """Handles the 1-tap verification button and immediately opens the requested Mini App video."""
    user_id = call.from_user.id
    raw_cb = call.data or ""
    pending_payload = raw_cb.split(":", 1)[1].strip() if ":" in raw_cb else ""

    if is_user_subscribed(user_id):
        try:
            bot.answer_callback_query(call.id, "✅ Verified! Welcome to TeravidsPlay 🚀", show_alert=False)
            unlocked_markup = types.InlineKeyboardMarkup(row_width=1)
            if pending_payload and pending_payload != "open":
                mini_url = build_player_url_from_compact_token(pending_payload)
                unlocked_markup.add(
                    types.InlineKeyboardButton("🟢 ▶️ WATCH IN MINI APP (HD) 🍿", web_app=types.WebAppInfo(url=mini_url))
                )
                msg_text = (
                    "🎉 <b>Channel Membership Verified!</b>\n\n"
                    "Tap the button below to launch your <b>1080p Ad-Free Video</b> inside the Telegram Mini App! 🍿"
                )
            else:
                if PLAYER_URL.startswith("https://"):
                    unlocked_markup.add(
                        types.InlineKeyboardButton("📱 Launch TeravidsPlay Mini App", web_app=types.WebAppInfo(url=f"{PLAYER_URL}/"))
                    )
                msg_text = (
                    "🎉 <b>Channel Membership Verified!</b>\n\n"
                    "Welcome to <b>TeravidsPlay</b> 🚀\n"
                    "Your access has been successfully unlocked.\n\n"
                    "🎬 <b>How to Watch:</b>\n"
                    "• Tap videos in our <b>Official Channel</b> or launch the Mini App below.\n"
                    "• Enjoy fast Full HD streaming with Zero Ads!"
                )
            bot.edit_message_text(
                chat_id=call.message.chat.id,
                message_id=call.message.message_id,
                text=msg_text,
                parse_mode="HTML",
                reply_markup=unlocked_markup if unlocked_markup.keyboard else None,
            )
        except Exception as e:
            logger.warning(f"Error editing verify message: {e}")
    else:
        try:
            bot.answer_callback_query(
                call.id,
                "⚠️ You have NOT joined our Official Channel yet!\n\nPlease tap 'Join Official Channel' first, then tap Verify.",
                show_alert=True,
            )
        except Exception as e:
            logger.warning(f"Error answering callback query: {e}")


# ==============================================================
# 3. PRIVATE CHAT COMMANDS & ADMIN HANDLERS
# ==============================================================
@bot.message_handler(commands=["start", "help"])
def handle_start(message: types.Message):
    uid = message.from_user.id if message.from_user else None
    cmd_parts = (message.text or "").strip().split(maxsplit=1)
    start_payload = cmd_parts[1].strip() if len(cmd_parts) > 1 else ""

    if message.chat.type == "private" and uid is not None and not is_user_subscribed(uid):
        _reply_or_send(
            message,
            FORCE_SUB_TEXT,
            reply_markup=get_force_sub_markup(start_payload),
            parse_mode="HTML",
        )
        return

    if start_payload and start_payload != "open":
        mini_url = build_player_url_from_compact_token(start_payload)
        play_markup = types.InlineKeyboardMarkup(row_width=1)
        play_markup.add(
            types.InlineKeyboardButton("🟢 ▶️ WATCH IN MINI APP (HD) 🍿", web_app=types.WebAppInfo(url=mini_url))
        )
        play_markup.add(
            types.InlineKeyboardButton("📢 Official Channel", url=get_channel_invite_link())
        )
        _reply_or_send(
            message,
            "🎬 <b>Ready to Stream!</b>\n\nMembership verified for our <b>Official Channel</b>. Tap below to open the ad-free <b>1080p Mini App Player</b>:",
            reply_markup=play_markup,
            parse_mode="HTML",
        )
        return

    welcome_markup = types.InlineKeyboardMarkup(row_width=1)
    if PLAYER_URL.startswith("https://"):
        welcome_markup.add(
            types.InlineKeyboardButton("📱 Launch TeravidsPlay Mini App", web_app=types.WebAppInfo(url=f"{PLAYER_URL}/"))
        )
    welcome_markup.add(
        types.InlineKeyboardButton("📢 Join Official Channel", url=get_channel_invite_link())
    )

    welcome_text = (
        "📢 <b>Welcome to TeravidsPlay Bot!</b>\n\n"
        "Watch exclusive Full HD 1080p streams inside our official <b>Telegram Mini App</b> or our <b>Official Channel</b>.\n\n"
        "<b>Features:</b>\n"
        "• Supports TeraBox, Pixeldrain, ImgBasket, Qu.ax, Catbox/Litterbox, Uguu &amp; direct MP4/HLS.\n"
        "• Supports single videos AND multi-video folders/albums.\n"
        "• Long-press 2X & 4X speed controls.\n"
        "• Web Audio API 300% volume booster.\n"
        "• Double-tap 10s seek & Auto-resume.\n"
        "• Zero Ads & Zero Popups — everything plays inside Telegram Mini App!\n\n"
        f"• <b>Official Channel:</b> {'✅ Connected' if TARGET_CHANNEL_ID else '⚠️ Not Set'}\n"
        "• <b>Status Check:</b> /status"
    )
    _reply_or_send(message, welcome_text, reply_markup=welcome_markup)


@bot.message_handler(commands=["status"])
def handle_status(message: types.Message):
    uid = message.from_user.id if message.from_user else None
    if message.chat.type == "private" and uid is not None and not is_user_subscribed(uid):
        _reply_or_send(
            message,
            FORCE_SUB_TEXT,
            reply_markup=get_force_sub_markup(),
            parse_mode="HTML",
        )
        return

    bot_uname = get_resolved_bot_username()
    safe_player = html.escape(PLAYER_URL) if PLAYER_URL else ""
    channel_status = "✅ Connected (Protected)" if TARGET_CHANNEL_ID else "⚠️ Not Set"
    status_text = (
        "⚙️ <b>TeravidsPlay System Diagnostics</b>\n\n"
        "• <b>Engine:</b> 🚀 Multi-Video Edge + Folder Resolver (Active)\n"
        f"• <b>Web Player:</b> {'✅ ' + safe_player if safe_player else '⚠️ Not Set'}\n"
        f"• <b>Official Channel:</b> {channel_status}\n"
        f"• <b>Bot Username:</b> @{html.escape(bot_uname)}\n"
    )
    _reply_or_send(message, status_text)


@bot.message_handler(commands=["id", "chatid"])
def handle_chat_id(message: types.Message):
    """Returns only the caller's own Telegram User ID cleanly without disclosing private channel IDs."""
    if message.chat.type != "private":
        return
    uid = message.from_user.id if message.from_user else message.chat.id
    _reply_or_send(
        message,
        f"🆔 <b>Your Telegram ID:</b> <code>{uid}</code>",
        parse_mode="HTML",
    )


@bot.message_handler(func=lambda msg: True, content_types=telebot.util.content_type_media)
def handle_private_post(message: types.Message):
    """Handles video & folder links sent to the bot in private DM (admin-only channel sync)."""
    if message.chat.type != "private":
        return
    uid = message.from_user.id if message.from_user else None
    if uid is not None and not is_user_subscribed(uid):
        _reply_or_send(
            message,
            FORCE_SUB_TEXT,
            reply_markup=get_force_sub_markup(),
            parse_mode="HTML",
        )
        return

    all_resolved_urls = extract_urls_from_message(message)
    pixeldrain_domains = (
        "pixeldrain.com", "www.pixeldrain.com",
        "pixeldrain.net", "www.pixeldrain.net",
        "pixeldrain.biz", "www.pixeldrain.biz",
        "pixeldrain.dev", "www.pixeldrain.dev",
        "pixeldrain.nl", "www.pixeldrain.nl",
        "pixeldrain.tech", "www.pixeldrain.tech",
    )
    pixeldrain_urls = {
        u for u in all_resolved_urls
        if (urllib.parse.urlparse(u).hostname or "").lower() in pixeldrain_domains
    }
    direct_urls = [u for u in extract_direct_video_urls_from_message(message) if u not in pixeldrain_urls]
    urls = [u for u in all_resolved_urls if u not in direct_urls]
    can_post_channel = bool(TARGET_CHANNEL_ID and is_channel_admin(uid))

    if not urls and not direct_urls:
        if message.chat.type == "private":
            hint_text = (
                "👋 <b>Welcome to TeravidsPlay!</b>\n\n"
                "Send any supported video link to stream ad-free in Full HD:\n"
                "• <b>TeraBox</b> (videos &amp; folders)\n"
                "• <b>Pixeldrain</b> &amp; <b>ImgBasket</b> (up to 20 GB videos &amp; albums)\n"
                "• <b>Qu.ax</b> &amp; <b>Uguu.se</b> direct links\n"
                "• <b>Catbox.moe</b> (files &amp; <code>/c/</code> albums) &amp; <b>Litterbox</b>\n"
                "• Any direct public <code>.mp4 / .m3u8</code> link\n\n"
                "📢 Explore releases in our <b>Official Channel</b>!"
            )
            _reply_or_send(message, hint_text, parse_mode="HTML")
        return

    waiting_msg = None
    try:
        waiting_msg = bot.send_message(
            chat_id=message.chat.id,
            text="⏳ <b>Resolving video stream &amp; preview...</b>",
            parse_mode="HTML",
        )
    except Exception:
        pass

    title_hint = extract_title_hint_from_message(message, urls + direct_urls)
    msg_pwd = extract_password_from_message_text((message.text or message.caption or ""))

    try:
        for direct_url in direct_urls:
            bundle = _build_direct_stream_bundle(direct_url, title_hint=title_hint)
            if can_post_channel:
                try:
                    target = int(TARGET_CHANNEL_ID) if TARGET_CHANNEL_ID.lstrip("-").isdigit() else TARGET_CHANNEL_ID
                    publish_resolved_bundle(target, bundle, title_hint=title_hint)
                    logger.info(f"Admin {uid} published direct stream link to configured channel ({_mask_channel_id(TARGET_CHANNEL_ID)})")
                except Exception as e:
                    logger.error(f"Failed to publish direct link to configured channel ({_mask_channel_id(TARGET_CHANNEL_ID)}): {e}")
            publish_resolved_bundle(message.chat.id, bundle, title_hint=title_hint)

        for raw_url in urls:
            eff_url = inject_share_password(raw_url, msg_pwd) if (msg_pwd and not extract_share_password(raw_url)) else raw_url
            surl_preview = extractor.parse_surl(eff_url) or ""
            masked_token = f"{surl_preview[:3]}***{surl_preview[-3:]}" if len(surl_preview) > 6 else "***"
            logger.info(f"Processing verified DM link: surl={masked_token}")

            data = extractor.get_video_stream(eff_url)

            # Handle auth/rate-limited hosts cleanly without redirecting externally
            if data.get("requires_auth_api"):
                rm_size = html.escape(str(data.get("size_formatted") or "Unknown"))
                rm_title = html.escape(str(data.get("title") or "Cloud Video"))
                if data.get("platform") == "pixeldrain":
                    safe_msg = html.escape(str(data.get("message") or "Pixeldrain free hotlink/rate limit reached."))
                    _reply_or_send(
                        message,
                        f"⚠️ <b>{rm_title} ({rm_size})</b>\n\n"
                        f"{safe_msg}\n\n"
                        "💡 Tip: Use <code>qu.ax</code>, <code>catbox.moe</code>, <code>litterbox</code>, or TeraBox links for zero-limit streaming!",
                        parse_mode="HTML",
                    )
                else:
                    _reply_or_send(
                        message,
                        f"⚠️ <b>{rm_title} ({rm_size})</b>\n\n"
                        "DiskWala links are locked to the DiskWala mobile app and require paid/authenticated "
                        "DiskWala API credentials (<code>DISKWALA_API_URL</code>).\n\n"
                        "💡 Send any TeraBox, Pixeldrain, Qu.ax, or Catbox link instead to watch directly inside <b>TeravidsPlay</b>!",
                        parse_mode="HTML",
                    )
                continue

            resolved_videos = data.get("videos") or ([data] if (data.get("stream_url") or data.get("hls_url")) else [])
            has_playable_stream = any(
                isinstance(v, dict) and (v.get("stream_url") or v.get("hls_url"))
                for v in resolved_videos
            )
            if not data.get("success") or data.get("metadata_only") or not has_playable_stream:
                m_title = html.escape(str(data.get("title") or "Cloud Video"))
                m_size = html.escape(str(data.get("size_formatted") or ""))
                meta_line = f"🎬 <b>{m_title}</b>" + (f" ({m_size})" if m_size and m_size not in ("Unknown Size", "HD Stream") else "")
                safe_err = html.escape(str(data.get("message", "Could not resolve a playable stream URL right now.")))
                _reply_or_send(
                    message,
                    f"⚠️ <b>Stream Temporarily Unavailable</b>\n\n{meta_line}\n{safe_err}\n\n"
                    "💡 <b>Reliable Direct Hosts (No Cookie Needed):</b> <code>catbox.moe</code>, <code>qu.ax</code>, "
                    "<code>litterbox</code>, <code>uguu.se</code>, ya direct <code>.mp4</code> / <code>.m3u8</code> (Bunny / R2) bhejein.",
                    parse_mode="HTML",
                )
                continue

            # Auto-publish to TARGET_CHANNEL_ID ONLY if sender is an Admin/Creator
            if can_post_channel:
                try:
                    target = int(TARGET_CHANNEL_ID) if TARGET_CHANNEL_ID.lstrip("-").isdigit() else TARGET_CHANNEL_ID
                    publish_resolved_bundle(target, data, title_hint=title_hint)
                    logger.info(f"Admin {uid} published link to configured channel ({_mask_channel_id(TARGET_CHANNEL_ID)})")
                except Exception as e:
                    logger.error(f"Failed to publish to configured channel ({_mask_channel_id(TARGET_CHANNEL_ID)}): {e}")

            publish_resolved_bundle(message.chat.id, data, title_hint=title_hint)
    finally:
        if waiting_msg:
            try:
                bot.delete_message(chat_id=message.chat.id, message_id=waiting_msg.message_id)
            except Exception:
                pass


def verify_telegram_init_data(init_data_str: str) -> Tuple[bool, Optional[Dict[str, Any]], str]:
    """Cryptographically verifies Telegram WebApp initData HMAC-SHA256 & 24h auth_date freshness."""
    if not init_data_str or not BOT_TOKEN:
        return False, None, "missing_credentials"
    try:
        pairs = urllib.parse.parse_qsl(init_data_str, keep_blank_values=True)
        incoming_hash = ""
        auth_date = 0
        user_raw = ""
        filtered: List[Tuple[str, str]] = []
        for k, v in pairs:
            if k == "hash":
                incoming_hash = v.lower()
            else:
                if k == "auth_date" and v.isdigit():
                    auth_date = int(v)
                elif k == "user":
                    user_raw = v
                filtered.append((k, v))

        if not incoming_hash or not auth_date:
            return False, None, "invalid_payload"

        now_sec = int(time.time())
        if now_sec - auth_date > 86400 or auth_date - now_sec > 300:
            return False, None, "expired_init_data"

        filtered.sort(key=lambda item: item[0])
        data_check_string = "\n".join(f"{k}={v}" for k, v in filtered)

        secret_key = hmac.new(b"WebAppData", BOT_TOKEN.encode("utf-8"), hashlib.sha256).digest()
        calculated_hash = hmac.new(secret_key, data_check_string.encode("utf-8"), hashlib.sha256).hexdigest()

        if not hmac.compare_digest(calculated_hash, incoming_hash):
            return False, None, "invalid_signature"

        user_obj = json.loads(user_raw) if user_raw else None
        uid = user_obj.get("id") if isinstance(user_obj, dict) else None
        if not isinstance(uid, int) or isinstance(uid, bool) or uid <= 0:
            return False, None, "missing_user"

        return True, {
            "id": uid,
            "first_name": str(user_obj.get("first_name") or ""),
            "username": str(user_obj.get("username") or ""),
        }, ""
    except Exception:
        return False, None, "verification_error"


class HealthCheckHandler(BaseHTTPRequestHandler):
    """
    Production-grade cloud health check & Telegram Mini App verification fallback server.
    Secured against SSRF and unauthorized public execution.
    """

    def _send_json_bytes(self, status_code: int, payload: bytes):
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(payload)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.end_headers()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path != "/verify-member":
            self._send_json_bytes(404, b'{"error":"Not Found"}')
            return
        try:
            length = min(int(self.headers.get("Content-Length", "0") or "0"), 65536)
            raw_body = self.rfile.read(length) if length > 0 else b"{}"
            body = json.loads(raw_body.decode("utf-8"))
            init_data = body.get("initData", "") if isinstance(body, dict) else ""
            ok, user_data, reason = verify_telegram_init_data(init_data)
            public_channel_label = "Official Channel"
            if not ok or not user_data:
                self._send_json_bytes(403, json.dumps({
                    "verified": False,
                    "member": False,
                    "channel": public_channel_label,
                    "reason": reason,
                }).encode("utf-8"))
                return

            is_member = is_user_subscribed(int(user_data["id"]))
            self._send_json_bytes(200, json.dumps({
                "verified": True,
                "member": bool(is_member),
                "channel": public_channel_label,
                "user": user_data,
            }).encode("utf-8"))
        except Exception:
            self._send_json_bytes(500, json.dumps({
                "verified": False,
                "member": False,
                "reason": "server_error",
                "message": "Verification service error.",
            }).encode("utf-8"))

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)

        # 1. Protected Admin Diagnostic Endpoint
        if parsed.path in ["/diag", "/resolve", "/test"]:
            admin_secret = os.getenv("ADMIN_SECRET", "").strip()
            if not admin_secret:
                self._send_json_bytes(404, b'{"error":"Diagnostic endpoint disabled. Set ADMIN_SECRET to enable."}')
                return

            query = urllib.parse.parse_qs(parsed.query)
            token = query.get("token", [""])[0] or query.get("key", [""])[0]
            auth_header = self.headers.get("Authorization", "")
            bearer_token = auth_header.replace("Bearer ", "").strip() if auth_header.startswith("Bearer ") else ""

            token_ok = bool(token) and hmac.compare_digest(token, admin_secret)
            bearer_ok = bool(bearer_token) and hmac.compare_digest(bearer_token, admin_secret)
            if not token_ok and not bearer_ok:
                self._send_json_bytes(401, b'{"error":"Unauthorized: Valid ADMIN_SECRET token required."}')
                return

            raw_target = query.get("url", ["https://terabox.com/s/12-bl47-KEpRsDf840jID3A"])[0]
            if not is_terabox_url(raw_target):
                self._send_json_bytes(400, b'{"error":"Invalid target: Domain must belong to authorized media services."}')
                return

            diag = {
                "status": "authenticated",
                "worker_url": extractor.worker_url,
                "step1_worker_direct": None,
                "step2_extractor": None,
            }

            try:
                w_endpoint = f"{extractor.worker_url}/api/resolve?surl={urllib.parse.quote(raw_target, safe='')}"
                r = requests.get(w_endpoint, timeout=16)
                diag["step1_worker_direct"] = {
                    "status_code": r.status_code,
                    "body": r.text[:250],
                }
            except Exception as e:
                diag["step1_worker_direct"] = {"error": str(e)}

            try:
                diag["step2_extractor"] = extractor.get_video_stream(raw_target)
            except Exception as e:
                diag["step2_extractor"] = {"error": str(e)}

            self._send_json_bytes(200, json.dumps(diag, indent=2, default=str).encode("utf-8"))
            return

        # 2. Public Health Check Endpoint (Only used by Render/Koyeb uptime probes)
        self._send_json_bytes(200, b'{"status":"ok","service":"TeravidsPlay Bot"}')

    def log_message(self, format, *args):
        pass


def start_health_server():
    port_str = os.getenv("PORT")
    if not port_str:
        return
    try:
        port = int(port_str)
        server = HTTPServer(("0.0.0.0", port), HealthCheckHandler)
        t = threading.Thread(target=server.serve_forever, daemon=True)
        t.start()
        logger.info(f"Render cloud health server listening on port {port}")
    except Exception as e:
        logger.warning(f"Could not start cloud health server: {e}")


def keep_alive_loop():
    """
    24/7 Keep-Alive Monitor for Render Free Web Services.
    Sends an internal heartbeat HTTP ping every 8 minutes.
    """
    time.sleep(30)
    health_url = os.getenv("RENDER_EXTERNAL_URL") or "https://teravidsplay.onrender.com"
    health_url = health_url.rstrip("/")
    logger.info(f"[KeepAlive] 24/7 Keep-alive monitor active for: {health_url}")
    while True:
        try:
            time.sleep(480)
            resp = requests.get(f"{health_url}/", timeout=12)
            logger.info(f"[KeepAlive] Heartbeat ping delivered: HTTP {resp.status_code}")
        except Exception as e:
            logger.debug(f"[KeepAlive] Heartbeat ping notice: {e}")


if __name__ == "__main__":
    logger.info("TeravidsPlay Production Channel Bot is starting...")
    print("\n" + "=" * 60)
    print(" 📢 TeravidsPlay Production Channel Bot is Active!")
    print("=" * 60 + "\n")

    start_health_server()

    if PLAYER_URL.startswith("https://"):
        try:
            bot.set_chat_menu_button(
                menu_button=types.MenuButtonWebApp(
                    type="web_app",
                    text="🎬 Open Player",
                    web_app=types.WebAppInfo(url=f"{PLAYER_URL}/"),
                )
            )
            logger.info("Configured Telegram Chat Menu Button -> Mini App")
        except Exception as e:
            logger.debug(f"Menu button notice: {e}")

    t_keepalive = threading.Thread(target=keep_alive_loop, daemon=True)
    t_keepalive.start()

    while True:
        try:
            try:
                bot.delete_webhook(drop_pending_updates=True)
                time.sleep(1)
            except Exception as e:
                logger.warning(f"Webhook reset notice: {e}")

            logger.info("Telegram polling loop started successfully...")
            bot.infinity_polling(
                skip_pending=True,
                timeout=20,
                long_polling_timeout=20,
                allowed_updates=["message", "edited_message", "channel_post", "edited_channel_post", "callback_query"],
                restart_on_change=False,
            )
        except telebot.apihelper.ApiTelegramException as e:
            if e.error_code == 409:
                logger.warning(
                    "Telegram 409 Conflict: Another bot instance or Render rolling deployment is active. "
                    "Waiting 5 seconds for previous instance to release connection before reconnecting..."
                )
                time.sleep(5)
            else:
                logger.error(f"Telegram API Exception: {e}. Reconnecting in 5 seconds...")
                time.sleep(5)
        except KeyboardInterrupt:
            logger.info("Bot manually terminated by user.")
            break
        except Exception as e:
            logger.error(f"Unexpected bot polling exception: {e}. Reconnecting in 5 seconds...")
            time.sleep(5)
