import { COUNTRY_LANGUAGES, resolveHomeTranslation } from './languages.js?v=20261130i';

export const THEME_STORAGE_KEY = 'farm_with_nasa_theme';
export const LANG_STORAGE_KEY = 'farm_with_nasa_lang';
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
  if (defaultMode === 'auto') {
    setInterval(() => {
      if (!safeGetStorage(THEME_STORAGE_KEY)) applyTheme({ defaultMode, iconId });
    }, 30000);
  }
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

export function applyDocumentLang(entry) {
  document.documentElement.lang = entry.code;
  document.documentElement.dir = RTL_LANGS.includes(entry.code) ? 'rtl' : 'ltr';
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
    applyDocumentLang(resolved.entry);
    const isOpen = langDropdown ? !langDropdown.classList.contains('hidden') : false;
    if (labelEl) {
      labelEl.textContent = isOpen
        ? `${resolved.entry.flag} ${resolved.entry.label}`
        : resolved.entry.code.toUpperCase();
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
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lang-option ${item.code === currentLang ? 'active' : ''}`;
      btn.setAttribute('role', 'option');
      btn.innerHTML = `<span>${item.flag} <strong>${item.label}</strong></span><span class="muted">${item.country}</span>`;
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
