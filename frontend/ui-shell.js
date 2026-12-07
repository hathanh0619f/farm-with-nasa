import { COUNTRY_LANGUAGES, resolveHomeTranslation } from './languages.js?v=20261202a';

export const THEME_STORAGE_KEY = 'farm_with_nasa_theme';
export const LANG_STORAGE_KEY = 'farm_with_nasa_lang';
export const AUDIO_MUTE_KEY = 'farm_with_nasa_audio_muted';
const RTL_LANGS = ['ar', 'he', 'ur', 'fa'];

function safeGetStorage(key) {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch (_) {
    return null;
  }
}

function safeSetStorage(key, value) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch (_) {}
}

export function getSavedLangCode() {
  return safeGetStorage(LANG_STORAGE_KEY) || 'en';
}

export function resolveTheme(defaultMode = 'auto') {
  const saved = safeGetStorage(THEME_STORAGE_KEY);
  if (saved === 'day' || saved === 'night') return saved;
  if (defaultMode === 'day' || defaultMode === 'night') return defaultMode;
  const hour = new Date().getHours();
  return hour >= 6 && hour < 18 ? 'day' : 'night';
}

export function applyTheme({ defaultMode = 'auto', iconId = 'theme-icon' } = {}) {
  const theme = resolveTheme(defaultMode);
  document.documentElement.setAttribute('data-theme', theme);
  const iconEl = document.getElementById(iconId);
  if (iconEl) iconEl.textContent = theme === 'day' ? '☀️' : '🌙';
  return theme;
}

export function bindThemeToggle({
  buttonId = 'theme-toggle-btn',
  iconId = 'theme-icon',
  defaultMode = 'auto',
} = {}) {
  applyTheme({ defaultMode, iconId });
  const btn = document.getElementById(buttonId);
  if (btn) {
    btn.onclick = () => {
      const current = document.documentElement.getAttribute('data-theme') || 'night';
      const next = current === 'day' ? 'night' : 'day';
      safeSetStorage(THEME_STORAGE_KEY, next);
      applyTheme({ defaultMode, iconId });
    };
  }
  // Real-time Day/Night synchronization across all open tabs and pages
  if (typeof window !== 'undefined' && !window.__siriusThemeSyncBound) {
    window.__siriusThemeSyncBound = true;
    window.addEventListener('storage', (ev) => {
      if (ev.key === THEME_STORAGE_KEY) {
        applyTheme({ defaultMode, iconId });
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) applyTheme({ defaultMode, iconId });
    });
  }
  if (defaultMode === 'auto') {
    setInterval(() => {
      if (!safeGetStorage(THEME_STORAGE_KEY)) applyTheme({ defaultMode, iconId });
    }, 30000);
  }
  initSiteAudio({ defaultTrack: 'ambient' });
}

export function populateStars(containerId, count = 65) {
  const starsEl = document.getElementById(containerId);
  if (!starsEl) return;
  starsEl.innerHTML = '';
  for (let i = 0; i < count; i++) {
    const s = document.createElement('span');
    s.className = 'star';
    const x = ((i * 73 + 17) % 98) + 1;
    const y = ((i * 41 + 11) % 72) + 2;
    const size = (i % 3) + 1.5;
    const delay = ((i * 0.37) % 4).toFixed(2);
    s.style.cssText = `left:${x}%;top:${y}%;width:${size}px;height:${size}px;animation-delay:${delay}s`;
    starsEl.appendChild(s);
  }
}

export function applyDocumentLang(entry, resolvedCode = null) {
  const isGameplayPage = Boolean(document.getElementById('screen-farm'));
  const actualCode = isGameplayPage
    ? (entry.code === 'vi' ? 'vi' : 'en')
    : (resolvedCode || entry.code);
  document.documentElement.lang = actualCode;
  document.documentElement.dir = (!isGameplayPage && RTL_LANGS.includes(actualCode)) ? 'rtl' : 'ltr';
}

export function initLangPicker({
  onSelect,
  btnId = 'home-lang-btn',
  dropdownId = 'lang-dropdown',
  searchId = 'lang-search',
  listId = 'lang-list',
  labelId = 'current-lang-label',
} = {}) {
  let currentLang = getSavedLangCode();
  const langBtn = document.getElementById(btnId);
  const langDropdown = document.getElementById(dropdownId);
  const langSearch = document.getElementById(searchId);
  const langList = document.getElementById(listId);
  const labelEl = document.getElementById(labelId);

  function syncLabel() {
    const resolved = resolveHomeTranslation(currentLang);
    applyDocumentLang(resolved.entry, resolved.resolvedCode);
    const isGameplayPage = Boolean(document.getElementById('screen-farm'));
    const isOpen = langDropdown ? !langDropdown.classList.contains('hidden') : false;
    if (labelEl) {
      const displayCode = isGameplayPage && resolved.entry.code !== 'vi' ? 'EN' : resolved.entry.code.toUpperCase();
      labelEl.textContent = isOpen
        ? `${resolved.entry.flag} ${resolved.entry.label}`
        : displayCode;
    }
    if (langSearch) langSearch.placeholder = resolved.dict.searchLangPlaceholder;
    return resolved;
  }

  function closeDropdown() {
    if (!langDropdown || !langBtn) return;
    langDropdown.classList.add('hidden');
    langBtn.setAttribute('aria-expanded', 'false');
    syncLabel();
  }

  function renderOptions(filter = '') {
    if (!langList) return;
    const q = filter.trim().toLowerCase();
    const filtered = COUNTRY_LANGUAGES.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.country.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q)
    );
    langList.innerHTML = '';
    filtered.forEach((item) => {
      const isGameplayPage = Boolean(document.getElementById('screen-farm'));
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lang-option ${item.code === currentLang ? 'active' : ''}`;
      btn.setAttribute('role', 'option');
      const partialTag = isGameplayPage && item.code !== 'vi' && item.code !== 'en' ? ' (EN)' : '';
      btn.innerHTML = `<span>${item.flag} <strong>${item.label}${partialTag}</strong></span><span class="muted">${item.country}</span>`;
      btn.onclick = () => {
        currentLang = item.code;
        safeSetStorage(LANG_STORAGE_KEY, currentLang);
        closeDropdown();
        const resolved = syncLabel();
        onSelect?.(currentLang, resolved);
      };
      langList.appendChild(btn);
    });
  }

  function openDropdown() {
    if (!langDropdown || !langBtn) return;
    langDropdown.classList.remove('hidden');
    langBtn.setAttribute('aria-expanded', 'true');
    syncLabel();
    if (langSearch) langSearch.value = '';
    renderOptions('');
    if (langSearch) setTimeout(() => langSearch.focus(), 20);
  }

  if (langBtn && langDropdown) {
    langBtn.onclick = (e) => {
      e.stopPropagation();
      if (langDropdown.classList.contains('hidden')) openDropdown();
      else closeDropdown();
    };
    langDropdown.onclick = (e) => e.stopPropagation();
    if (langSearch) langSearch.oninput = (e) => renderOptions(e.target.value);
    document.addEventListener('click', closeDropdown);
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') closeDropdown();
    });
  }

  syncLabel();
  return {
    getCode: () => currentLang,
    sync: syncLabel,
  };
}

let cachedAutoAnimate = null;
export async function attachAutoAnimate(elementIds = []) {
  try {
    if (!cachedAutoAnimate) {
      const mod = await import('https://cdn.jsdelivr.net/npm/@formkit/auto-animate@0.8.2/index.mjs');
      cachedAutoAnimate = mod.default;
    }
    if (typeof cachedAutoAnimate === 'function') {
      elementIds.forEach((id) => {
        const el = typeof id === 'string' ? document.getElementById(id) : id;
        if (el) cachedAutoAnimate(el);
      });
    }
    return cachedAutoAnimate;
  } catch (_) {
    return null;
  }
}

// =========================================================================
// Shared Dual-Mode Web Audio Engine (Default 'ambient' on all tabs, 'farm' in active gameplay)
// =========================================================================
let _audioCtx = null;
let _audioTimer = null;
let _audioTrack = 'ambient';
let _audioStep = 0;
let _audioInitialized = false;

export function isAudioMuted() {
  return safeGetStorage(AUDIO_MUTE_KEY) === '1';
}

function _ensureAudioCtx() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!_audioCtx) _audioCtx = new AudioCtx();
    if (_audioCtx.state === 'suspended') _audioCtx.resume();
    return _audioCtx;
  } catch (_) {
    return null;
  }
}

function _playNote(freq, dur, type = 'sine', gainVal = 0.028, delay = 0) {
  const ctx = _ensureAudioCtx();
  if (!ctx || isAudioMuted()) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainVal, now + 0.04);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + dur + 0.02);
}

function _tickMusic() {
  if (isAudioMuted() || document.hidden) return;
  if (!_audioCtx || _audioCtx.state !== 'running') return;

  if (_audioTrack === 'farm') {
    // Cozy upbeat farm melody (warm acoustic pentatonic pluck + soft bass)
    const farmMelody = [523.25, 659.25, 783.99, 659.25, 880.0, 783.99, 659.25, 587.33];
    const farmBass = [261.63, 261.63, 196.0, 196.0, 220.0, 220.0, 174.61, 196.0];
    const idx = _audioStep % farmMelody.length;
    _playNote(farmMelody[idx], 0.42, 'triangle', 0.024, 0);
    if (idx % 2 === 0) _playNote(farmBass[idx], 0.72, 'sine', 0.02, 0);
    if (_audioStep % 12 === 7) {
      // Gentle cheerful bird chirp in the farm meadow
      _playNote(1567.98, 0.08, 'sine', 0.012, 0.12);
      _playNote(1975.53, 0.11, 'sine', 0.012, 0.2);
    }
  } else {
    // Default soothing NASA space & Earth ambient pad (for Home, Intro, Data, Guide, Setup, Report)
    const ambientPad = [261.63, 329.63, 392.0, 493.88, 392.0, 329.63, 293.66, 392.0];
    const idx = _audioStep % ambientPad.length;
    _playNote(ambientPad[idx], 1.35, 'sine', 0.022, 0);
    if (idx % 4 === 0) _playNote(ambientPad[idx] / 2, 1.8, 'sine', 0.018, 0.05);
  }
  _audioStep += 1;
}

function _restartMusicLoop() {
  if (_audioTimer) {
    clearInterval(_audioTimer);
    _audioTimer = null;
  }
  if (isAudioMuted()) return;
  const intervalMs = _audioTrack === 'farm' ? 480 : 1250;
  _audioTimer = setInterval(_tickMusic, intervalMs);
}

export function setAudioTrack(track = 'ambient') {
  const next = track === 'farm' ? 'farm' : 'ambient';
  if (_audioTrack === next && _audioTimer) return;
  _audioTrack = next;
  _audioStep = 0;
  _restartMusicLoop();
}

export function playSfx(kind = 'click') {
  if (isAudioMuted()) return;
  if (kind === 'water') {
    _playNote(523.25, 0.12, 'sine', 0.05, 0);
    _playNote(659.25, 0.15, 'sine', 0.05, 0.07);
  } else if (kind === 'radar') {
    _playNote(880, 0.1, 'triangle', 0.04, 0);
    _playNote(1318.5, 0.15, 'triangle', 0.04, 0.06);
  } else if (kind === 'plant') {
    _playNote(392, 0.1, 'sine', 0.045, 0);
    _playNote(493.88, 0.11, 'sine', 0.045, 0.06);
    _playNote(587.33, 0.15, 'sine', 0.045, 0.12);
  } else if (kind === 'harvest') {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => _playNote(f, 0.24, 'triangle', 0.06, i * 0.08));
  } else {
    _playNote(600, 0.08, 'sine', 0.035, 0);
  }
}

export function initSiteAudio({ defaultTrack = 'ambient', buttonId = 'audio-toggle-btn', iconId = 'audio-icon' } = {}) {
  _audioTrack = defaultTrack === 'farm' ? 'farm' : 'ambient';
  const btn = document.getElementById(buttonId);
  const icon = document.getElementById(iconId);

  const syncIcon = () => {
    const muted = isAudioMuted();
    if (icon) icon.textContent = muted ? '🔇' : '🔊';
    if (btn) btn.setAttribute('aria-pressed', muted ? 'false' : 'true');
  };
  syncIcon();

  if (btn) {
    btn.onclick = () => {
      const nextMuted = !isAudioMuted();
      safeSetStorage(AUDIO_MUTE_KEY, nextMuted ? '1' : '0');
      syncIcon();
      if (!nextMuted) {
        _ensureAudioCtx();
        playSfx('plant');
        _restartMusicLoop();
      } else if (_audioTimer) {
        clearInterval(_audioTimer);
        _audioTimer = null;
      }
    };
  }

  if (!_audioInitialized) {
    _audioInitialized = true;
    const unlockOnce = () => {
      if (!isAudioMuted()) {
        _ensureAudioCtx();
        _restartMusicLoop();
      }
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });
    if (!isAudioMuted()) _restartMusicLoop();
  }
}

export function initInteractiveStarfield(canvasId = 'home-starfield-canvas') {
  const sf = document.getElementById(canvasId);
  if (!sf) return;
  const ctx = sf.getContext('2d');
  if (!ctx) return;
  let w = (sf.width = window.innerWidth);
  let h = (sf.height = window.innerHeight);
  const mouse = { x: w * 0.5, y: h * 0.4, vx: 0, vy: 0, active: false };

  const N = 135;
  const nodes = Array.from({ length: N }, () => {
    const bx = Math.random() * w;
    const by = Math.random() * h;
    return {
      x: bx, y: by, bx, by,
      vx: (Math.random() - 0.5) * 0.25,
      vy: (Math.random() - 0.5) * 0.25,
      r: 1.1 + Math.random() * 1.9,
      phase: Math.random() * Math.PI * 2,
    };
  });

  window.addEventListener('resize', () => {
    w = sf.width = window.innerWidth;
    h = sf.height = window.innerHeight;
  });
  window.addEventListener('mousemove', (e) => {
    mouse.vx = e.clientX - mouse.x;
    mouse.vy = e.clientY - mouse.y;
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.active = true;
  });

  let tick = 0;
  function drawStars() {
    tick += 0.02;
    ctx.clearRect(0, 0, w, h);
    const isNight = document.documentElement.getAttribute('data-theme') !== 'day';

    for (let i = 0; i < N; i++) {
      const n = nodes[i];
      n.vx += (n.bx - n.x) * 0.004;
      n.vy += (n.by - n.y) * 0.004;
      if (mouse.active) {
        const dx = n.x - mouse.x;
        const dy = n.y - mouse.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 155 && dist > 1) {
          const force = (1 - dist / 155) * 1.35;
          n.vx += (dx / dist) * force + mouse.vx * 0.015;
          n.vy += (dy / dist) * force + mouse.vy * 0.015;
        }
      }
      n.vx *= 0.92;
      n.vy *= 0.92;
      n.x += n.vx;
      n.y += n.vy;

      const twinkle = 0.55 + 0.45 * Math.sin(tick * 1.8 + n.phase);
      ctx.fillStyle = isNight
        ? `rgba(255, 255, 255, ${(0.85 * twinkle).toFixed(2)})`
        : `rgba(255, 255, 255, ${(0.72 * twinkle).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx.fill();
    }
    mouse.vx *= 0.8;
    mouse.vy *= 0.8;
    requestAnimationFrame(drawStars);
  }
  drawStars();
}
