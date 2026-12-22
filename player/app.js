// TeravidsPlay — Official Integrated Cinema Player Engine
// Features: Full-Width Theater Mode, In-Viewport Transparent Controls,
// Interactive Settings Popover (Speed, Live Quality Switcher, Boost, Fit),
// Web Audio 300% Boost (with CORS-safe Worker Proxy), 4X Ultra Turbo Long-Press,
// Telegram Auto-Unlock, Guaranteed Poster Preview, and Multi-Tier Stream Fallback.

document.addEventListener('DOMContentLoaded', () => {
  const WORKER_BASE = 'https://teravidsplay.proxyking.workers.dev';
  const PROXY_REQUIRED_HOSTS = [
    'replit.dev',
    'replit.app',
    'repl.co',
    'terabox.com',
    'terabox.app',
    'teraboxapp.com',
    '1024tera.com',
    '1024terabox.com',
    '1024tera.co',
    '1024terabox.co',
    'tera1024.com',
    '4funbox.com',
    'mirrobox.com',
    'mirrorbox.com',
    'nephobox.com',
    'freeterabox.com',
    'teraboxlink.com',
    'terasharelink.com',
    'terasharefile.com',
    'terafileshare.com',
    'teraboxurl.com',
    'teraboxshare.com',
    'teraboxsharefile.com',
    'terabox.fun',
    'terabox.link',
    'terabox.me',
    'terabox.club',
    'teraboxdl.com',
    'terabox1.com',
    'teraboxpage.com',
    '1024terabox.app',
    'teraboxfileshare.com',
    'terashareus.com',
    '1024tenbox.com',
    '1024teradl.com',
    'teraboxlinks.com',
    'teraboxfast.com',
    'tibibox.com',
    'momerybox.com',
    'memorybox.com',
    'tribox.com',
    'dubox.com',
    'diskwala.com',
    'diskwala.net',
    'diskwala-secure-dl.com',
    'udapi.diskwala.com',
    'tn1.diskwala.com',
    'baidupcs.com',
    'bdydns.com',
    'bcebos.com',
    'bdycdn.com',
    'jomodns.com',
    'baidu.com',
    'teraboxcdn.com',
    'terastaticc.com',
    'iteraplay.in',
    'iteraplay.com',
    'playterabox.com',
    'qzz.io',
    'cdniteraplay.qzz.io',
    'cloudflarestorage.com',
    'catbox.moe',
    'files.catbox.moe',
    'litter.catbox.moe',
    'litterbox.catbox.moe',
    'qu.ax',
    'uguu.se',
    'pixeldrain.com',
    'pixeldrain.net',
    'pixeldrain.biz',
    'pixeldrain.dev',
    'pixeldrain.nl',
    'pixeldrain.tech',
    'imgbasket.com',
    'archive.org',
  ];

  const BOT_USERNAME = 'Teravidsplayerbot';
  const MINI_APP_NAME = '';
  const TARGET_CHANNEL_URL = 'https://t.me/+DFD7QTVynJ01NGFl';

  const appSplash = document.getElementById('appSplash');
  function dismissAppSplash() {
    if (!appSplash || appSplash.hidden) return;
    appSplash.classList.add('splash-hidden');
    setTimeout(() => {
      appSplash.hidden = true;
      appSplash.style.display = 'none';
    }, 300);
  }
  setTimeout(dismissAppSplash, 650);

  // 1. Telegram WebApp Integration (Never trust ?tg=1 URL param; require cryptographic initData)
  const tg = window.Telegram?.WebApp;
  const hasTgInitData = Boolean(tg && typeof tg.initData === 'string' && tg.initData.length > 0);
  if (tg) {
    tg.ready();
    tg.expand();
    const syncTgSafeAreas = () => {
      try {
        const rootStyle = document.documentElement.style;
        const sa = tg.safeAreaInset;
        const csa = tg.contentSafeAreaInset;
        if (sa && typeof sa.top === 'number') rootStyle.setProperty('--tg-viewport-safe-area-inset-top', `${sa.top}px`);
        if (csa && typeof csa.top === 'number') rootStyle.setProperty('--tg-viewport-content-safe-area-inset-top', `${csa.top}px`);
        if (sa && typeof sa.bottom === 'number') rootStyle.setProperty('--tg-viewport-safe-area-inset-bottom', `${sa.bottom}px`);
      } catch (e) {}
    };
    syncTgSafeAreas();
    try {
      tg.onEvent?.('safeAreaChanged', syncTgSafeAreas);
      tg.onEvent?.('contentSafeAreaChanged', syncTgSafeAreas);
      tg.setHeaderColor('#06090e');
      tg.setBackgroundColor('#06090e');
      if (typeof tg.disableVerticalSwipes === 'function') {
        tg.disableVerticalSwipes();
      }
    } catch (e) {}
  }

  // 2. DOM Elements
  const homePage = document.getElementById('homePage');
  const playerView = document.getElementById('playerView');
  const homeJoinChannelBtn = document.getElementById('homeJoinChannelBtn');
  const homeMiniAppBtn = document.getElementById('homeMiniAppBtn');
  const pasteStreamForm = document.getElementById('pasteStreamForm');
  const videoLinkInput = document.getElementById('videoLinkInput');
  const pasteLinkError = document.getElementById('pasteLinkError');

  const playerContainer = document.getElementById('playerContainer');
  const videoElement = document.getElementById('player');
  const videoPosterOverlay = document.getElementById('videoPosterOverlay');
  const centerPlayBtn = document.getElementById('centerPlayBtn');
  const centerPlayIcon = document.getElementById('centerPlayIcon');
  const centerActionRipple = document.getElementById('centerActionRipple');
  const loader = document.getElementById('loader');
  const loaderText = document.getElementById('loaderText');

  // Top Bar Elements
  const topVideoTitle = document.getElementById('topVideoTitle');
  const topShareBtn = document.getElementById('topShareBtn');

  // Bottom Controls Elements
  const scrubberContainer = document.getElementById('scrubberContainer');
  const scrubberBuffer = document.getElementById('scrubberBuffer');
  const scrubberProgress = document.getElementById('scrubberProgress');
  const scrubberThumb = document.getElementById('scrubberThumb');
  const scrubberTooltip = document.getElementById('scrubberTooltip');

  const playBtn = document.getElementById('playBtn');
  const playIcon = document.getElementById('playIcon');
  const rewind10Btn = document.getElementById('rewind10Btn');
  const forward10Btn = document.getElementById('forward10Btn');
  const muteBtn = document.getElementById('muteBtn');
  const volumeIcon = document.getElementById('volumeIcon');
  const volumeSlider = document.getElementById('volumeSlider');
  const currentTimeElem = document.getElementById('currentTime');
  const durationTimeElem = document.getElementById('durationTime');

  // Pill Controls
  const audioBoostBtn = document.getElementById('audioBoostBtn');
  const audioBoostLabel = document.getElementById('audioBoostLabel');
  const aspectRatioBtn = document.getElementById('aspectRatioBtn');
  const aspectRatioLabel = document.getElementById('aspectRatioLabel');
  const settingsBtn = document.getElementById('settingsBtn');
  const fullscreenBtn = document.getElementById('fullscreenBtn');
  const fullscreenIcon = document.getElementById('fullscreenIcon');
  const rotateBtn = document.getElementById('rotateBtn');
  const topRotateBtn = document.getElementById('topRotateBtn');

  // Settings Popover & Subviews
  const settingsMenu = document.getElementById('settingsMenu');
  const settingsTitle = document.getElementById('settingsTitle');
  const closeSettingsBtn = document.getElementById('closeSettingsBtn');
  const settingsMainView = document.getElementById('settingsMainView');
  const subviewSpeed = document.getElementById('subviewSpeed');
  const subviewQuality = document.getElementById('subviewQuality');
  const qualityOptionsList = document.getElementById('qualityOptionsList');
  const subviewBoost = document.getElementById('subviewBoost');
  const subviewFit = document.getElementById('subviewFit');

  const rowSpeed = document.getElementById('rowSpeed');
  const rowQuality = document.getElementById('rowQuality');
  const rowBoost = document.getElementById('rowBoost');
  const rowFit = document.getElementById('rowFit');

  const settingsCurrentSpeed = document.getElementById('settingsCurrentSpeed');
  const settingsCurrentQuality = document.getElementById('settingsCurrentQuality');
  const settingsCurrentBoost = document.getElementById('settingsCurrentBoost');
  const settingsCurrentFit = document.getElementById('settingsCurrentFit');

  // Overlays & Gestures
  const speedOverlay = document.getElementById('speedOverlay');
  const speedOverlayIcon = document.getElementById('speedOverlayIcon');
  const speedOverlayText = document.getElementById('speedOverlayText');
  const brightnessHud = document.getElementById('brightnessHud');
  const brightnessBar = document.getElementById('brightnessBar');
  const brightnessText = document.getElementById('brightnessText');
  const volumeHud = document.getElementById('volumeHud');
  const volumeBar = document.getElementById('volumeBar');
  const volumeText = document.getElementById('volumeText');
  const rippleLeft = document.getElementById('rippleLeft');
  const rippleRight = document.getElementById('rippleRight');
  const resumeToast = document.getElementById('resumeToast');
  const resumeToastText = document.getElementById('resumeToastText');
  const channelGateOverlay = document.getElementById('channelGateOverlay');
  const gateUnlockBtn = document.getElementById('gateUnlockBtn');
  const errorOverlay = document.getElementById('errorOverlay');
  const errorHeading = document.getElementById('errorHeading');
  const errorMsg = document.getElementById('errorMsg');
  const retryBtn = document.getElementById('retryBtn');
  const externalChannelBtn = document.getElementById('externalChannelBtn');

  // Below-player metadata, playlist & external actions
  const videoTitleElem = document.getElementById('videoTitle');
  const fileSizeElem = document.getElementById('fileSize');
  const btnShareExt = document.getElementById('btnShareExt');
  const ambientCanvas = document.getElementById('ambientCanvas');
  const playlistControlsRow = document.getElementById('playlistControlsRow');
  const prevVideoBtn = document.getElementById('prevVideoBtn');
  const nextVideoBtn = document.getElementById('nextVideoBtn');
  const playlistPositionLabel = document.getElementById('playlistPositionLabel');
  const playlistSection = document.getElementById('playlistSection');
  const playlistHeading = document.getElementById('playlistHeading');
  const playlistCountBadge = document.getElementById('playlistCountBadge');
  const playlistList = document.getElementById('playlistList');

  // Helper Functions
  function safeDecode(val, fallback = '') {
    if (!val) return fallback;
    try {
      return decodeURIComponent(val);
    } catch (e) {
      return val;
    }
  }

  function formatTime(seconds) {
    if (isNaN(seconds) || seconds < 0) return '00:00';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    if (h > 0) {
      return `${h}:${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
    }
    return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function formatBytes(bytes) {
    const n = Number(bytes);
    if (!n || n <= 0) return '';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    let val = n;
    while (val >= 1024 && i < units.length - 1) {
      val /= 1024;
      i++;
    }
    return `${val.toFixed(1)} ${units[i]}`;
  }

  let toastTimer = null;
  function showToast(text) {
    if (resumeToast && resumeToastText) {
      clearTimeout(toastTimer);
      resumeToastText.textContent = text;
      resumeToast.style.display = 'block';
      toastTimer = setTimeout(() => { resumeToast.style.display = 'none'; }, 2400);
    }
  }

  function isSafeHttpUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    try {
      const parsed = new URL(rawUrl, window.location.href);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch (e) {
      return false;
    }
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  function makeSvgEl(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    return node;
  }

  function setSvgChildren(svgEl, specs) {
    if (!svgEl) return;
    svgEl.replaceChildren(...specs.map(([tag, attrs]) => makeSvgEl(tag, attrs)));
  }

  function renderOptionCheck(el, labelText, isActive) {
    el.textContent = labelText;
    if (isActive) {
      el.classList.add('active-option');
      const check = document.createElement('span');
      check.className = 'check';
      check.textContent = '✓';
      el.append(' ', check);
    } else {
      el.classList.remove('active-option');
    }
  }

  function hostMatchesList(hostname, list) {
    const host = String(hostname || '').toLowerCase().trim();
    if (!host) return false;
    return list.some((d) => host === d || host.endsWith('.' + d));
  }

  function shouldProxyUrl(rawUrl) {
    if (!rawUrl || !rawUrl.startsWith('http')) return false;
    if (rawUrl.startsWith(WORKER_BASE)) return false;
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      return hostMatchesList(host, PROXY_REQUIRED_HOSTS);
    } catch (e) {
      return false;
    }
  }

  function isHlsStreamUrl(rawUrl = '') {
    const lower = String(rawUrl || '').toLowerCase();
    return (
      lower.includes('.m3u8') ||
      lower.includes('/hls?') ||
      lower.includes('/hls/') ||
      lower.includes('m3u8_auto') ||
      lower.includes('/share/streaming')
    );
  }

  function toProxyUrl(rawUrl, cookieSlot = null, shareKey = '') {
    if (!rawUrl || rawUrl.startsWith(WORKER_BASE)) return rawUrl;
    const params = new URLSearchParams({ url: rawUrl });
    if (cookieSlot !== null && cookieSlot !== undefined && Number.isInteger(Number(cookieSlot)) && Number(cookieSlot) >= 0) {
      params.set('ck', String(cookieSlot));
    }
    const cleanRk = String(shareKey || '').trim();
    if (/^[A-Za-z0-9%_~+./=-]{4,220}$/.test(cleanRk)) {
      params.set('rk', cleanRk);
    }
    return `${WORKER_BASE}/?${params.toString()}`;
  }

  function cleanSharePwd(raw) {
    const s = String(raw || '').trim();
    return /^[a-zA-Z0-9_-]{1,16}$/.test(s) ? s : '';
  }

  function normalizeSurlToken(rawVal) {
    if (!rawVal) return '';
    try {
      if (/^https?:\/\//i.test(rawVal)) {
        const u = new URL(rawVal);
        const host = (u.hostname || '').toLowerCase();
        if (hostMatchesList(host, ['catbox.moe'])) {
          const mCb = u.pathname.match(/^\/c\/([a-zA-Z0-9]{4,16})\/?$/);
          if (mCb) return `cb_${mCb[1]}`;
        }
        if (hostMatchesList(host, ['pixeldrain.com', 'pixeldrain.net', 'pixeldrain.biz', 'pixeldrain.dev', 'pixeldrain.nl', 'pixeldrain.tech'])) {
          const mPdFile = u.pathname.match(/^\/(?:u|api\/file)\/([a-zA-Z0-9_-]{4,32})(?:\.[a-z0-9]{2,5})?\/?$/i);
          if (mPdFile) return `pd_${mPdFile[1]}`;
          const mPdList = u.pathname.match(/^\/(?:l|api\/list)\/([a-zA-Z0-9_-]{4,32})\/?$/i);
          if (mPdList) return `pl_${mPdList[1]}`;
        }
        if (hostMatchesList(host, ['imgbasket.com', 'qu.ax', 'uguu.se'])) {
          return '';
        }
      }
    } catch (e) {}
    const mPath = rawVal.match(/\/(?:s|v)\/([a-zA-Z0-9_-]+)/);
    if (mPath) return mPath[1];
    const mDw = rawVal.match(/\/(?:app|share|d|f)\/([a-fA-F0-9]{24})/i);
    if (mDw) return mDw[1];
    const mQuery = rawVal.match(/[?&](?:surl|v|s)=([a-zA-Z0-9_-]+)/);
    if (mQuery) return mQuery[1];
    const stripped = rawVal.split(/[?&#]/)[0].trim();
    return /^https?:\/\//i.test(stripped) ? '' : stripped;
  }

  function fromBase64Url(b64) {
    const s = String(b64 || '').replace(/-/g, '+').replace(/_/g, '/');
    const pad = '='.repeat((4 - (s.length % 4)) % 4);
    const bin = atob(s + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function toBase64Url(str) {
    const bytes = new TextEncoder().encode(String(str || ''));
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function decodeCompactStartParam(param) {
    const tok = String(param || '').trim();
    if (!tok || tok === 'open') return {};
    try {
      if (tok.startsWith('w_')) return { surl: tok.slice(2) };
      if (tok.startsWith('i_')) {
        const firstSep = tok.indexOf('_', 2);
        if (firstSep > 2) {
          const idxNum = parseInt(tok.slice(2, firstSep), 10);
          const surlVal = tok.slice(firstSep + 1);
          if (Number.isFinite(idxNum) && surlVal) return { surl: surlVal, idx: idxNum };
        }
      }
      if (tok.startsWith('k')) {
        const mK = tok.match(/^k(\d{2})(\d{2})(\d+)_(.+)$/);
        if (mK) {
          const surlLen = parseInt(mK[1], 10);
          const pwdLen = parseInt(mK[2], 10);
          const idxNum = parseInt(mK[3], 10);
          const rest = mK[4];
          if (Number.isFinite(surlLen) && Number.isFinite(pwdLen) && surlLen > 0 && pwdLen > 0 && rest.length >= surlLen + pwdLen) {
            const surlVal = rest.slice(0, surlLen);
            const pwdVal = cleanSharePwd(rest.slice(surlLen, surlLen + pwdLen));
            const dirB64 = rest.slice(surlLen + pwdLen);
            const dirVal = dirB64 ? '/' + fromBase64Url(dirB64).replace(/^\/+/, '') : '';
            return { surl: surlVal, pwd: pwdVal, dirPath: dirVal, idx: Number.isFinite(idxNum) ? idxNum : 0 };
          }
        }
      }
      if (tok.startsWith('f')) {
        const mF = tok.match(/^f(\d{2})(\d+)_(.+)$/);
        if (mF) {
          const surlLen = parseInt(mF[1], 10);
          const idxNum = parseInt(mF[2], 10);
          const rest = mF[3];
          if (Number.isFinite(surlLen) && surlLen > 0 && rest.length >= surlLen) {
            const surlVal = rest.slice(0, surlLen);
            const dirB64 = rest.slice(surlLen);
            const dirVal = dirB64 ? '/' + fromBase64Url(dirB64).replace(/^\/+/, '') : '';
            return { surl: surlVal, dirPath: dirVal, idx: Number.isFinite(idxNum) ? idxNum : 0 };
          }
        }
      }
      if (tok.startsWith('c_')) return { stream: `https://files.catbox.moe/${fromBase64Url(tok.slice(2)).replace(/^\/+/, '')}` };
      if (tok.startsWith('l_')) return { stream: `https://litter.catbox.moe/${fromBase64Url(tok.slice(2)).replace(/^\/+/, '')}` };
      if (tok.startsWith('q_')) return { stream: `https://qu.ax/${fromBase64Url(tok.slice(2)).replace(/^\/+/, '')}` };
      if (tok.startsWith('g_')) {
        const decG = fromBase64Url(tok.slice(2)).replace(/^\/+/, '');
        if (/^(?:[a-z0-9-]+\.)?uguu\.se\/[^\s<>'"]+$/i.test(decG)) {
          return { stream: `https://${decG}` };
        }
        return {};
      }
      if (tok.startsWith('ib_')) {
        const decIb = fromBase64Url(tok.slice(3)).replace(/^\/+/, '');
        if (/^[A-Za-z0-9][A-Za-z0-9._/-]{0,119}$/.test(decIb) && !decIb.includes('..') && !decIb.includes('//')) {
          const targetIb = `https://imgbasket.com/${decIb}`;
          if (new URL(targetIb).origin === 'https://imgbasket.com') {
            if (/\.(mp4|m4v|webm|mkv|mov|m3u8)$/i.test(decIb)) {
              return { stream: targetIb };
            }
            return { url: targetIb };
          }
        }
        return {};
      }
      if (tok.startsWith('p_')) {
        const pid = tok.slice(2);
        if (/^[A-Za-z0-9_-]{4,32}$/.test(pid)) {
          return { surl: `pd_${pid}` };
        }
        return {};
      }
      if (tok.startsWith('pl_')) {
        const mPl = tok.match(/^pl_(?:(\d+)_)?([A-Za-z0-9_-]{4,32})$/);
        if (mPl) {
          const resPl = { url: `https://pixeldrain.com/l/${mPl[2]}` };
          if (mPl[1]) resPl.idx = parseInt(mPl[1], 10);
          return resPl;
        }
        return {};
      }
      if (tok.startsWith('u_')) {
        const decoded = fromBase64Url(tok.slice(2));
        if (isSafeHttpUrl(decoded)) return { stream: decoded };
        return {};
      }
      if (/^[a-zA-Z0-9_-]{12,50}$/.test(tok)) return { surl: tok };
    } catch (e) {}
    return {};
  }

  function encodeCompactStartToken({ surl = '', dirPath = '', idx = 0, stream = '', pwd = '' } = {}) {
    const idxNum = Number.isFinite(Number(idx)) && Number(idx) > 0 ? Math.floor(Number(idx)) : 0;
    const cleanPwd = cleanSharePwd(pwd);
    if (surl && /^[a-zA-Z0-9_-]{6,50}$/.test(surl)) {
      const cleanDir = String(dirPath || '').trim().replace(/^\/+/, '');
      if (cleanPwd) {
        if (cleanDir) {
          const kDirTok = `k${String(surl.length).padStart(2, '0')}${String(cleanPwd.length).padStart(2, '0')}${idxNum}_${surl}${cleanPwd}${toBase64Url(cleanDir)}`;
          if (kDirTok.length <= 64) return kDirTok;
        }
        const kTok = `k${String(surl.length).padStart(2, '0')}${String(cleanPwd.length).padStart(2, '0')}${idxNum}_${surl}${cleanPwd}`;
        if (kTok.length <= 64) return kTok;
      }
      if (cleanDir) {
        const fTok = `f${String(surl.length).padStart(2, '0')}${idxNum}_${surl}${toBase64Url(cleanDir)}`;
        if (fTok.length <= 64) return fTok;
      }
      if (idxNum > 0) {
        const iTok = `i_${idxNum}_${surl}`;
        if (iTok.length <= 64) return iTok;
      }
      const wTok = `w_${surl}`;
      if (wTok.length <= 64) return wTok;
    }
    if (stream && isSafeHttpUrl(stream)) {
      try {
        const u = new URL(stream);
        const fname = u.pathname.replace(/^\/+/, '');
        if (u.hostname === 'files.catbox.moe' && fname) {
          const cTok = `c_${toBase64Url(fname)}`;
          if (cTok.length <= 64) return cTok;
        }
        if (u.hostname === 'litter.catbox.moe' && fname) {
          const lTok = `l_${toBase64Url(fname)}`;
          if (lTok.length <= 64) return lTok;
        }
        if (u.hostname === 'qu.ax' && fname) {
          const qTok = `q_${toBase64Url(fname)}`;
          if (qTok.length <= 64) return qTok;
        }
        if (hostMatchesList(u.hostname, ['uguu.se']) && fname) {
          const gTok = `g_${toBase64Url(`${u.hostname}/${fname}`)}`;
          if (gTok.length <= 64) return gTok;
        }
        if ((u.hostname === 'imgbasket.com' || u.hostname === 'www.imgbasket.com') && fname && !fname.includes('..')) {
          const ibTok = `ib_${toBase64Url(fname)}`;
          if (ibTok.length <= 64) return ibTok;
        }
        if (hostMatchesList(u.hostname, ['pixeldrain.com', 'pixeldrain.net', 'pixeldrain.biz', 'pixeldrain.dev', 'pixeldrain.nl', 'pixeldrain.tech']) && fname) {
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
        const uTok = `u_${toBase64Url(stream)}`;
        if (uTok.length <= 64) return uTok;
      } catch (e) {}
    }
    return 'open';
  }

  // 3. Parse Parameters & Telegram Mini App Start Context
  const urlParams = new URLSearchParams(window.location.search);
  const startParamRaw = tg?.initDataUnsafe?.start_param || urlParams.get('tgWebAppStartParam') || '';
  const decodedStart = decodeCompactStartParam(startParamRaw);

  const rawInputUrl = urlParams.get('url') || decodedStart.url || '';
  const rawPathParam = urlParams.get('path') || decodedStart.dirPath || '';
  const rawPwdParam = cleanSharePwd(urlParams.get('pwd') || urlParams.get('password') || urlParams.get('code') || decodedStart.pwd || '');
  const requestedIdxRaw = parseInt(urlParams.get('idx') || String(decodedStart.idx || 0), 10);
  const requestedIdx = Number.isFinite(requestedIdxRaw) && requestedIdxRaw >= 0 ? requestedIdxRaw : 0;
  const requestedFid = (urlParams.get('fid') || '').trim();
  let rawVId = urlParams.get('v') || urlParams.get('s') || decodedStart.surl || '';
  if (!rawVId) {
    const pathMatch = window.location.pathname.match(/\/(v|s)\/([a-zA-Z0-9_-]+)/);
    if (pathMatch) rawVId = pathMatch[2];
  }
  if (!rawVId && rawInputUrl) {
    rawVId = rawInputUrl;
  }

  const resolveInput = rawInputUrl || rawVId;
  const vId = normalizeSurlToken(rawVId);
  let resolvedSurl = vId;
  let activeDirPath = rawPathParam || '';

  let rawStream = urlParams.get('stream') || decodedStart.stream || '';
  const rawTitle = urlParams.get('title') || '';
  const rawSize = urlParams.get('size') || '';
  const rawThumb = urlParams.get('thumb') || '';

  if (rawStream.startsWith('b64:')) {
    try { rawStream = atob(rawStream.slice(4)); } catch (e) {}
  }

  const rawDecodedStream = safeDecode(rawStream);
  const streamUrl = isSafeHttpUrl(rawDecodedStream) ? rawDecodedStream : '';
  const cleanTitle = safeDecode(rawTitle);
  const cleanSize = safeDecode(rawSize);
  const rawDecodedThumb = safeDecode(rawThumb);
  const cleanThumb = isSafeHttpUrl(rawDecodedThumb) ? rawDecodedThumb : '';

  const gateSubtitle = document.getElementById('gateSubtitle');
  const gateStatusMsg = document.getElementById('gateStatusMsg');
  const gateJoinBtn = document.getElementById('gateJoinBtn');
  const gateMiniAppLink = document.getElementById('gateMiniAppLink');
  const gateUnlockBtnLabel = document.getElementById('gateUnlockBtnLabel');

  function getMiniAppDeepLinkUrl() {
    const compact = encodeCompactStartToken({
      surl: resolvedSurl || vId,
      dirPath: activeDirPath,
      idx: activeVideoIndex || requestedIdx,
      stream: streamUrl || (isSafeHttpUrl(resolveInput) ? resolveInput : ''),
      pwd: rawPwdParam,
    });
    if (MINI_APP_NAME && MINI_APP_NAME.toLowerCase() !== 'main') {
      return `https://t.me/${BOT_USERNAME}/${MINI_APP_NAME}?startapp=${encodeURIComponent(compact)}`;
    }
    return `https://t.me/${BOT_USERNAME}?startapp=${encodeURIComponent(compact)}`;
  }

  function refreshGateDeepLink() {
    if (gateMiniAppLink) {
      gateMiniAppLink.href = getMiniAppDeepLinkUrl();
    }
  }

  // Guaranteed Poster Overlay Helpers (real CDN thumbnail + backup URL + live video frame fallback; zero random posters)
  let hasRenderedVideoFrame = false;
  let hasActivePosterImage = false;
  let posterCaptureGen = 0;
  let activeCaptureVideo = null;

  function stopPosterFrameCapture() {
    posterCaptureGen++;
    if (activeCaptureVideo) {
      try {
        activeCaptureVideo.pause();
        activeCaptureVideo.removeAttribute('src');
        activeCaptureVideo.load();
      } catch (e) {}
      activeCaptureVideo = null;
    }
  }

  function showPosterDataOrUrl(srcUrl) {
    videoElement.poster = srcUrl;
    hasActivePosterImage = true;
    if (videoPosterOverlay) {
      videoPosterOverlay.style.objectFit = videoElement.style.objectFit || 'contain';
      videoPosterOverlay.src = srcUrl;
      if (!hasRenderedVideoFrame) {
        videoPosterOverlay.style.display = 'block';
      }
    }
  }

  function capturePosterFrameFromCandidates(candidates) {
    if (hasRenderedVideoFrame || hasActivePosterImage || !Array.isArray(candidates)) return;
    if (isChannelUnlocked && candidateIdx >= 0 && !videoElement.paused) return;
    const capCand = candidates.find((c) => c && c.url && c.isCors && !c.isHls);
    if (!capCand) return;

    stopPosterFrameCapture();
    const myGen = posterCaptureGen;
    const capVid = document.createElement('video');
    activeCaptureVideo = capVid;
    capVid.muted = true;
    capVid.playsInline = true;
    capVid.preload = 'auto';
    capVid.crossOrigin = 'anonymous';

    const cleanupCap = () => {
      if (activeCaptureVideo === capVid) activeCaptureVideo = null;
      try {
        capVid.removeAttribute('src');
        capVid.load();
      } catch (e) {}
    };

    const captureCurrentFrame = () => {
      if (myGen !== posterCaptureGen || hasRenderedVideoFrame || hasActivePosterImage) return;
      try {
        const w = capVid.videoWidth || 640;
        const h = capVid.videoHeight || 360;
        if (w > 0 && h > 0) {
          const canvas = document.createElement('canvas');
          canvas.width = Math.min(w, 1280);
          canvas.height = Math.max(1, Math.round((canvas.width / w) * h));
          const ctx2d = canvas.getContext('2d');
          if (ctx2d) {
            ctx2d.drawImage(capVid, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
            if (dataUrl && dataUrl.startsWith('data:image/jpeg')) {
              showPosterDataOrUrl(dataUrl);
            }
          }
        }
      } catch (e) {}
    };

    capVid.addEventListener('loadeddata', () => {
      captureCurrentFrame();
    });

    capVid.addEventListener('loadedmetadata', () => {
      if (myGen !== posterCaptureGen || hasRenderedVideoFrame || hasActivePosterImage) {
        cleanupCap();
        return;
      }
      const dur = Number.isFinite(capVid.duration) ? capVid.duration : 0;
      capVid.currentTime = dur > 0 ? Math.min(2.0, Math.max(0.25, dur * 0.08)) : 0.5;
    });

    capVid.addEventListener('seeked', () => {
      captureCurrentFrame();
      cleanupCap();
    });

    capVid.addEventListener('error', cleanupCap);
    capVid.src = capCand.url;
    capVid.load();
  }

  function setVideoPoster(rawThumbUrl, backupThumbUrl = '') {
    const queue = [];
    const pushThumbCand = (u) => {
      if (u && !queue.includes(u)) queue.push(u);
    };
    [rawThumbUrl, backupThumbUrl].forEach((raw) => {
      if (!isSafeHttpUrl(raw)) return;
      let normalized = raw;
      try {
        const tu = new URL(raw);
        if (hostMatchesList(tu.hostname, ['pixeldrain.com', 'pixeldrain.net', 'pixeldrain.biz', 'pixeldrain.dev', 'pixeldrain.nl', 'pixeldrain.tech'])) {
          const cleanPath = tu.pathname.replace(/\/+$/, '');
          if (cleanPath.endsWith('/thumbnail')) {
            normalized = `${tu.origin}${cleanPath}`;
            pushThumbCand(`https://pixeldrain.net${cleanPath}`);
            pushThumbCand(`https://pixeldrain.biz${cleanPath}`);
          }
        }
      } catch (e) {}
      const first = shouldProxyUrl(normalized) ? toProxyUrl(normalized) : normalized;
      const second = first === normalized ? toProxyUrl(normalized) : normalized;
      pushThumbCand(first);
      pushThumbCand(second);
    });

    if (queue.length === 0) {
      hasActivePosterImage = false;
      videoElement.poster = '';
      if (videoPosterOverlay) videoPosterOverlay.style.display = 'none';
      const fallbackPool = playbackQueue.length > 0 ? playbackQueue : pendingCandidateQueue;
      if (fallbackPool.length > 0) {
        capturePosterFrameFromCandidates(fallbackPool);
      }
      return;
    }

    let qIdx = 0;
    videoElement.poster = queue[0];

    if (videoPosterOverlay) {
      videoPosterOverlay.onerror = () => {
        qIdx++;
        if (qIdx < queue.length) {
          videoElement.poster = queue[qIdx];
          videoPosterOverlay.src = queue[qIdx];
        } else {
          hasActivePosterImage = false;
          videoPosterOverlay.style.display = 'none';
          if (playbackQueue.length > 0) {
            capturePosterFrameFromCandidates(playbackQueue);
          }
        }
      };
      videoPosterOverlay.onload = () => {
        hasActivePosterImage = true;
        if (!hasRenderedVideoFrame) {
          videoPosterOverlay.style.display = 'block';
        }
      };
      videoPosterOverlay.style.objectFit = videoElement.style.objectFit || 'contain';
      videoPosterOverlay.src = queue[0];
    }
  }

  function hideVideoPoster() {
    hasRenderedVideoFrame = true;
    if (videoPosterOverlay) {
      videoPosterOverlay.style.display = 'none';
    }
  }

  // Verified Telegram Mini App Membership Gate & Centralized Player State
  let isChannelUnlocked = false;
  let isVerifyingMembership = hasTgInitData;
  let shouldAutoVerifyOnReturn = false;
  let pendingCandidateQueue = [];
  let pendingResumeTime = 0;
  let pendingAutoPlay = true;
  let playlistVideos = [];
  let activeVideoIndex = 0;
  let activeFileId = '';
  let suppressAutoResume = false;
  let hlsInstance = null;
  let playbackQueue = [];
  let candidateIdx = -1;
  let desiredResumeTime = 0;
  let desiredAutoPlay = true;
  let activeLoadGen = 0;

  const hasMedia = Boolean(vId || resolveInput || streamUrl);

  function setGateStatusMessage(msg) {
    if (!gateStatusMsg) return;
    if (msg) {
      gateStatusMsg.textContent = msg;
      gateStatusMsg.style.display = 'block';
    } else {
      gateStatusMsg.textContent = '';
      gateStatusMsg.style.display = 'none';
    }
  }

  function setGateInert(locked) {
    const targets = [
      document.querySelector('.app-navbar'),
      videoElement,
      centerPlayBtn,
      document.getElementById('playerTopBar'),
      document.getElementById('playerBottomBar'),
      settingsMenu,
      errorOverlay,
      document.querySelector('.video-info-section'),
      playlistControlsRow,
      playlistSection,
    ];
    targets.forEach((el) => {
      if (!el) return;
      el.inert = Boolean(locked);
    });
  }

  function configureGateModeUi() {
    refreshGateDeepLink();
    if (hasTgInitData) {
      if (gateSubtitle) {
        gateSubtitle.textContent = 'Join our Official Channel inside Telegram, then tap Verify Membership to start 1080p ad-free playback!';
      }
      if (gateMiniAppLink) gateMiniAppLink.style.display = 'none';
      if (gateUnlockBtn) gateUnlockBtn.style.display = 'flex';
      if (gateUnlockBtnLabel) gateUnlockBtnLabel.textContent = '2. Verify Membership & Watch';
    } else {
      if (gateSubtitle) {
        gateSubtitle.textContent = 'Videos play inside our verified Telegram Mini App only. Step 1: Join Official Channel. Step 2: Open in Mini App!';
      }
      if (gateMiniAppLink) gateMiniAppLink.style.display = 'flex';
      if (gateUnlockBtn) gateUnlockBtn.style.display = 'none';
    }
  }

  function checkChannelGate() {
    configureGateModeUi();
    if (isChannelUnlocked || !hasMedia || (hasTgInitData && isVerifyingMembership)) {
      if (channelGateOverlay) channelGateOverlay.style.display = 'none';
      if (playerContainer) playerContainer.classList.remove('gate-active');
      setGateInert(false);
    } else {
      if (channelGateOverlay) channelGateOverlay.style.display = 'flex';
      if (playerContainer) playerContainer.classList.add('gate-active');
      setGateInert(true);
      const gateFocusTarget = gateJoinBtn || gateMiniAppLink || gateUnlockBtn;
      if (gateFocusTarget) {
        requestAnimationFrame(() => gateFocusTarget.focus({ preventScroll: true }));
      }
    }
  }

  function unlockVerifiedMiniApp(userFirstName = '') {
    isChannelUnlocked = true;
    isVerifyingMembership = false;
    shouldAutoVerifyOnReturn = false;
    setGateStatusMessage('');
    if (channelGateOverlay) channelGateOverlay.style.display = 'none';
    if (playerContainer) playerContainer.classList.remove('gate-active');
    setGateInert(false);
    try { tg?.HapticFeedback?.notificationOccurred?.('success'); } catch (e) {}
    showToast(userFirstName ? `🎉 Welcome ${userFirstName}! Stream Unlocked` : '🎉 Membership Verified! Unlocked');

    if (pendingCandidateQueue.length > 0) {
      const queued = pendingCandidateQueue;
      const rTime = pendingResumeTime;
      const aPlay = pendingAutoPlay;
      pendingCandidateQueue = [];
      startCandidateQueue(queued, rTime, aPlay);
    } else if (!videoElement.paused || videoElement.currentSrc) {
      videoElement.play().catch(() => { updatePlayIcons(); });
    }
    if (playBtn) playBtn.focus({ preventScroll: true });
  }

  async function verifyMiniAppMembership(isInitialAutoCheck = false) {
    if (!hasTgInitData || isChannelUnlocked) return false;
    isVerifyingMembership = true;
    if (!isInitialAutoCheck) {
      if (gateUnlockBtnLabel) gateUnlockBtnLabel.textContent = 'Checking channel membership...';
      setGateStatusMessage('Verifying channel membership with Telegram...');
    }

    try {
      const resp = await fetch(`${WORKER_BASE}/api/verify-member`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initData: tg.initData }),
      });
      const data = await resp.json().catch(() => null);

      if (data && data.verified && data.member === true) {
        unlockVerifiedMiniApp(data.user?.first_name || '');
        return true;
      }

      isVerifyingMembership = false;
      checkChannelGate();
      if (gateUnlockBtnLabel) gateUnlockBtnLabel.textContent = '2. Verify Membership & Watch';

      if (!isInitialAutoCheck) {
        try { tg?.HapticFeedback?.notificationOccurred?.('error'); } catch (e) {}
        if (data && data.transient) {
          setGateStatusMessage('⏳ Telegram verification server busy — tap Verify again in a moment.');
        } else {
          setGateStatusMessage('⚠️ You have not joined our Official Channel yet. Tap Step 1 to Join first, then tap Verify!');
        }
      } else if (data && data.reason === 'verifier_unavailable') {
        setGateStatusMessage('⏳ Verification server warming up — tap Verify in a moment.');
      } else {
        setGateStatusMessage('');
      }
      return false;
    } catch (err) {
      isVerifyingMembership = false;
      checkChannelGate();
      if (gateUnlockBtnLabel) gateUnlockBtnLabel.textContent = '2. Verify Membership & Watch';
      if (!isInitialAutoCheck) {
        setGateStatusMessage('⚠️ Network notice while verifying. Please check connection and tap Verify.');
      }
      return false;
    }
  }

  if (gateJoinBtn) {
    gateJoinBtn.addEventListener('click', (e) => {
      shouldAutoVerifyOnReturn = true;
      if (tg && typeof tg.openTelegramLink === 'function') {
        e.preventDefault();
        tg.openTelegramLink(TARGET_CHANNEL_URL);
      }
    });
  }

  if (gateUnlockBtn) {
    gateUnlockBtn.addEventListener('click', () => {
      verifyMiniAppMembership(false);
    });
  }

  if (hasTgInitData) {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && shouldAutoVerifyOnReturn && !isChannelUnlocked && hasMedia) {
        verifyMiniAppMembership(false);
      }
    });
    try {
      tg.onEvent?.('activated', () => {
        if (shouldAutoVerifyOnReturn && !isChannelUnlocked && hasMedia) {
          verifyMiniAppMembership(false);
        }
      });
    } catch (e) {}
  }

  // Homepage Channel Growth CTA & Accessible Link-Paste Form Handlers
  function openExternalOrTgUrl(targetUrl, event = null) {
    if (tg && typeof tg.openTelegramLink === 'function' && targetUrl.startsWith('https://t.me/')) {
      if (event) event.preventDefault();
      tg.openTelegramLink(targetUrl);
      return;
    }
    if (!event) {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
  }

  if (homeJoinChannelBtn) {
    homeJoinChannelBtn.addEventListener('click', (e) => openExternalOrTgUrl(TARGET_CHANNEL_URL, e));
  }
  if (homeMiniAppBtn) {
    const homeMiniUrl = (MINI_APP_NAME && MINI_APP_NAME.toLowerCase() !== 'main')
      ? `https://t.me/${BOT_USERNAME}/${MINI_APP_NAME}?startapp=open`
      : `https://t.me/${BOT_USERNAME}?startapp=open`;
    homeMiniAppBtn.href = homeMiniUrl;
    homeMiniAppBtn.addEventListener('click', (e) => openExternalOrTgUrl(homeMiniUrl, e));
  }

  function normalizeUserPastedLink(rawInput) {
    let val = String(rawInput || '').trim();
    if (!val) return { error: 'Please paste a cloud video URL (e.g., TeraBox, Pixeldrain, Qu.ax, Catbox.moe, or direct .mp4).' };
    let pastedPwd = '';
    const extraCodeMatch = val.match(/(?:^|\s)(?:pass(?:word|code|port)?|pwd|code)\s*[:=\-]?\s*([A-Za-z0-9_-]{2,16})\b/i);
    if (extraCodeMatch) {
      pastedPwd = cleanSharePwd(extraCodeMatch[1]);
    }
    const urlInText = val.match(/https?:\/\/[^\s<>'"]+/i);
    if (urlInText) {
      val = urlInText[0];
    }
    if (/^(?:(?:cb|pd|pl)_[a-zA-Z0-9_-]{4,24}|[a-zA-Z0-9_-]{12,50})$/.test(val)) {
      const bareParams = new URLSearchParams({ v: val });
      if (pastedPwd) bareParams.set('pwd', pastedPwd);
      return { playerUrl: `${window.location.origin}/?${bareParams.toString()}` };
    }
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(val) && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\//.test(val)) {
      val = `https://${val}`;
    }
    if (!isSafeHttpUrl(val)) {
      return { error: 'Enter a valid http:// or https:// video link.' };
    }
    try {
      const parsed = new URL(val);
      const urlPwd = cleanSharePwd(
        parsed.searchParams.get('pwd') ||
        parsed.searchParams.get('password') ||
        parsed.searchParams.get('passcode') ||
        parsed.searchParams.get('code') ||
        pastedPwd
      );
      const token = normalizeSurlToken(val);
      const isDirectFile = /\.(mp4|m3u8|webm|mov|m4v|mkv)(\?|$)/i.test(parsed.pathname);
      const isResolverHost = hostMatchesList(parsed.hostname, [
        'terabox.com', 'terabox.app', 'teraboxapp.com', '1024tera.com', '1024terabox.com',
        'diskwala.com', 'pixeldrain.com', 'pixeldrain.net', 'pixeldrain.biz',
        'pixeldrain.dev', 'pixeldrain.nl', 'pixeldrain.tech',
      ]);
      if (isDirectFile && !isResolverHost) {
        return { playerUrl: `${window.location.origin}/?stream=${encodeURIComponent(val)}` };
      }
      if (token) {
        const params = new URLSearchParams({ v: token });
        const dirVal = parsed.searchParams.get('path') || parsed.searchParams.get('dir') || '';
        if (dirVal) params.set('path', dirVal);
        if (urlPwd) params.set('pwd', urlPwd);
        return { playerUrl: `${window.location.origin}/?${params.toString()}` };
      }
      const fallbackUrl = new URLSearchParams({ url: val });
      if (urlPwd) fallbackUrl.set('pwd', urlPwd);
      return { playerUrl: `${window.location.origin}/?${fallbackUrl.toString()}` };
    } catch (e) {
      return { error: 'Enter a valid cloud video link.' };
    }
  }

  function setPasteFormError(msg) {
    if (!videoLinkInput || !pasteLinkError) return;
    const errorId = pasteLinkError.id || 'pasteLinkError';
    const baseDesc = (videoLinkInput.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId);
    if (msg) {
      videoLinkInput.setAttribute('aria-invalid', 'true');
      videoLinkInput.setCustomValidity(msg);
      baseDesc.push(errorId);
      videoLinkInput.setAttribute('aria-describedby', baseDesc.join(' '));
      pasteLinkError.textContent = msg;
      pasteLinkError.hidden = false;
    } else {
      videoLinkInput.setAttribute('aria-invalid', 'false');
      videoLinkInput.setCustomValidity('');
      if (baseDesc.length) videoLinkInput.setAttribute('aria-describedby', baseDesc.join(' '));
      else videoLinkInput.removeAttribute('aria-describedby');
      pasteLinkError.textContent = '';
      pasteLinkError.hidden = true;
    }
  }

  if (pasteStreamForm && videoLinkInput) {
    let wasEdited = false;
    videoLinkInput.setAttribute('aria-invalid', 'false');
    videoLinkInput.addEventListener('input', () => {
      wasEdited = true;
      setPasteFormError('');
    });
    videoLinkInput.addEventListener('blur', () => {
      if (!wasEdited || !videoLinkInput.value.trim()) return;
      const check = normalizeUserPastedLink(videoLinkInput.value);
      if (check.error) setPasteFormError(check.error);
    });
    pasteStreamForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const res = normalizeUserPastedLink(videoLinkInput.value);
      if (res.error) {
        setPasteFormError(res.error);
        videoLinkInput.focus();
        return;
      }
      setPasteFormError('');
      const submitBtn = document.getElementById('pasteStreamBtn');
      if (submitBtn) submitBtn.disabled = true;
      window.location.assign(res.playerUrl);
    });
  }

  checkChannelGate();
  if (hasMedia && hasTgInitData) {
    verifyMiniAppMembership(true);
  }

  // View Switching

  function activateHomeView() {
    if (homePage) homePage.style.display = 'flex';
    if (playerView) playerView.style.display = 'none';
    document.title = 'TeravidsPlay — Instant Cloud Video Player & Telegram Mini App';
    if (videoElement && !videoElement.paused) videoElement.pause();
    requestAnimationFrame(() => setTimeout(dismissAppSplash, 180));
  }

  function activatePlayerView() {
    if (homePage) homePage.style.display = 'none';
    if (playerView) playerView.style.display = 'block';
    requestAnimationFrame(() => setTimeout(dismissAppSplash, 180));
  }

  if (hasMedia) {
    activatePlayerView();
    if (cleanTitle) {
      topVideoTitle.textContent = cleanTitle;
      videoTitleElem.textContent = cleanTitle;
      document.title = `${cleanTitle} — TeravidsPlay`;
    } else {
      topVideoTitle.textContent = 'TeraBox Video';
      videoTitleElem.textContent = 'Loading video stream...';
      document.title = 'TeravidsPlay — Cinema Stream';
    }

    if (cleanSize) {
      fileSizeElem.textContent = `📦 ${cleanSize}`;
      fileSizeElem.style.display = 'inline';
    }

    if (cleanThumb) {
      setVideoPoster(cleanThumb);
    }
  } else {
    activateHomeView();
  }

  // 4. Auto-Hiding Controls Engine & Single/Double Tap System
  let controlsTimeout = null;
  let tapTimer = null;
  let tapCount = 0;
  let lastTapSide = null;
  let suppressNextClick = false;
  let suppressResetTimer = null;

  function markSuppressClick() {
    suppressNextClick = true;
    clearTimeout(suppressResetTimer);
    suppressResetTimer = setTimeout(() => { suppressNextClick = false; }, 350);
  }

  function isControlsVisible() {
    return !playerContainer.classList.contains('controls-hidden');
  }

  function showControls(delay = 3500) {
    playerContainer.classList.remove('controls-hidden');
    clearTimeout(controlsTimeout);
    if (!videoElement.paused && delay > 0) {
      controlsTimeout = setTimeout(() => {
        if (settingsMenu && settingsMenu.style.display !== 'none') return;
        playerContainer.classList.add('controls-hidden');
      }, delay);
    }
  }

  function hideControls() {
    closeSettingsMenu(false);
    if (!videoElement.paused) {
      playerContainer.classList.add('controls-hidden');
    }
    clearTimeout(controlsTimeout);
  }

  function toggleControls() {
    if (isControlsVisible()) {
      hideControls();
    } else {
      showControls(3500);
    }
  }

  playerContainer.addEventListener('mousemove', () => {
    showControls(3500);
  });

  playerContainer.addEventListener('mouseleave', () => {
    if (!videoElement.paused) {
      controlsTimeout = setTimeout(() => {
        if (settingsMenu && settingsMenu.style.display !== 'none') return;
        playerContainer.classList.add('controls-hidden');
      }, 1200);
    }
  });

  // Center Ripple Animation (YouTube-Style Play / Pause Feedback)
  let centerRippleTimer = null;
  function triggerCenterRipple(type) {
    if (!centerActionRipple) return;
    clearTimeout(centerRippleTimer);
    const svg = makeSvgEl('svg', {
      'aria-hidden': 'true',
      width: '42',
      height: '42',
      viewBox: '0 0 24 24',
      fill: 'currentColor',
    });
    if (type === 'play') {
      setSvgChildren(svg, [['polygon', { points: '6 4 20 12 6 20 6 4' }]]);
    } else {
      setSvgChildren(svg, [
        ['rect', { x: '6', y: '4', width: '4', height: '16' }],
        ['rect', { x: '14', y: '4', width: '4', height: '16' }],
      ]);
    }
    centerActionRipple.replaceChildren(svg);
    centerActionRipple.style.display = 'flex';
    centerActionRipple.classList.remove('animate');
    void centerActionRipple.offsetWidth;
    centerActionRipple.classList.add('animate');
    centerRippleTimer = setTimeout(() => {
      centerActionRipple.classList.remove('animate');
      setTimeout(() => {
        centerActionRipple.style.display = 'none';
      }, 200);
    }, 320);
  }

  function getTapRatio(e) {
    const rect = playerContainer.getBoundingClientRect();
    const clientX = (e.clientX !== undefined && e.clientX !== 0)
      ? e.clientX
      : ((e.changedTouches && e.changedTouches[0]?.clientX) || (e.touches && e.touches[0]?.clientX) || (rect.left + rect.width / 2));
    const clientY = (e.clientY !== undefined && e.clientY !== 0)
      ? e.clientY
      : ((e.changedTouches && e.changedTouches[0]?.clientY) || (e.touches && e.touches[0]?.clientY) || (rect.top + rect.height / 2));

    if (isMobileLandscapeRotated) {
      return Math.max(0, Math.min(1, (clientY - rect.top) / (rect.height || 1)));
    }
    return Math.max(0, Math.min(1, (clientX - rect.left) / (rect.width || 1)));
  }

  // Unified Mobile/Desktop Tap & Gesture System:
  // - Tap in Center Zone (25% - 75% width): Toggles Play / Pause with instant animated ripple!
  // - Tap in Left (<25%): 1 Tap toggles controls, Double Tap rewinds 10s!
  // - Tap in Right (>75%): 1 Tap toggles controls, Double Tap fast-forwards 10s!
  playerContainer.addEventListener('click', (e) => {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }

    if (
      e.target.closest('button') ||
      e.target.closest('input') ||
      e.target.closest('a') ||
      e.target.closest('.player-overlay-top') ||
      e.target.closest('.player-overlay-bottom') ||
      e.target.closest('.scrubber-container') ||
      e.target.closest('.settings-popover') ||
      e.target.closest('.channel-gate-overlay') ||
      e.target.closest('.error-overlay')
    ) {
      showControls(4000);
      return;
    }

    if (settingsMenu && settingsMenu.style.display === 'block') {
      closeSettingsMenu(false);
      showControls(3500);
      return;
    }

    const ratio = getTapRatio(e);
    const isCenterZone = ratio >= 0.25 && ratio <= 0.75;
    const side = ratio < 0.25 ? 'left' : (ratio > 0.75 ? 'right' : 'center');

    if (isCenterZone) {
      tapCount = 0;
      lastTapSide = null;
      clearTimeout(tapTimer);
      togglePlay();
      showControls(3500);
      return;
    }

    if (lastTapSide && lastTapSide !== side) {
      tapCount = 0;
      clearTimeout(tapTimer);
    }
    lastTapSide = side;
    tapCount++;

    if (tapCount === 1) {
      tapTimer = setTimeout(() => {
        tapCount = 0;
        lastTapSide = null;
        toggleControls();
      }, 260);
    } else if (tapCount >= 2) {
      clearTimeout(tapTimer);
      tapCount = 0;
      lastTapSide = null;
      if (side === 'right') {
        const dur = Number.isFinite(videoElement.duration) ? videoElement.duration : Infinity;
        videoElement.currentTime = Math.min(dur, videoElement.currentTime + 10);
        showRipple('right');
      } else {
        videoElement.currentTime = Math.max(0, videoElement.currentTime - 10);
        showRipple('left');
      }
      showControls(3500);
    }
  });

  // 5. Play / Pause Control
  function updatePlayIcons() {
    const isPlaying = !videoElement.paused;
    const specs = isPlaying
      ? [
          ['rect', { x: '6', y: '4', width: '4', height: '16' }],
          ['rect', { x: '14', y: '4', width: '4', height: '16' }],
        ]
      : [['polygon', { points: '6 4 20 12 6 20 6 4' }]];

    setSvgChildren(playIcon, specs);
    setSvgChildren(centerPlayIcon, specs);

    if (isPlaying) {
      centerPlayBtn.setAttribute('aria-label', 'Pause Video');
      centerPlayBtn.title = 'Pause Video';
      centerPlayBtn.classList.remove('hidden');
    } else {
      centerPlayBtn.setAttribute('aria-label', 'Play Video');
      centerPlayBtn.title = 'Play Video';
      centerPlayBtn.classList.remove('hidden');
      showControls();
    }
  }

  function togglePlay() {
    if (videoElement.paused) {
      videoElement.play().then(() => {
        triggerCenterRipple('play');
      }).catch(() => {
        updatePlayIcons();
      });
    } else {
      videoElement.pause();
      triggerCenterRipple('pause');
    }
    updatePlayIcons();
  }

  let lastCenterTapTimestamp = 0;
  function handleCenterPlayTap(e) {
    const now = Date.now();
    if (now - lastCenterTapTimestamp < 350) {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    lastCenterTapTimestamp = now;
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    togglePlay();
    showControls(3500);
  }

  if (playBtn) playBtn.addEventListener('click', togglePlay);
  if (centerPlayBtn) {
    centerPlayBtn.addEventListener('click', handleCenterPlayTap);
  }
  videoElement.addEventListener('play', updatePlayIcons);
  videoElement.addEventListener('pause', updatePlayIcons);

  // 6. Rewind & Fast Forward (10s)
  if (rewind10Btn) {
    rewind10Btn.addEventListener('click', () => {
      videoElement.currentTime = Math.max(0, videoElement.currentTime - 10);
      showRipple('left');
    });
  }

  if (forward10Btn) {
    forward10Btn.addEventListener('click', () => {
      const dur = Number.isFinite(videoElement.duration) ? videoElement.duration : Infinity;
      videoElement.currentTime = Math.min(dur, videoElement.currentTime + 10);
      showRipple('right');
    });
  }

  let rippleTimerLeft = null;
  let rippleTimerRight = null;
  function showRipple(dir) {
    if (dir === 'left' && rippleLeft) {
      clearTimeout(rippleTimerLeft);
      rippleLeft.style.display = 'flex';
      rippleTimerLeft = setTimeout(() => { rippleLeft.style.display = 'none'; }, 380);
    } else if (dir === 'right' && rippleRight) {
      clearTimeout(rippleTimerRight);
      rippleRight.style.display = 'flex';
      rippleTimerRight = setTimeout(() => { rippleRight.style.display = 'none'; }, 380);
    }
  }

  // 7. Interactive Red Scrubber
  let isScrubbing = false;

  function updateScrubber() {
    if (!Number.isFinite(videoElement.duration) || videoElement.duration <= 0 || isScrubbing) return;
    const progress = (videoElement.currentTime / videoElement.duration) * 100;
    scrubberProgress.style.width = `${progress}%`;
    scrubberThumb.style.left = `${progress}%`;
    currentTimeElem.textContent = formatTime(videoElement.currentTime);
    durationTimeElem.textContent = formatTime(videoElement.duration);

    if (videoElement.buffered.length > 0) {
      for (let i = videoElement.buffered.length - 1; i >= 0; i--) {
        if (videoElement.buffered.start(i) <= videoElement.currentTime) {
          const bufferEnd = videoElement.buffered.end(i);
          const bufferPct = (bufferEnd / videoElement.duration) * 100;
          scrubberBuffer.style.width = `${Math.min(100, bufferPct)}%`;
          break;
        }
      }
    }
  }

  videoElement.addEventListener('timeupdate', updateScrubber);

  let isPortraitVideo = false;

  function resetVideoOrientationMeta() {
    isPortraitVideo = false;
    if (playerContainer) {
      playerContainer.classList.remove('is-portrait-video');
      playerContainer.style.removeProperty('--video-aspect');
    }
  }

  function updateVideoOrientationMeta() {
    const vw = videoElement.videoWidth || 0;
    const vh = videoElement.videoHeight || 0;
    if (!vw || !vh || !playerContainer) return;
    const clampedAspect = Math.max(0.5, Math.min(2.35, vw / vh));
    playerContainer.style.setProperty('--video-aspect', clampedAspect.toFixed(4));
    isPortraitVideo = vh > vw * 1.05;
    playerContainer.classList.toggle('is-portrait-video', isPortraitVideo);
  }

  videoElement.addEventListener('loadedmetadata', () => {
    durationTimeElem.textContent = Number.isFinite(videoElement.duration) ? formatTime(videoElement.duration) : 'LIVE';
    updateVideoOrientationMeta();
    checkResume();
  });
  videoElement.addEventListener('resize', updateVideoOrientationMeta);

  function getScrubberPointer(e) {
    const touch = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
    return {
      x: touch ? touch.clientX : (e.clientX || 0),
      y: touch ? touch.clientY : (e.clientY || 0),
    };
  }

  function getScrubberPct(e) {
    const rect = scrubberContainer.getBoundingClientRect();
    const pt = getScrubberPointer(e);
    if (isMobileLandscapeRotated) {
      const rel = Math.max(0, Math.min(pt.y - rect.top, rect.height));
      return rel / (rect.height || 1);
    }
    const rel = Math.max(0, Math.min(pt.x - rect.left, rect.width));
    return rel / (rect.width || 1);
  }

  function seekToPosition(e) {
    if (!Number.isFinite(videoElement.duration) || videoElement.duration <= 0) return;
    const pct = getScrubberPct(e);
    videoElement.currentTime = pct * videoElement.duration;
    scrubberProgress.style.width = `${pct * 100}%`;
    scrubberThumb.style.left = `${pct * 100}%`;
    currentTimeElem.textContent = formatTime(videoElement.currentTime);
  }

  scrubberContainer.addEventListener('mousedown', (e) => {
    isScrubbing = true;
    seekToPosition(e);
  });

  window.addEventListener('mousemove', (e) => {
    if (isScrubbing) seekToPosition(e);
  });

  window.addEventListener('mouseup', () => {
    if (isScrubbing) isScrubbing = false;
  });

  scrubberContainer.addEventListener('touchstart', (e) => {
    isScrubbing = true;
    showControls(5000);
    seekToPosition(e);
  }, { passive: true });

  window.addEventListener('touchmove', (e) => {
    if (isScrubbing) {
      seekToPosition(e);
      if (Number.isFinite(videoElement.duration) && videoElement.duration > 0) {
        const pct = getScrubberPct(e);
        scrubberTooltip.textContent = formatTime(pct * videoElement.duration);
        scrubberTooltip.style.left = `${pct * 100}%`;
        scrubberTooltip.style.display = 'block';
      }
    }
  }, { passive: true });

  window.addEventListener('touchend', () => {
    if (isScrubbing) {
      isScrubbing = false;
      scrubberTooltip.style.display = 'none';
      showControls(3500);
    }
  });

  scrubberContainer.addEventListener('mousemove', (e) => {
    if (Number.isFinite(videoElement.duration) && videoElement.duration > 0) {
      const pct = getScrubberPct(e);
      scrubberTooltip.textContent = formatTime(pct * videoElement.duration);
      scrubberTooltip.style.left = `${pct * 100}%`;
      scrubberTooltip.style.display = 'block';
    }
  });

  scrubberContainer.addEventListener('mouseleave', () => {
    scrubberTooltip.style.display = 'none';
  });

  // 8. Volume & Mute Controls
  function updateVolumeIcon() {
    const spk = ['polygon', { points: '11 5 6 9 2 9 2 15 6 15 11 19 11 5' }];
    if (videoElement.muted || videoElement.volume === 0) {
      setSvgChildren(volumeIcon, [
        spk,
        ['line', { x1: '23', y1: '9', x2: '17', y2: '15' }],
        ['line', { x1: '17', y1: '9', x2: '23', y2: '15' }],
      ]);
    } else if (videoElement.volume < 0.5) {
      setSvgChildren(volumeIcon, [
        spk,
        ['path', { d: 'M15.54 8.46a5 5 0 0 1 0 7.07' }],
      ]);
    } else {
      setSvgChildren(volumeIcon, [
        spk,
        ['path', { d: 'M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07' }],
      ]);
    }
  }

  if (muteBtn) {
    muteBtn.addEventListener('click', () => {
      videoElement.muted = !videoElement.muted;
      updateVolumeIcon();
    });
  }

  if (volumeSlider) {
    volumeSlider.addEventListener('input', (e) => {
      videoElement.volume = parseFloat(e.target.value);
      videoElement.muted = false;
      updateVolumeIcon();
    });
  }

  // 9. Web Audio API 300% Sound Booster (CORS-Safe via Worker Proxy)
  let audioCtx = null;
  let gainNode = null;
  let mediaSourceAttached = false;
  let audioBoostLevel = 1.0;
  const boostLevels = [1.0, 1.5, 2.0, 3.0];
  let boostIndex = 0;

  function ensureCorsForBoost() {
    // Web Audio API createMediaElementSource outputs silence if a cross-origin video has no CORS!
    const currentSrc = videoElement.currentSrc || videoElement.src || '';
    if (!videoElement.crossOrigin && currentSrc && !currentSrc.startsWith(WORKER_BASE) && !currentSrc.startsWith('blob:')) {
      if (!shouldProxyUrl(currentSrc)) {
        return false;
      }
      const resumeAt = videoElement.currentTime || 0;
      const wasPlaying = !videoElement.paused;
      const proxied = toProxyUrl(currentSrc);
      videoElement.crossOrigin = 'anonymous';
      videoElement.src = proxied;
      videoElement.load();
      videoElement.addEventListener('loadedmetadata', function onMeta() {
        videoElement.removeEventListener('loadedmetadata', onMeta);
        if (resumeAt > 1) videoElement.currentTime = resumeAt;
        if (wasPlaying) videoElement.play().catch(() => {});
      });
    }
    return true;
  }

  function initAudioBooster() {
    if (audioCtx) return true;
    try {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) return false;
      if (!ensureCorsForBoost()) return false;
      if (!videoElement.crossOrigin && !(videoElement.currentSrc || '').startsWith('blob:')) {
        // Defer AudioContext hook if CORS cannot be enabled safely
        return false;
      }
      audioCtx = new AudioContextCtor();
      if (!mediaSourceAttached) {
        const source = audioCtx.createMediaElementSource(videoElement);
        gainNode = audioCtx.createGain();
        gainNode.gain.value = audioBoostLevel;
        source.connect(gainNode);
        gainNode.connect(audioCtx.destination);
        mediaSourceAttached = true;
      }
      return true;
    } catch (e) {
      console.warn('AudioContext notice:', e);
      return false;
    }
  }

  function setBoostLevel(level) {
    if (level > 1.0 && !initAudioBooster()) {
      audioBoostLevel = 1.0;
      boostIndex = 0;
      showToast('🔊 Audio boost works on supported cloud streams');
      return;
    }
    audioBoostLevel = level;
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    if (gainNode) gainNode.gain.value = audioBoostLevel;
    const label = `${Math.round(audioBoostLevel * 100)}%`;
    if (audioBoostLabel) audioBoostLabel.textContent = `Boost: ${label}`;
    if (settingsCurrentBoost) settingsCurrentBoost.textContent = label;
    if (audioBoostBtn) audioBoostBtn.classList.toggle('active-pill', audioBoostLevel > 1.0);

    document.querySelectorAll('#subviewBoost .option-item').forEach(el => {
      const b = parseFloat(el.getAttribute('data-boost'));
      const cleanLabel = el.textContent.replace(' ✓', '').trim();
      renderOptionCheck(el, cleanLabel, b === audioBoostLevel);
    });

    showToast(`🔊 Audio Boost: ${label}`);
  }

  if (audioBoostBtn) {
    audioBoostBtn.addEventListener('click', () => {
      boostIndex = (boostIndex + 1) % boostLevels.length;
      setBoostLevel(boostLevels[boostIndex]);
    });
  }

  // 10. Aspect Ratio Switcher (Fit / Fill / Stretch)
  const aspectModes = ['contain', 'cover', 'fill'];
  const aspectLabels = ['Fit', 'Fill', 'Stretch'];
  let aspectIdx = 0;

  function setAspectMode(mode, label) {
    videoElement.style.objectFit = mode;
    if (videoPosterOverlay) videoPosterOverlay.style.objectFit = mode;
    if (aspectRatioLabel) aspectRatioLabel.textContent = label;
    if (settingsCurrentFit) settingsCurrentFit.textContent = label;

    document.querySelectorAll('#subviewFit .option-item').forEach(el => {
      const cleanLabel = el.textContent.replace(' ✓', '').trim();
      renderOptionCheck(el, cleanLabel, el.getAttribute('data-fit') === mode);
    });
    showToast(`Aspect Ratio: ${label}`);
  }

  if (aspectRatioBtn && aspectRatioLabel) {
    aspectRatioBtn.addEventListener('click', () => {
      aspectIdx = (aspectIdx + 1) % aspectModes.length;
      setAspectMode(aspectModes[aspectIdx], aspectLabels[aspectIdx]);
    });
  }

  // 11. Playback Speed Selector (0.5x -> 4.0x)
  function setSpeed(speedVal) {
    const val = parseFloat(speedVal);
    videoElement.playbackRate = val;
    const label = val === 1.0 ? '1.0x' : `${val}x`;
    if (settingsCurrentSpeed) settingsCurrentSpeed.textContent = label;

    document.querySelectorAll('#subviewSpeed .option-item').forEach(el => {
      const spd = parseFloat(el.getAttribute('data-speed'));
      const cleanLabel = el.textContent.replace(' ✓', '').trim();
      renderOptionCheck(el, cleanLabel, spd === val);
    });
    showToast(`⚡ Speed: ${label}`);
  }

  // 12. Settings Popover Submenu Navigation & Dynamic Quality Control
  let availableQualities = [];
  let activeQualityId = 'auto';

  function renderQualityOptions(items, selectedId) {
    if (!qualityOptionsList) return;
    qualityOptionsList.textContent = '';
    const list = items.length ? items : [{ id: 'auto', label: 'Auto' }];
    list.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'option-item' + (opt.id === selectedId ? ' active-option' : '');
      btn.setAttribute('data-quality', opt.id);
      renderOptionCheck(btn, opt.label, opt.id === selectedId);
      if (opt.id === selectedId && settingsCurrentQuality) {
        settingsCurrentQuality.textContent = opt.label;
      }
      btn.addEventListener('click', () => {
        switchQuality(opt);
        showSettingsMain(true);
      });
      qualityOptionsList.appendChild(btn);
    });
  }

  function closeSettingsMenu(restoreFocus = false) {
    if (!settingsMenu) return;
    settingsMenu.style.display = 'none';
    if (settingsBtn) {
      settingsBtn.setAttribute('aria-expanded', 'false');
      if (restoreFocus) settingsBtn.focus();
    }
  }

  function switchQuality(opt) {
    activeQualityId = opt.id;
    renderQualityOptions(availableQualities, activeQualityId);
    if (opt.hlsLevel !== undefined && hlsInstance) {
      hlsInstance.currentLevel = opt.hlsLevel;
      showToast(`Quality: ${opt.label}`);
      return;
    }
    if (opt.url) {
      const resumeAt = videoElement.currentTime || 0;
      const wasPlaying = !videoElement.paused;
      const candidates = buildCandidatesForSingleUrl(opt.url, {
        workerFirst: Boolean(opt.workerFirst),
        cookieSlot: opt.cookieSlot,
        shareKey: opt.shareKey || '',
        forceHls: Boolean(opt.isHls),
      });
      startCandidateQueue(candidates, resumeAt, wasPlaying);
      showToast(`Quality: ${opt.label}`);
    }
  }

  let lastSettingsTrigger = null;

  function showSettingsMain(restoreFocus = false) {
    settingsTitle.textContent = 'Playback Settings';
    settingsMainView.style.display = 'block';
    subviewSpeed.style.display = 'none';
    subviewQuality.style.display = 'none';
    subviewBoost.style.display = 'none';
    subviewFit.style.display = 'none';
    if (restoreFocus) {
      const target = lastSettingsTrigger || rowSpeed;
      if (target) target.focus({ preventScroll: true });
    }
  }

  function openSettingsSubview(subviewEl, titleText, triggerEl) {
    if (!subviewEl) return;
    lastSettingsTrigger = triggerEl || rowSpeed;
    settingsTitle.textContent = titleText;
    settingsMainView.style.display = 'none';
    subviewSpeed.style.display = 'none';
    subviewQuality.style.display = 'none';
    subviewBoost.style.display = 'none';
    subviewFit.style.display = 'none';
    subviewEl.style.display = 'block';
    const focusEl = subviewEl.querySelector('.subview-back-btn') || subviewEl.querySelector('.option-item');
    if (focusEl) focusEl.focus({ preventScroll: true });
  }

  if (settingsBtn) {
    settingsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isVisible = settingsMenu.style.display === 'block';
      if (isVisible) {
        closeSettingsMenu(false);
      } else {
        lastSettingsTrigger = null;
        showSettingsMain(true);
        settingsMenu.style.display = 'block';
        settingsBtn.setAttribute('aria-expanded', 'true');
        showControls();
        if (rowSpeed) rowSpeed.focus({ preventScroll: true });
      }
    });
  }

  if (closeSettingsBtn) {
    closeSettingsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeSettingsMenu(true);
    });
  }

  document.addEventListener('click', (e) => {
    if (settingsMenu && settingsMenu.style.display === 'block') {
      if (!settingsMenu.contains(e.target) && !settingsBtn.contains(e.target)) {
        closeSettingsMenu(false);
      }
    }
  });

  if (rowSpeed) rowSpeed.addEventListener('click', () => openSettingsSubview(subviewSpeed, 'Playback Speed', rowSpeed));
  if (rowQuality) rowQuality.addEventListener('click', () => openSettingsSubview(subviewQuality, 'Resolution & Quality', rowQuality));
  if (rowBoost) rowBoost.addEventListener('click', () => openSettingsSubview(subviewBoost, 'Audio Boost (Web Audio)', rowBoost));
  if (rowFit) rowFit.addEventListener('click', () => openSettingsSubview(subviewFit, 'Screen Fit Mode', rowFit));

  document.querySelectorAll('.subview-back-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      showSettingsMain(true);
    });
  });

  document.querySelectorAll('#subviewSpeed .option-item').forEach(item => {
    item.addEventListener('click', () => {
      setSpeed(item.getAttribute('data-speed'));
      showSettingsMain(true);
    });
  });

  document.querySelectorAll('#subviewBoost .option-item').forEach(item => {
    item.addEventListener('click', () => {
      setBoostLevel(parseFloat(item.getAttribute('data-boost')));
      showSettingsMain(true);
    });
  });

  document.querySelectorAll('#subviewFit .option-item').forEach(item => {
    item.addEventListener('click', () => {
      const f = item.getAttribute('data-fit');
      const label = f === 'contain' ? 'Fit (Original)' : (f === 'cover' ? 'Fill (Crop)' : 'Stretch');
      setAspectMode(f, label);
      showSettingsMain(true);
    });
  });

  // 13. Fullscreen Toggle & Vertical/Horizontal Mobile Screen Rotation
  let isMobileLandscapeRotated = false;
  let isCssFullscreen = false;

  function isNativeFullscreenActive() {
    return Boolean(document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement);
  }

  function isAnyFullscreenActive() {
    return isNativeFullscreenActive() || isCssFullscreen || isMobileLandscapeRotated;
  }

  function syncFullscreenIcon() {
    if (!fullscreenIcon) return;
    const active = isAnyFullscreenActive();
    setSvgChildren(
      fullscreenIcon,
      active
        ? [['path', { d: 'M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3' }]]
        : [['path', { d: 'M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3' }]]
    );
    if (fullscreenBtn) {
      fullscreenBtn.title = active ? 'Exit Fullscreen (F)' : 'Fullscreen (F)';
      fullscreenBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  function setCssFullscreen(active) {
    isCssFullscreen = Boolean(active);
    if (isCssFullscreen) {
      playerContainer.classList.add('cinema-fullscreen-active');
      document.body.classList.add('cinema-fullscreen-body');
    } else {
      playerContainer.classList.remove('cinema-fullscreen-active');
      document.body.classList.remove('cinema-fullscreen-body');
    }
    syncFullscreenIcon();
  }

  function setCssRotation(active) {
    isMobileLandscapeRotated = Boolean(active);
    if (isMobileLandscapeRotated) {
      playerContainer.classList.add('mobile-force-landscape');
      document.body.classList.add('mobile-rotated-active');
    } else {
      playerContainer.classList.remove('mobile-force-landscape');
      document.body.classList.remove('mobile-rotated-active');
    }
    syncFullscreenIcon();
  }

  function isMobileDeviceViewport() {
    return (
      (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 768px)').matches) ||
      window.innerWidth <= 768
    );
  }

  async function tryRequestNativeFullscreen() {
    try {
      if (playerContainer.requestFullscreen) {
        await playerContainer.requestFullscreen();
        return true;
      }
      if (playerContainer.webkitRequestFullscreen) {
        playerContainer.webkitRequestFullscreen();
        return Boolean(document.webkitFullscreenElement);
      }
    } catch (e) {}
    return false;
  }

  async function exitAllFullscreen() {
    setCssRotation(false);
    setCssFullscreen(false);
    try {
      if (document.exitFullscreen && document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      } else if (document.webkitExitFullscreen && document.webkitFullscreenElement) {
        document.webkitExitFullscreen();
      }
    } catch (e) {}
    try {
      const scrOrient = typeof screen !== 'undefined' ? screen.orientation : null;
      if (scrOrient && typeof scrOrient.unlock === 'function') {
        scrOrient.unlock();
      }
    } catch (e) {}
    try {
      if (tg && tg.isFullscreen && typeof tg.exitFullscreen === 'function') {
        tg.exitFullscreen();
      }
    } catch (e) {}
    syncFullscreenIcon();
    showControls(3000);
  }

  async function toggleFullscreen() {
    if (isAnyFullscreenActive()) {
      await exitAllFullscreen();
      return;
    }

    try {
      if (tg) {
        tg.expand?.();
        if (typeof tg.requestFullscreen === 'function') {
          tg.requestFullscreen();
        }
      }
    } catch (e) {}

    const nativeEntered = await tryRequestNativeFullscreen();
    if (!nativeEntered) {
      setCssFullscreen(true);
    }

    if (isMobileDeviceViewport()) {
      const targetLock = isPortraitVideo ? 'portrait' : 'landscape';
      let orientationLocked = false;
      const scrOrient = typeof screen !== 'undefined' ? screen.orientation : null;
      if (scrOrient && typeof scrOrient.lock === 'function') {
        try {
          await scrOrient.lock(targetLock);
          orientationLocked = true;
        } catch (e) {}
      }

      if (!isPortraitVideo && !orientationLocked && window.innerHeight > window.innerWidth) {
        // Fallback: force smooth 90deg horizontal fullscreen when WebView blocks orientation.lock()
        setCssRotation(true);
      } else {
        setCssRotation(false);
      }
    }

    syncFullscreenIcon();
    showControls(3500);
  }

  if (fullscreenBtn) fullscreenBtn.addEventListener('click', toggleFullscreen);

  async function toggleVideoRotation() {
    const currentlyHorizontal = isMobileLandscapeRotated || window.innerWidth > window.innerHeight;
    const nextState = !currentlyHorizontal;
    const scrOrient = typeof screen !== 'undefined' ? screen.orientation : null;

    if (scrOrient && typeof scrOrient.lock === 'function') {
      try {
        await scrOrient.lock(nextState ? 'landscape' : 'portrait');
        setCssRotation(false);
        showToast(nextState ? '🔄 Landscape Mode' : '📱 Portrait Mode');
        showControls(3500);
        return;
      } catch (err) {
        // Fallback to CSS virtual rotation
      }
    }

    const toggleVirtual = !isMobileLandscapeRotated;
    setCssRotation(toggleVirtual);
    showToast(toggleVirtual ? '🔄 Landscape Fullscreen' : '📱 Portrait View');
    showControls(3500);
  }

  if (rotateBtn) rotateBtn.addEventListener('click', toggleVideoRotation);
  if (topRotateBtn) topRotateBtn.addEventListener('click', toggleVideoRotation);

  function handleNativeFullscreenChange() {
    if (!isNativeFullscreenActive()) {
      if (isCssFullscreen) setCssFullscreen(false);
      if (isMobileLandscapeRotated) setCssRotation(false);
      try {
        if (screen.orientation && screen.orientation.unlock) {
          screen.orientation.unlock();
        }
      } catch (e) {}
    }
    syncFullscreenIcon();
  }

  document.addEventListener('fullscreenchange', handleNativeFullscreenChange);
  document.addEventListener('webkitfullscreenchange', handleNativeFullscreenChange);
  videoElement.addEventListener('webkitendfullscreen', handleNativeFullscreenChange);

  if (typeof window.matchMedia === 'function') {
    const landscapeMql = window.matchMedia('(orientation: landscape)');
    const onOrientationChange = (ev) => {
      if (ev.matches && isMobileLandscapeRotated) {
        setCssRotation(false);
      }
    };
    if (typeof landscapeMql.addEventListener === 'function') {
      landscapeMql.addEventListener('change', onOrientationChange);
    }
  }

  // 14. Ultra Long-Press: 2X Speed & 4X Turbo Speed
  let pressTimer2x = null;
  let pressTimer4x = null;
  let isFastForwarding = false;
  let originalSpeed = 1.0;

  function startLongPress(e) {
    if (
      e.target.closest('button') ||
      e.target.closest('input') ||
      e.target.closest('a') ||
      e.target.closest('.player-overlay-top') ||
      e.target.closest('.player-overlay-bottom') ||
      e.target.closest('.scrubber-container') ||
      e.target.closest('.settings-popover')
    ) return;

    pressTimer2x = setTimeout(() => {
      if (isSwiping) return;
      isFastForwarding = true;
      originalSpeed = videoElement.playbackRate || 1.0;
      videoElement.playbackRate = 2.0;
      if (speedOverlay) {
        if (speedOverlayIcon) speedOverlayIcon.textContent = '⚡';
        if (speedOverlayText) speedOverlayText.textContent = '2X Speed';
        speedOverlay.style.display = 'block';
      }
    }, 350);

    pressTimer4x = setTimeout(() => {
      if (!isFastForwarding) return;
      videoElement.playbackRate = 4.0;
      if (speedOverlay) {
        if (speedOverlayIcon) speedOverlayIcon.textContent = '🚀';
        if (speedOverlayText) speedOverlayText.textContent = '4X Ultra Turbo';
        speedOverlay.style.display = 'block';
      }
    }, 1400);
  }

  function stopLongPress() {
    clearTimeout(pressTimer2x);
    clearTimeout(pressTimer4x);
    if (isFastForwarding) {
      isFastForwarding = false;
      markSuppressClick();
      videoElement.playbackRate = originalSpeed || 1.0;
      if (speedOverlay) speedOverlay.style.display = 'none';
    }
  }

  playerContainer.addEventListener('mousedown', startLongPress);
  window.addEventListener('mouseup', stopLongPress);
  playerContainer.addEventListener('touchstart', startLongPress, { passive: true });
  window.addEventListener('touchend', stopLongPress);
  window.addEventListener('touchcancel', stopLongPress);

  // 15. Swipe Gestures for Brightness & Volume (Rotation-aware & scroll-safe)
  let touchStartX = 0;
  let touchStartY = 0;
  let isSwiping = false;
  let activeHud = null;
  let currentBrightness = 1.0;

  playerContainer.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    if (e.target.closest('.scrubber-container') || e.target.closest('.settings-popover')) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
    isSwiping = false;
    activeHud = null;
  }, { passive: true });

  playerContainer.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 1 || isScrubbing) return;
    if (e.target.closest('.scrubber-container') || e.target.closest('.settings-popover')) return;

    const curX = e.touches[0].clientX;
    const curY = e.touches[0].clientY;

    let deltaForward;
    let deltaUp;
    if (isMobileLandscapeRotated) {
      deltaForward = curY - touchStartY;
      deltaUp = curX - touchStartX; // in 90deg CW rotation, dragging left/right along screen X changes height axis
    } else {
      deltaForward = curX - touchStartX;
      deltaUp = touchStartY - curY;
    }

    if (!isSwiping && Math.abs(deltaUp) > 15 && Math.abs(deltaUp) > Math.abs(deltaForward) * 1.5) {
      isSwiping = true;
      clearTimeout(pressTimer2x);
      clearTimeout(pressTimer4x);
      const rect = playerContainer.getBoundingClientRect();
      const sidePct = isMobileLandscapeRotated
        ? (touchStartY - rect.top) / (rect.height || 1)
        : (touchStartX - rect.left) / (rect.width || 1);
      activeHud = sidePct < 0.5 ? 'brightness' : 'volume';
    }

    if (isSwiping) {
      e.preventDefault();
      const step = deltaUp / 200;
      touchStartX = curX;
      touchStartY = curY;

      if (activeHud === 'brightness') {
        currentBrightness = Math.max(0.2, Math.min(1.5, currentBrightness + step));
        videoElement.style.filter = `brightness(${currentBrightness})`;
        const pct = Math.round((currentBrightness / 1.5) * 100);
        if (brightnessBar) brightnessBar.style.height = `${pct}%`;
        if (brightnessText) brightnessText.textContent = `${pct}%`;
        if (brightnessHud) brightnessHud.style.display = 'flex';
      } else if (activeHud === 'volume') {
        const newVol = Math.max(0, Math.min(1, videoElement.volume + step));
        videoElement.volume = newVol;
        videoElement.muted = false;
        const pct = Math.round(newVol * 100);
        if (volumeBar) volumeBar.style.height = `${pct}%`;
        if (volumeText) volumeText.textContent = `${pct}%`;
        if (volumeHud) volumeHud.style.display = 'flex';
        updateVolumeIcon();
      }
    }
  }, { passive: false });

  window.addEventListener('touchend', () => {
    if (isSwiping) {
      markSuppressClick();
      setTimeout(() => {
        if (brightnessHud) brightnessHud.style.display = 'none';
        if (volumeHud) volumeHud.style.display = 'none';
      }, 350);
      isSwiping = false;
    }
  });

  // 16. Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.key === 'Escape' && settingsMenu && settingsMenu.style.display === 'block') {
      e.preventDefault();
      closeSettingsMenu(true);
      return;
    }
    if (!isChannelUnlocked) return;
    switch (e.key) {
      case ' ':
        e.preventDefault();
        togglePlay();
        break;
      case 'ArrowLeft':
        e.preventDefault();
        videoElement.currentTime = Math.max(0, videoElement.currentTime - 10);
        showRipple('left');
        break;
      case 'ArrowRight': {
        e.preventDefault();
        const dur = Number.isFinite(videoElement.duration) ? videoElement.duration : Infinity;
        videoElement.currentTime = Math.min(dur, videoElement.currentTime + 10);
        showRipple('right');
        break;
      }
      case 'ArrowUp':
        e.preventDefault();
        videoElement.volume = Math.min(1, videoElement.volume + 0.1);
        showToast(`🔊 Volume: ${Math.round(videoElement.volume * 100)}%`);
        updateVolumeIcon();
        break;
      case 'ArrowDown':
        e.preventDefault();
        videoElement.volume = Math.max(0, videoElement.volume - 0.1);
        showToast(`🔊 Volume: ${Math.round(videoElement.volume * 100)}%`);
        updateVolumeIcon();
        break;
      case 'f':
      case 'F':
        e.preventDefault();
        toggleFullscreen();
        break;
      case 'm':
      case 'M':
        e.preventDefault();
        videoElement.muted = !videoElement.muted;
        updateVolumeIcon();
        break;
      case 'b':
      case 'B':
        e.preventDefault();
        if (audioBoostBtn) audioBoostBtn.click();
        break;
    }
  });

  // 17. Ambient Glow Canvas (CORS-safe, halts automatically if tainted)
  let ambientCtx = null;
  let ambientRaf = null;
  let ambientBlocked = false;

  if (ambientCanvas) {
    try { ambientCtx = ambientCanvas.getContext('2d', { willReadFrequently: false }); } catch (e) {}
  }

  function drawAmbient() {
    if (ambientBlocked || !ambientCtx) {
      ambientRaf = null;
      return;
    }
    if (!videoElement.paused && !videoElement.ended && videoElement.readyState >= 2) {
      try {
        ambientCtx.drawImage(videoElement, 0, 0, ambientCanvas.width, ambientCanvas.height);
      } catch (e) {
        ambientBlocked = true;
        ambientRaf = null;
        return;
      }
    }
    ambientRaf = requestAnimationFrame(drawAmbient);
  }

  videoElement.addEventListener('play', () => {
    if (!ambientBlocked && !ambientRaf) ambientRaf = requestAnimationFrame(drawAmbient);
  });
  videoElement.addEventListener('pause', () => {
    if (ambientRaf) cancelAnimationFrame(ambientRaf);
    ambientRaf = null;
  });

  // 18. Per-Video Auto-Resume from Last Position (Dual-Seek Safe)
  function getStorageKey() {
    const subKey = activeFileId || (playlistVideos.length > 1 ? `idx${activeVideoIndex}` : '');
    const base = vId || streamUrl.slice(-25) || 'default';
    return `teravids_pos_${base}${subKey ? '_' + subKey : ''}`;
  }

  function checkResume() {
    if (suppressAutoResume) {
      suppressAutoResume = false;
      return;
    }
    let saved = null;
    try { saved = localStorage.getItem(getStorageKey()); } catch (e) {}
    if (saved && Number(saved) > 5) {
      const pos = Number(saved);
      videoElement.currentTime = pos;
      showToast(`Resumed from ${formatTime(pos)}`);
    }
  }

  videoElement.addEventListener('timeupdate', () => {
    if (videoElement.currentTime > 0 && !hasRenderedVideoFrame) {
      hideVideoPoster();
    }
    if (Math.floor(videoElement.currentTime) % 3 === 0 && videoElement.currentTime > 5) {
      try { localStorage.setItem(getStorageKey(), Math.floor(videoElement.currentTime)); } catch (e) {}
    }
  });

  // 19. Resilient Multi-Candidate Stream Loader (Proxy-First for Blocked Hosts + Full Fallback Queue)
  function resetScrubberUi() {
    if (scrubberProgress) scrubberProgress.style.width = '0%';
    if (scrubberBuffer) scrubberBuffer.style.width = '0%';
    if (scrubberThumb) scrubberThumb.style.left = '0%';
    if (currentTimeElem) currentTimeElem.textContent = '00:00';
    if (durationTimeElem) durationTimeElem.textContent = '00:00';
  }

  const DIRECT_FIRST_CDN_HOSTS = [
    'catbox.moe',
    'files.catbox.moe',
    'litter.catbox.moe',
    'litterbox.catbox.moe',
    'qu.ax',
    'uguu.se',
    'pixeldrain.com',
    'pixeldrain.net',
    'pixeldrain.biz',
    'pixeldrain.dev',
    'pixeldrain.nl',
    'pixeldrain.tech',
    'imgbasket.com',
    'archive.org',
    'r2.dev',
    'b-cdn.net',
    'replit.dev',
    'replit.app',
    'qzz.io',
    'cdniteraplay.qzz.io',
  ];

  function isDirectFirstCdnUrl(rawUrl) {
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      return DIRECT_FIRST_CDN_HOSTS.some((d) => host === d || host.endsWith('.' + d));
    } catch (e) {
      return false;
    }
  }

  function buildCandidatesForSingleUrl(rawUrl, opts = {}) {
    if (!isSafeHttpUrl(rawUrl)) return [];
    const list = [];
    const isHls = Boolean(opts.forceHls) || isHlsStreamUrl(rawUrl);
    const proxied = toProxyUrl(rawUrl, opts.cookieSlot, opts.shareKey);
    const sameOriginOrWorker = rawUrl.startsWith(WORKER_BASE) || rawUrl.startsWith(window.location.origin);

    // If Web Audio API MediaElementAudioSource is attached, Chrome mutes non-CORS streams permanently
    if (mediaSourceAttached) {
      if (sameOriginOrWorker) {
        list.push({ url: rawUrl, isHls, isCors: true, raw: rawUrl });
      } else {
        list.push({ url: proxied, isHls, isCors: true, raw: rawUrl });
      }
      return list;
    }

    // Pixeldrain: prioritize Worker proxy if PIXELDRAIN_API_KEY is enabled; otherwise direct unblocked mirrors first
    const pdFileIdMatch = (() => {
      try {
        const u = new URL(rawUrl);
        if (hostMatchesList(u.hostname, ['pixeldrain.com', 'pixeldrain.net', 'pixeldrain.biz', 'pixeldrain.dev', 'pixeldrain.nl', 'pixeldrain.tech'])) {
          const m = u.pathname.match(/^\/api\/file\/([a-zA-Z0-9_-]{4,32})(?:\.[a-z0-9]{2,5})?\/?$/i);
          return m ? m[1] : '';
        }
      } catch (e) {}
      return '';
    })();
    if (pdFileIdMatch && !mediaSourceAttached) {
      const fidSafe = encodeURIComponent(pdFileIdMatch);
      if (opts.workerFirst) {
        list.push({ url: proxied, isHls: false, isCors: true, raw: rawUrl });
      }
      for (const pdMirror of ['pixeldrain.biz', 'pixeldrain.net', 'pixeldrain.dev', 'pixeldrain.nl', 'pixeldrain.com']) {
        const mUrl = `https://${pdMirror}/api/file/${fidSafe}`;
        list.push({ url: mUrl, isHls: false, isCors: false, raw: rawUrl });
      }
      if (!opts.workerFirst) {
        list.push({ url: proxied, isHls: false, isCors: true, raw: rawUrl });
      }
      return list;
    }

    // Prefer direct origin CDN (zero Worker hop bottleneck) for public/CORS CDNs; use Worker fallback automatically on error/stall
    if (isDirectFirstCdnUrl(rawUrl) || !shouldProxyUrl(rawUrl)) {
      list.push({ url: rawUrl, isHls, isCors: sameOriginOrWorker, raw: rawUrl });
      if (rawUrl.startsWith('http') && !sameOriginOrWorker) {
        list.push({ url: proxied, isHls, isCors: true, raw: rawUrl });
      }
    } else {
      list.push({ url: proxied, isHls, isCors: true, raw: rawUrl });
      list.push({ url: rawUrl, isHls, isCors: false, raw: rawUrl });
    }
    return list;
  }

  function dedupeCandidates(items) {
    const seen = new Set();
    return items.filter((item) => {
      if (!item || !item.url || seen.has(item.url)) return false;
      seen.add(item.url);
      return true;
    });
  }

  let stallWatchdogTimer = null;
  let lastMediaErrorCode = 0;
  let lastStallTimeout = false;
  let hasPixeldrainCandidate = false;
  let lastCandidateStartAt = 0;
  let lastMediaProgressAt = 0;
  let lastBufferedEnd = 0;
  let midBufferingCount = 0;
  let slowRouteTipShown = false;
  let autoRefreshedForLoad = false;

  function clearStallWatchdog() {
    if (stallWatchdogTimer) {
      clearTimeout(stallWatchdogTimer);
      stallWatchdogTimer = null;
    }
  }

  function recordMediaProgress() {
    const now = Date.now();
    lastMediaProgressAt = now;
    try {
      if (videoElement.buffered && videoElement.buffered.length > 0) {
        const end = videoElement.buffered.end(videoElement.buffered.length - 1);
        if (end > lastBufferedEnd) lastBufferedEnd = end;
      }
    } catch (e) {}
  }

  function scheduleStallFallback(delayMs = 10000, requireNoMetadata = false) {
    clearStallWatchdog();
    const watchGen = activeLoadGen;
    stallWatchdogTimer = setTimeout(() => {
      if (watchGen !== activeLoadGen || videoElement.paused) return;
      const now = Date.now();
      const sinceProgress = now - lastMediaProgressAt;
      const elapsedInit = now - lastCandidateStartAt;
      const hasProgressSinceStart = lastMediaProgressAt > lastCandidateStartAt;

      if (requireNoMetadata) {
        if (videoElement.readyState === 0 && !videoElement.error) {
          if (hasProgressSinceStart && sinceProgress < 10000 && elapsedInit < 75000) {
            scheduleStallFallback(6000, true);
            return;
          }
          lastStallTimeout = true;
          if (candidateIdx + 1 < playbackQueue.length) {
            desiredResumeTime = videoElement.currentTime || 0;
            showToast('⚡ Host timed out, switching route...');
          }
          advancePlaybackCandidate();
        }
        return;
      }
      if (
        videoElement.readyState < 3 &&
        candidateIdx + 1 < playbackQueue.length
      ) {
        if (sinceProgress < 10000) {
          scheduleStallFallback(5000, false);
          return;
        }
        lastStallTimeout = true;
        desiredResumeTime = videoElement.currentTime || 0;
        showToast('⚡ Switching to faster route...');
        advancePlaybackCandidate();
      }
    }, delayMs);
  }

  function advancePlaybackCandidate() {
    clearStallWatchdog();
    candidateIdx++;
    if (candidateIdx >= playbackQueue.length) {
      if (!autoRefreshedForLoad && resolveInput && !hasPixeldrainCandidate) {
        autoRefreshedForLoad = true;
        const snapPos = Number.isFinite(videoElement.currentTime) && videoElement.currentTime > 2
          ? videoElement.currentTime
          : desiredResumeTime;
        showToast('🔄 Refreshing fresh stream route...');
        resolveAndPlay(resolveInput, true, snapPos);
        return;
      }
      if (hasPixeldrainCandidate) {
        showError(
          lastStallTimeout ? 'Stream Buffering Timed Out' : 'Stream Route Busy',
          'This video host is responding too slowly on your current connection. Tap Try Again below or check our Telegram channel for updates.'
        );
      } else if (lastStallTimeout || lastMediaErrorCode === 2) {
        showError(
          'Stream Timed Out',
          'The video stream took too long to load on this connection. Tap Try Again below or check our Telegram channel.'
        );
      } else if (lastMediaErrorCode === 4) {
        showError(
          'Stream Playback Error',
          'Could not load this video stream right now. Tap Try Again below or check our Telegram channel.'
        );
      } else {
        showError('Playback Interrupted', 'Unable to decode video stream right now. Tap Try Again or check our Telegram channel.');
      }
      return;
    }
    loadCandidate(playbackQueue[candidateIdx]);
  }

  function startCandidateQueue(candidates, resumeAt = 0, shouldPlay = isChannelUnlocked) {
    const deduped = dedupeCandidates(candidates);
    lastMediaErrorCode = 0;
    lastStallTimeout = false;
    slowRouteTipShown = false;
    hasPixeldrainCandidate = deduped.some((c) => {
      try {
        const h = new URL(c?.raw || c?.url || '').hostname.toLowerCase();
        return hostMatchesList(h, ['pixeldrain.com', 'pixeldrain.net', 'pixeldrain.biz', 'pixeldrain.dev', 'pixeldrain.nl', 'pixeldrain.tech']);
      } catch (e) {
        return false;
      }
    });

    if (deduped.length === 0) {
      showError('Missing Stream URL', 'No valid stream URL was available. Tap Try Again to refresh.');
      return;
    }

    if (!isChannelUnlocked) {
      pendingCandidateQueue = deduped;
      pendingResumeTime = resumeAt;
      pendingAutoPlay = true;
      loader.classList.add('hidden');
      refreshGateDeepLink();
      if (!hasActivePosterImage && !hasRenderedVideoFrame) {
        capturePosterFrameFromCandidates(pendingCandidateQueue);
      }
      return;
    }

    pendingCandidateQueue = [];
    playbackQueue = deduped;
    candidateIdx = -1;
    desiredResumeTime = resumeAt;
    suppressAutoResume = resumeAt > 0;
    desiredAutoPlay = shouldPlay;
    stopPosterFrameCapture();
    videoElement.preload = 'auto';

    advancePlaybackCandidate();
  }

  function loadCandidate(cand) {
    clearStallWatchdog();
    const gen = ++activeLoadGen;
    lastCandidateStartAt = Date.now();
    lastMediaProgressAt = lastCandidateStartAt;
    lastBufferedEnd = 0;
    midBufferingCount = 0;
    const { url, isHls, isCors } = cand;
    loader.classList.remove('hidden');
    loaderText.textContent = url.startsWith(WORKER_BASE)
      ? 'Streaming via edge fallback...'
      : 'Connecting high-speed stream...';
    errorOverlay.style.display = 'none';
    if (playerContainer) playerContainer.classList.remove('error-active');

    if (hlsInstance) {
      hlsInstance.destroy();
      hlsInstance = null;
    }

    if (mediaSourceAttached || isCors || url.startsWith(WORKER_BASE)) {
      videoElement.crossOrigin = 'anonymous';
    } else {
      videoElement.removeAttribute('crossorigin');
    }

    if (isHls && typeof Hls !== 'undefined' && Hls.isSupported()) {
      if (videoElement.hasAttribute('src')) {
        videoElement.removeAttribute('src');
        videoElement.load();
      }
      let netRetries = 0;
      let mediaRetries = 0;

      hlsInstance = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        capLevelToPlayerSize: true,
        maxBufferLength: 30,
        maxMaxBufferLength: 90,
        maxBufferSize: 50 * 1000 * 1000,
        abrBandWidthFactor: 0.7,
        abrBandWidthUpFactor: 0.55,
        manifestLoadingTimeOut: 12000,
        fragLoadingTimeOut: 15000,
        startLevel: -1,
      });
      hlsInstance.loadSource(url);
      hlsInstance.attachMedia(videoElement);

      hlsInstance.on(Hls.Events.MANIFEST_PARSED, () => {
        if (gen !== activeLoadGen) return;
        loader.classList.add('hidden');
        if (desiredResumeTime > 1) {
          videoElement.currentTime = desiredResumeTime;
          desiredResumeTime = 0;
        }
        if (hlsInstance.levels && hlsInstance.levels.length > 1) {
          const levelOpts = hlsInstance.levels.map((lvl, idx) => ({
            id: `hls-${idx}`,
            label: lvl.height ? `${lvl.height}p` : `Level ${idx + 1}`,
            hlsLevel: idx,
          }));
          const nonHlsLevelOpts = availableQualities.filter((q) => q.url && q.hlsLevel === undefined);
          availableQualities = [{ id: 'auto', label: 'Auto', hlsLevel: -1 }, ...levelOpts, ...nonHlsLevelOpts];
          renderQualityOptions(availableQualities, activeQualityId);
        }
        if (desiredAutoPlay && isChannelUnlocked) {
          videoElement.play().catch(() => {
            updatePlayIcons();
          });
        }
      });

      hlsInstance.on(Hls.Events.ERROR, (event, data) => {
        if (gen !== activeLoadGen || !data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && netRetries < 2 && !data.details?.includes('manifestLoad')) {
          netRetries++;
          hlsInstance.startLoad();
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 1) {
          mediaRetries++;
          hlsInstance.recoverMediaError();
          return;
        }
        console.warn('[TeravidsPlay] HLS candidate failed, switching fallback...', data.details);
        hlsInstance.destroy();
        hlsInstance = null;
        advancePlaybackCandidate();
      });
    } else {
      videoElement.src = url;
      videoElement.load();
      if (desiredResumeTime > 1) {
        const resumeSnap = desiredResumeTime;
        desiredResumeTime = 0;
        videoElement.addEventListener('loadedmetadata', function onResumeMeta() {
          videoElement.removeEventListener('loadedmetadata', onResumeMeta);
          if (gen === activeLoadGen) videoElement.currentTime = resumeSnap;
        });
      }
      if (desiredAutoPlay && isChannelUnlocked) {
        scheduleStallFallback(8000, true);
        videoElement.play().catch((err) => {
          updatePlayIcons();
          if (videoElement.paused || err?.name === 'NotAllowedError') {
            clearStallWatchdog();
            loader.classList.add('hidden');
          }
        });
      } else {
        loader.classList.add('hidden');
      }
    }
  }

  function loadStream(url, poster = '') {
    hasRenderedVideoFrame = false;
    hasActivePosterImage = false;
    stopPosterFrameCapture();
    resetVideoOrientationMeta();
    resetScrubberUi();
    setVideoPoster(poster);
    if (!url) {
      showError('Missing Stream URL', 'No valid stream URL was provided.');
      return;
    }
    syncChannelLink();
    startCandidateQueue(buildCandidatesForSingleUrl(url));
  }

  videoElement.addEventListener('progress', recordMediaProgress);
  videoElement.addEventListener('loadedmetadata', recordMediaProgress);

  videoElement.addEventListener('loadeddata', () => {
    recordMediaProgress();
    if (videoElement.paused) {
      loader.classList.add('hidden');
    }
  });

  videoElement.addEventListener('play', () => {
    if (isChannelUnlocked && !hlsInstance && videoElement.readyState === 0 && !stallWatchdogTimer) {
      scheduleStallFallback(8000, true);
    }
  });

  videoElement.addEventListener('canplay', () => {
    clearStallWatchdog();
    loader.classList.add('hidden');
  });

  videoElement.addEventListener('playing', () => {
    clearStallWatchdog();
    loader.classList.add('hidden');
    hideVideoPoster();
  });

  videoElement.addEventListener('pause', clearStallWatchdog);
  videoElement.addEventListener('ended', clearStallWatchdog);

  videoElement.addEventListener('waiting', () => {
    loaderText.textContent = 'Buffering stream...';
    loader.classList.remove('hidden');
    if (!isChannelUnlocked || videoElement.paused) return;
    if (videoElement.readyState === 0) {
      if (!stallWatchdogTimer) {
        scheduleStallFallback(8000, true);
      }
      return;
    }
    midBufferingCount++;
    if (midBufferingCount >= 2 && !slowRouteTipShown) {
      slowRouteTipShown = true;
      showToast('🐢 Slow network — pause 30s to pre-buffer ahead');
    }
    clearStallWatchdog();
    if (candidateIdx + 1 < playbackQueue.length) {
      scheduleStallFallback(10000, false);
    }
  });

  videoElement.addEventListener('stalled', () => {
    if (!isChannelUnlocked || hlsInstance || videoElement.paused) return;
    if (videoElement.readyState === 0) {
      if (!stallWatchdogTimer) scheduleStallFallback(8000, true);
      return;
    }
    if (videoElement.readyState < 3 && candidateIdx + 1 < playbackQueue.length) {
      if (!stallWatchdogTimer) scheduleStallFallback(10000, false);
    }
  });

  videoElement.addEventListener('error', (e) => {
    if (hlsInstance) return;
    if (videoElement.error?.code) {
      lastMediaErrorCode = videoElement.error.code;
    }
    console.warn('HTML5 video candidate error, trying next fallback...', e);
    advancePlaybackCandidate();
  });

  videoElement.addEventListener('ended', () => {
    if (playlistVideos.length > 1 && activeVideoIndex + 1 < playlistVideos.length) {
      showToast(`▶ Playing Next (${activeVideoIndex + 2}/${playlistVideos.length})...`);
      selectPlaylistVideo(activeVideoIndex + 1, true);
    }
  });

  function showError(heading, message) {
    loader.classList.add('hidden');
    errorHeading.textContent = heading;
    errorMsg.textContent = message;
    errorOverlay.style.display = 'flex';
    if (playerContainer) playerContainer.classList.add('error-active');
  }

  function syncChannelLink() {
    if (externalChannelBtn) externalChannelBtn.href = TARGET_CHANNEL_URL;
  }

  // 20. Extract String URL from Stream Field & Multi-Video Playlist Engine
  function extractStreamMapEntries(val) {
    const entries = [];
    if (typeof val === 'string' && isSafeHttpUrl(val)) {
      entries.push({ label: 'HD Stream', url: val });
    } else if (val && typeof val === 'object') {
      for (const [k, v] of Object.entries(val)) {
        if (typeof v === 'string' && isSafeHttpUrl(v)) {
          entries.push({ label: k.toUpperCase() === 'AUTO' ? 'Auto' : String(k).slice(0, 24), url: v });
        }
      }
    }
    return entries;
  }

  function updatePlaylistActiveState() {
    if (!playlistList) return;
    const cards = playlistList.querySelectorAll('.playlist-card');
    cards.forEach((btn, i) => {
      const isCurr = i === activeVideoIndex;
      if (isCurr) {
        btn.setAttribute('aria-current', 'true');
        btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } else {
        btn.removeAttribute('aria-current');
      }
      const badge = btn.querySelector('.playlist-now-pill');
      if (badge) badge.style.display = isCurr ? 'inline-block' : 'none';
    });

    if (playlistControlsRow && playlistVideos.length > 1) {
      playlistControlsRow.style.display = 'flex';
      if (playlistPositionLabel) {
        playlistPositionLabel.textContent = `${activeVideoIndex + 1} / ${playlistVideos.length}`;
      }
      if (prevVideoBtn) {
        prevVideoBtn.setAttribute('aria-disabled', activeVideoIndex <= 0 ? 'true' : 'false');
      }
      if (nextVideoBtn) {
        nextVideoBtn.setAttribute('aria-disabled', activeVideoIndex + 1 >= playlistVideos.length ? 'true' : 'false');
      }
    }
  }

  function renderPlaylistSection(videos) {
    if (!playlistSection || !playlistList) return;
    playlistList.textContent = '';

    if (!Array.isArray(videos) || videos.length <= 1) {
      playlistSection.style.display = 'none';
      if (playlistControlsRow) playlistControlsRow.style.display = 'none';
      return;
    }

    const folderName = activeDirPath ? activeDirPath.split('/').filter(Boolean).pop() : '';
    if (playlistHeading) {
      playlistHeading.textContent = folderName ? `Collection: ${folderName}` : 'Playlist Videos';
    }
    if (playlistCountBadge) {
      playlistCountBadge.textContent = `${videos.length} videos`;
    }

    videos.forEach((vid, i) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'playlist-card';
      if (i === activeVideoIndex) btn.setAttribute('aria-current', 'true');

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'playlist-thumb-wrap';

      const thumbSrc = vid.thumbnailUrl || vid.fallbackThumbnailUrl || '';
      if (thumbSrc && isSafeHttpUrl(thumbSrc)) {
        const img = document.createElement('img');
        img.width = 160;
        img.height = 90;
        img.loading = 'lazy';
        img.setAttribute('fetchpriority', 'low');
        img.alt = '';
        const thumbQueue = [];
        [vid.thumbnailUrl, vid.fallbackThumbnailUrl].forEach((raw) => {
          if (!isSafeHttpUrl(raw)) return;
          const p = shouldProxyUrl(raw) ? toProxyUrl(raw) : raw;
          const f = p === raw ? toProxyUrl(raw) : raw;
          [p, f].forEach((u) => {
            if (u && !thumbQueue.includes(u)) thumbQueue.push(u);
          });
        });
        let tIdx = 0;
        img.onerror = () => {
          tIdx++;
          if (tIdx < thumbQueue.length) {
            img.src = thumbQueue[tIdx];
          } else {
            img.style.display = 'none';
          }
        };
        img.src = thumbQueue[0];
        thumbWrap.appendChild(img);
      }

      const idxTag = document.createElement('span');
      idxTag.className = 'playlist-index-tag';
      idxTag.textContent = `#${i + 1}`;
      thumbWrap.appendChild(idxTag);

      if (vid.duration) {
        const durTag = document.createElement('span');
        durTag.className = 'playlist-duration-tag';
        durTag.textContent = String(vid.duration);
        thumbWrap.appendChild(durTag);
      }

      const meta = document.createElement('div');
      meta.className = 'playlist-card-meta';

      const titleDiv = document.createElement('div');
      titleDiv.className = 'playlist-card-title';
      titleDiv.textContent = vid.title || `Video ${i + 1}`;

      const badges = document.createElement('div');
      badges.className = 'playlist-card-badges';

      const nowPill = document.createElement('span');
      nowPill.className = 'playlist-now-pill';
      nowPill.textContent = '▶ Playing';
      nowPill.style.display = i === activeVideoIndex ? 'inline-block' : 'none';
      badges.appendChild(nowPill);

      const szText = vid.size ? formatBytes(vid.size) : '';
      if (szText) {
        const szSpan = document.createElement('span');
        szSpan.textContent = `📦 ${szText}`;
        badges.appendChild(szSpan);
      }
      if (vid.quality) {
        const qSpan = document.createElement('span');
        qSpan.textContent = String(vid.quality);
        badges.appendChild(qSpan);
      }

      meta.appendChild(titleDiv);
      meta.appendChild(badges);
      btn.appendChild(thumbWrap);
      btn.appendChild(meta);
      btn.addEventListener('click', () => {
        if (i !== activeVideoIndex) {
          selectPlaylistVideo(i, true);
        }
      });

      li.appendChild(btn);
      playlistList.appendChild(li);
    });

    playlistSection.style.display = 'block';
    updatePlaylistActiveState();
  }

  function selectPlaylistVideo(index, autoPlayNow = isChannelUnlocked) {
    if (!Array.isArray(playlistVideos) || playlistVideos.length === 0) return;
    const clampedIdx = Math.max(0, Math.min(index, playlistVideos.length - 1));
    activeVideoIndex = clampedIdx;
    const vid = playlistVideos[clampedIdx];
    activeFileId = String(vid.fileId || vid._id || '');

    hasRenderedVideoFrame = false;
    hasActivePosterImage = false;
    stopPosterFrameCapture();
    resetVideoOrientationMeta();
    resetScrubberUi();
    errorOverlay.style.display = 'none';
    if (playerContainer) playerContainer.classList.remove('error-active');
    if (videoPosterOverlay) videoPosterOverlay.style.display = 'none';

    const title = vid.title || cleanTitle || 'TeraBox Video';
    const sizeFormatted = vid.size ? formatBytes(vid.size) : (playlistVideos.length === 1 ? cleanSize : '');

    topVideoTitle.textContent = playlistVideos.length > 1 ? `[${clampedIdx + 1}/${playlistVideos.length}] ${title}` : title;
    videoTitleElem.textContent = title;
    document.title = `${title} — TeravidsPlay`;

    if (sizeFormatted) {
      fileSizeElem.textContent = `📦 ${sizeFormatted}`;
      fileSizeElem.style.display = 'inline';
    } else {
      fileSizeElem.style.display = 'none';
    }

    const thumb = vid.thumbnailUrl || (clampedIdx === 0 ? cleanThumb : '');
    const backupThumb = vid.fallbackThumbnailUrl || '';
    setVideoPoster(thumb, backupThumb);

    try {
      const nextUrl = new URL(window.location.href);
      if (playlistVideos.length > 1) {
        nextUrl.searchParams.set('idx', String(clampedIdx));
      }
      window.history.replaceState(null, '', nextUrl.toString());
    } catch (e) {}

    updatePlaylistActiveState();

    const hlsEntries = [
      ...extractStreamMapEntries(vid.fast_stream_url),
      ...extractStreamMapEntries(vid.hls_url),
    ];
    const priorityOrder = ['Auto', '720p', '480p', '360p', '1080p'];
    hlsEntries.sort((a, b) => {
      const ia = priorityOrder.indexOf(a.label);
      const ib = priorityOrder.indexOf(b.label);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

    const rawMp4 = vid.original_quality_url || vid.stream_url || vid.mp4_url_fast || vid.mp4_url_slow || '';
    const mp4Url = isSafeHttpUrl(rawMp4) ? rawMp4 : '';
    const vidShareKey = String(vid.shareKey || '').trim();
    const qualityList = [];
    const seenQ = new Set();
    for (const e of hlsEntries) {
      if (!seenQ.has(e.label)) {
        seenQ.add(e.label);
        qualityList.push({
          id: `q-${e.label}`,
          label: e.label,
          url: e.url,
          isHls: true,
          workerFirst: Boolean(vid.workerFirst),
          cookieSlot: vid.cookieSlot,
          shareKey: vidShareKey,
        });
      }
    }
    if (mp4Url) {
      qualityList.push({
        id: 'q-mp4',
        label: 'Original MP4',
        url: mp4Url,
        isHls: isHlsStreamUrl(mp4Url),
        workerFirst: Boolean(vid.workerFirst),
        cookieSlot: vid.cookieSlot,
        shareKey: vidShareKey,
      });
    }

    availableQualities = qualityList;
    const primaryOpt = qualityList[0];
    activeQualityId = primaryOpt ? primaryOpt.id : 'auto';
    renderQualityOptions(availableQualities, activeQualityId);

    syncChannelLink();

    // Build ordered multi-tier playback queue: HLS (proxied if blocked) -> MP4 (proxied + direct)
    const allCandidates = [];
    for (const e of hlsEntries.slice(0, 2)) {
      if (typeof Hls !== 'undefined' && Hls.isSupported()) {
        allCandidates.push(
          ...buildCandidatesForSingleUrl(e.url, {
            workerFirst: Boolean(vid.workerFirst),
            cookieSlot: vid.cookieSlot,
            shareKey: vidShareKey,
            forceHls: true,
          })
        );
      }
    }
    if (mp4Url) {
      allCandidates.push(
        ...buildCandidatesForSingleUrl(mp4Url, {
          workerFirst: Boolean(vid.workerFirst),
          cookieSlot: vid.cookieSlot,
          shareKey: vidShareKey,
        })
      );
    }
    // Native HLS Safari fallback if Hls.js isn't supported
    if (allCandidates.length === 0 && hlsEntries[0]?.url) {
      allCandidates.push(
        ...buildCandidatesForSingleUrl(hlsEntries[0].url, {
          workerFirst: Boolean(vid.workerFirst),
          cookieSlot: vid.cookieSlot,
          shareKey: vidShareKey,
          forceHls: true,
        })
      );
    }

    if (allCandidates.length === 0) {
      showError(
        'Stream Temporarily Unavailable',
        'Streaming servers are busy right now. Tap Try Again below or explore our Telegram channel.'
      );
      return;
    }

    const resumePos = Number.isFinite(desiredResumeTime) && desiredResumeTime > 1 ? desiredResumeTime : 0;
    startCandidateQueue(allCandidates, resumePos, autoPlayNow);
  }

  if (prevVideoBtn) {
    prevVideoBtn.addEventListener('click', () => {
      if (prevVideoBtn.getAttribute('aria-disabled') === 'true') return;
      if (activeVideoIndex > 0) selectPlaylistVideo(activeVideoIndex - 1, true);
    });
  }

  if (nextVideoBtn) {
    nextVideoBtn.addEventListener('click', () => {
      if (nextVideoBtn.getAttribute('aria-disabled') === 'true') return;
      if (activeVideoIndex + 1 < playlistVideos.length) selectPlaylistVideo(activeVideoIndex + 1, true);
    });
  }

  // 21. Video Resolver for TeraBox Short IDs, Folders & Supported Links (?v=... or ?url=...)
  async function resolveAndPlay(targetIdOrUrl, bypassCache = false, preserveResumeAt = 0) {
    hasRenderedVideoFrame = false;
    loader.classList.remove('hidden');
    loaderText.textContent = bypassCache ? 'Fetching fresh stream route...' : 'Resolving video details...';
    errorOverlay.style.display = 'none';
    if (playerContainer) playerContainer.classList.remove('error-active');
    if (preserveResumeAt > 1) desiredResumeTime = preserveResumeAt;
    if (!bypassCache) autoRefreshedForLoad = false;

    try {
      const resolveParams = new URLSearchParams({ surl: targetIdOrUrl });
      if (rawPathParam && !/path=/i.test(targetIdOrUrl)) {
        resolveParams.set('path', rawPathParam);
      }
      if (rawPwdParam && !/[?&#](?:pwd|password|passcode)=/i.test(targetIdOrUrl)) {
        resolveParams.set('pwd', rawPwdParam);
      }
      if (bypassCache) {
        resolveParams.set('fresh', '1');
      }

      const workerEndpoint = `${WORKER_BASE}/api/resolve?${resolveParams.toString()}`;
      const res = await fetch(workerEndpoint).catch(() => null);
      let data = null;
      if (res) {
        try {
          data = await res.json();
        } catch (e) {}
      }

      if (data && data.surl) {
        const canonical = normalizeSurlToken(String(data.surl));
        if (canonical) resolvedSurl = canonical;
        refreshGateDeepLink();
      }

      if (data?.requires_pwd) {
        syncChannelLink();
        showError(
          'Password Protected Link',
          data.message || 'This TeraBox link is password protected. Open it with ?pwd=XXXX and tap Try Again.'
        );
        return;
      }

      if (data?.requires_auth_api) {
        const pm = data.partial_metadata || {};
        if (pm.title) {
          topVideoTitle.textContent = pm.title;
          videoTitleElem.textContent = pm.title;
          document.title = `${pm.title} — TeravidsPlay`;
        }
        if (pm.size) {
          fileSizeElem.textContent = `📦 ${formatBytes(pm.size)}`;
          fileSizeElem.style.display = 'inline';
        }
        if (pm.thumbnailUrl) {
          setVideoPoster(pm.thumbnailUrl);
        }
        syncChannelLink();
        const isPixeldrain = data.platform === 'pixeldrain';
        showError(
          isPixeldrain ? 'Stream Temporarily Busy' : 'Source Temporarily Unavailable',
          data.message || 'This stream is temporarily unavailable on this route. Tap Try Again or check our Telegram channel.'
        );
        return;
      }

      const hasPlayableVideo =
        data &&
        Array.isArray(data.videos) &&
        data.videos.some(
          (v) =>
            v &&
            (v.original_quality_url || v.stream_url || v.mp4_url_fast || v.mp4_url_slow || v.fast_stream_url || v.hls_url)
        );

      if (data && data.success && !data.metadata_only && hasPlayableVideo) {
        playlistVideos = data.videos;
        if (data.dirPath) activeDirPath = data.dirPath;
        refreshGateDeepLink();

        let initialIdx = requestedIdx;
        if (requestedFid) {
          const matched = playlistVideos.findIndex(
            (v) => v && (String(v.fileId || '') === requestedFid || String(v._id || '') === requestedFid)
          );
          if (matched >= 0) initialIdx = matched;
        }
        initialIdx = Math.max(0, Math.min(initialIdx, playlistVideos.length - 1));
        activeVideoIndex = initialIdx;

        renderPlaylistSection(playlistVideos);
        selectPlaylistVideo(initialIdx, isChannelUnlocked);
        return;
      }

      // Even if stream extraction failed, display any partial metadata & preview thumbnail
      const firstMetaVid = Array.isArray(data?.videos) && data.videos.length > 0 ? data.videos[0] : null;
      const partial = data?.partial_metadata || (firstMetaVid ? {
        title: firstMetaVid.title,
        size: firstMetaVid.size,
        thumbnailUrl: firstMetaVid.thumbnailUrl,
      } : null);
      if (partial) {
        if (partial.title) {
          topVideoTitle.textContent = partial.title;
          videoTitleElem.textContent = partial.title;
          document.title = `${partial.title} — TeravidsPlay`;
        }
        if (partial.size) {
          fileSizeElem.textContent = `📦 ${formatBytes(partial.size)}`;
          fileSizeElem.style.display = 'inline';
        }
        if (partial.thumbnailUrl) {
          setVideoPoster(partial.thumbnailUrl);
        }
      }
      if (targetIdOrUrl && /\.(mp4|m3u8|webm|mov|m4v|mkv)(\?|$)/i.test(targetIdOrUrl)) {
        syncChannelLink();
        loadStream(targetIdOrUrl, cleanThumb);
        return;
      }

      syncChannelLink();
      showError('Video Unavailable', 'Could not resolve stream right now. Tap Try Again or check our Telegram channel.');
    } catch (err) {
      if (targetIdOrUrl && /\.(mp4|m3u8|webm|mov|m4v|mkv)(\?|$)/i.test(targetIdOrUrl)) {
        syncChannelLink();
        loadStream(targetIdOrUrl, cleanThumb);
        return;
      }
      showError('Connection Error', 'Failed to connect to streaming engine. Please try again.');
    }
  }

  // 22. Share Listeners with Clipboard + ExecCommand Fallback
  function legacyCopy(text) {
    const previousFocus = document.activeElement;
    const field = Object.assign(document.createElement('textarea'), { value: text });
    field.setAttribute('readonly', '');
    field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
    document.body.append(field);
    field.select();
    try {
      return document.execCommand('copy');
    } catch (e) {
      return false;
    } finally {
      field.remove();
      previousFocus?.focus({ preventScroll: true });
    }
  }

  async function triggerShare() {
    let shareUrl = window.location.href;
    const shareToken = resolvedSurl || vId;
    if (shareToken) {
      const shareParams = new URLSearchParams({ v: shareToken });
      if (activeDirPath) shareParams.set('path', activeDirPath);
      if (playlistVideos.length > 1) shareParams.set('idx', String(activeVideoIndex));
      shareUrl = `${window.location.origin}/?${shareParams.toString()}`;
    } else if (resolveInput) {
      const shareParams = new URLSearchParams({ url: resolveInput });
      if (activeDirPath) shareParams.set('path', activeDirPath);
      if (playlistVideos.length > 1) shareParams.set('idx', String(activeVideoIndex));
      shareUrl = `${window.location.origin}/?${shareParams.toString()}`;
    } else if (streamUrl) {
      const shareParams = new URLSearchParams({ stream: streamUrl });
      if (cleanTitle) shareParams.set('title', cleanTitle);
      shareUrl = `${window.location.origin}/?${shareParams.toString()}`;
    }
    if (navigator.share) {
      try {
        await navigator.share({ title: topVideoTitle.textContent || cleanTitle, url: shareUrl });
        return;
      } catch (err) {}
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        showToast('🔗 Video link copied!');
        return;
      }
    } catch (e) {}
    if (legacyCopy(shareUrl)) {
      showToast('🔗 Video link copied!');
    } else {
      showToast('Unable to copy link');
    }
  }

  if (topShareBtn) topShareBtn.addEventListener('click', triggerShare);
  if (btnShareExt) btnShareExt.addEventListener('click', triggerShare);

  if (retryBtn) {
    retryBtn.addEventListener('click', () => {
      autoRefreshedForLoad = false;
      if (resolveInput) resolveAndPlay(resolveInput, true);
      else if (streamUrl) loadStream(streamUrl, cleanThumb);
    });
  }

  // 23. Initiate Playback (Stream-Only Mode)
  if (resolveInput) {
    resolveAndPlay(resolveInput);
  } else if (streamUrl) {
    syncChannelLink();
    loadStream(streamUrl, cleanThumb);
  }
});
