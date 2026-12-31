import i18n from './i18n.js?v=45';
import {
  aggregateDailyTokenCandles,
  calculateCandleViewport,
  calculateCandleViewportYRange,
  calculateMovingAverageTrend,
  calculateMovingAverageViewportTrend,
  formatChartCostLabel,
  getChartDataPointX,
  layoutSessionTrendCostLabels,
} from './chart-utils.js?v=17';
import {
  buildSessionParentIndex,
  compareSessionRows,
  createSessionChatSearch,
  filterEntriesBySessionIdentity,
  matchesSessionIdentity,
  nextSessionSearchDisplayState,
  nextSessionSearchRunState,
  nextSessionSearchSearchedFingerprint,
  normalizeSessionChatText,
  readSessionChatReply,
  sessionIdentityKey,
  sessionChatSearchExcerpt,
  sessionSearchDataFingerprint,
  sessionSearchMatchKey,
} from './session-utils.js?v=13';
import { parseUsageTimestamp } from './time-utils.js?v=1';

// Globals
let tokenChartInstance = null;
let monthlyChartInstance = null;
let pendingUsageImport = null;
let importHistoryAssistant = null;
let setupModalAssistant = null;
let latestAllAgentSetupInfo = null;

const chartPalette = {
  tokenFill: 'rgba(47, 184, 197, 0.24)',
  tokenStroke: '#2fb8c5',
  cacheFill: 'rgba(137, 151, 172, 0.62)',
  cacheStroke: '#8997ac',
  trendFill: 'rgba(246, 190, 79, 0.14)',
  trendStroke: '#f6be4f',
  candleInputFill: 'rgba(47, 184, 197, 0.82)',
  candleOutputFill: 'rgba(167, 139, 250, 0.82)',
  candleCacheFill: 'rgba(246, 190, 79, 0.84)',
  candleUp: '#31d0aa',
  candleDown: '#ff5c8a',
  candleFlat: '#94a3b8',
  candleAverage: '#2d8cff',
};

const chartFontFamily = 'IBM Plex Sans';
const SIDEBAR_STATE_STORAGE_KEY = 'sidebar_state';
const DAILY_CHART_MODE_STORAGE_KEY = 'daily_chart_mode';
const DAILY_CHART_INTERVAL_STORAGE_KEY = 'daily_chart_interval_minutes';
const DAILY_CHART_INTERVALS = [5, 15, 30, 60, 120, 240];
const DAILY_CHART_MA_WINDOW = 5;
const DAILY_CHART_MAX_VISIBLE_CANDLES = 24;
const TREND_COST_ROTATE_SLOT_WIDTH = 26;
const utf8TextEncoder = new TextEncoder();

const initialUrlParams = new URLSearchParams(window.location.search);
const urlChartMode = String(initialUrlParams.get('chart') || '').trim().toLowerCase();
const savedDailyChartMode = localStorage.getItem(DAILY_CHART_MODE_STORAGE_KEY);
let dailyChartMode = ['kline', 'trend'].includes(urlChartMode)
  ? urlChartMode
  : savedDailyChartMode === 'trend' ? 'trend' : 'kline';
const savedDailyChartInterval = Number(localStorage.getItem(DAILY_CHART_INTERVAL_STORAGE_KEY));
let dailyChartIntervalMinutes = DAILY_CHART_INTERVALS.includes(savedDailyChartInterval)
  ? savedDailyChartInterval
  : 60;
let dailyChartViewportStart = 0;
let dailyChartViewportPinnedToLatest = true;
let dailyChartViewportContext = '';

// Cookie helper functions
function setCookie(name, value, days = 365) {
  const date = new Date();
  date.setTime(date.getTime() + (days * 24 * 60 * 60 * 1000));
  const expires = "; expires=" + date.toUTCString();
  document.cookie = name + "=" + encodeURIComponent(value) + expires + "; path=/; SameSite=Strict";
}

function getCookie(name) {
  const nameEQ = name + "=";
  const ca = document.cookie.split(';');
  for(let i = 0; i < ca.length; i++) {
    let c = ca[i];
    while (c.charAt(0) == ' ') c = c.substring(1, c.length);
    if (c.indexOf(nameEQ) == 0) return decodeURIComponent(c.substring(nameEQ.length, c.length));
  }
  return null;
}

const assistantAliasMap = {
  'claude-code': 'claude',
  'claude_code': 'claude',
  'claudecode': 'claude',
  'grok-build': 'grok',
  'grok_build': 'grok',
  'grokbuild': 'grok',
  'pi-coding-agent': 'pi',
  'pi_coding_agent': 'pi',
  'picodingagent': 'pi',
  'oh-my-pi': 'omp',
  'oh_my_pi': 'omp',
  'ohmypi': 'omp',
  'muse-code': 'muse',
  'muse_code': 'muse',
  'musecode': 'muse',
  'code-muse': 'muse',
  'code_muse': 'muse',
  'minimax-code': 'mcode',
  'minimax_code': 'mcode',
  'minimaxcode': 'mcode',
  'mini-max-code': 'mcode',
  'mini_max_code': 'mcode',
};

const assistantMeta = {
  antigravity: {
    logo: '/static/antigravity.webp',
    label: 'Antigravity',
    shortLabel: 'Antigravity',
    alt: 'Antigravity',
    badgeStyle: 'background: rgba(47, 184, 197, 0.13); color: #2fb8c5; border: 1px solid rgba(47, 184, 197, 0.26); display: inline-flex; align-items: center;',
    senderName: 'ANTIGRAVITY',
    highlightColor: '#2fb8c5',
    nameHighlights: ['Antigravity'],
  },
  copilot: {
    logo: '/static/githubcopilot.webp',
    label: 'GitHub Copilot',
    shortLabel: 'Copilot',
    alt: 'Copilot',
    badgeStyle: 'background: rgba(185, 43, 39, 0.15); color: #b92b27; border: 1px solid rgba(185, 43, 39, 0.3); display: inline-flex; align-items: center;',
    senderName: 'COPILOT',
    highlightColor: '#b92b27',
    nameHighlights: ['GitHub Copilot'],
  },
  codex: {
    logo: '/static/codex.webp',
    label: 'Codex',
    shortLabel: 'Codex',
    alt: 'Codex',
    badgeStyle: 'background: rgba(16, 185, 129, 0.15); color: #10b981; border: 1px solid rgba(16, 185, 129, 0.3); display: inline-flex; align-items: center;',
    senderName: 'CODEX',
    highlightColor: '#10b981',
    nameHighlights: ['Codex Desktop', 'Codex CLI'],
  },
  claude: {
    logo: '/static/claude-code-logo.svg',
    label: 'Claude Code',
    shortLabel: 'Claude Code',
    alt: 'Claude Code',
    badgeStyle: 'background: rgba(79, 126, 168, 0.15); color: #7aa7cf; border: 1px solid rgba(79, 126, 168, 0.3); display: inline-flex; align-items: center;',
    senderName: 'CLAUDE CODE',
    highlightColor: '#7aa7cf',
    nameHighlights: ['Claude Code'],
  },
  cursor: {
    logo: '/static/cursor-logo.svg',
    label: 'Cursor',
    shortLabel: 'Cursor',
    alt: 'Cursor',
    badgeStyle: 'background: rgba(139, 92, 246, 0.15); color: #a78bfa; border: 1px solid rgba(139, 92, 246, 0.3); display: inline-flex; align-items: center;',
    senderName: 'CURSOR',
    highlightColor: '#a78bfa',
    nameHighlights: ['Cursor'],
  },
  grok: {
    logo: '/static/grok-logo.svg',
    label: 'Grok Build',
    shortLabel: 'Grok',
    alt: 'Grok Build',
    badgeStyle: 'background: rgba(239, 68, 68, 0.13); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.28); display: inline-flex; align-items: center;',
    senderName: 'GROK BUILD',
    highlightColor: '#f87171',
    nameHighlights: ['Grok Build'],
  },
  pi: {
    logo: '/static/pi-logo.svg',
    label: 'Pi Coding Agent',
    shortLabel: 'Pi',
    alt: 'Pi Coding Agent',
    badgeStyle: 'background: rgba(99, 102, 241, 0.15); color: #818cf8; border: 1px solid rgba(99, 102, 241, 0.3); display: inline-flex; align-items: center;',
    senderName: 'PI',
    highlightColor: '#818cf8',
    nameHighlights: ['Pi coding agent', 'Pi Coding Agent'],
  },
  omp: {
    logo: '/static/omp-logo.svg',
    label: 'OMP',
    shortLabel: 'OMP',
    alt: 'OMP',
    badgeStyle: 'background: rgba(13, 148, 136, 0.15); color: #2dd4bf; border: 1px solid rgba(13, 148, 136, 0.3); display: inline-flex; align-items: center;',
    senderName: 'OMP',
    highlightColor: '#2dd4bf',
    nameHighlights: ['OMP'],
  },
  muse: {
    logo: '/static/favicon-v2.png',
    label: 'Muse Code',
    shortLabel: 'Muse',
    alt: 'Muse Code',
    badgeStyle: 'background: rgba(0, 122, 255, 0.15); color: #3b82f6; border: 1px solid rgba(0, 122, 255, 0.3); display: inline-flex; align-items: center;',
    senderName: 'MUSE',
    highlightColor: '#3b82f6',
    nameHighlights: ['Muse Code'],
  },
  mcode: {
    logo: '/static/mcode-logo.svg',
    label: 'MiniMax Code',
    shortLabel: 'MiniMax Code',
    alt: 'MiniMax Code',
    badgeStyle: 'background: rgba(255, 107, 74, 0.15); color: #ff8a6b; border: 1px solid rgba(255, 107, 74, 0.3); display: inline-flex; align-items: center;',
    senderName: 'MINIMAX CODE',
    highlightColor: '#ff8a6b',
    nameHighlights: ['MiniMax Code'],
  },
};

// 合併本機所有 Agent 的彙總範圍：只用於唯讀報表，不是實際的 Agent 類型，
// 因此不放進 assistantMeta，避免匯入目標或 Session 來源誤把它當成 Agent。
const ALL_ASSISTANTS = 'all';

function normalizeAssistant(rawValue) {
  const normalized = String(rawValue || '').trim().toLowerCase();
  return assistantAliasMap[normalized] || normalized;
}

function isSupportedAssistant(rawValue) {
  const normalized = normalizeAssistant(rawValue);
  return Object.prototype.hasOwnProperty.call(assistantMeta, normalized);
}

function isAllAssistantsScope(rawValue = currentAssistant) {
  return normalizeAssistant(rawValue) === ALL_ASSISTANTS;
}

// 側欄可選取的範圍：單一 Agent 或合併全部 Agent
function isSelectableAssistant(rawValue) {
  return normalizeAssistant(rawValue) === ALL_ASSISTANTS || isSupportedAssistant(rawValue);
}

function getAssistantMeta(rawValue) {
  const normalized = normalizeAssistant(rawValue);
  if (normalized === ALL_ASSISTANTS) {
    const label = t('all_agents_label', ALL_ASSISTANTS);
    return {
      logo: '/static/favicon-v2.png',
      label,
      shortLabel: label,
      alt: label,
      badgeStyle: 'display: inline-flex; align-items: center;',
      senderName: 'ASSISTANT',
    };
  }
  return assistantMeta[normalized] || {
    logo: '/static/favicon-v2.png',
    label: normalized || 'Agent',
    shortLabel: normalized || 'Agent',
    alt: normalized || 'Agent',
    badgeStyle: 'display: inline-flex; align-items: center;',
    senderName: 'ASSISTANT',
  };
}

function getAssistantLogoHtml(rawValue, className = 'badge-logo') {
  const meta = getAssistantMeta(rawValue);
  return `<img class="${className}" src="${meta.logo}" alt="${meta.alt}" />`;
}

function getUrlDateForTab(tab) {
  const urlParams = new URLSearchParams(window.location.search);
  const urlDate = urlParams.get('date');
  if (!urlDate) return null;
  
  if (tab === 'daily') {
    return /^\d{4}-\d{2}-\d{2}$/.test(urlDate) ? urlDate : null;
  } else if (tab === 'monthly') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(urlDate)) {
      return urlDate.substring(0, 7);
    }
    return /^\d{4}-\d{2}$/.test(urlDate) ? urlDate : null;
  } else if (tab === 'yearly') {
    if (/^\d{4}(-\d{2}(-\d{2})?)?$/.test(urlDate)) {
      return urlDate.substring(0, 4);
    }
    return null;
  }
  return urlDate;
}

function updateUrlParams() {
  const url = new URL(window.location.href);
  url.searchParams.set('agent', currentAssistant);
  url.searchParams.set('tab', activeTab);
  url.searchParams.delete('date');
  url.searchParams.delete('start');
  url.searchParams.delete('end');
  url.searchParams.delete('dir');
  url.searchParams.delete('chart');

  if (activeTab === 'daily') {
    const dateSelect = document.getElementById('date-select');
    if (dateSelect && dateSelect.value) {
      url.searchParams.set('date', dateSelect.value);
    }
    // 尚未依 Session 清單比對完成前，保留網址原始的 dir 參數
    if (sessionCwdFilterFromUrl) {
      const rawDir = initialUrlParams.get('dir');
      if (rawDir) url.searchParams.set('dir', rawDir);
    } else if (currentSessionCwdFilter) {
      url.searchParams.set('dir', currentSessionCwdFilter);
    }
    url.searchParams.set('chart', dailyChartMode);
  } else if (activeTab === 'monthly') {
    const monthSelect = document.getElementById('month-select');
    if (monthSelect && monthSelect.value) {
      url.searchParams.set('date', monthSelect.value);
    }
  } else if (activeTab === 'yearly') {
    const yearSelect = document.getElementById('year-select');
    if (yearSelect && yearSelect.value) {
      url.searchParams.set('date', yearSelect.value);
    }
  } else if (activeTab === 'range') {
    const { start, end } = getRangeInputs();
    if (start) url.searchParams.set('start', start);
    if (end) url.searchParams.set('end', end);
  }

  window.history.replaceState(null, '', url.toString());
}

const urlParams = new URLSearchParams(window.location.search);
const urlAgent = urlParams.get('agent');
const savedAgent = isSelectableAssistant(urlAgent) ? urlAgent : getCookie('selected_agent');
let currentAssistant = isSelectableAssistant(savedAgent) ? normalizeAssistant(savedAgent) : 'antigravity';

const urlTab = urlParams.get('tab');
const savedTab = ['daily', 'monthly', 'yearly', 'range'].includes(urlTab) ? urlTab : getCookie('active_tab');
let activeTab = ['daily', 'monthly', 'yearly', 'range'].includes(savedTab) ? savedTab : 'daily'; // 'daily' / 'monthly' / 'yearly' / 'range'
let isEmptyState = false;
let currentChartSessions = [];
let currentMonthlyBreakdown = [];
const SESSION_CHAT_PREFERENCES_KEY = 'session_chat_preferences';
const sessionChatOptions = {
  chatOnly: 'timeline-chat-only',
  tools: 'timeline-tools',
  reasoning: 'timeline-reasoning',
  system: 'timeline-system',
  metadata: 'timeline-metadata',
};
const sessionChat = {
  request: null,
  trigger: null,
  rows: null,
  preferences: Object.fromEntries(Object.keys(sessionChatOptions).map(key => [key, true])),
};
let availableDates = [];
let pricingRules = [];

// Session table sorting state
let currentSessions = [];
let currentSortColumn = 'timestamp'; // Default sorted by starting time
let currentSortDirection = 'desc';  // Default chronological order
let currentSessionSearchContext = '';
let currentSessionSearchDataFingerprint = '';
let currentSessionSearchQuery = '';
let currentSessionSearchMatches = null;
let currentSessionSearchUnavailable = 0;
let currentSessionSearchState = 'idle';
let sessionSearchDebounceTimer = null;
let sessionSearchAbortController = null;
// 搜尋重跑排程狀態：資料變更保留執行中的請求、標記 dirty 待完成後合併
// 成恰好一次重跑（決策見 session-utils 的 nextSessionSearchRunState）。
let sessionSearchRunState = { inFlight: false, dirty: false };
let currentSessionCwdFilter = '';
let currentSessionHomeDir = '';
let sessionCwdFilterFromUrl = false;

// Monthly daily summary sorting state
let monthlyDailySortColumn = 'date';
let monthlyDailySortDirection = 'desc';
let currentMonthlyChartData = [];

// Yearly monthly summary sorting state
let yearlyMonthlySortColumn = 'month';
let yearlyMonthlySortDirection = 'desc';
let currentYearlyBreakdown = [];
let currentYearlyData = null;
let yearlyChartInstance = null;
let currentYearlyChartData = [];

function getUtcDateString(date = new Date()) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function renderSafeMarkdown(markdownText) {
  const rawText = markdownText || '';
  const parsedHtml = typeof marked === 'undefined'
    ? escapeHtml(String(rawText))
    : marked.parse(String(rawText));

  if (typeof DOMPurify === 'undefined') {
    return escapeHtml(String(rawText));
  }

  return DOMPurify.sanitize(parsedHtml);
}

// Live Auto-Refresh State
let liveRefreshTimer = null;
let liveProgressTimer = null;
let secondsRemaining = 10;
let refreshInterval = 10000; // default 10s

// Language / Internationalization (i18n) State
const supportedLocales = ['zh-TW', 'zh-CN', 'en', 'ja', 'ko'];
const localeOptions = ['auto', ...supportedLocales];
const localeLabels = {
  'zh-TW': '繁體中文',
  'zh-CN': '简体中文',
  en: 'English',
  ja: '日本語',
  ko: '한국어',
};
const localeForFormatting = {
  'zh-CN': 'zh-CN',
  'zh-TW': 'zh-TW',
  en: 'en-US',
  ja: 'ja-JP',
  ko: 'ko-KR',
};

function detectBrowserLocale() {
  const languages = Array.isArray(navigator.languages) && navigator.languages.length
    ? navigator.languages
    : [navigator.language || ''];
  for (const language of languages) {
    const normalized = String(language).toLowerCase();
    if (normalized === 'zh-cn' || normalized === 'zh-sg' || normalized.startsWith('zh-cn-') || normalized.startsWith('zh-sg-')) return 'zh-CN';
    if (normalized === 'zh-tw' || normalized === 'zh-hk' || normalized === 'zh-mo' || normalized.startsWith('zh-tw-') || normalized.startsWith('zh-hk-') || normalized.startsWith('zh-mo-')) return 'zh-TW';
    if (normalized === 'en' || normalized.startsWith('en-')) return 'en';
    if (normalized === 'ja' || normalized.startsWith('ja-')) return 'ja';
    if (normalized === 'ko' || normalized.startsWith('ko-')) return 'ko';
  }
  return 'zh-TW';
}

const savedLanguage = localStorage.getItem('lang');
let languagePreference = localeOptions.includes(savedLanguage) ? savedLanguage : 'auto';
let currentLang = languagePreference === 'auto' ? detectBrowserLocale() : languagePreference;
let currentUsageData = null;
let currentMonthlyData = null;
const modelSessionDetailsCache = new Map();
const expandedModelDrilldowns = new Map();
let cachedCodexResets = null;
let isQueryingCodexResets = false;

// 各報表載入請求的序號：快速切換日期/月份/年份時，僅讓最新一次請求的結果生效
let dailyRequestSeq = 0;
let monthlyRequestSeq = 0;
let yearlyRequestSeq = 0;
let monthlyInFlightTarget = null;
let yearlyInFlightTarget = null;

// i18n localization dictionary is now loaded from /static/i18n.js

function t(key, assistant = currentAssistant) {
  const resolvedAssistant = normalizeAssistant(assistant);
  const currentTranslations = i18n[currentLang] || {};
  const fallbackTranslations = i18n['zh-TW'] || {};
  const assistantPrefix = isSelectableAssistant(resolvedAssistant) && !key.startsWith(`${resolvedAssistant}_`)
    ? `${resolvedAssistant}_`
    : '';
  const candidateKeys = assistantPrefix ? [`${assistantPrefix}${key}`, key] : [key];

  for (const candidateKey of candidateKeys) {
    if (currentTranslations[candidateKey] !== undefined) return currentTranslations[candidateKey];
  }
  for (const candidateKey of candidateKeys) {
    if (fallbackTranslations[candidateKey] !== undefined) return fallbackTranslations[candidateKey];
  }
  return key;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Wraps the agent's product name (e.g. "GitHub Copilot", "Grok Build") inside
// a translated string with a colored <span> so it stands out at a glance,
// using each assistant's own brand color from assistantMeta.
function highlightAgentName(text, assistant = currentAssistant) {
  const meta = getAssistantMeta(assistant);
  const terms = meta.nameHighlights;
  const color = meta.highlightColor;
  if (!text || !color || !terms || !terms.length) return text;
  const pattern = new RegExp(terms.map(escapeRegExp).join('|'), 'g');
  return text.replace(pattern, (match) => `<span class="agent-name-highlight" style="color: ${color};">${match}</span>`);
}

function iconMarkup(name, extraClass = '') {
  const classes = ['icon-glyph', `icon-${name}`, extraClass].filter(Boolean).join(' ');
  return `<span class="${classes}" aria-hidden="true"></span>`;
}

function cardIconMarkup(name, extraClass = '') {
  const classes = ['card-icon', extraClass].filter(Boolean).join(' ');
  return `<div class="${classes}">${iconMarkup(name)}</div>`;
}

function setTitleMarkup(iconName, textHtml) {
  const titleEl = document.getElementById('current-date-title');
  if (titleEl) {
    // iconName 為 'sync' 表示資料仍在載入，旋轉圖示置於日期右側以避免文字位移晃動
    const spinner = iconName === 'sync' ? iconMarkup('sync', 'title-sync-icon') : '';
    titleEl.innerHTML = `<span class="title-text">${textHtml}</span>${spinner}`;
  }
}

function clearTitleSpinner() {
  const titleEl = document.getElementById('current-date-title');
  if (titleEl) {
    const syncIcon = titleEl.querySelector('.title-sync-icon');
    if (syncIcon) {
      syncIcon.remove();
    }
  }
}

// =========================================================================
// 視窗載入狀態：切換日期/月份/年份時立即給予回饋，資料抵達後再更新內容
// =========================================================================
function getActiveViewContainer() {
  if (activeTab === 'monthly' || activeTab === 'range') return document.getElementById('monthly-view-container');
  if (activeTab === 'yearly') return document.getElementById('yearly-view-container');
  return document.getElementById('daily-view-container');
}

function showViewLoading(dim = true) {
  // 同一期間重整（即時監控、重新整理按鈕）只靠標題同步圖示提示，不遮蔽內容
  if (!dim) return;
  const overlay = document.getElementById('view-loading-overlay');
  const view = getActiveViewContainer();
  if (view) view.classList.add('is-loading');
  if (overlay) {
    overlay.classList.remove('hidden');
    const label = overlay.querySelector('.view-loading-text');
    if (label) label.textContent = t('loading_data');
  }
}

function hideViewLoading() {
  const overlay = document.getElementById('view-loading-overlay');
  if (overlay) overlay.classList.add('hidden');
  ['daily-view-container', 'monthly-view-container', 'yearly-view-container'].forEach(id => {
    document.getElementById(id)?.classList.remove('is-loading');
  });
}

function updateBrandLogo() {
  const brandLogo = document.getElementById('brand-logo-img');
  if (!brandLogo) return;

  const meta = getAssistantMeta(currentAssistant);
  brandLogo.src = meta.logo;
  brandLogo.alt = meta.alt;
}

function updateLanguageToggle() {
  const langSelect = document.getElementById('lang-select');
  if (!langSelect) return;
  langSelect.value = languagePreference;
  langSelect.setAttribute('aria-label', t('btn_language'));
  langSelect.title = t('btn_language');
  langSelect.innerHTML = localeOptions
    .map(locale => `<option value="${locale}">${locale === 'auto' ? t('language_auto') : localeLabels[locale]}</option>`)
    .join('');
  langSelect.value = languagePreference;
}

function syncSidebarToggleButton() {
  const sidebarToggleBtn = document.getElementById('sidebar-toggle-btn');
  const appContainer = document.querySelector('.app-container');
  if (!sidebarToggleBtn || !appContainer) return;

  const isCollapsed = appContainer.classList.contains('sidebar-collapsed');
  const label = t(isCollapsed ? 'sidebar_toggle_open' : 'sidebar_toggle_collapse');
  sidebarToggleBtn.classList.toggle('is-collapsed', isCollapsed);
  sidebarToggleBtn.title = label;
  sidebarToggleBtn.setAttribute('aria-label', label);
  sidebarToggleBtn.setAttribute('aria-expanded', String(!isCollapsed));
}

function getSavedSidebarState() {
  const state = localStorage.getItem(SIDEBAR_STATE_STORAGE_KEY);
  return state === 'collapsed' || state === 'expanded' ? state : null;
}

function saveSidebarState(isCollapsed) {
  localStorage.setItem(SIDEBAR_STATE_STORAGE_KEY, isCollapsed ? 'collapsed' : 'expanded');
}

function setSidebarCollapsed(isCollapsed, { persist = false } = {}) {
  const appContainer = document.querySelector('.app-container');
  if (!appContainer) return;

  appContainer.classList.toggle('sidebar-collapsed', isCollapsed);
  if (persist) {
    saveSidebarState(isCollapsed);
  }
  syncSidebarToggleButton();
}

function applyInitialSidebarState() {
  const savedState = getSavedSidebarState();
  const shouldCollapse = savedState
    ? savedState === 'collapsed'
    : window.innerWidth <= 1024;
  setSidebarCollapsed(shouldCollapse);
}

function isEditableShortcutTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName.toLowerCase();
  return tagName === 'input'
    || tagName === 'textarea'
    || tagName === 'select'
    || target.isContentEditable;
}

function isSidebarToggleShortcut(event) {
  const hasExactlyOnePrimaryModifier = event.metaKey !== event.ctrlKey;
  return hasExactlyOnePrimaryModifier
    && !event.altKey
    && !event.shiftKey
    && event.key.toLowerCase() === 'b';
}

function isGlobalSearchShortcut(event) {
  const hasExactlyOnePrimaryModifier = event.metaKey !== event.ctrlKey;
  return hasExactlyOnePrimaryModifier
    && !event.altKey
    && !event.shiftKey
    && event.key.toLowerCase() === 'k';
}

function toggleSidebar() {
  const appContainer = document.querySelector('.app-container');
  if (!appContainer) return;
  setSidebarCollapsed(!appContainer.classList.contains('sidebar-collapsed'), { persist: true });
}

const setupModalTitleKeys = {
  all: 'all_agents_setup_title',
  antigravity: 'setup_modal_title',
  copilot: 'copilot_setup_modal_title',
  codex: 'codex_setup_modal_title',
  claude: 'claude_setup_modal_title',
  cursor: 'cursor_setup_modal_title',
  grok: 'grok_setup_modal_title',
  pi: 'pi_setup_modal_title',
  omp: 'omp_setup_modal_title',
  mcode: 'mcode_setup_modal_title',
};

function getSetupModalTitleKey(assistant) {
  return setupModalTitleKeys[assistant] || setupModalTitleKeys.antigravity;
}

function setSetupModalTitle(assistant) {
  const titleH2 = document.getElementById('setup-modal-title');
  if (!titleH2) return;

  const titleKey = getSetupModalTitleKey(assistant);
  titleH2.setAttribute('data-i18n', titleKey);
  titleH2.innerHTML = t(titleKey, assistant);
}

function setSetupModalBody(assistant) {
  const bodyIds = {
    all: 'setup-body-all',
    antigravity: 'setup-body-antigravity',
    copilot: 'setup-body-statusline',
    codex: 'setup-body-codex',
    claude: 'setup-body-claude',
    cursor: 'setup-body-cursor',
    grok: 'setup-body-grok',
    pi: 'setup-body-pi',
    omp: 'setup-body-omp',
    mcode: 'setup-body-mcode',
  };
  const bodyElements = Object.values(bodyIds)
    .filter((bodyId, index, ids) => ids.indexOf(bodyId) === index)
    .map(bodyId => document.getElementById(bodyId))
    .filter(Boolean);
  const selectedBody = document.getElementById(bodyIds[assistant]);

  bodyElements.forEach(body => {
    if (body === selectedBody) {
      body.style.removeProperty('display');
    } else {
      body.style.display = 'none';
    }
  });
}

function updateLanguageUI() {
  document.documentElement.lang = currentLang;
  document.title = t('title');
  document.querySelectorAll('[data-i18n-content]').forEach(el => {
    el.setAttribute('content', t(el.getAttribute('data-i18n-content')));
  });

  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    el.innerHTML = t(key);
  });

  // The header subtitle mentions the active agent's product name; highlight
  // it in that agent's own brand color so it's easy to spot at a glance.
  const headerDescriptionEl = document.querySelector('[data-i18n="header_description"]');
  if (headerDescriptionEl) {
    headerDescriptionEl.innerHTML = highlightAgentName(t('header_description'));
  }

  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    const key = el.getAttribute('data-i18n-title');
    const label = t(key);
    el.title = label;
    if (el.hasAttribute('aria-label')) {
      el.setAttribute('aria-label', label);
    }
  });

  document.querySelectorAll('[data-i18n-aria-label]').forEach(el => {
    const key = el.getAttribute('data-i18n-aria-label');
    el.setAttribute('aria-label', t(key));
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    const key = el.getAttribute('data-i18n-placeholder');
    el.placeholder = t(key);
  });

  document.querySelectorAll('#live-interval option[data-seconds]').forEach(option => {
    option.textContent = `${option.dataset.seconds} ${t('seconds')}`;
  });

  // Specific dynamic text updates
  updateLanguageToggle();

  const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
  updateThemeButton(currentTheme);

  // Update dynamic placeholders/empty state if they are currently displayed
  const emptyContainer = document.getElementById('empty-state-container');
  if (emptyContainer && !emptyContainer.classList.contains('hidden')) {
    if (isEmptyState) {
      toggleEmptyState(true);
    } else if (activeTab === 'daily') {
      const dateSelect = document.getElementById('date-select');
      if (dateSelect && dateSelect.value) showNoDataForDate(dateSelect.value);
    } else if (activeTab === 'monthly') {
      const monthSelect = document.getElementById('month-select');
      if (monthSelect && monthSelect.value) showNoDataForMonth(monthSelect.value);
    } else if (activeTab === 'yearly') {
      const yearSelect = document.getElementById('year-select');
      if (yearSelect && yearSelect.value) showNoDataForYear(yearSelect.value);
    } else if (activeTab === 'range') {
      const { start, end } = getRangeInputs();
      if (isValidRange(start, end)) showNoDataForMonth(`${start}~${end}`);
    }
  }

  ['monthly-stat-input-pct', 'monthly-stat-cache-input-pct', 'monthly-stat-output-pct',
    'yearly-stat-input-pct', 'yearly-stat-output-pct'].forEach(id => {
    const element = document.getElementById(id);
    const percent = element?.textContent.match(/\d+(?:\.\d+)?%/);
    if (element && percent) element.textContent = `${t('ratio_label')}: ${percent[0]}`;
  });

  // Update dynamic brand logo in sidebar
  updateBrandLogo();
  syncSidebarToggleButton();
  updateDailyChartControls();
  updateCodexRateLimit();
}

let startupSyncKnownRevision = null;
let startupSyncRefreshInFlight = false;

async function refreshDashboardAfterSyncAdvance() {
  if (startupSyncRefreshInFlight) return;
  startupSyncRefreshInFlight = true;
  try {
    const dateSelect = document.getElementById('date-select');
    const wasFollowingLatestDate =
      activeTab === 'daily' &&
      !initialUrlParams.get('date') &&
      (!dateSelect?.value ||
        availableDates.length === 0 ||
        dateSelect.value === availableDates[0]);

    if (wasFollowingLatestDate && dateSelect) {
      dateSelect.value = '';
    }

    await fetchDates(wasFollowingLatestDate ? null : dateSelect?.value || null);
    if (activeTab === 'monthly') {
      await reloadMonthlyData();
    } else if (activeTab === 'yearly') {
      await reloadYearlyData();
    } else if (activeTab === 'range') {
      await loadRangeData();
    }
  } catch (error) {
    console.error('背景同步完成後自動刷新失敗', error);
  } finally {
    startupSyncRefreshInFlight = false;
  }
}

async function loadAppVersion() {
  const versionElement = document.getElementById('app-version');

  try {
    const response = await fetch('/api/version', { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(`版本 API 回傳 HTTP ${response.status}`);
    }

    const payload = await response.json();
    const version = typeof payload.version === 'string' ? payload.version.trim() : '';
    if (version && versionElement) {
      versionElement.textContent = `v${version}`;
    }

    const buildDateElement = document.getElementById('app-build-date');
    const buildDateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof payload.build_date === 'string' ? payload.build_date : '');
    if (buildDateElement && buildDateMatch) {
      const [, year, month, day] = buildDateMatch;
      buildDateElement.dateTime = payload.build_date;
      buildDateElement.textContent = `(${Number(year)}/${Number(month)}/${Number(day)})`;
      buildDateElement.hidden = false;
    }

    if (typeof payload.data_revision === 'number') {
      if (startupSyncKnownRevision === null) {
        startupSyncKnownRevision = payload.data_revision;
      } else if (payload.data_revision > startupSyncKnownRevision) {
        startupSyncKnownRevision = payload.data_revision;
        await refreshDashboardAfterSyncAdvance();
      }
    }

    if (payload.syncing || payload.initial_sync_completed === false) {
      window.setTimeout(() => {
        void loadAppVersion();
      }, 2000);
    }
  } catch (error) {
    console.error('無法載入應用程式版本', error);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  void loadAppVersion();
  initApp();
});

// =========================================================================
// App Initialization & Event Listeners
// =========================================================================
function initApp() {
  const dateSelect = document.getElementById('date-select');
  const monthSelect = document.getElementById('month-select');
  const yearSelect = document.getElementById('year-select');
  const sessionSearchInput = document.getElementById('session-search-input');
  const sessionCwdFilter = document.getElementById('session-cwd-filter');
  const sessionDrawer = document.getElementById('timeline-drawer');

  // Live Controls
  const liveToggle = document.getElementById('live-toggle');
  const liveInterval = document.getElementById('live-interval');

  if (sessionSearchInput) {
    sessionSearchInput.addEventListener('input', () => {
      scheduleSessionPromptSearch(sessionSearchInput.value);
    });
  }

  if (sessionCwdFilter) {
    sessionCwdFilter.addEventListener('change', () => {
      currentSessionCwdFilter = sessionCwdFilter.value;
      sessionCwdFilterFromUrl = false;
      sessionCwdFilter.title = sessionCwdFilter.selectedOptions[0]?.textContent
        || t('session_cwd_filter_aria_label');
      updateUrlParams();
      resetDailyChartViewport();
      if (currentUsageData) {
        renderDashboard(currentUsageData);
      } else {
        sortAndRenderSessionTable();
      }
    });
  }

  updatePeriodButtons();

  // Apply initial tab visibility based on restored activeTab
  const dailySelector = document.getElementById('daily-selector-section');
  const monthlySelector = document.getElementById('monthly-selector-section');
  const yearlySelector = document.getElementById('yearly-selector-section');
  const quickStats = document.getElementById('quick-stats-section');
  const dailyView = document.getElementById('daily-view-container');
  const monthlyView = document.getElementById('monthly-view-container');
  const yearlyView = document.getElementById('yearly-view-container');

  if (activeTab === 'daily') {
    dailySelector.classList.remove('hidden');
    monthlySelector.classList.add('hidden');
    if (yearlySelector) yearlySelector.classList.add('hidden');
    if (quickStats) quickStats.classList.remove('hidden');
    
    if (dailyView) dailyView.classList.remove('hidden');
    if (monthlyView) monthlyView.classList.add('hidden');
    if (yearlyView) yearlyView.classList.add('hidden');
  } else if (activeTab === 'monthly') {
    dailySelector.classList.add('hidden');
    monthlySelector.classList.remove('hidden');
    if (yearlySelector) yearlySelector.classList.add('hidden');
    if (quickStats) quickStats.classList.add('hidden');
    
    if (dailyView) dailyView.classList.add('hidden');
    if (monthlyView) monthlyView.classList.remove('hidden');
    if (yearlyView) yearlyView.classList.add('hidden');
  } else if (activeTab === 'range') {
    dailySelector.classList.add('hidden');
    monthlySelector.classList.add('hidden');
    if (yearlySelector) yearlySelector.classList.add('hidden');
    if (quickStats) quickStats.classList.add('hidden');
    document.getElementById('range-selector-section')?.classList.remove('hidden');
    applyMonthlyViewMode('range');

    if (dailyView) dailyView.classList.add('hidden');
    if (monthlyView) monthlyView.classList.remove('hidden');
    if (yearlyView) yearlyView.classList.add('hidden');
  } else if (activeTab === 'yearly') {
    dailySelector.classList.add('hidden');
    monthlySelector.classList.add('hidden');
    if (yearlySelector) yearlySelector.classList.remove('hidden');
    if (quickStats) quickStats.classList.add('hidden');
    
    if (dailyView) dailyView.classList.add('hidden');
    if (monthlyView) monthlyView.classList.add('hidden');
    if (yearlyView) yearlyView.classList.remove('hidden');
  }

  // Set initial live refresh toggle checkbox state based on cookie
  const savedLiveRefresh = getCookie('live_refresh') === 'true';
  if (liveToggle) {
    if (savedLiveRefresh && activeTab === 'daily') {
      liveToggle.checked = true;
    } else {
      liveToggle.checked = false;
    }
  }

  // 監聽助理切換 (單選 Badge)
  const badgeButtons = document.querySelectorAll('.assistant-badge-btn');
  if (badgeButtons.length > 0) {
    // 初始化：找到第一個符合 currentAssistant 的按鈕，或預設第一個
    badgeButtons.forEach(btn => {
      const val = btn.getAttribute('data-value');
      if (normalizeAssistant(val) === currentAssistant) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });
    // 若沒有任何 active（例如 currentAssistant === 'none'），預設第一個實際 Agent（略過「全部 Agent」）
    if (!document.querySelector('.assistant-badge-btn.active')) {
      const fallbackButton = [...badgeButtons].find(button => !isAllAssistantsScope(button.getAttribute('data-value')))
        || badgeButtons[0];
      fallbackButton.classList.add('active');
      currentAssistant = normalizeAssistant(fallbackButton.getAttribute('data-value'));
      setCookie('selected_agent', currentAssistant);
    }
    updateAssistantScopeUI();

    badgeButtons.forEach(btn => {
      btn.addEventListener('click', async () => {
        // 單選：先取消所有，再啟用此按鈕
        badgeButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        const newAssistant = normalizeAssistant(btn.getAttribute('data-value'));
        const assistantChanged = newAssistant !== currentAssistant;
        currentAssistant = newAssistant;
        setCookie('selected_agent', currentAssistant);
        updateUrlParams();
        updateAssistantScopeUI();
        
        updateLanguageUI();
        fetchPricingRules();

        const colHeader = document.getElementById('col-assistant-header');
        if (colHeader) {
          colHeader.classList.add('hidden');
        }

        if (assistantChanged) {
          isEmptyState = false;
          currentUsageData = null;
          currentMonthlyData = null;
          currentYearlyData = null;
          resetMiniStats();
          showViewLoading(true);
        }

        // 切換 agent 時保留目前日期與月份/年份，無資料則顯示提示，不任意倒退
        await fetchDates(null, true, currentAssistant);
        await fetchMonths(null, currentAssistant, true);
        await fetchYears(null, currentAssistant, true);
        if (activeTab === 'range') await loadRangeData(currentAssistant);
      });
    });
  }

  // Language toggle
  const langSelect = document.getElementById('lang-select');
  if (langSelect) {
    updateLanguageToggle();
    langSelect.addEventListener('change', () => {
      languagePreference = localeOptions.includes(langSelect.value) ? langSelect.value : 'auto';
      currentLang = languagePreference === 'auto' ? detectBrowserLocale() : languagePreference;
      localStorage.setItem('lang', languagePreference);
      updateLanguageUI();
      
      if (latestAllAgentSetupInfo && isSetupModalOpen() && isAllAssistantsScope(setupModalAssistant)) {
        renderAllAgentSourceList(latestAllAgentSetupInfo);
      }

      // Re-render currently active view
      if (activeTab === 'daily' && currentUsageData) {
        renderDashboard(currentUsageData);
      } else if (activeTab === 'monthly' && currentMonthlyData) {
        renderMonthlyDashboard(currentMonthlyData);
      } else if (activeTab === 'yearly' && currentYearlyData) {
        renderYearlyDashboard(currentYearlyData);
      } else if (activeTab === 'range' && currentMonthlyData) {
        applyMonthlyViewMode();
        renderMonthlyDashboard(currentMonthlyData);
      }
    });
  }

  // 載入日期清單
  fetchDates();
  // 載入月份清單
  fetchMonths();
  // 載入年份清單
  fetchYears();

  updateLanguageUI();

  document.querySelectorAll('#period-switcher [data-period]').forEach(button => {
    button.addEventListener('click', () => switchTab(button.dataset.period));
  });
  initRangeControls();

  // 監聽日期切換
  dateSelect.addEventListener('change', (e) => {
    if (e.target.value) {
      loadUsageData(e.target.value);
    }
  });

  // 點擊整個輸入框時自動打開小日曆
  dateSelect.addEventListener('click', (e) => {
    if (typeof e.target.showPicker === 'function') {
      try {
        e.target.showPicker();
      } catch (err) {
        console.warn('showPicker not supported or blocked:', err);
      }
    }
  });

  // 快速切換前一天與後一天邏輯
  const adjustDate = async (offset) => {
    const currentDateVal = dateSelect.value;
    if (!currentDateVal) return;
    
    const currentDate = new Date(`${currentDateVal}T00:00:00Z`);
    if (isNaN(currentDate.getTime())) return;
    
    currentDate.setUTCDate(currentDate.getUTCDate() + offset);
    const newDateStr = getUtcDateString(currentDate);
    dateSelect.value = newDateStr;
    await loadUsageData(newDateStr);
  };

  const btnPrevDay = document.getElementById('btn-prev-day');
  if (btnPrevDay) {
    btnPrevDay.addEventListener('click', () => adjustDate(-1));
  }

  const btnNextDay = document.getElementById('btn-next-day');
  if (btnNextDay) {
    btnNextDay.addEventListener('click', () => adjustDate(1));
  }

  // 監聽今日按鈕
  const btnToday = document.getElementById('btn-today');
  if (btnToday) {
    btnToday.addEventListener('click', async () => {
      const todayStr = getUtcDateString();
      if (dateSelect) {
        dateSelect.value = todayStr;
      }
      await loadUsageData(todayStr);
      showNotification(`${t('today_btn')} ${todayStr}`, 'success');
    });
  }

  // 監聽月份切換
  monthSelect.addEventListener('change', (e) => {
    if (e.target.value) {
      loadMonthlyData(e.target.value);
    }
  });

  // 快速切換上個月與下個月邏輯
  const adjustMonth = async (offset) => {
    const currentMonthVal = monthSelect.value;
    if (!currentMonthVal) return;
    
    const parts = currentMonthVal.split('-');
    if (parts.length !== 2) return;
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10);
    
    let targetMonth = month - 1 + offset;
    let targetYear = year + Math.floor(targetMonth / 12);
    targetMonth = (targetMonth % 12 + 12) % 12 + 1;
    
    const newMonthStr = `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
    
    let exists = false;
    for (let i = 0; i < monthSelect.options.length; i++) {
      if (monthSelect.options[i].value === newMonthStr) {
        exists = true;
        break;
      }
    }
    if (!exists) {
      const opt = document.createElement('option');
      opt.value = newMonthStr;
      opt.textContent = newMonthStr;
      let inserted = false;
      for (let i = 0; i < monthSelect.options.length; i++) {
        if (monthSelect.options[i].value < newMonthStr) {
          monthSelect.insertBefore(opt, monthSelect.options[i]);
          inserted = true;
          break;
        }
      }
      if (!inserted) {
        monthSelect.appendChild(opt);
      }
    }
    
    monthSelect.value = newMonthStr;
    await loadMonthlyData(newMonthStr);
  };

  const btnPrevMonth = document.getElementById('btn-prev-month');
  if (btnPrevMonth) {
    btnPrevMonth.addEventListener('click', () => adjustMonth(-1));
  }

  const btnNextMonth = document.getElementById('btn-next-month');
  if (btnNextMonth) {
    btnNextMonth.addEventListener('click', () => adjustMonth(1));
  }

  const btnThisMonth = document.getElementById('btn-this-month');
  if (btnThisMonth) {
    btnThisMonth.addEventListener('click', async () => {
      const now = new Date();
      const thisMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      
      let exists = false;
      for (let i = 0; i < monthSelect.options.length; i++) {
        if (monthSelect.options[i].value === thisMonthStr) {
          exists = true;
          break;
        }
      }
      if (!exists) {
        const opt = document.createElement('option');
        opt.value = thisMonthStr;
        opt.textContent = thisMonthStr;
        let inserted = false;
        for (let i = 0; i < monthSelect.options.length; i++) {
          if (monthSelect.options[i].value < thisMonthStr) {
            monthSelect.insertBefore(opt, monthSelect.options[i]);
            inserted = true;
            break;
          }
        }
        if (!inserted) {
          monthSelect.appendChild(opt);
        }
      }
      monthSelect.value = thisMonthStr;
      await loadMonthlyData(thisMonthStr);
      showNotification(`${t('this_month_btn')} ${thisMonthStr}`, 'success');
    });
  }

  // 監聽重新整理按鈕
  const btnReloadDaily = document.getElementById('btn-reload-daily');
  const btnReloadMonthly = document.getElementById('btn-reload-monthly');

  if (btnReloadDaily) {
    btnReloadDaily.addEventListener('click', async () => {
      btnReloadDaily.classList.add('loading');
      try {
        await reloadDailyData();
        showNotification(t('reload_success'), 'success');
      } catch (err) {
        console.error('Reload failed:', err);
        showNotification(t('reload_failed'), 'error');
      } finally {
        btnReloadDaily.classList.remove('loading');
      }
    });
  }

  if (btnReloadMonthly) {
    btnReloadMonthly.addEventListener('click', async () => {
      btnReloadMonthly.classList.add('loading');
      try {
        await reloadMonthlyData();
        showNotification(t('monthly_reload_success'), 'success');
      } catch (err) {
        console.error('Reload failed:', err);
        showNotification(t('reload_failed'), 'error');
      } finally {
        btnReloadMonthly.classList.remove('loading');
      }
    });
  }

  // 監聽年份切換
  if (yearSelect) {
    yearSelect.addEventListener('change', (e) => {
      if (e.target.value) {
        loadYearlyData(e.target.value);
      }
    });
  }

  // 快速切換上一年與下一年邏輯
  const adjustYear = async (offset) => {
    if (!yearSelect) return;
    const currentYearVal = yearSelect.value;
    if (!currentYearVal) return;
    
    const year = parseInt(currentYearVal, 10);
    const targetYear = year + offset;
    const newYearStr = String(targetYear);
    
    let exists = false;
    for (let i = 0; i < yearSelect.options.length; i++) {
      if (yearSelect.options[i].value === newYearStr) {
        exists = true;
        break;
      }
    }
    if (!exists) {
      const opt = document.createElement('option');
      opt.value = newYearStr;
      opt.textContent = newYearStr;
      let inserted = false;
      for (let i = 0; i < yearSelect.options.length; i++) {
        if (yearSelect.options[i].value < newYearStr) {
          yearSelect.insertBefore(opt, yearSelect.options[i]);
          inserted = true;
          break;
        }
      }
      if (!inserted) {
        yearSelect.appendChild(opt);
      }
    }
    
    yearSelect.value = newYearStr;
    await loadYearlyData(newYearStr);
  };

  const btnPrevYear = document.getElementById('btn-prev-year');
  if (btnPrevYear) {
    btnPrevYear.addEventListener('click', () => adjustYear(-1));
  }

  const btnNextYear = document.getElementById('btn-next-year');
  if (btnNextYear) {
    btnNextYear.addEventListener('click', () => adjustYear(1));
  }

  const btnThisYear = document.getElementById('btn-this-year');
  if (btnThisYear) {
    btnThisYear.addEventListener('click', async () => {
      if (!yearSelect) return;
      const now = new Date();
      const thisYearStr = String(now.getFullYear());
      
      let exists = false;
      for (let i = 0; i < yearSelect.options.length; i++) {
        if (yearSelect.options[i].value === thisYearStr) {
          exists = true;
          break;
        }
      }
      if (!exists) {
        const opt = document.createElement('option');
        opt.value = thisYearStr;
        opt.textContent = thisYearStr;
        let inserted = false;
        for (let i = 0; i < yearSelect.options.length; i++) {
          if (yearSelect.options[i].value < thisYearStr) {
            yearSelect.insertBefore(opt, yearSelect.options[i]);
            inserted = true;
            break;
          }
        }
        if (!inserted) {
          yearSelect.appendChild(opt);
        }
      }
      yearSelect.value = thisYearStr;
      await loadYearlyData(thisYearStr);
      showNotification(`${t('this_year_btn')} ${thisYearStr}`, 'success');
    });
  }

  const btnReloadYearly = document.getElementById('btn-reload-yearly');
  if (btnReloadYearly) {
    btnReloadYearly.addEventListener('click', async () => {
      btnReloadYearly.classList.add('loading');
      try {
        await reloadYearlyData();
        showNotification(t('yearly_reload_success'), 'success');
      } catch (err) {
        console.error('Reload failed:', err);
        showNotification(t('reload_failed'), 'error');
      } finally {
        btnReloadYearly.classList.remove('loading');
      }
    });
  }

  // 監聽手動同步資料庫按鈕
  const btnSyncDb = document.getElementById('btn-sync-db');
  if (btnSyncDb) {
    btnSyncDb.addEventListener('click', async () => {
      btnSyncDb.classList.add('loading');
      btnSyncDb.disabled = true;
      showNotification(t('sync_db_loading'), 'info');
      try {
        const res = await fetch(`/api/${currentAssistant}/sync`);
        if (res.ok) {
          showNotification(t('sync_db_success'), 'success');
          // 重新載入目前頁面的數據
          if (activeTab === 'daily') {
            await reloadDailyData();
          } else if (activeTab === 'monthly') {
            await reloadMonthlyData();
          } else if (activeTab === 'yearly') {
            await reloadYearlyData();
          } else if (activeTab === 'range') {
            await loadRangeData();
          }
          // 同時重新整理可用的日期、月份與年份清單
          await fetchDates();
          await fetchMonths();
          await fetchYears();
        } else {
          let errMsg = res.statusText;
          try {
            const data = await res.json();
            if (data && data.error) errMsg = data.error;
          } catch (_) {}
          showNotification(t('sync_db_failed') + errMsg, 'error');
        }
      } catch (err) {
        console.error('Sync failed:', err);
        showNotification(t('sync_db_failed') + err.message, 'error');
      } finally {
        btnSyncDb.classList.remove('loading');
        btnSyncDb.disabled = false;
      }
    });
  }

  const btnExportUsageDay = document.getElementById('btn-export-usage-day');
  if (btnExportUsageDay) {
    btnExportUsageDay.addEventListener('click', async () => {
      await exportCurrentUsageDay();
    });
  }

  const usageImportInput = document.getElementById('usage-day-import-input');
  const btnImportUsageDay = document.getElementById('btn-import-usage-day');
  if (btnImportUsageDay && usageImportInput) {
    btnImportUsageDay.addEventListener('click', () => usageImportInput.click());
    usageImportInput.addEventListener('change', async (e) => {
      const file = e.target && e.target.files ? e.target.files[0] : null;
      await importUsageDayFromFile(file);
      e.target.value = '';
    });
  }

  const usageImportModal = document.getElementById('usage-import-modal');
  const closeUsageImportModalBtn = document.getElementById('close-usage-import-modal-btn');
  const cancelUsageImportBtn = document.getElementById('cancel-usage-import-btn');
  const confirmUsageImportBtn = document.getElementById('confirm-usage-import-btn');
  const usageImportTarget = document.getElementById('usage-import-target-assistant');
  if (usageImportTarget) {
    usageImportTarget.addEventListener('change', updateUsageImportValidation);
  }
  if (confirmUsageImportBtn) {
    confirmUsageImportBtn.addEventListener('click', executePendingUsageImport);
  }
  [closeUsageImportModalBtn, cancelUsageImportBtn].forEach((button) => {
    if (button) button.addEventListener('click', closeUsageImportModal);
  });
  if (usageImportModal) {
    usageImportModal.addEventListener('click', (event) => {
      if (event.target === usageImportModal) closeUsageImportModal();
    });
  }

  const btnImportHistory = document.getElementById('btn-import-history');
  const importHistoryModal = document.getElementById('usage-import-history-modal');
  const closeImportHistoryBtn = document.getElementById('close-usage-import-history-btn');
  if (btnImportHistory) {
    btnImportHistory.addEventListener('click', openUsageImportHistory);
  }
  if (closeImportHistoryBtn) {
    closeImportHistoryBtn.addEventListener('click', closeUsageImportHistory);
  }
  if (importHistoryModal) {
    importHistoryModal.addEventListener('click', (event) => {
      if (event.target === importHistoryModal) closeUsageImportHistory();
    });
  }
  const importHistoryList = document.getElementById('usage-import-history-list');
  if (importHistoryList) {
    importHistoryList.addEventListener('click', handleImportHistoryAction);
  }
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    closeUsageImportModal();
    closeUsageImportHistory();
  });

  // 監聽 Live 重新整理切換
  liveToggle.addEventListener('change', (e) => {
    toggleLiveRefresh(e.target.checked);
    setCookie('live_refresh', e.target.checked ? 'true' : 'false');
  });

  // 監聽 Live 頻率變更
  liveInterval.addEventListener('change', (e) => {
    refreshInterval = parseInt(e.target.value, 10);
    if (liveToggle.checked) {
      // 重啟計時器
      startLiveRefresh();
    }
  });

  initSessionDrawer(sessionDrawer);
  initHeaderMoreMenu();
  initGlobalSearch();

  // 對話抽屜開啟時，由原生 dialog 處理 Escape。
  window.addEventListener('keydown', (e) => {
    const searchDialog = document.getElementById('global-search-dialog');
    if (isGlobalSearchShortcut(e)) {
      e.preventDefault();
      if (sessionDrawer.open) closeDrawer();
      openGlobalSearchDialog();
      return;
    }
    if (sessionDrawer.open || searchDialog?.open) return;
    if (isSidebarToggleShortcut(e) && !isEditableShortcutTarget(e.target)) {
      e.preventDefault();
      toggleSidebar();
      return;
    }

    if (e.key === 'Escape') {
      const container = document.querySelector('.app-container');
      if (container && window.innerWidth <= 992) {
        setSidebarCollapsed(true, { persist: true });
      }
    }
  });

  // Sidebar Toggle Button
  const sidebarToggleBtn = document.getElementById('sidebar-toggle-btn');
  const appContainer = document.querySelector('.app-container');
  if (sidebarToggleBtn && appContainer) {
    sidebarToggleBtn.addEventListener('click', toggleSidebar);
    applyInitialSidebarState();
  }

  // 自動依視窗大小變化調整收合狀態
  window.addEventListener('resize', () => {
    if (appContainer && window.innerWidth <= 992) {
      setSidebarCollapsed(true);
    }
  });

  // 行動端側選單遮罩與關閉按鈕事件監聽
  const sidebarOverlay = document.getElementById('sidebar-overlay');
  const sidebarCloseBtn = document.getElementById('sidebar-close-btn');

  if (sidebarOverlay && appContainer) {
    sidebarOverlay.addEventListener('click', () => {
      setSidebarCollapsed(true, { persist: true });
    });
  }

  if (sidebarCloseBtn && appContainer) {
    sidebarCloseBtn.addEventListener('click', () => {
      setSidebarCollapsed(true, { persist: true });
    });
  }

  // 初始化深淺色主題切換
  initThemeToggle();

  // 初始化表格欄位排序
  initTableSorting();

  // 初始化單日圖表類型與 K 線時間刻度
  initDailyChartControls();

  // 初始化合併全部 Agent 的分佈表與堆疊圖控制
  initAgentShareControls();

  // 初始化前置設定教學 Modal 與事件
  initSetupGuide();

  // 載入費用標準規則
  fetchPricingRules();
  // 初始化費用標準 Modal 與事件
  initPricingModal();

  // 恢復即時自動刷新狀態 (無提示)
  const savedLiveRefreshOnLoad = getCookie('live_refresh') === 'true';
  if (savedLiveRefreshOnLoad && activeTab === 'daily') {
    toggleLiveRefresh(true, false);
  }
}

// =========================================================================
// Tab 切換邏輯
// =========================================================================
function updatePeriodButtons() {
  document.querySelectorAll('#period-switcher [data-period]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.period === activeTab));
  });
}

function switchTab(tab, options = {}) {
  if (activeTab === tab) return;
  activeTab = tab;
  setCookie('active_tab', tab);
  updatePeriodButtons();
  hideViewLoading();
  clearTitleSpinner();

  if (tab === 'daily') {
    const dateSelect = document.getElementById('date-select');
    if (dateSelect && (!dateSelect.value || !options.preserveDate)) {
      dateSelect.value = getUtcDateString();
    }
  }
  updateUrlParams();
  document.getElementById('range-selector-section')?.classList.toggle('hidden', tab !== 'range');
  applyMonthlyViewMode(tab);
  updateExportButtonForTab();

  updateLanguageUI();

  const dailySelector = document.getElementById('daily-selector-section');
  const monthlySelector = document.getElementById('monthly-selector-section');
  const yearlySelector = document.getElementById('yearly-selector-section');
  const quickStats = document.getElementById('quick-stats-section');
  const dailyView = document.getElementById('daily-view-container');
  const monthlyView = document.getElementById('monthly-view-container');
  const yearlyView = document.getElementById('yearly-view-container');

  const updateVisibility = (activeView) => {
    dailyView.classList.add('hidden');
    monthlyView.classList.add('hidden');
    yearlyView.classList.add('hidden');
    const emptyContainer = document.getElementById('empty-state-container');
    if (isEmptyState) {
      if (emptyContainer) emptyContainer.classList.remove('hidden');
    } else {
      if (emptyContainer) emptyContainer.classList.add('hidden');
      if (activeView) {
        activeView.classList.remove('hidden');
      }
    }
  };

  if (tab === 'daily') {
    dailySelector.classList.remove('hidden');
    monthlySelector.classList.add('hidden');
    if (yearlySelector) yearlySelector.classList.add('hidden');
    quickStats.classList.remove('hidden');
    
    updateVisibility(dailyView);

    // 載入當前日期的數據
    const dateSelect = document.getElementById('date-select');
    if (dateSelect && !dateSelect.value) {
      dateSelect.value = getUtcDateString();
    }
    if (dateSelect && dateSelect.value && availableDates.length > 0) {
      loadUsageData(dateSelect.value);
    } else if (availableDates.length === 0) {
      toggleEmptyState(true, currentAssistant);
    }
  } else if (tab === 'monthly') {
    // 關閉即時自動刷新以節省資源
    const liveToggle = document.getElementById('live-toggle');
    if (liveToggle && liveToggle.checked) {
      liveToggle.checked = false;
      toggleLiveRefresh(false);
      setCookie('live_refresh', 'false');
    }

    dailySelector.classList.add('hidden');
    monthlySelector.classList.remove('hidden');
    if (yearlySelector) yearlySelector.classList.add('hidden');
    quickStats.classList.add('hidden');
    
    updateVisibility(monthlyView);

    // 載入當前月份的數據
    const monthSelect = document.getElementById('month-select');
    if (monthSelect.value) {
      loadMonthlyData(monthSelect.value);
    } else {
      fetchMonths();
    }
  } else if (tab === 'range') {
    // 關閉即時自動刷新以節省資源
    const liveToggle = document.getElementById('live-toggle');
    if (liveToggle && liveToggle.checked) {
      liveToggle.checked = false;
      toggleLiveRefresh(false);
      setCookie('live_refresh', 'false');
    }

    dailySelector.classList.add('hidden');
    monthlySelector.classList.add('hidden');
    if (yearlySelector) yearlySelector.classList.add('hidden');
    quickStats.classList.add('hidden');

    updateVisibility(monthlyView);
    loadRangeData();
  } else if (tab === 'yearly') {
    // 關閉即時自動刷新以節省資源
    const liveToggle = document.getElementById('live-toggle');
    if (liveToggle && liveToggle.checked) {
      liveToggle.checked = false;
      toggleLiveRefresh(false);
      setCookie('live_refresh', 'false');
    }

    dailySelector.classList.add('hidden');
    monthlySelector.classList.add('hidden');
    if (yearlySelector) yearlySelector.classList.remove('hidden');
    quickStats.classList.add('hidden');
    
    updateVisibility(yearlyView);

    // 載入當前年份的數據
    const yearSelect = document.getElementById('year-select');
    if (yearSelect && yearSelect.value) {
      loadYearlyData(yearSelect.value);
    } else {
      fetchYears();
    }
  }
  updateCodexRateLimit();
}

// =========================================================================
// 即時監控自動重新整理 (Live Auto-Refresh)
// =========================================================================
function toggleLiveRefresh(enabled, showToast = true) {
  const panel = document.getElementById('live-settings-panel');
  const dateSelect = document.getElementById('date-select');
  const btnToday = document.getElementById('btn-today');
  const btnPrevDay = document.getElementById('btn-prev-day');
  const btnNextDay = document.getElementById('btn-next-day');

  if (enabled) {
    panel.style.display = 'block';
    dateSelect.disabled = true; // 鎖定日期選擇
    if (btnToday) btnToday.disabled = true; // 鎖定今日按鈕
    if (btnPrevDay) btnPrevDay.disabled = true;
    if (btnNextDay) btnNextDay.disabled = true;

    // 自動切換到當天的日期 (以今天日期進行即時監控)
    const todayStr = getUtcDateString();
    dateSelect.value = todayStr;
    loadUsageData(todayStr);

    startLiveRefresh();
    if (showToast) {
      showNotification(t('live_refresh_enabled'), 'success');
    }
  } else {
    panel.style.display = 'none';
    dateSelect.disabled = false;
    if (btnToday) btnToday.disabled = false;
    if (btnPrevDay) btnPrevDay.disabled = false;
    if (btnNextDay) btnNextDay.disabled = false;

    stopLiveRefresh();
    if (showToast) {
      showNotification(t('live_refresh_disabled'), 'info');
    }
  }
}

function startLiveRefresh() {
  stopLiveRefresh();

  const intervalInput = document.getElementById('live-interval');
  refreshInterval = parseInt(intervalInput.value, 10);

  const statusText = document.getElementById('live-status-text');
  const progressBar = document.getElementById('refresh-progress');
  
  progressBar.style.width = '0%';

  let startTime = Date.now();
  
  // 100ms 進度條更新一次以確保極度順暢
  liveProgressTimer = setInterval(() => {
    let elapsed = Date.now() - startTime;
    let percentage = Math.min((elapsed / refreshInterval) * 100, 100);
    progressBar.style.width = `${percentage}%`;

    let seconds = Math.max(Math.ceil((refreshInterval - elapsed) / 1000), 0);
    statusText.textContent = t('status_monitoring').replace('{sec}', seconds);
  }, 100);

  // 實際刷新 API 的定時器
  liveRefreshTimer = setInterval(async () => {
    // 重設進度條與時間
    startTime = Date.now();
    progressBar.style.width = '0%';

    // 重新載入最新資料
    await refreshLiveData();
  }, refreshInterval);
}

function stopLiveRefresh() {
  if (liveRefreshTimer) {
    clearInterval(liveRefreshTimer);
    liveRefreshTimer = null;
  }
  if (liveProgressTimer) {
    clearInterval(liveProgressTimer);
    liveProgressTimer = null;
  }
  const progressBar = document.getElementById('refresh-progress');
  if (progressBar) progressBar.style.width = '0%';
}

async function refreshLiveData() {
  try {
    const todayStr = getUtcDateString();
    const res = await fetch(`/api/${currentAssistant}/dates`);
    const data = await res.json();
    availableDates = data.dates || [];
    
    const dateSelect = document.getElementById('date-select');
    
    // 更新日曆的最小與最大限制
    if (availableDates.length > 0) {
      dateSelect.min = availableDates[availableDates.length - 1];
    }
    dateSelect.max = todayStr;

    // 即時自動刷新跨日支援：若目前時間已進入新的一天且與當前選擇不同，自動切換
    if (dateSelect.value !== todayStr) {
      console.log(`即時監控跨日切換: ${dateSelect.value} -> ${todayStr}`);
      dateSelect.value = todayStr;
      showNotification(`${t('detected_new_day') || '已跨日，自動切換至新的一天：'}${todayStr}`, 'info');
    }

    // 載入所選日期 (即新的 todayStr) 數據
    await loadUsageData(dateSelect.value);
  } catch (err) {
    console.error('即時刷新失敗:', err);
    const statusText = document.getElementById('live-status-text');
    if (statusText) statusText.textContent = t('status_failed');
  }
}

// =========================================================================
// API 呼叫: 載入日期清單
// =========================================================================
async function fetchDates(selectedDate = null, keepDate = false, assistant = currentAssistant) {
  try {
    const resolvedAssistant = normalizeAssistant(assistant);
    const res = await fetch(`/api/${resolvedAssistant}/dates`);
    const data = await res.json();

    if (currentAssistant !== resolvedAssistant) return;
    
    const dateSelect = document.getElementById('date-select');
    const todayStr = getUtcDateString();
    availableDates = data.dates || [];

    if (availableDates.length === 0) {
      currentUsageData = null;
      currentMonthlyData = null;
      currentYearlyData = null;
      if (dateSelect) {
        dateSelect.value = todayStr;
        dateSelect.min = '';
        dateSelect.max = todayStr;
      }
      toggleEmptyState(true, resolvedAssistant);
      return;
    }

    // 設定日曆最小與最大值
    const oldestDate = availableDates.length > 0 ? availableDates[availableDates.length - 1] : null;
    const newestDate = availableDates.length > 0 ? availableDates[0] : null;
    
    if (oldestDate) dateSelect.min = oldestDate;
    dateSelect.max = todayStr;

    let dateToLoad;
    if (keepDate) {
      // 切換 agent：保留目前日期，不自動跳轉
      dateToLoad = dateSelect.value || todayStr;
      dateSelect.value = dateToLoad;
    } else {
      const urlDate = getUrlDateForTab('daily');
      dateToLoad = selectedDate || urlDate || dateSelect.value;
      if (!dateToLoad || (!selectedDate && !urlDate && !availableDates.includes(dateToLoad))) {
        // 若有啟用即時刷新或目前不在每日分頁，預設為 UTC 今日；否則預設為最新有日誌的日期
        const liveToggle = document.getElementById('live-toggle');
        if ((liveToggle && liveToggle.checked) || activeTab !== 'daily') {
          dateToLoad = todayStr;
        } else {
          dateToLoad = newestDate || todayStr;
        }
      }
      dateSelect.value = dateToLoad;
      toggleEmptyState(false, resolvedAssistant);
    }

    // 依目前分頁載入對應資料：
    // - 日報：載入所選日期（keepDate 時即使不在清單也直接請求，讓後端回 404）
    // - 月/年報：開機時 options 尚未建立，交給 fetchMonths/fetchYears 載入；
    //   清單已存在時（如空狀態的「重新整理」）直接重載當前期間。
    //   不可在此呼叫日報 API，否則網址上的 month/year 參數會被誤當日期請求，
    //   404 後閃現「無資料」蓋掉月/年報畫面
    if (activeTab === 'daily') {
      await loadUsageData(dateToLoad, resolvedAssistant);
    } else if (!keepDate) {
      if (activeTab === 'monthly') {
        const monthSelect = document.getElementById('month-select');
        // HTML 初始的「載入中...」佔位選項代表清單尚未由 fetchMonths 建立，交給開機流程處理
        const monthsPending = monthSelect?.querySelector('option[data-i18n="loading"]');
        if (monthSelect && !monthsPending) {
          const targetMonth = monthSelect.value || getUrlDateForTab('monthly');
          if (targetMonth) {
            // 同一期間已在載入（開機時 fetchMonths 已觸發）就不重複請求
            if (monthlyInFlightTarget !== targetMonth) {
              await loadMonthlyData(targetMonth);
            }
          } else {
            // 先前月份清單為空（如空狀態後重試），重新拉清單並載入
            await fetchMonths();
          }
        }
      } else if (activeTab === 'range') {
        const { start, end } = getRangeInputs();
        // 同一區間已在載入（開機或切換分頁已觸發）就不重複請求
        if (rangeInFlightTarget !== `${start}~${end}`) {
          await loadRangeData(resolvedAssistant);
        }
      } else if (activeTab === 'yearly') {
        const yearSelect = document.getElementById('year-select');
        const yearsPending = yearSelect?.querySelector('option[data-i18n="loading"]');
        if (yearSelect && !yearsPending) {
          const targetYear = yearSelect.value || getUrlDateForTab('yearly');
          if (targetYear) {
            if (yearlyInFlightTarget !== targetYear) {
              await loadYearlyData(targetYear);
            }
          } else {
            await fetchYears();
          }
        }
      }
    }

  } catch (err) {
    console.error('獲取日期清單失敗:', err);
    showNotification(t('server_conn_failed'), 'error');
  }
}

async function reloadDailyData() {
  const dateSelect = document.getElementById('date-select');
  const selectedDate = dateSelect.value;
  resetSessionCwdFilter();
  resetDailyChartViewport();
  if (currentUsageData) renderDashboard(currentUsageData);
  await fetchDates(selectedDate);
}

// =========================================================================
// API 呼叫: 載入當日使用量數據
// =========================================================================
async function loadUsageData(date, assistant = currentAssistant) {
  if (activeTab !== 'daily') return;
  if (!date || date === 'undefined' || date === 'null') {
    return;
  }
  const resolvedAssistant = normalizeAssistant(assistant);
  updateUrlParams();
  const mySeq = ++dailyRequestSeq;
  const isCurrent = () => mySeq === dailyRequestSeq
    && currentAssistant === resolvedAssistant && activeTab === 'daily';
  // 同日期重整（即時監控、重新整理）不遮蔽內容，僅在標題顯示同步圖示
  const dimView = !currentUsageData || currentUsageData.date !== date;
  showViewLoading(dimView);
  try {
    setTitleMarkup('sync', date);

    const res = await fetch(`/api/${resolvedAssistant}/usage/${date}`);
    if (!isCurrent()) return;
    if (res.status === 404) {
      // 顯示「此 Agent 當日無資料」提示畫面，不改變日期
      showNoDataForDate(date, resolvedAssistant);
      await updateCodexRateLimit();
      return;
    }
    
    const data = await res.json();
    if (!isCurrent()) return;
    toggleEmptyState(false, resolvedAssistant);
    renderDashboard(data);
    await updateCodexRateLimit();

  } catch (err) {
    console.error('載入使用量失敗:', err);
    if (isCurrent()) showNotification(t('load_failed'), 'error');
  } finally {
    if (isCurrent()) {
      hideViewLoading();
      clearTitleSpinner();
    }
  }
}

function getCurrentUsagePeriod() {
  if (activeTab === 'monthly') {
    const monthSelect = document.getElementById('month-select');
    if (monthSelect?.value) return { value: monthSelect.value, scope: 'month' };
  } else if (activeTab === 'yearly') {
    const yearSelect = document.getElementById('year-select');
    if (yearSelect?.value) return { value: yearSelect.value, scope: 'year' };
  }

  const dateSelect = document.getElementById('date-select');
  return {
    value: dateSelect && dateSelect.value ? dateSelect.value : getUtcDateString(),
    scope: 'day',
  };
}

function getUsageExportFilename(payload) {
  const safeAssistant = currentAssistant || 'unknown';
  const period = getCurrentUsagePeriod();
  const value = payload?.date || period.value;
  return `token-usage-${safeAssistant}-${value}-${period.scope}-v${payload?.version || 1}.json`;
}

async function exportCurrentUsageDay() {
  if (isAllAssistantsScope() || activeTab === 'range') return;
  const period = getCurrentUsagePeriod();
  const btnExport = document.getElementById('btn-export-usage-day');
  if (btnExport) btnExport.classList.add('loading');

  try {
    const res = await fetch(`/api/${currentAssistant}/usage/${period.value}/export`);
    const payload = await res.json().catch(() => null);

    if (!res.ok) {
      const err = payload && payload.error
        ? payload.error
        : t('export_no_data');
      showNotification(err || t('export_failed').replace('{msg}', `${res.status} ${res.statusText}`), 'error');
      return;
    }
    
    const records = Array.isArray(payload?.records) ? payload.records : [];
    if (records.length === 0) {
      showNotification(t('export_no_data'), 'info');
      return;
    }

    const filename = getUsageExportFilename(payload);
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const downloadUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(downloadUrl);

    showNotification(
      t('usage_exported')
        .replace('{count}', String(records.length))
        .replace('{date}', payload.date || period.value),
      'success'
    );
  } catch (err) {
    console.error('Export failed:', err);
    showNotification(t('export_failed').replace('{msg}', err.message || String(err)), 'error');
  } finally {
    if (btnExport) btnExport.classList.remove('loading');
  }
}

async function importUsageDayFromFile(file) {
  if (isAllAssistantsScope()) return;
  if (!file) {
    showNotification(t('import_no_file'), 'info');
    return;
  }

  try {
    const rawText = await file.text();
    let payload = null;

    try {
      payload = JSON.parse(rawText);
    } catch {
      showNotification(t('import_parse_failed'), 'error');
      return;
    }

    const dateLabel = typeof payload?.date === 'string' && payload.date.trim()
      ? payload.date.trim()
      : t('import_all_dates');
    const records = Array.isArray(payload?.records) ? payload.records : [];
    if (records.length === 0) {
      showNotification(t('import_failed').replace('{msg}', t('import_empty_records')), 'error');
      return;
    }

    let sourceAssistant = null;
    if (
      Object.prototype.hasOwnProperty.call(payload || {}, 'assistant')
      && payload.assistant !== null
      && (typeof payload.assistant !== 'string' || !payload.assistant.trim())
    ) {
      showNotification(
        t('import_failed').replace('{msg}', t('import_invalid_source')),
        'error'
      );
      return;
    }
    if (typeof payload?.assistant === 'string' && payload.assistant.trim()) {
      sourceAssistant = normalizeAssistant(payload.assistant);
      if (!isSupportedAssistant(sourceAssistant)) {
        showNotification(
          t('import_failed').replace(
            '{msg}',
            t('import_unsupported_source').replace('{assistant}', sourceAssistant)
          ),
          'error'
        );
        return;
      }
    }

    pendingUsageImport = {
      fileName: file.name || t('import_unknown_file'),
      records,
      sourceAssistant,
      dateLabel,
    };
    const sourceAssistantElement = document.getElementById('usage-import-source-assistant');
    const fileNameElement = document.getElementById('usage-import-file-name');
    const dateElement = document.getElementById('usage-import-date');
    const recordCountElement = document.getElementById('usage-import-record-count');
    const targetSelect = document.getElementById('usage-import-target-assistant');
    if (sourceAssistantElement) {
      sourceAssistantElement.textContent = sourceAssistant
        ? getAssistantMeta(sourceAssistant).label
        : t('import_unknown_source');
    }
    if (fileNameElement) fileNameElement.textContent = pendingUsageImport.fileName;
    if (dateElement) dateElement.textContent = dateLabel;
    if (recordCountElement) recordCountElement.textContent = String(records.length);
    if (targetSelect) targetSelect.value = '';
    updateUsageImportValidation();
    document.getElementById('usage-import-modal')?.classList.add('active');
    targetSelect?.focus();
  } catch (err) {
    console.error('Import preparation failed:', err);
    showNotification(t('import_failed').replace('{msg}', err.message || String(err)), 'error');
  }
}

function closeUsageImportModal() {
  document.getElementById('usage-import-modal')?.classList.remove('active');
  pendingUsageImport = null;
  const targetSelect = document.getElementById('usage-import-target-assistant');
  if (targetSelect) targetSelect.value = '';
}

function updateUsageImportValidation() {
  const targetSelect = document.getElementById('usage-import-target-assistant');
  const validation = document.getElementById('usage-import-validation');
  const confirmButton = document.getElementById('confirm-usage-import-btn');
  const targetAssistant = normalizeAssistant(targetSelect?.value);

  if (!pendingUsageImport || !isSupportedAssistant(targetAssistant)) {
    if (validation) {
      validation.className = 'usage-import-validation';
      validation.textContent = t('import_select_target_required');
    }
    if (confirmButton) confirmButton.disabled = true;
    return false;
  }

  if (
    pendingUsageImport.sourceAssistant
    && pendingUsageImport.sourceAssistant !== targetAssistant
  ) {
    if (validation) {
      validation.className = 'usage-import-validation is-error';
      validation.textContent = t('import_target_mismatch')
        .replace('{source}', getAssistantMeta(pendingUsageImport.sourceAssistant).label)
        .replace('{target}', getAssistantMeta(targetAssistant).label);
    }
    if (confirmButton) confirmButton.disabled = true;
    return false;
  }

  if (validation) {
    validation.className = 'usage-import-validation is-valid';
    validation.textContent = pendingUsageImport.sourceAssistant
      ? t('import_target_verified').replace('{target}', getAssistantMeta(targetAssistant).label)
      : t('import_legacy_target_verified').replace('{target}', getAssistantMeta(targetAssistant).label);
  }
  if (confirmButton) confirmButton.disabled = false;
  return true;
}

function activateAssistantWithoutReload(assistant) {
  const normalizedAssistant = normalizeAssistant(assistant);
  document.querySelectorAll('.assistant-badge-btn').forEach((button) => {
    button.classList.toggle(
      'active',
      normalizeAssistant(button.getAttribute('data-value')) === normalizedAssistant
    );
  });
  currentAssistant = normalizedAssistant;
  setCookie('selected_agent', currentAssistant);
  updateUrlParams();
  updateLanguageUI();
  fetchPricingRules();
}

async function executePendingUsageImport() {
  if (!pendingUsageImport || !updateUsageImportValidation()) return;

  const pendingImport = pendingUsageImport;
  const targetAssistant = normalizeAssistant(
    document.getElementById('usage-import-target-assistant')?.value
  );
  const importBtn = document.getElementById('btn-import-usage-day');
  const confirmButton = document.getElementById('confirm-usage-import-btn');
  if (importBtn) importBtn.classList.add('loading');
  if (confirmButton) {
    confirmButton.classList.add('loading');
    confirmButton.disabled = true;
  }

  try {
    const res = await fetch(`/api/${targetAssistant}/usage/all/import`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        assistant: pendingImport.sourceAssistant,
        confirmed_assistant: targetAssistant,
        source_file_name: pendingImport.fileName,
        date: pendingImport.dateLabel,
        records: pendingImport.records,
      }),
    });

    const summary = await res.json().catch(() => null);
    if (!res.ok) {
      const err = summary && summary.error
        ? summary.error
        : t('import_failed').replace('{msg}', `${res.status} ${res.statusText}`);
      showNotification(`${err}`, 'error');
      return;
    }

    const imported = summary && typeof summary.imported === 'number' ? summary.imported : 0;
    const total = summary && typeof summary.total === 'number'
      ? summary.total
      : pendingImport.records.length;
    const skipped = summary && typeof summary.skipped_duplicates === 'number' ? summary.skipped_duplicates : 0;
    const conflicts = summary && typeof summary.skipped_conflicts === 'number' ? summary.skipped_conflicts : 0;
    let msg = t('usage_import_success')
      .replace('{imported}', String(imported))
      .replace('{total}', String(total));
    if (skipped > 0) {
      msg = `${msg}; ${t('usage_import_skipped').replace('{skipped}', String(skipped))}`;
    }
    if (conflicts > 0) {
      msg = `${msg}; ${t('usage_import_conflicts').replace('{conflicts}', String(conflicts))}`;
    }
    showNotification(msg, 'success');
    document.getElementById('usage-import-modal')?.classList.remove('active');
    pendingUsageImport = null;

    if (currentAssistant !== targetAssistant) {
      activateAssistantWithoutReload(targetAssistant);
    }
    await fetchDates(null, true);
    await fetchMonths();
    await fetchYears();
    if (activeTab === 'range') await loadRangeData();
  } catch (err) {
    console.error('Import failed:', err);
    showNotification(t('import_failed').replace('{msg}', err.message || String(err)), 'error');
  } finally {
    if (importBtn) importBtn.classList.remove('loading');
    if (confirmButton) confirmButton.classList.remove('loading');
    if (pendingUsageImport) updateUsageImportValidation();
  }
}

function closeUsageImportHistory() {
  document.getElementById('usage-import-history-modal')?.classList.remove('active');
  importHistoryAssistant = null;
}

async function openUsageImportHistory() {
  if (isAllAssistantsScope()) return;
  importHistoryAssistant = currentAssistant;
  const modal = document.getElementById('usage-import-history-modal');
  const description = document.getElementById('usage-import-history-description');
  if (description) {
    description.textContent = t('import_history_description')
      .replace('{assistant}', getAssistantMeta(importHistoryAssistant).label);
  }
  modal?.classList.add('active');
  await loadUsageImportHistory(importHistoryAssistant);
}

async function loadUsageImportHistory(assistant) {
  const list = document.getElementById('usage-import-history-list');
  if (!list) return;
  list.innerHTML = `<div class="usage-import-history-empty">${escapeHtml(t('import_history_loading'))}</div>`;

  try {
    const response = await fetch(`/api/${assistant}/imports`);
    const batches = await response.json().catch(() => null);
    if (!response.ok) {
      const error = batches?.error || `${response.status} ${response.statusText}`;
      throw new Error(error);
    }
    renderUsageImportHistory(Array.isArray(batches) ? batches : [], assistant);
  } catch (error) {
    list.innerHTML = `<div class="usage-import-history-empty">${escapeHtml(
      t('import_history_failed').replace('{msg}', error.message || String(error))
    )}</div>`;
  }
}

function renderUsageImportHistory(batches, assistant) {
  const list = document.getElementById('usage-import-history-list');
  if (!list) return;
  if (batches.length === 0) {
    list.innerHTML = `<div class="usage-import-history-empty">${escapeHtml(t('import_history_empty'))}</div>`;
    return;
  }

  list.innerHTML = batches.map((batch) => {
    const rolledBack = batch?.rolled_back_at != null;
    const fileName = batch?.source_file_name || t('import_unknown_file');
    const sourceAssistant = isSupportedAssistant(batch?.source_assistant)
      ? getAssistantMeta(batch.source_assistant).label
      : t('import_unknown_source');
    const createdAt = Number.isFinite(batch?.created_at)
      ? new Date(batch.created_at * 1000).toLocaleString(currentLang)
      : '—';
    const status = rolledBack ? t('import_status_rolled_back') : t('import_status_active');
    const action = rolledBack || Number(batch?.imported || 0) === 0
      ? ''
      : `<button type="button" class="import-rollback-btn" data-batch-id="${escapeHtml(String(batch.id || ''))}" data-assistant="${escapeHtml(assistant)}">${escapeHtml(t('import_rollback_button'))}</button>`;
    return `
      <article class="usage-import-history-item">
        <div class="usage-import-history-main">
          <div class="usage-import-history-heading">
            <strong title="${escapeHtml(fileName)}">${escapeHtml(fileName)}</strong>
            <span class="usage-import-status${rolledBack ? ' is-rolled-back' : ''}">${escapeHtml(status)}</span>
          </div>
          <div class="usage-import-history-meta">
            ${escapeHtml(sourceAssistant)} · ${escapeHtml(String(batch?.date || '—'))} ·
            ${escapeHtml(t('import_history_counts')
              .replace('{imported}', String(batch?.imported ?? 0))
              .replace('{total}', String(batch?.total ?? 0))
              .replace('{skipped}', String(batch?.skipped_duplicates ?? 0)))}${Number(batch?.skipped_conflicts ?? 0) > 0 ? ` · ${escapeHtml(t('usage_import_conflicts').replace('{conflicts}', String(batch?.skipped_conflicts ?? 0)))}` : ''}<br>
            ${escapeHtml(createdAt)}
            ${rolledBack ? ` · ${escapeHtml(t('import_removed_records').replace('{count}', String(batch?.removed_records ?? 0)))}` : ''}
          </div>
        </div>
        ${action}
      </article>
    `;
  }).join('');
}

async function handleImportHistoryAction(event) {
  const button = event.target.closest('.import-rollback-btn');
  if (!button) return;
  if (button.dataset.confirmed !== 'true') {
    button.dataset.confirmed = 'true';
    button.textContent = t('import_rollback_confirm_button');
    return;
  }

  const batchId = button.dataset.batchId;
  const assistant = normalizeAssistant(button.dataset.assistant);
  if (!batchId || !isSupportedAssistant(assistant)) return;
  button.disabled = true;
  button.classList.add('loading');

  try {
    const response = await fetch(`/api/${assistant}/imports/${encodeURIComponent(batchId)}`, {
      method: 'DELETE',
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(result?.error || `${response.status} ${response.statusText}`);
    }
    showNotification(
      t('import_rollback_success').replace(
        '{count}',
        String(result?.removed_records ?? 0)
      ),
      'success'
    );
    await loadUsageImportHistory(assistant);
    if (currentAssistant === assistant) {
      await fetchDates(null, true);
      await fetchMonths();
      await fetchYears();
      if (activeTab === 'daily') await reloadDailyData();
      if (activeTab === 'monthly') await reloadMonthlyData();
      if (activeTab === 'yearly') await reloadYearlyData();
      if (activeTab === 'range') await loadRangeData();
    }
  } catch (error) {
    showNotification(
      t('import_rollback_failed').replace('{msg}', error.message || String(error)),
      'error'
    );
    button.disabled = false;
    button.classList.remove('loading');
  }
}

function resetMiniStats() {
  const miniSessions = document.getElementById('mini-sessions');
  if (miniSessions) miniSessions.textContent = '-';
  const miniTokens = document.getElementById('mini-tokens');
  if (miniTokens) miniTokens.textContent = '-';
  const miniCache = document.getElementById('mini-cache');
  if (miniCache) miniCache.textContent = `${t('cache_read_label')}: -`;
  const miniCost = document.getElementById('mini-cost');
  if (miniCost) miniCost.textContent = '-';
  const miniDuration = document.getElementById('mini-duration');
  if (miniDuration) miniDuration.textContent = '-';
  const miniRequests = document.getElementById('mini-requests');
  if (miniRequests) miniRequests.textContent = '-';
}

// 顯示「此 Agent 於當日無資料」的提示畫面
function showNoDataForDate(date, assistant = currentAssistant) {
  const resolvedAssistant = normalizeAssistant(assistant);
  const meta = getAssistantMeta(resolvedAssistant);
  const title = t('no_data_for_date', resolvedAssistant)
    .replace('{agent}', meta.label)
    .replace('{date}', date);
  const desc = t('no_data_for_date_desc', resolvedAssistant);
  const logoMarkup = `<div class="card-icon"><img src="${meta.logo}" alt="${meta.alt}" style="width: 56px; height: 56px; object-fit: contain;" /></div>`;

  const emptyContainer = document.getElementById('empty-state-container');
  const dailyView = document.getElementById('daily-view-container');
  const monthlyView = document.getElementById('monthly-view-container');
  const yearlyView = document.getElementById('yearly-view-container');

  isEmptyState = false;
  currentUsageData = null;
  resetMiniStats();

  if (emptyContainer) {
    emptyContainer.classList.remove('hidden');
    emptyContainer.innerHTML = `
      <div class="welcome-setup-card no-agent-card" style="align-items: center; text-align: center;">
        ${logoMarkup}
        <h2>${title}</h2>
        <p style="text-align: center; max-width: 100%;">${desc}</p>
        <div class="action-buttons">
          <button class="primary-btn" id="btn-no-data-setup-guide">${t('btn_empty_setup', resolvedAssistant)}</button>
          <button class="secondary-btn" id="btn-no-data-refresh">${t('btn_empty_refresh', resolvedAssistant)}</button>
        </div>
      </div>
    `;

    const noDataGuideBtn = document.getElementById('btn-no-data-setup-guide');
    if (noDataGuideBtn) {
      noDataGuideBtn.addEventListener('click', () => openSetupModal(resolvedAssistant));
    }

    const noDataRefreshBtn = document.getElementById('btn-no-data-refresh');
    if (noDataRefreshBtn) {
      noDataRefreshBtn.addEventListener('click', async () => {
        noDataRefreshBtn.classList.add('loading');
        try {
          const dateSelect = document.getElementById('date-select');
          if (dateSelect) {
            dateSelect.value = date;
          }
          await fetchDates(null, true, resolvedAssistant);
        } finally {
          noDataRefreshBtn.classList.remove('loading');
        }
      });
    }
  }
  clearTitleSpinner();
  hideViewLoading();
  if (dailyView) dailyView.classList.add('hidden');
  if (monthlyView) monthlyView.classList.add('hidden');
  if (yearlyView) yearlyView.classList.add('hidden');

  // 更新標題
  setTitleMarkup('calendar', date);
}

// 顯示「此 Agent 於當月無資料」的提示畫面
function showNoDataForMonth(month, assistant = currentAssistant) {
  const resolvedAssistant = normalizeAssistant(assistant);
  const meta = getAssistantMeta(resolvedAssistant);
  const title = t('no_data_for_month', resolvedAssistant)
    .replace('{agent}', meta.label)
    .replace('{month}', escapeHtml(month));
  const desc = t('no_data_for_month_desc', resolvedAssistant);
  const logoMarkup = `<div class="card-icon"><img src="${meta.logo}" alt="${meta.alt}" style="width: 56px; height: 56px; object-fit: contain;" /></div>`;

  const emptyContainer = document.getElementById('empty-state-container');
  const dailyView = document.getElementById('daily-view-container');
  const monthlyView = document.getElementById('monthly-view-container');
  const yearlyView = document.getElementById('yearly-view-container');

  isEmptyState = false;
  currentMonthlyData = null;
  resetMiniStats();

  if (emptyContainer) {
    emptyContainer.classList.remove('hidden');
    emptyContainer.innerHTML = `
      <div class="welcome-setup-card no-agent-card" style="align-items: center; text-align: center;">
        ${logoMarkup}
        <h2>${title}</h2>
        <p style="text-align: center; max-width: 100%;">${desc}</p>
        <div class="action-buttons">
          <button class="primary-btn" id="btn-no-data-setup-guide">${t('btn_empty_setup', resolvedAssistant)}</button>
          <button class="secondary-btn" id="btn-no-data-refresh">${t('btn_empty_refresh', resolvedAssistant)}</button>
        </div>
      </div>
    `;

    const noDataGuideBtn = document.getElementById('btn-no-data-setup-guide');
    if (noDataGuideBtn) {
      noDataGuideBtn.addEventListener('click', () => openSetupModal(resolvedAssistant));
    }

    const noDataRefreshBtn = document.getElementById('btn-no-data-refresh');
    if (noDataRefreshBtn) {
      noDataRefreshBtn.addEventListener('click', async () => {
        noDataRefreshBtn.classList.add('loading');
        try {
          if (activeTab === 'range') {
            await loadRangeData(resolvedAssistant);
            return;
          }
          const monthSelect = document.getElementById('month-select');
          if (monthSelect) {
            monthSelect.value = month;
          }
          await fetchMonths(month, resolvedAssistant, true);
        } finally {
          noDataRefreshBtn.classList.remove('loading');
        }
      });
    }
  }
  clearTitleSpinner();
  hideViewLoading();
  if (dailyView) dailyView.classList.add('hidden');
  if (monthlyView) monthlyView.classList.add('hidden');
  if (yearlyView) yearlyView.classList.add('hidden');

  // 更新標題
  setTitleMarkup('calendar', escapeHtml(month));
}

// 顯示「此 Agent 於當年無資料」的提示畫面
function showNoDataForYear(year, assistant = currentAssistant) {
  const resolvedAssistant = normalizeAssistant(assistant);
  const meta = getAssistantMeta(resolvedAssistant);
  const title = t('no_data_for_year', resolvedAssistant)
    .replace('{agent}', meta.label)
    .replace('{year}', year);
  const desc = t('no_data_for_year_desc', resolvedAssistant);
  const logoMarkup = `<div class="card-icon"><img src="${meta.logo}" alt="${meta.alt}" style="width: 56px; height: 56px; object-fit: contain;" /></div>`;

  const emptyContainer = document.getElementById('empty-state-container');
  const dailyView = document.getElementById('daily-view-container');
  const monthlyView = document.getElementById('monthly-view-container');
  const yearlyView = document.getElementById('yearly-view-container');

  isEmptyState = false;
  currentYearlyData = null;
  resetMiniStats();

  if (emptyContainer) {
    emptyContainer.classList.remove('hidden');
    emptyContainer.innerHTML = `
      <div class="welcome-setup-card no-agent-card" style="align-items: center; text-align: center;">
        ${logoMarkup}
        <h2>${title}</h2>
        <p style="text-align: center; max-width: 100%;">${desc}</p>
        <div class="action-buttons">
          <button class="primary-btn" id="btn-no-data-setup-guide">${t('btn_empty_setup', resolvedAssistant)}</button>
          <button class="secondary-btn" id="btn-no-data-refresh">${t('btn_empty_refresh', resolvedAssistant)}</button>
        </div>
      </div>
    `;

    const noDataGuideBtn = document.getElementById('btn-no-data-setup-guide');
    if (noDataGuideBtn) {
      noDataGuideBtn.addEventListener('click', () => openSetupModal(resolvedAssistant));
    }

    const noDataRefreshBtn = document.getElementById('btn-no-data-refresh');
    if (noDataRefreshBtn) {
      noDataRefreshBtn.addEventListener('click', async () => {
        noDataRefreshBtn.classList.add('loading');
        try {
          const yearSelect = document.getElementById('year-select');
          if (yearSelect) {
            yearSelect.value = year;
          }
          await fetchYears(year, resolvedAssistant, true);
        } finally {
          noDataRefreshBtn.classList.remove('loading');
        }
      });
    }
  }
  clearTitleSpinner();
  hideViewLoading();
  if (dailyView) dailyView.classList.add('hidden');
  if (monthlyView) monthlyView.classList.add('hidden');
  if (yearlyView) yearlyView.classList.add('hidden');

  // 更新標題
  setTitleMarkup('calendar', year);
}

// Helpers to render metrics values (handling agent breakdown when multiple agents are active)
function getActiveAgents() {
  const activeAgents = [];
  document.querySelectorAll('.assistant-badge-btn.active').forEach(b => {
    activeAgents.push(normalizeAssistant(b.getAttribute('data-value')));
  });
  return activeAgents;
}

function renderMetricValue(elementId, getValFn, formatFn, sessions, activeAgents) {
  const el = document.getElementById(elementId);
  if (!el) return;
  
  const isMulti = activeAgents.length > 1;
  if (!isMulti) {
    const totalVal = sessions.reduce((sum, s) => sum + getValFn(s), 0);
    el.innerHTML = formatFn(totalVal);
  } else {
    const agentData = {};
    activeAgents.forEach(a => {
      agentData[a] = 0;
    });
    sessions.forEach(s => {
      if (agentData[s.assistant_type] !== undefined) {
        agentData[s.assistant_type] += getValFn(s);
      }
    });
    
    let html = '<div class="stat-value-list">';
    activeAgents.forEach(a => {
      const meta = getAssistantMeta(a);
      let logoUrl = meta.logo;
      let displayName = meta.label;
      html += `
        <div class="stat-value-item">
          <span class="agent-name" title="${displayName}"><img class="badge-logo" src="${logoUrl}" alt="${displayName}" /></span>
          <span class="val">${formatFn(agentData[a])}</span>
        </div>
      `;
    });
    html += '</div>';
    el.innerHTML = html;
  }
}

function renderMonthlyMetricValue(elementId, getValFn, formatFn, agentBreakdown, activeAgents) {
  const el = document.getElementById(elementId);
  if (!el) return;
  
  const isMulti = activeAgents.length > 1;
  if (!isMulti) {
    // Falls back to showing single total summary value
    // Rendered directly in renderMonthlyDashboard
  } else {
    let html = '<div class="stat-value-list">';
    activeAgents.forEach(a => {
      const meta = getAssistantMeta(a);
      let logoUrl = meta.logo;
      let displayName = meta.label;
      
      const val = (agentBreakdown && agentBreakdown[a]) ? getValFn(agentBreakdown[a]) : 0;
      html += `
        <div class="stat-value-item">
          <span class="agent-name" title="${displayName}"><img class="badge-logo" src="${logoUrl}" alt="${displayName}" /></span>
          <span class="val">${formatFn(val)}</span>
        </div>
      `;
    });
    html += '</div>';
    el.innerHTML = html;
  }
}

// =========================================================================
// 合併全部 Agent：用量分佈表、佔比條與依 Agent 堆疊的趨勢圖
// =========================================================================
const AGENT_TREND_METRIC_STORAGE_KEY = 'agent_trend_metric';
const AGENT_TREND_METRICS = ['cost', 'tokens'];
const AGENT_SHARE_VIEWS = ['daily', 'monthly', 'yearly'];
const AGENT_FALLBACK_COLOR = '#94a3b8';
const agentTrendCharts = new Map();
const agentTrendBreakdowns = new Map();
const savedAgentTrendMetric = localStorage.getItem(AGENT_TREND_METRIC_STORAGE_KEY);
let agentTrendMetric = AGENT_TREND_METRICS.includes(savedAgentTrendMetric) ? savedAgentTrendMetric : 'cost';

// 匯出尚不支援自訂區間：在週/區間分頁隱藏匯出鈕，避免靜默匯出單日資料
function updateExportButtonForTab() {
  const btnExport = document.getElementById('btn-export-usage-day');
  if (!btnExport) return;
  btnExport.classList.toggle('hidden', isAllAssistantsScope() || activeTab === 'range');
}

function updateAssistantScopeUI() {
  const isAll = isAllAssistantsScope();
  document.body.classList.toggle('all-agents-scope', isAll);
  // 匯入、匯出與匯入紀錄都必須指定單一 Agent，合併模式下不提供
  ['btn-export-usage-day', 'btn-import-usage-day', 'btn-import-history'].forEach(id => {
    document.getElementById(id)?.classList.toggle('hidden', isAll);
  });
  updateExportButtonForTab();
  AGENT_SHARE_VIEWS.forEach(view => {
    document.getElementById(`${view}-agent-share-section`)?.classList.toggle('hidden', !isAll);
  });
  if (!isAll) {
    agentTrendCharts.forEach(chart => chart.destroy());
    agentTrendCharts.clear();
    agentTrendBreakdowns.clear();
  }
}

function colorWithAlpha(hexColor, alpha) {
  const match = /^#([0-9a-f]{6})$/i.exec(String(hexColor || ''));
  if (!match) return `rgba(148, 163, 184, ${alpha})`;
  const value = parseInt(match[1], 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

function getAgentColor(assistant) {
  return getAssistantMeta(assistant).highlightColor || AGENT_FALLBACK_COLOR;
}

function createAgentShareRow(assistant) {
  return { assistant, sessions: 0, input: 0, output: 0, cache: 0, tokens: 0, cost: 0 };
}

function sortAgentShareRows(rows) {
  return rows.sort((left, right) => (
    right.cost - left.cost
    || right.tokens - left.tokens
    || left.assistant.localeCompare(right.assistant)
  ));
}

// 每日：由（套用 CWD 篩選後的）Session 在前端彙總，確保與指標卡片數字一致
function buildAgentShareRowsFromSessions(sessions) {
  const rows = new Map();
  (Array.isArray(sessions) ? sessions : []).forEach(session => {
    const assistant = normalizeAssistant(session.assistant_type);
    if (!rows.has(assistant)) rows.set(assistant, createAgentShareRow(assistant));
    const row = rows.get(assistant);
    row.sessions += 1;
    row.input += Number(session.total_input_tokens) || 0;
    row.output += Number(session.total_output_tokens) || 0;
    row.cache += Number(session.total_cache_read_tokens) || 0;
    row.tokens += Number(session.total_tokens) || 0;
    row.cost += Number(session.cost_usd) || 0;
  });
  return sortAgentShareRows([...rows.values()]);
}

// 月度／年度：使用後端 agent_breakdown（以完整 Session 計價，合計等於期間總覽）
function buildAgentShareRowsFromBreakdown(agentBreakdown) {
  if (!agentBreakdown || typeof agentBreakdown !== 'object') return [];
  return sortAgentShareRows(Object.entries(agentBreakdown).map(([assistant, usage]) => ({
    assistant: normalizeAssistant(assistant),
    sessions: Number(usage?.total_sessions) || 0,
    input: Number(usage?.total_input_tokens) || 0,
    output: Number(usage?.total_output_tokens) || 0,
    cache: Number(usage?.total_cache_read_tokens) || 0,
    tokens: Number(usage?.total_tokens) || 0,
    cost: Number(usage?.total_cost_usd) || 0,
  })));
}

// 非零但極小的佔比顯示為 <0.01%，避免與完全沒有用量的 0.00% 混淆
function formatSharePercent(part, total) {
  const value = Number(part) || 0;
  const denominator = Number(total) || 0;
  if (value > 0 && denominator > 0 && (value / denominator) * 100 < 0.01) return '<0.01%';
  return calculatePercentage(value, denominator);
}

// 圖表座標軸使用精簡金額（$8k），詳細金額仍由 tooltip 以 formatCost 呈現
function formatCompactCost(value) {
  const amount = Number(value) || 0;
  if (Math.abs(amount) >= 1000) {
    const thousands = amount / 1000;
    return `$${Number.isInteger(thousands) ? thousands.toFixed(0) : thousands.toFixed(1)}k`;
  }
  return `$${Number.isInteger(amount) ? amount.toFixed(0) : amount.toFixed(2)}`;
}

function renderAgentShareMeter(value, total, color) {
  const width = total > 0 ? Math.min(100, Math.max(0, (value / total) * 100)) : 0;
  return `
    <div class="agent-share-meter">
      <span class="agent-share-meter-track" aria-hidden="true"><span class="agent-share-meter-fill" style="width: ${width.toFixed(2)}%; background: ${color};"></span></span>
      <span class="agent-share-meter-value">${formatSharePercent(value, total)}</span>
    </div>`;
}

function renderAgentShareStrip(strip, rows, totals) {
  if (!strip) return;
  // 佔比條以費用為主；全部費用為 0（例如模型尚未定價）時改用 Token 佔比
  const metricKey = totals.cost > 0 ? 'cost' : 'tokens';
  const metricTotal = totals[metricKey];
  const parts = rows
    .filter(row => row[metricKey] > 0)
    .map(row => ({
      row,
      meta: getAssistantMeta(row.assistant),
      color: getAgentColor(row.assistant),
      share: metricTotal > 0 ? (row[metricKey] / metricTotal) * 100 : 0,
      label: formatSharePercent(row[metricKey], metricTotal),
    }));
  if (!parts.length) {
    strip.classList.add('hidden');
    strip.innerHTML = '';
    strip.removeAttribute('aria-label');
    return;
  }

  const title = t(metricKey === 'cost' ? 'agent_share_cost_col' : 'agent_share_token_col');
  strip.classList.remove('hidden');
  strip.setAttribute('aria-label', `${title}: ${parts.map(part => `${part.meta.label} ${part.label}`).join(', ')}`);
  strip.innerHTML = `
    <div class="agent-share-strip-track" aria-hidden="true">
      ${parts.map(part => `<span class="agent-share-segment" style="flex-grow: ${part.share.toFixed(4)}; background: ${colorWithAlpha(part.color, 0.82)};" title="${escapeHtml(`${part.meta.label} ${part.label}`)}"></span>`).join('')}
    </div>
    <ul class="agent-share-legend" aria-hidden="true">
      <li class="agent-share-legend-title">${escapeHtml(title)}</li>
      ${parts.map(part => `
        <li class="agent-share-legend-item">
          <span class="agent-share-legend-dot" style="background: ${part.color};"></span>
          <span class="agent-share-legend-name">${escapeHtml(part.meta.shortLabel)}</span>
          <span class="agent-share-legend-value">${escapeHtml(part.label)}</span>
        </li>`).join('')}
    </ul>`;
}

function renderAgentShareSection(viewKey, rows) {
  const section = document.getElementById(`${viewKey}-agent-share-section`);
  if (!section) return;
  if (!isAllAssistantsScope()) {
    section.classList.add('hidden');
    return;
  }
  section.classList.remove('hidden');

  const tbody = document.getElementById(`${viewKey}-agent-share-body`);
  const tfoot = document.getElementById(`${viewKey}-agent-share-foot`);
  const countEl = document.getElementById(`${viewKey}-agent-share-count`);
  const totals = rows.reduce((sum, row) => {
    ['sessions', 'input', 'output', 'cache', 'tokens', 'cost'].forEach(key => {
      sum[key] += row[key];
    });
    return sum;
  }, createAgentShareRow(ALL_ASSISTANTS));

  if (countEl) countEl.textContent = t('agent_share_count').replace('{count}', String(rows.length));
  renderAgentShareStrip(document.getElementById(`${viewKey}-agent-share-strip`), rows, totals);
  if (!tbody || !tfoot) return;

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="placeholder-text">${escapeHtml(t('agent_share_empty'))}</td></tr>`;
    tfoot.innerHTML = '';
    return;
  }

  tbody.innerHTML = rows.map(row => {
    const meta = getAssistantMeta(row.assistant);
    const color = getAgentColor(row.assistant);
    const canOpen = isSupportedAssistant(row.assistant);
    const nameContent = `<img class="badge-logo" src="${escapeHtml(meta.logo)}" alt="" /><span class="agent-share-name-text">${escapeHtml(meta.label)}</span>`;
    const openLabel = t('agent_share_open').replace('{agent}', meta.label);
    const nameCell = canOpen
      ? `<button type="button" class="agent-share-link" title="${escapeHtml(openLabel)}" aria-label="${escapeHtml(openLabel)}">${nameContent}</button>`
      : `<span class="agent-share-link is-static">${nameContent}</span>`;
    return `
      <tr class="agent-share-row${canOpen ? ' is-openable' : ''}" data-assistant="${escapeHtml(row.assistant)}">
        <td>${nameCell}</td>
        <td class="numeric">${formatNumber(row.sessions)}</td>
        <td class="numeric">${formatToken(row.input)}</td>
        <td class="numeric">${formatToken(row.output)}</td>
        <td class="numeric">${formatToken(row.cache)}</td>
        <td class="numeric agent-share-strong">${formatToken(row.tokens)}</td>
        <td>${renderAgentShareMeter(row.tokens, totals.tokens, color)}</td>
        <td class="numeric agent-share-cost">${formatCost(row.cost)}</td>
        <td>${renderAgentShareMeter(row.cost, totals.cost, color)}</td>
      </tr>`;
  }).join('');

  tfoot.innerHTML = `
    <tr class="agent-share-total">
      <th scope="row">${escapeHtml(t('agent_share_total_row'))}</th>
      <td class="numeric">${formatNumber(totals.sessions)}</td>
      <td class="numeric">${formatToken(totals.input)}</td>
      <td class="numeric">${formatToken(totals.output)}</td>
      <td class="numeric">${formatToken(totals.cache)}</td>
      <td class="numeric agent-share-strong">${formatToken(totals.tokens)}</td>
      <td></td>
      <td class="numeric agent-share-cost">${formatCost(totals.cost)}</td>
      <td></td>
    </tr>`;
}

// 由合併模式的分佈表跳到單一 Agent，沿用目前的每日／月度／年度與期間
function openAssistantFromAllScope(assistant) {
  const normalized = normalizeAssistant(assistant);
  if (!isSupportedAssistant(normalized)) return;
  const badge = [...document.querySelectorAll('.assistant-badge-btn')]
    .find(button => normalizeAssistant(button.getAttribute('data-value')) === normalized);
  badge?.click();
}

function formatAgentTrendValue(value) {
  return agentTrendMetric === 'cost' ? formatCost(value) : formatToken(value);
}

function updateAgentTrendMetricButtons() {
  document.querySelectorAll('[data-agent-metric]').forEach(button => {
    const isActive = button.dataset.agentMetric === agentTrendMetric;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  });
}

function setAgentTrendMetric(metric) {
  if (!AGENT_TREND_METRICS.includes(metric) || metric === agentTrendMetric) return;
  agentTrendMetric = metric;
  localStorage.setItem(AGENT_TREND_METRIC_STORAGE_KEY, metric);
  updateAgentTrendMetricButtons();
  agentTrendBreakdowns.forEach((breakdown, viewKey) => renderAgentTrendChart(viewKey, breakdown));
}

function initAgentShareControls() {
  AGENT_SHARE_VIEWS.forEach(view => {
    const tbody = document.getElementById(`${view}-agent-share-body`);
    if (!tbody) return;
    tbody.addEventListener('click', event => {
      const row = event.target.closest('tr.agent-share-row.is-openable');
      if (row && tbody.contains(row)) openAssistantFromAllScope(row.dataset.assistant);
    });
  });
  document.querySelectorAll('[data-agent-metric]').forEach(button => {
    button.addEventListener('click', () => setAgentTrendMetric(button.dataset.agentMetric));
  });
  updateAgentTrendMetricButtons();
}

function renderAgentTrendChart(viewKey, breakdown) {
  const isMonthly = viewKey === 'monthly';
  const labelKey = isMonthly ? 'date' : 'month';
  // 同一份 breakdown 陣列會被月／年彙總表原地排序，因此保存副本並自行依時間升冪排列
  const buckets = (Array.isArray(breakdown) ? [...breakdown] : [])
    .sort((left, right) => String(left[labelKey] || '').localeCompare(String(right[labelKey] || '')));
  agentTrendBreakdowns.set(viewKey, buckets);
  const canvas = document.getElementById(`${viewKey}AgentTrendChart`);
  if (!canvas || typeof Chart === 'undefined' || !isAllAssistantsScope()) return;

  const valueKey = agentTrendMetric === 'cost' ? 'cost_usd' : 'total_tokens';
  // Agent 名稱來自本機日誌，一律以 Map 查詢，避免與物件原型屬性碰撞
  const bucketAgents = buckets.map(bucket => new Map(
    Object.entries(bucket.agents || {}).map(([assistant, usage]) => [
      normalizeAssistant(assistant),
      Number(usage?.[valueKey]) || 0,
    ])
  ));
  const periodTotals = new Map();
  bucketAgents.forEach(agents => {
    agents.forEach((value, assistant) => {
      periodTotals.set(assistant, (periodTotals.get(assistant) || 0) + value);
    });
  });
  // 期間用量最大的 Agent 放在最底層，較容易比較堆疊高度
  const assistants = [...periodTotals.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([assistant]) => assistant);
  const datasets = assistants.map(assistant => {
    const color = getAgentColor(assistant);
    return {
      label: getAssistantMeta(assistant).label,
      data: bucketAgents.map(agents => agents.get(assistant) || 0),
      backgroundColor: colorWithAlpha(color, 0.72),
      borderColor: color,
      borderWidth: 1,
      borderRadius: 3,
      stack: 'agents',
      barPercentage: 0.82,
      categoryPercentage: 0.9,
    };
  });
  const labels = buckets.map(bucket => (
    isMonthly ? String(bucket.date || '').substring(5) : String(bucket.month || '')
  ));

  agentTrendCharts.get(viewKey)?.destroy();
  const chart = new Chart(canvas, {
    type: 'bar',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? false : undefined,
      interaction: { mode: 'index', intersect: false },
      onClick: (event, elements) => {
        const index = elements?.[0]?.index;
        const bucket = Number.isInteger(index) ? agentTrendBreakdowns.get(viewKey)?.[index] : null;
        if (!bucket) return;
        if (isMonthly) {
          switchToDailyDate(bucket.date);
        } else if (bucket.month) {
          switchToMonthlyMonth(bucket.month);
        }
      },
      onHover: (event, activeElements) => {
        canvas.style.cursor = activeElements.length ? 'pointer' : 'default';
      },
      plugins: {
        legend: {
          position: 'top',
          labels: {
            color: '#94a3b8',
            boxWidth: 12,
            font: { family: chartFontFamily, size: 12 },
          },
        },
        tooltip: {
          backgroundColor: 'rgba(15, 23, 42, 0.92)',
          borderColor: 'rgba(255, 255, 255, 0.08)',
          borderWidth: 1,
          titleColor: chartPalette.tokenStroke,
          titleFont: { size: 14, weight: 'bold' },
          bodyFont: { size: 13 },
          footerFont: { size: 13 },
          padding: 12,
          cornerRadius: 8,
          filter: item => item.parsed.y > 0,
          itemSort: (left, right) => right.parsed.y - left.parsed.y,
          callbacks: {
            label: context => `${context.dataset.label}: ${formatAgentTrendValue(context.parsed.y)}`,
            footer: items => `${t('agent_share_total_row')}: ${formatAgentTrendValue(
              items.reduce((sum, item) => sum + item.parsed.y, 0)
            )}`,
          },
        },
      },
      scales: {
        x: {
          stacked: true,
          grid: { display: false },
          ticks: { color: '#94a3b8', font: { size: 11 } },
        },
        y: {
          stacked: true,
          beginAtZero: true,
          grid: { color: 'rgba(255, 255, 255, 0.04)' },
          ticks: {
            color: '#94a3b8',
            font: { size: 11 },
            callback: value => (agentTrendMetric === 'cost' ? formatCompactCost(value) : formatToken(value)),
          },
          title: {
            display: true,
            text: t(agentTrendMetric === 'cost' ? 'col_cost' : 'col_total'),
            color: '#94a3b8',
            font: { size: 11 },
          },
        },
      },
    },
  });
  agentTrendCharts.set(viewKey, chart);
  updateChartsTheme(document.documentElement.getAttribute('data-theme') || 'dark');
}

// =========================================================================
// 渲染主看板數據
// =========================================================================
function renderDashboard(data) {
  currentUsageData = data;
  const { date, home_dir: homeDir } = data;
  const allSessions = Array.isArray(data.sessions) ? data.sessions : [];
  currentSessionHomeDir = typeof homeDir === 'string' ? homeDir : currentSessionHomeDir;
  const nextSearchContext = `${currentAssistant}:${date}`;
  if (nextSearchContext !== currentSessionSearchContext) {
    resetSessionPromptSearch();
    // 從網址帶入的工作目錄篩選需跨日期切換保留，待下方依實際 Session 清單比對
    const urlDirRaw = initialUrlParams.get('dir');
    const pendingUrlDirKey = resolveSessionCwdMatchKeyFromUrl(urlDirRaw, currentSessionHomeDir)?.directKey || null;
    resetSessionCwdFilter();
    if (pendingUrlDirKey) {
      currentSessionCwdFilter = pendingUrlDirKey;
      sessionCwdFilterFromUrl = true;
    }
    currentSessionSearchContext = nextSearchContext;
  }
  const rawUsageEntryCount = Array.isArray(data.raw_entries) ? data.raw_entries.length : 0;
  const nextSearchFingerprint = sessionSearchDataFingerprint(allSessions, rawUsageEntryCount);
  const shouldRefreshSearch = currentSessionSearchQuery
    && nextSearchFingerprint !== currentSessionSearchDataFingerprint;
  // 「已搜尋」指紋記錄維持在 render（先記後搜是同資料重複渲染不重跑的
  // dedupe 基準）；搜尋失敗時由 executeSessionPromptSearch 的 catch 經純
  // 函式失效成 ''，讓下次資料刷新視為未搜尋而重試（comment 4434003880）。
  currentSessionSearchDataFingerprint = nextSessionSearchSearchedFingerprint(
    currentSessionSearchDataFingerprint,
    { type: 'searched', fingerprint: nextSearchFingerprint },
  );
  currentSessions = [...allSessions];
  // 每次 master sessions 更新即預建父層／根節點索引（無篩選時下游建樹
  // 直接重用；衍生陣列由呼叫端重建，見 sessionParentIndexFor）。
  sessionParentIndexFor(currentSessions);
  updateSessionCwdFilterOptions(currentSessions);
  if (activeTab === 'daily') {
    updateUrlParams();
  }

  const dailyViewData = buildDailyViewData(data);
  const { summary, sessions, models } = dailyViewData;

  // 1. 更新標題
  setTitleMarkup('calendar', date);

  // 2. 更新側邊欄指標卡片
  document.getElementById('mini-sessions').textContent = summary.total_sessions;
  document.getElementById('mini-tokens').textContent = formatToken(summary.total_tokens);
  document.getElementById('mini-cache').textContent = `${t('cache_read_label')}: ${formatToken(summary.total_cache_read_tokens)}`;
  document.getElementById('mini-cost').textContent = formatCost(summary.total_cost_usd || 0);
  document.getElementById('mini-duration').textContent = formatDuration(summary.total_duration_ms);
  document.getElementById('mini-requests').textContent = summary.total_requests;

  // 3. 更新主看板 Metric Cards
  const activeAgents = getActiveAgents();
  const isMulti = activeAgents.length > 1;
  const inputTokens = summary.total_input_tokens || 0;
  const cacheReadTokens = summary.total_cache_read_tokens || 0;
  const reasoningTokens = summary.total_reasoning_tokens || 0;

  if (!isMulti) {
    document.getElementById('stat-total-tokens').textContent = formatToken(summary.total_tokens);
    document.getElementById('stat-input-tokens').textContent = formatToken(inputTokens);
    document.getElementById('stat-cache-read-tokens').textContent = formatToken(cacheReadTokens);
    document.getElementById('stat-output-tokens').textContent = formatToken(summary.total_output_tokens);
    document.getElementById('stat-total-cost').textContent = formatCost(summary.total_cost_usd || 0);
  } else {
    renderMetricValue('stat-total-tokens', s => s.total_tokens, formatToken, sessions, activeAgents);
    renderMetricValue('stat-input-tokens', s => s.total_input_tokens || 0, formatToken, sessions, activeAgents);
    renderMetricValue('stat-cache-read-tokens', s => s.total_cache_read_tokens || 0, formatToken, sessions, activeAgents);
    renderMetricValue('stat-output-tokens', s => s.total_output_tokens, formatToken, sessions, activeAgents);
    renderMetricValue('stat-total-cost', s => s.cost_usd || 0, formatCost, sessions, activeAgents);
  }

  const statInputReasoning = document.getElementById('stat-input-reasoning');
  const statInputLabel = document.getElementById('stat-input-label');
  const statInputTokens = document.getElementById('stat-input-tokens');
  const statCacheReadLabel = document.getElementById('stat-cache-read-label');
  const statCacheWrite = document.getElementById('stat-cache-write');
  const statOutputLabel = document.getElementById('stat-output-label');
  const inputPercent = calculatePercentage(inputTokens, summary.total_tokens);
  const cacheReadPercent = calculatePercentage(cacheReadTokens, summary.total_tokens);
  const outputPercent = calculatePercentage(summary.total_output_tokens || 0, summary.total_tokens);
  const reasoningPercent = calculatePercentage(reasoningTokens, summary.total_tokens);

  if (statInputLabel) {
    const inputTooltip = t('input_tokens_percentage_formula')
      .replace('{input}', formatNumber(inputTokens))
      .replace('{total}', formatNumber(summary.total_tokens || 0))
      .replace('{percent}', inputPercent);
    statInputLabel.textContent = `${t('input_tokens_label')} (${inputPercent})`;
    statInputLabel.title = inputTooltip;
    statInputLabel.setAttribute('aria-label', inputTooltip);
  }
  if (statInputTokens) {
    const inputValueTooltip = t('reasoning_tokens_value_tooltip')
      .replace('{input}', formatToken(inputTokens))
      .replace('{reasoning}', formatToken(reasoningTokens))
      .replace('{percent}', reasoningPercent);
    statInputTokens.title = inputValueTooltip;
    statInputTokens.setAttribute('aria-label', `${formatToken(inputTokens)}; ${inputValueTooltip}`);
  }
  if (statCacheReadLabel) {
    const cacheReadTooltip = t('cache_read_percentage_formula')
      .replace('{cacheRead}', formatNumber(cacheReadTokens))
      .replace('{total}', formatNumber(summary.total_tokens || 0))
      .replace('{percent}', cacheReadPercent);
    statCacheReadLabel.textContent = `${t('chart_cache_label')} (${cacheReadPercent})`;
    statCacheReadLabel.title = cacheReadTooltip;
    statCacheReadLabel.setAttribute('aria-label', cacheReadTooltip);
  }
  if (statOutputLabel) {
    const outputTooltip = t('output_tokens_percentage_formula')
      .replace('{output}', formatNumber(summary.total_output_tokens || 0))
      .replace('{total}', formatNumber(summary.total_tokens || 0))
      .replace('{percent}', outputPercent);
    statOutputLabel.textContent = `${t('output_tokens_label')} (${outputPercent})`;
    statOutputLabel.title = outputTooltip;
    statOutputLabel.setAttribute('aria-label', outputTooltip);
  }

  if (isMulti) {
    if (statInputReasoning) statInputReasoning.classList.add('hidden');
    if (statCacheWrite) statCacheWrite.classList.add('hidden');
  } else {
    if (statInputReasoning) {
      statInputReasoning.classList.add('hidden');
      statInputReasoning.textContent = '';
    }
    if (statCacheWrite) {
      const cacheWriteTokens = summary.total_cache_write_tokens || 0;
      if (cacheWriteTokens > 0) {
        statCacheWrite.classList.remove('hidden');
        statCacheWrite.textContent = `${t('cache_write_label')}: ${formatToken(cacheWriteTokens)}`;
      } else {
        statCacheWrite.classList.add('hidden');
        statCacheWrite.textContent = '';
      }
    }
  }

  // 4. 合併全部 Agent 時的用量分佈
  renderAgentShareSection('daily', buildAgentShareRowsFromSessions(sessions));

  // 5. 繪製 Token 圖表
  renderChart(dailyViewData);

  // 6. 渲染模型佔比列表
  renderDailyModelsTable(models, date);

  // 7. 渲染 Session 列表
  if (shouldRefreshSearch) {
    // 資料變更不取消執行中的搜尋：只標記待重跑，於完成後合併成恰好一次
    // 重跑；僅閒置時才立即重跑（comment 4433863686）。重跑走背景路徑，
    // 保留已完成結果至新結果原子替換（comment 4433948840）。
    sessionSearchRunState = nextSessionSearchRunState(sessionSearchRunState, 'data-changed');
    if (sessionSearchRunState.startRun) {
      scheduleSessionPromptSearch(currentSessionSearchQuery, { immediate: true, background: true });
    } else {
      sortAndRenderSessionTable();
    }
  } else {
    sortAndRenderSessionTable();
  }
}

// =========================================================================
// 單日 Token 圖表控制與 K 線資料聚合
// =========================================================================
function resetDailyChartViewport() {
  dailyChartViewportStart = 0;
  dailyChartViewportPinnedToLatest = true;
  dailyChartViewportContext = '';
}

function resolveDailyChartViewport(candles, utcDate) {
  const context = `${utcDate || ''}:${dailyChartIntervalMinutes}`;
  if (dailyChartViewportContext !== context) {
    dailyChartViewportContext = context;
    dailyChartViewportPinnedToLatest = true;
    dailyChartViewportStart = 0;
  }

  const requestedStart = dailyChartViewportPinnedToLatest
    ? null
    : dailyChartViewportStart;
  const viewport = calculateCandleViewport(
    candles,
    DAILY_CHART_MAX_VISIBLE_CANDLES,
    requestedStart
  );
  dailyChartViewportStart = viewport.start;
  return viewport;
}

function applyDailyChartViewport(chart, viewport, candles, movingAverageValues) {
  if (!chart?.options?.scales?.x || !viewport) return;
  const yRange = calculateCandleViewportYRange(candles, movingAverageValues, viewport);
  chart.$dailyViewport = viewport;
  chart.options.scales.x.min = viewport.start;
  chart.options.scales.x.max = viewport.end;
  chart.options.scales.y.min = yRange.min;
  chart.options.scales.y.max = yRange.max;
  chart.options.scales.y.beginAtZero = yRange.min === 0;
}

function updateDailyChartNavigator(candles, viewport) {
  const navigator = document.getElementById('daily-chart-navigator');
  const range = document.getElementById('daily-chart-range');
  const previous = document.getElementById('daily-chart-pan-previous');
  const next = document.getElementById('daily-chart-pan-next');
  const status = document.getElementById('daily-chart-window-status');
  const canvas = document.getElementById('tokenChart');
  const isVisible = dailyChartMode === 'kline' && Boolean(viewport?.canPan);

  if (navigator) navigator.classList.toggle('hidden', !isVisible);
  if (canvas) canvas.classList.toggle('is-pannable', isVisible);
  if (!viewport) return;

  if (range) {
    range.min = '0';
    range.max = String(viewport.maxStart);
    range.value = String(viewport.start);
    range.disabled = !viewport.canPan;
    range.setAttribute('aria-label', t('chart_pan_slider_label'));
  }
  if (previous) {
    previous.disabled = viewport.start <= 0;
    previous.title = t('chart_pan_earlier');
    previous.setAttribute('aria-label', t('chart_pan_earlier'));
  }
  if (next) {
    next.disabled = viewport.start >= viewport.maxStart;
    next.title = t('chart_pan_later');
    next.setAttribute('aria-label', t('chart_pan_later'));
  }
  if (status && candles.length > 0) {
    const startLabel = candles[viewport.start]?.startLabel || candles[viewport.start]?.label || '';
    const endLabel = candles[viewport.end]?.endLabel || candles[viewport.end]?.label || '';
    status.textContent = t('chart_pan_status')
      .replace('{start}', startLabel)
      .replace('{end}', endLabel)
      .replace('{visible}', String(viewport.visibleCount))
      .replace('{total}', String(viewport.candleCount));
  }
}

function setDailyChartViewportStart(requestedStart) {
  if (!tokenChartInstance || tokenChartInstance.$dailyChartMode !== 'kline') return;
  const candles = tokenChartInstance.$dailyCandles;
  if (!Array.isArray(candles)) return;

  const viewport = calculateCandleViewport(
    candles,
    DAILY_CHART_MAX_VISIBLE_CANDLES,
    requestedStart
  );
  dailyChartViewportStart = viewport.start;
  dailyChartViewportPinnedToLatest = viewport.start >= viewport.maxStart;
  const fullTrendMetrics = tokenChartInstance.$dailyFullTrendMetrics;
  tokenChartInstance.$dailyTrendMetrics = calculateMovingAverageViewportTrend(
    fullTrendMetrics?.values || [],
    dailyChartIntervalMinutes,
    viewport,
    DAILY_CHART_MA_WINDOW
  );
  applyDailyChartViewport(
    tokenChartInstance,
    viewport,
    candles,
    fullTrendMetrics?.values
  );
  updateDailyChartNavigator(candles, viewport);
  tokenChartInstance.update('none');
}

function initializeDailyChartPanInteractions(canvas) {
  if (!canvas || canvas.dataset.panInitialized === 'true') return;
  canvas.dataset.panInitialized = 'true';
  let panState = null;

  const finishPan = event => {
    if (!panState) return;
    if (canvas.hasPointerCapture?.(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    panState = null;
    canvas.classList.remove('is-dragging');
  };

  canvas.addEventListener('pointerdown', event => {
    const viewport = tokenChartInstance?.$dailyViewport;
    if (!viewport?.canPan || (event.pointerType === 'mouse' && event.button !== 0)) return;
    panState = {
      pointerId: event.pointerId,
      startX: event.clientX,
      viewportStart: viewport.start,
    };
    canvas.setPointerCapture?.(event.pointerId);
    canvas.classList.add('is-dragging');
  });

  canvas.addEventListener('pointermove', event => {
    if (!panState || event.pointerId !== panState.pointerId) return;
    const viewport = tokenChartInstance?.$dailyViewport;
    const chartWidth = tokenChartInstance?.chartArea?.width || canvas.clientWidth;
    if (!viewport || chartWidth <= 0) return;
    const slotWidth = chartWidth / Math.max(1, viewport.visibleCount);
    const candleOffset = Math.round((panState.startX - event.clientX) / slotWidth);
    if (Math.abs(event.clientX - panState.startX) >= 3) event.preventDefault();
    setDailyChartViewportStart(panState.viewportStart + candleOffset);
  });

  canvas.addEventListener('pointerup', finishPan);
  canvas.addEventListener('pointercancel', finishPan);
  canvas.addEventListener('lostpointercapture', () => {
    panState = null;
    canvas.classList.remove('is-dragging');
  });

  canvas.addEventListener('wheel', event => {
    const viewport = tokenChartInstance?.$dailyViewport;
    const horizontalDelta = Math.abs(event.deltaX) > Math.abs(event.deltaY)
      ? event.deltaX
      : event.shiftKey ? event.deltaY : 0;
    if (!viewport?.canPan || horizontalDelta === 0) return;
    event.preventDefault();
    setDailyChartViewportStart(viewport.start + Math.sign(horizontalDelta));
  }, { passive: false });
}

function initDailyChartControls() {
  const modeToggle = document.getElementById('daily-chart-mode-toggle');
  if (modeToggle) {
    modeToggle.addEventListener('click', () => {
      dailyChartMode = dailyChartMode === 'kline' ? 'trend' : 'kline';
      localStorage.setItem(DAILY_CHART_MODE_STORAGE_KEY, dailyChartMode);
      updateUrlParams();
      updateDailyChartControls();
      if (currentUsageData) {
        renderChart(buildDailyViewData(currentUsageData));
      }
    });
  }

  document.querySelectorAll('#daily-chart-intervals .chart-interval-button').forEach(button => {
    button.addEventListener('click', () => {
      const interval = Number(button.dataset.minutes);
      if (!DAILY_CHART_INTERVALS.includes(interval) || interval === dailyChartIntervalMinutes) {
        return;
      }
      dailyChartIntervalMinutes = interval;
      resetDailyChartViewport();
      localStorage.setItem(DAILY_CHART_INTERVAL_STORAGE_KEY, String(interval));
      updateDailyChartControls();
      if (currentUsageData && dailyChartMode === 'kline') {
        renderChart(buildDailyViewData(currentUsageData));
      }
    });
  });

  const range = document.getElementById('daily-chart-range');
  if (range) {
    range.addEventListener('input', event => {
      setDailyChartViewportStart(Number(event.target.value));
    });
  }
  const previous = document.getElementById('daily-chart-pan-previous');
  if (previous) {
    previous.addEventListener('click', () => {
      setDailyChartViewportStart(dailyChartViewportStart - 1);
    });
  }
  const next = document.getElementById('daily-chart-pan-next');
  if (next) {
    next.addEventListener('click', () => {
      setDailyChartViewportStart(dailyChartViewportStart + 1);
    });
  }
  initializeDailyChartPanInteractions(document.getElementById('tokenChart'));

  updateDailyChartControls();
}

function getDailyChartIntervalLabel(minutes) {
  if (minutes < 60) return `${minutes}min`;
  return `${minutes / 60}hr`;
}

function updateDailyChartControls() {
  const isKline = dailyChartMode === 'kline';
  const modeToggle = document.getElementById('daily-chart-mode-toggle');
  const title = document.getElementById('daily-chart-title');
  const caption = document.getElementById('daily-chart-caption');
  const experimentBadge = document.getElementById('daily-chart-experiment-badge');
  const intervalSelector = document.getElementById('daily-chart-intervals');
  const navigator = document.getElementById('daily-chart-navigator');
  const marketSummary = document.getElementById('daily-chart-market-summary');
  const canvas = document.getElementById('tokenChart');

  if (modeToggle) {
    modeToggle.setAttribute('aria-checked', String(isKline));
    modeToggle.setAttribute('aria-label', t('chart_mode_toggle_label'));
    modeToggle.querySelectorAll('.chart-mode-option').forEach(option => {
      option.classList.toggle('is-active', option.dataset.chartMode === dailyChartMode);
    });
  }
  if (title) {
    title.textContent = t(isKline ? 'chart_daily_kline_title' : 'chart_daily_title');
  }
  if (caption) {
    caption.textContent = t(isKline ? 'chart_kline_caption' : 'chart_trend_caption');
  }
  if (experimentBadge) {
    experimentBadge.classList.toggle('hidden', !isKline);
  }
  if (intervalSelector) {
    intervalSelector.classList.toggle('hidden', !isKline);
    intervalSelector.setAttribute('aria-label', t('chart_interval_label'));
  }
  if (navigator && !isKline) {
    navigator.classList.add('hidden');
  }
  if (marketSummary) {
    marketSummary.classList.toggle('hidden', !isKline);
  }
  if (canvas && !isKline) {
    canvas.setAttribute('aria-label', t('chart_trend_aria'));
    canvas.classList.remove('is-pannable', 'is-dragging');
  }

  document.querySelectorAll('#daily-chart-intervals .chart-interval-button').forEach(button => {
    const isActive = Number(button.dataset.minutes) === dailyChartIntervalMinutes;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  });
}

function getDailyChartThemeColors() {
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  return {
    up: isLight ? '#07845f' : chartPalette.candleUp,
    down: isLight ? '#d93666' : chartPalette.candleDown,
    flat: isLight ? '#64748b' : chartPalette.candleFlat,
    empty: isLight ? 'rgba(71, 85, 105, 0.58)' : 'rgba(148, 163, 184, 0.52)',
    average: chartPalette.candleAverage,
    tagBackground: isLight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(13, 17, 24, 0.94)',
    cost: isLight ? '#a75808' : chartPalette.trendStroke,
  };
}

function drawChartText(ctx, text, x, y, options = {}) {
  const { rotated = false, haloColor = null } = options;
  const paint = (px, py) => {
    if (haloColor) {
      ctx.strokeStyle = haloColor;
      ctx.lineWidth = 3.5;
      ctx.lineJoin = 'round';
      ctx.strokeText(text, px, py);
    }
    ctx.fillText(text, px, py);
  };

  if (!rotated) {
    paint(x, y);
    return;
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-Math.PI / 2);
  paint(0, 0);
  ctx.restore();
}

function getCandlestickBodyWidth(chart) {
  const candleCount = Math.max(
    1,
    chart.$dailyViewport?.visibleCount || chart.$dailyCandles?.length || 1
  );
  const slotWidth = chart.chartArea.width / candleCount;
  return Math.max(2, Math.min(18, slotWidth * 0.68));
}

function isCandleInDailyViewport(chart, index) {
  const viewport = chart.$dailyViewport;
  return !viewport || (index >= viewport.start && index <= viewport.end);
}

const dailyTokenCandlestickPlugin = {
  id: 'dailyTokenCandlesticks',
  beforeDatasetsDraw(chart) {
    if (chart.$dailyChartMode !== 'kline' || !Array.isArray(chart.$dailyCandles)) return;
    const { ctx, chartArea, scales } = chart;
    const colors = getDailyChartThemeColors();
    ctx.save();
    ctx.beginPath();
    ctx.rect(chartArea.left, chartArea.top, chartArea.width, chartArea.height);
    ctx.clip();
    chart.$dailyCandles.forEach((candle, index) => {
      if (candle.isFuture || !isCandleInDailyViewport(chart, index)) return;
      const x = getChartDataPointX(chart, index);
      const top = scales.y.getPixelForValue(candle.close);
      const bottom = scales.y.getPixelForValue(candle.open);
      if (candle.total <= 0) {
        ctx.strokeStyle = colors.empty;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, Math.max(chartArea.top, top - 7));
        ctx.lineTo(x, Math.min(chartArea.bottom, top + 7));
        ctx.stroke();
        return;
      }
      const stroke = candle.direction > 0 ? colors.up : candle.direction < 0 ? colors.down : colors.flat;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, Math.max(chartArea.top, top - 4));
      ctx.lineTo(x, Math.min(chartArea.bottom, bottom + 4));
      ctx.stroke();
    });
    ctx.restore();
  },
  afterDatasetsDraw(chart) {
    if (chart.$dailyChartMode !== 'kline' || !Array.isArray(chart.$dailyCandles)) return;
    const { ctx, chartArea, scales } = chart;
    const colors = getDailyChartThemeColors();
    const width = getCandlestickBodyWidth(chart);
    const slotWidth = chartArea.width / Math.max(
      1,
      chart.$dailyViewport?.visibleCount || chart.$dailyCandles.length
    );
    ctx.save();
    ctx.beginPath();
    ctx.rect(chartArea.left, chartArea.top, chartArea.width, chartArea.height);
    ctx.clip();
    chart.$dailyCandles.forEach((candle, index) => {
      if (candle.isFuture || !isCandleInDailyViewport(chart, index)) return;
      const x = getChartDataPointX(chart, index);
      const top = scales.y.getPixelForValue(candle.close);
      const bottom = scales.y.getPixelForValue(candle.open);
      const isEmpty = candle.total <= 0;
      const emptyHeight = Math.max(8, Math.min(12, width * 0.7));
      const bodyTop = isEmpty
        ? Math.min(chartArea.bottom - emptyHeight, Math.max(chartArea.top, top - emptyHeight / 2))
        : top;
      const height = isEmpty ? emptyHeight : Math.max(2, bottom - top);
      if (isEmpty) {
        ctx.strokeStyle = colors.empty;
        ctx.lineWidth = 1.25;
        ctx.strokeRect(x - width / 2, bodyTop, width, height);
        return;
      }
      const stroke = candle.direction > 0 ? colors.up : candle.direction < 0 ? colors.down : colors.flat;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x - width / 2, bodyTop, width, height);

      const costLabel = formatChartCostLabel(candle.cost);
      const labelY = Math.max(chartArea.top + 8, top - 7 - candle.labelRow * 9);
      const rotated = slotWidth < 12;
      ctx.fillStyle = colors.cost;
      ctx.font = `600 ${slotWidth < 10 ? 8 : 9}px "IBM Plex Mono", monospace`;
      ctx.textAlign = rotated ? 'left' : 'center';
      ctx.textBaseline = rotated ? 'middle' : 'bottom';
      drawChartText(ctx, costLabel, x, labelY, { rotated });
    });
    drawMovingAverageSlopeTag(chart, colors);
    ctx.restore();
  },
};

function findDatasetIndexByRole(chart, role, fallbackIndex) {
  const index = chart.data.datasets.findIndex(dataset => dataset.dailyRole === role);
  return index >= 0 ? index : fallbackIndex;
}

const dailySessionTrendCostPlugin = {
  id: 'dailySessionTrendCosts',
  afterDatasetsDraw(chart) {
    if (chart.$dailyChartMode !== 'trend' || !Array.isArray(chart.$trendSessions)) return;
    const sessions = chart.$trendSessions;
    if (sessions.length === 0) return;

    const tokenDatasetIndex = findDatasetIndexByRole(chart, 'tokens', 0);
    const cacheDatasetIndex = findDatasetIndexByRole(chart, 'cache', 1);
    const turnDatasetIndex = findDatasetIndexByRole(chart, 'turns', 2);
    const showTokens = chart.isDatasetVisible(tokenDatasetIndex);
    const showCache = chart.isDatasetVisible(cacheDatasetIndex);
    const showTurns = chart.isDatasetVisible(turnDatasetIndex);
    if (!showTokens && !showCache) return;

    const { ctx, chartArea } = chart;
    const tokenMeta = chart.getDatasetMeta(tokenDatasetIndex);
    const cacheMeta = chart.getDatasetMeta(cacheDatasetIndex);
    const turnMeta = chart.getDatasetMeta(turnDatasetIndex);
    const colors = getDailyChartThemeColors();
    const slotWidth = chartArea.width / Math.max(1, sessions.length);
    const fontSize = slotWidth < TREND_COST_ROTATE_SLOT_WIDTH ? 9 : 10;

    ctx.save();
    ctx.font = `600 ${fontSize}px "IBM Plex Mono", monospace`;
    const items = sessions.map((session, index) => {
      const tokenEl = showTokens ? tokenMeta?.data?.[index] : null;
      const cacheEl = showCache ? cacheMeta?.data?.[index] : null;
      const turnEl = showTurns ? turnMeta?.data?.[index] : null;
      const x = Number.isFinite(tokenEl?.x)
        ? tokenEl.x
        : getChartDataPointX(chart, index);
      const barCandidates = [tokenEl?.y, cacheEl?.y].filter(Number.isFinite);
      if (barCandidates.length === 0) return null;
      const barTopY = Math.min(...barCandidates);
      const turnY = Number.isFinite(turnEl?.y) ? turnEl.y : null;
      const label = formatChartCostLabel(session.cost_usd);
      return {
        x,
        barTopY,
        turnY,
        label,
        labelWidth: ctx.measureText(label).width,
      };
    });

    const placements = layoutSessionTrendCostLabels(items, chartArea, {
      slotWidth,
      labelHeight: fontSize + 2,
      paddingX: 2,
      rotateThreshold: TREND_COST_ROTATE_SLOT_WIDTH,
    });

    ctx.beginPath();
    ctx.rect(chartArea.left, chartArea.top, chartArea.width, chartArea.height);
    ctx.clip();

    ctx.fillStyle = colors.cost;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    placements.forEach(placement => {
      drawChartText(ctx, placement.label, placement.centerX, placement.centerY, {
        rotated: placement.rotated,
        haloColor: colors.tagBackground,
      });
    });
    ctx.restore();
  },
};

function formatTokenRate(rate) {
  if (!Number.isFinite(rate)) return '—';
  const sign = rate > 0 ? '+' : rate < 0 ? '−' : '';
  return `${sign}${formatToken(Math.abs(rate))} Token/hr`;
}

function formatShortTokenRate(rate) {
  if (!Number.isFinite(rate)) return '—';
  const sign = rate > 0 ? '+' : rate < 0 ? '−' : '';
  return `${sign}${formatToken(Math.abs(rate))}/hr`;
}

function drawMovingAverageSlopeTag(chart, colors) {
  const metrics = chart.$dailyTrendMetrics;
  if (!metrics || metrics.lastIndex < 0 || !Number.isFinite(metrics.slopeTokensPerHour)) return;
  if (!isCandleInDailyViewport(chart, metrics.lastIndex)) return;
  const value = metrics.values[metrics.lastIndex];
  if (!Number.isFinite(value)) return;

  const { ctx, chartArea, scales } = chart;
  const x = getChartDataPointX(chart, metrics.lastIndex);
  const y = scales.y.getPixelForValue(value);
  const arrow = metrics.slopeTokensPerHour > 0 ? '↗' : metrics.slopeTokensPerHour < 0 ? '↘' : '→';
  const label = `MA${metrics.windowSize} ${arrow} ${formatShortTokenRate(metrics.slopeTokensPerHour)}`;
  ctx.font = '600 10px "IBM Plex Mono", monospace';
  const horizontalPadding = 7;
  const labelWidth = ctx.measureText(label).width + horizontalPadding * 2;
  const labelHeight = 22;
  const left = Math.min(
    chartArea.right - labelWidth - 2,
    Math.max(chartArea.left + 2, x + 9)
  );
  const top = Math.min(
    chartArea.bottom - labelHeight - 2,
    Math.max(chartArea.top + 2, y - labelHeight - 9)
  );

  ctx.fillStyle = colors.tagBackground;
  ctx.strokeStyle = colors.average;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(left, top, labelWidth, labelHeight, 5);
  } else {
    ctx.rect(left, top, labelWidth, labelHeight);
  }
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = colors.average;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, left + horizontalPadding, top + labelHeight / 2);
}

function updateDailyChartMarketSummary(candles, trendMetrics) {
  const summary = document.getElementById('daily-chart-market-summary');
  if (!summary) return;
  const activeCount = candles.filter(candle => candle.total > 0).length;
  const totalTokens = candles.length > 0 ? candles[candles.length - 1].close : 0;
  const totalCost = candles.reduce((sum, candle) => sum + candle.cost, 0);
  const hasSlope = Number.isFinite(trendMetrics?.slopeTokensPerHour);
  const momentumLabel = hasSlope
    ? t(`chart_momentum_${trendMetrics.momentum}`)
    : '';
  const momentumSymbol = trendMetrics?.momentum === 'accelerating'
    ? '↑'
    : trendMetrics?.momentum === 'cooling' ? '↓' : '→';
  const momentumPercent = Number.isFinite(trendMetrics?.momentumChangePercent)
    ? ` ${Math.min(999, Math.abs(trendMetrics.momentumChangePercent)).toFixed(1)}%`
    : '';
  summary.innerHTML = `
    <span>${getDailyChartIntervalLabel(dailyChartIntervalMinutes)} K</span>
    <span class="market-divider" aria-hidden="true"></span>
    <span><span class="market-value">${formatNumber(activeCount)}</span> ${t('chart_active_candles')}</span>
    <span class="market-divider" aria-hidden="true"></span>
    <span>${t('chart_day_total')} <span class="market-value">${formatToken(totalTokens)}</span></span>
    <span class="market-divider" aria-hidden="true"></span>
    <span>${t('estimated_cost_label')} <span class="market-value market-cost">${formatCost(totalCost)}</span></span>
    ${hasSlope ? `
      <span class="market-divider" aria-hidden="true"></span>
      <span>MA${trendMetrics.windowSize} ${t('chart_slope_label')} <span class="market-value market-slope">${formatTokenRate(trendMetrics.slopeTokensPerHour)}</span></span>
      <span class="market-momentum is-${trendMetrics.momentum}">${momentumSymbol} ${momentumLabel}${momentumPercent}</span>
    ` : ''}
  `;
}

function renderTokenCandlestickChart(data) {
  const canvas = document.getElementById('tokenChart');
  const candles = aggregateDailyTokenCandles(
    data.raw_entries,
    data.sessions,
    dailyChartIntervalMinutes,
    data.date
  );
  const viewport = resolveDailyChartViewport(candles, data.date);
  const trendMetrics = calculateMovingAverageTrend(
    candles,
    dailyChartIntervalMinutes,
    DAILY_CHART_MA_WINDOW
  );
  const viewportYRange = calculateCandleViewportYRange(
    candles,
    trendMetrics.values,
    viewport
  );
  const viewportTrendMetrics = calculateMovingAverageViewportTrend(
    trendMetrics.values,
    dailyChartIntervalMinutes,
    viewport,
    DAILY_CHART_MA_WINDOW
  );
  const labels = candles.map(candle => candle.label);
  const inputData = candles.map(candle => candle.input > 0
    ? [candle.open, candle.open + candle.input]
    : null);
  const outputData = candles.map(candle => candle.output > 0
    ? [candle.open + candle.input, candle.open + candle.input + candle.output]
    : null);
  const cacheData = candles.map(candle => candle.cache > 0
    ? [candle.open + candle.input + candle.output, candle.close]
    : null);
  const candleDatasets = [
    {
      label: t('chart_input_label'),
      data: inputData,
      backgroundColor: chartPalette.candleInputFill,
    },
    {
      label: t('chart_output_label'),
      data: outputData,
      backgroundColor: chartPalette.candleOutputFill,
    },
    {
      label: t('chart_cache_combined_label'),
      data: cacheData,
      backgroundColor: chartPalette.candleCacheFill,
    },
  ].map(dataset => ({
    ...dataset,
    borderWidth: 0,
    borderSkipped: false,
    borderRadius: 0,
    grouped: false,
    barPercentage: 0.72,
    categoryPercentage: 0.9,
  }));
  const datasets = [
    ...candleDatasets,
    {
      label: t('chart_ma_label').replace('{window}', String(trendMetrics.windowSize)),
      data: trendMetrics.values,
      type: 'line',
      dailyRole: 'movingAverage',
      borderColor: chartPalette.candleAverage,
      backgroundColor: 'rgba(45, 140, 255, 0.1)',
      borderWidth: 2,
      pointRadius: 0,
      pointHoverRadius: 3,
      pointHitRadius: 8,
      pointStyle: 'line',
      tension: 0.24,
      fill: false,
      spanGaps: false,
      order: -10,
    },
  ];

  updateDailyChartMarketSummary(candles, trendMetrics);
  const totalTokens = candles.length > 0 ? candles[candles.length - 1].close : 0;
  canvas.setAttribute(
    'aria-label',
    t('chart_kline_aria')
      .replace('{interval}', getDailyChartIntervalLabel(dailyChartIntervalMinutes))
      .replace('{total}', formatNumber(totalTokens))
  );
  currentChartSessions = [];

  if (tokenChartInstance) {
    tokenChartInstance.data.labels = labels;
    tokenChartInstance.data.datasets = datasets;
    tokenChartInstance.$dailyCandles = candles;
    tokenChartInstance.$dailyFullTrendMetrics = trendMetrics;
    tokenChartInstance.$dailyTrendMetrics = viewportTrendMetrics;
    applyDailyChartViewport(tokenChartInstance, viewport, candles, trendMetrics.values);
    updateDailyChartNavigator(candles, viewport);
    tokenChartInstance.options.scales.y.title.text = t('chart_day_total');
    tokenChartInstance.update();
    return;
  }

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  tokenChartInstance = new Chart(canvas, {
    type: 'bar',
    data: { labels, datasets },
    plugins: [dailyTokenCandlestickPlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: prefersReducedMotion ? false : { duration: 180 },
      layout: {
        padding: { top: 16, right: 8 },
      },
      interaction: {
        mode: 'index',
        intersect: false,
      },
      onHover: (event, activeElements) => {
        if (canvas.classList.contains('is-dragging')) return;
        canvas.style.cursor = tokenChartInstance?.$dailyViewport?.canPan
          ? 'grab'
          : activeElements.length ? 'crosshair' : 'default';
      },
      plugins: {
        legend: {
          position: 'top',
          align: 'start',
          onClick: () => {},
          labels: {
            color: '#f4f7fb',
            boxWidth: 10,
            boxHeight: 10,
            padding: 14,
            font: {
              family: chartFontFamily,
              size: 11,
            },
          },
        },
        tooltip: {
          padding: 12,
          backgroundColor: 'rgba(15, 18, 29, 0.96)',
          titleColor: chartPalette.tokenStroke,
          bodyColor: '#f4f7fb',
          borderColor: 'rgba(255, 255, 255, 0.1)',
          borderWidth: 1,
          filter: context => !context.chart.$dailyCandles?.[context.dataIndex]?.isFuture,
          callbacks: {
            title: contexts => contexts[0]?.chart.$dailyCandles?.[contexts[0].dataIndex]?.rangeLabel || '',
            label: context => {
              if (context.dataset.dailyRole === 'movingAverage') {
                return `${context.dataset.label}: ${formatToken(context.parsed.y)} Token`;
              }
              const candle = context.chart.$dailyCandles[context.dataIndex];
              const values = [candle.input, candle.output, candle.cache];
              return `${context.dataset.label}: ${formatToken(values[context.datasetIndex])} (${formatNumber(values[context.datasetIndex])})`;
            },
            afterBody: contexts => {
              const candle = contexts[0]?.chart.$dailyCandles?.[contexts[0].dataIndex];
              if (!candle) return [];
              const changeLabel = candle.changePercent === null
                ? t('chart_usage_flat')
                : `${candle.direction > 0 ? t('chart_usage_up') : candle.direction < 0 ? t('chart_usage_down') : t('chart_usage_flat')} ${Math.abs(candle.changePercent).toFixed(1)}%`;
              return [
                `${t('chart_interval_total')}: ${formatToken(candle.total)} (${formatNumber(candle.total)})`,
                `${t('chart_accumulated_label')}: ${formatToken(candle.open)} → ${formatToken(candle.close)}`,
                `${t('chart_interval_cost')}: ${formatChartCostLabel(candle.cost)}`,
                `${t('chart_usage_change')}: ${changeLabel}`,
              ];
            },
          },
        },
      },
      scales: {
        x: {
          stacked: false,
          min: viewport.start,
          max: viewport.end,
          grid: {
            display: false,
          },
          ticks: {
            color: '#94a3b8',
            autoSkip: true,
            maxRotation: 0,
            maxTicksLimit: 12,
            font: {
              family: 'IBM Plex Mono',
              size: 10,
            },
          },
        },
        y: {
          stacked: false,
          beginAtZero: viewportYRange.min === 0,
          min: viewportYRange.min,
          max: viewportYRange.max,
          grace: '18%',
          grid: {
            color: 'rgba(255, 255, 255, 0.05)',
          },
          ticks: {
            color: '#94a3b8',
            callback: value => formatToken(value),
          },
          title: {
            display: true,
            text: t('chart_day_total'),
            color: '#f4f7fb',
          },
        },
      },
    },
  });
  tokenChartInstance.$dailyChartMode = 'kline';
  tokenChartInstance.$dailyCandles = candles;
  tokenChartInstance.$dailyFullTrendMetrics = trendMetrics;
  tokenChartInstance.$dailyTrendMetrics = viewportTrendMetrics;
  applyDailyChartViewport(tokenChartInstance, viewport, candles, trendMetrics.values);
  updateDailyChartNavigator(candles, viewport);

  const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
  updateChartsTheme(currentTheme);
}

function renderChart(data) {
  updateDailyChartControls();
  if (tokenChartInstance && tokenChartInstance.$dailyChartMode !== dailyChartMode) {
    tokenChartInstance.destroy();
    tokenChartInstance = null;
  }

  if (dailyChartMode === 'kline') {
    renderTokenCandlestickChart(data);
  } else {
    renderSessionTrendChart(Array.isArray(data.sessions) ? data.sessions : []);
  }
}

// =========================================================================
// 渲染 Chart.js Session Token 使用趨勢圖
// =========================================================================
function renderSessionTrendChart(sessions) {
  const canvas = document.getElementById('tokenChart');

  // 只取前 15 個 Session 來畫，避免過於擁擠
  const sortedSessions = [...sessions].sort((a, b) => {
    const timeA = parseUsageTimestamp(a.timestamp)?.getTime() ?? 0;
    const timeB = parseUsageTimestamp(b.timestamp)?.getTime() ?? 0;
    return timeA - timeB;
  });
  const displaySessions = sortedSessions.slice(-15);

  currentChartSessions = displaySessions;

  const labels = displaySessions.map((s, idx) => {
    const timeStr = s.timestamp ? formatLocalTime(s.timestamp, false) : '';
    return `${timeStr} (${s.session_name.substring(0, 10)}...)`;
  });

  const tokenData = displaySessions.map(s => s.total_tokens);
  const cacheData = displaySessions.map(s => s.total_cache_read_tokens || 0);
  const maxTurnData = displaySessions.map(s => s.max_turn_no);
  const maxTurnValue = maxTurnData.reduce((max, value) => Math.max(max, Number(value) || 0), 0);
  const suggestedTurnMax = maxTurnValue > 0 ? Math.ceil(maxTurnValue * 1.22) : undefined;

  // 若圖表已存在，則動態更新數據以達到平滑變動效果
  if (tokenChartInstance) {
    tokenChartInstance.$trendSessions = displaySessions;
    tokenChartInstance.data.labels = labels;
    tokenChartInstance.data.datasets[0].label = t('chart_token_label');
    tokenChartInstance.data.datasets[1].label = t('chart_cache_label');
    tokenChartInstance.data.datasets[2].label = t('chart_turn_label');
    tokenChartInstance.data.datasets[0].data = tokenData;
    tokenChartInstance.data.datasets[1].data = cacheData;
    tokenChartInstance.data.datasets[2].data = maxTurnData;
    if (tokenChartInstance.options.scales?.y?.title) {
      tokenChartInstance.options.scales.y.title.text = t('col_total');
    }
    if (tokenChartInstance.options.scales?.y1) {
      tokenChartInstance.options.scales.y1.suggestedMax = suggestedTurnMax;
      if (tokenChartInstance.options.scales.y1.title) {
        tokenChartInstance.options.scales.y1.title.text = t('col_turns');
      }
    }
    tokenChartInstance.update();
    return;
  }

  tokenChartInstance = new Chart(canvas, {
    type: 'bar',
    plugins: [dailySessionTrendCostPlugin],
    data: {
      labels: labels,
      datasets: [
        {
          label: t('chart_token_label'),
          dailyRole: 'tokens',
          data: tokenData,
          backgroundColor: chartPalette.tokenFill,
          borderColor: chartPalette.tokenStroke,
          borderWidth: 1.5,
          borderRadius: 6,
          yAxisID: 'y',
          grouped: false,
          barPercentage: 0.8,
        },
        {
          label: t('chart_cache_label'),
          dailyRole: 'cache',
          data: cacheData,
          backgroundColor: chartPalette.cacheFill,
          borderColor: chartPalette.cacheStroke,
          borderWidth: 1.5,
          borderRadius: 6,
          yAxisID: 'y',
          grouped: false,
          barPercentage: 0.8,
        },
        {
          label: t('chart_turn_label'),
          dailyRole: 'turns',
          data: maxTurnData,
          type: 'line',
          borderColor: chartPalette.trendStroke,
          backgroundColor: chartPalette.trendFill,
          borderWidth: 2,
          pointBackgroundColor: chartPalette.trendStroke,
          pointRadius: 4,
          tension: 0.3,
          yAxisID: 'y1',
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: {
        padding: { top: 18, right: 8 },
      },
      onClick: (event, elements) => {
        if (elements && elements.length > 0) {
          const index = elements[0].index;
          const session = currentChartSessions[index];
          if (session) {
            openSessionTimeline(session);
          }
        }
      },
      onHover: (event, activeElements) => {
        canvas.style.cursor = activeElements.length ? 'pointer' : 'default';
      },
      plugins: {
        legend: {
          labels: {
            color: '#f3f4f6',
            font: {
              family: chartFontFamily
            }
          }
        },
        tooltip: {
          padding: 12,
          backgroundColor: 'rgba(15, 18, 29, 0.95)',
          titleColor: chartPalette.tokenStroke,
          bodyColor: '#f3f4f6',
          borderColor: 'rgba(255, 255, 255, 0.1)',
          borderWidth: 1,
          callbacks: {
            label: (context) => {
              const label = context.dataset.label || '';
              const value = context.parsed.y;
              if (label.includes('Token')) {
                return `${label}: ${formatToken(value)} (${formatNumber(value)})`;
              }
              return `${label}: ${formatNumber(value)}`;
            },
            afterBody: (contexts) => {
              const session = contexts[0]?.chart.$trendSessions?.[contexts[0].dataIndex];
              if (!session) return [];
              return [`${t('estimated_cost_label')}: ${formatChartCostLabel(session.cost_usd)}`];
            },
          }
        }
      },
      scales: {
        x: {
          stacked: false,
          grid: {
            color: 'rgba(255, 255, 255, 0.05)'
          },
          ticks: {
            color: '#9ca3af',
            font: {
              size: 10
            }
          }
        },
        y: {
          stacked: false,
          type: 'linear',
          position: 'left',
          beginAtZero: true,
          grace: '55%', // Reserve label space relative to the visible bars.
          grid: {
            color: 'rgba(255, 255, 255, 0.05)'
          },
          ticks: {
            color: '#9ca3af',
            callback: (value) => formatToken(value)
          },
          title: {
            display: true,
            text: t('col_total'),
            color: '#f3f4f6'
          }
        },
        y1: {
          stacked: false,
          type: 'linear',
          position: 'right',
          beginAtZero: true,
          suggestedMax: suggestedTurnMax,
          grace: '16%',
          grid: {
            drawOnChartArea: false, // 不畫右邊 y1 的格線避免混淆
          },
          ticks: {
            color: '#9ca3af',
            stepSize: 1
          },
          title: {
            display: true,
            text: t('col_turns')
          }
        }
      }
    }
  });
  tokenChartInstance.$dailyChartMode = 'trend';
  tokenChartInstance.$trendSessions = displaySessions;

  // 根據當前主題更新圖表樣式
  const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
  updateChartsTheme(currentTheme);
}

// =========================================================================
// 會話列表排序邏輯與事件監聽
// =========================================================================
function initTableSorting() {
  const headers = document.querySelectorAll('.premium-table th.sortable');
  headers.forEach(th => {
    th.addEventListener('click', () => {
      const column = th.getAttribute('data-sort');
      const tableType = th.getAttribute('data-table');
      
      if (tableType === 'yearly') {
        // 年度每月彙總表格排序
        if (yearlyMonthlySortColumn === column) {
          yearlyMonthlySortDirection = yearlyMonthlySortDirection === 'asc' ? 'desc' : 'asc';
        } else {
          yearlyMonthlySortColumn = column;
          yearlyMonthlySortDirection = 'desc'; // 預設降冪排序
        }
        sortAndRenderYearlyMonthlyTable();
      } else if (tableType === 'monthly') {
        // 月度每日彙總表格排序
        if (monthlyDailySortColumn === column) {
          monthlyDailySortDirection = monthlyDailySortDirection === 'asc' ? 'desc' : 'asc';
        } else {
          monthlyDailySortColumn = column;
          monthlyDailySortDirection = 'desc'; // 預設降冪排序
        }
        sortAndRenderMonthlyDailyTable();
      } else {
        // 會話列表排序
        if (currentSortColumn === column) {
          // 切換排序方向
          currentSortDirection = currentSortDirection === 'asc' ? 'desc' : 'asc';
        } else {
          currentSortColumn = column;
          // 數值欄位預設由大到小排序，字串/時間欄位預設由小到大排序
          const numericColumns = [
            'max_turn_no', 
            'total_input_tokens', 
            'total_output_tokens', 
            'total_cache_read_tokens', 
            'total_tokens', 
            'duration_ms'
          ];
          currentSortDirection = numericColumns.includes(column) ? 'desc' : 'asc';
        }
        sortAndRenderSessionTable();
      }
    });
  });
}

function resetSessionPromptSearch() {
  if (sessionSearchDebounceTimer) {
    clearTimeout(sessionSearchDebounceTimer);
    sessionSearchDebounceTimer = null;
  }
  if (sessionSearchAbortController) {
    sessionSearchAbortController.abort();
    sessionSearchAbortController = null;
  }

  currentSessionSearchQuery = '';
  currentSessionSearchMatches = null;
  currentSessionSearchUnavailable = 0;
  currentSessionSearchState = 'idle';
  currentSessionSearchDataFingerprint = nextSessionSearchSearchedFingerprint(
    currentSessionSearchDataFingerprint,
    { type: 'reset' },
  );
  sessionSearchRunState = nextSessionSearchRunState(sessionSearchRunState, 'reset');

  const input = document.getElementById('session-search-input');
  if (input) input.value = '';
}

function normalizeSessionCwd(value) {
  let path = String(value || '').trim();
  if (!path) return '';

  const usesWindowsSeparators = /^[a-zA-Z]:[\\/]/.test(path) || path.includes('\\');
  if (usesWindowsSeparators) {
    path = path.replace(/[\\/]+/g, '\\');
    if (!/^[a-zA-Z]:\\$/.test(path) && !/^\\\\[^\\]+\\[^\\]+\\?$/.test(path)) {
      path = path.replace(/\\+$/, '');
    }
  } else {
    path = path.replace(/\/{2,}/g, '/');
    if (path !== '/') path = path.replace(/\/+$/, '');
  }

  return path;
}

function sessionCwdMatchKey(value) {
  const path = normalizeSessionCwd(value);
  return /^[a-zA-Z]:\\/.test(path) ? path.toLocaleLowerCase('en-US') : path;
}

function abbreviateHomePath(value) {
  const path = normalizeSessionCwd(value);
  const homeDir = normalizeSessionCwd(currentSessionHomeDir);
  if (!path || !homeDir) return path;

  const pathKey = sessionCwdMatchKey(path);
  const homeKey = sessionCwdMatchKey(homeDir);
  if (pathKey === homeKey) return '~';
  if (!pathKey.startsWith(homeKey)) return path;

  const suffix = path.slice(homeDir.length);
  return suffix.startsWith('/') || suffix.startsWith('\\') ? `~${suffix}` : path;
}

function resetSessionCwdFilter() {
  currentSessionCwdFilter = '';
  sessionCwdFilterFromUrl = false;
  const select = document.getElementById('session-cwd-filter');
  if (select) select.value = '';
}

// 將網址的 dir 參數（完整路徑、~ 家目錄縮寫或尾碼片段）解析為篩選用的 match key
function resolveSessionCwdMatchKeyFromUrl(rawValue, homeDir) {
  const raw = String(rawValue || '').trim();
  if (!raw) return null;

  // 支援 ~ 與 ~/path 的家目錄縮寫寫法
  let expanded = raw;
  if (raw === '~' || raw.startsWith('~/') || raw.startsWith('~\\')) {
    const normalizedHome = normalizeSessionCwd(homeDir);
    if (normalizedHome) {
      expanded = raw === '~' ? normalizedHome : normalizedHome + raw.slice(1);
    }
  }

  const directKey = sessionCwdMatchKey(expanded);
  if (!directKey) return null;
  return { directKey, normalizedInput: normalizeSessionCwd(expanded) };
}

function getCwdFilteredSessions(sessions = currentSessions) {
  if (!currentSessionCwdFilter) return sessions;
  return sessions.filter(session => (
    sessionCwdMatchKey(session.cwd) === currentSessionCwdFilter
  ));
}

function summarizeDailySessions(sessions) {
  const sum = key => sessions.reduce(
    (total, session) => total + (Number(session[key]) || 0),
    0
  );

  return {
    total_sessions: sessions.length,
    total_tokens: sum('total_tokens'),
    total_input_tokens: sum('total_input_tokens'),
    total_output_tokens: sum('total_output_tokens'),
    total_cache_read_tokens: sum('total_cache_read_tokens'),
    total_cache_write_tokens: sum('total_cache_write_tokens'),
    total_reasoning_tokens: sum('total_reasoning_tokens'),
    total_duration_ms: sum('duration_ms'),
    total_requests: sum('total_requests'),
    total_cost_usd: sum('cost_usd'),
  };
}

function buildDailyViewData(data) {
  if (!currentSessionCwdFilter) return data;

  const sessions = getCwdFilteredSessions(Array.isArray(data.sessions) ? data.sessions : []);
  const rawEntries = filterEntriesBySessionIdentity(
    Array.isArray(data.raw_entries) ? data.raw_entries : [],
    sessions
  );

  return {
    ...data,
    summary: summarizeDailySessions(sessions),
    sessions,
    raw_entries: rawEntries,
  };
}

function updateSessionCwdFilterOptions(sessions) {
  const select = document.getElementById('session-cwd-filter');
  if (!select) return;

  const uniqueDirectories = new Map();
  sessions.forEach(session => {
    const normalizedPath = normalizeSessionCwd(session.cwd);
    const matchKey = sessionCwdMatchKey(normalizedPath);
    if (matchKey && !uniqueDirectories.has(matchKey)) {
      uniqueDirectories.set(matchKey, {
        matchKey,
        displayPath: abbreviateHomePath(normalizedPath),
      });
    }
  });

  const directories = [...uniqueDirectories.values()].sort((a, b) => (
    a.displayPath.localeCompare(b.displayPath, currentLang, {
      numeric: true,
      sensitivity: 'base',
    })
  ));
  if (currentSessionCwdFilter && !uniqueDirectories.has(currentSessionCwdFilter)) {
    currentSessionCwdFilter = '';
  }

  select.replaceChildren();
  const allOption = document.createElement('option');
  allOption.value = '';
  allOption.textContent = t('session_cwd_filter_all');
  select.appendChild(allOption);

  directories.forEach(directory => {
    const option = document.createElement('option');
    option.value = directory.matchKey;
    option.textContent = directory.displayPath;
    option.title = directory.displayPath;
    select.appendChild(option);
  });

  if (sessionCwdFilterFromUrl) {
    // 保留從網址帶入的篩選條件：先嘗試完整路徑比對，再以唯一尾碼比對
    const requested = resolveSessionCwdMatchKeyFromUrl(
      initialUrlParams.get('dir'),
      currentSessionHomeDir
    );
    let resolvedKey = null;
    if (requested) {
      if (uniqueDirectories.has(requested.directKey)) {
        resolvedKey = requested.directKey;
      } else {
        // 尾碼比對需對齊路徑分隔邊界，避免 TokenUsageInsights 誤配 myTokenUsageInsights。
        // 一律用不分大小寫比對（Windows 路徑不分大小寫；POSIX 的混用大小寫情境極少，且仍需唯一比對才會採用）。
        // 當輸入恰好等於完整 key 時，邊界索引為 -1，charAt(-1) 回傳 ''，視為完全比對通過。
        const lowerInput = requested.normalizedInput.toLocaleLowerCase('en-US');
        const matchesPathBoundary = (key) => {
          const lowerKey = key.toLocaleLowerCase('en-US');
          if (!lowerKey.endsWith(lowerInput)) return false;
          const boundary = lowerKey.charAt(lowerKey.length - lowerInput.length - 1);
          return boundary === '' || boundary === '/' || boundary === '\\';
        };
        const suffixMatches = directories.filter(directory => (
          matchesPathBoundary(directory.matchKey)
            || matchesPathBoundary(sessionCwdMatchKey(directory.displayPath))
        ));
        if (suffixMatches.length === 1) {
          resolvedKey = suffixMatches[0].matchKey;
        }
      }
    }
    if (resolvedKey) {
      currentSessionCwdFilter = resolvedKey;
      select.title = uniqueDirectories.get(resolvedKey)?.displayPath
        || t('session_cwd_filter_aria_label');
    }
    sessionCwdFilterFromUrl = false;
  }

  select.disabled = directories.length === 0;
  select.value = currentSessionCwdFilter;
  select.title = currentSessionCwdFilter
    ? (select.selectedOptions[0]?.textContent || t('session_cwd_filter_aria_label'))
    : t('session_cwd_filter_aria_label');
}

function getSearchFilteredSessions() {
  const cwdFilteredSessions = getCwdFilteredSessions();

  if (
    !currentSessionSearchQuery
    || currentSessionSearchState !== 'complete'
    || !(currentSessionSearchMatches instanceof Set)
  ) {
    return cwdFilteredSessions;
  }

  return cwdFilteredSessions.filter(session => currentSessionSearchMatches.has(
    sessionSearchMatchKey(session)
  ));
}

// 套用純函式決定的搜尋可見狀態（決策全部取自 nextSessionSearchDisplayState）：
// matches／status 經純函式單組交換後由呼叫端一次重繪；unavailable 計數與
// 命中同組，命中被替換／清空時歸零，背景重跑保留舊命中時整組原樣續用。
function applySessionSearchDisplayState(event, replacedUnavailable = 0) {
  const prev = {
    matches: currentSessionSearchMatches,
    status: currentSessionSearchState,
  };
  const next = nextSessionSearchDisplayState(prev, event);
  if (next.matches !== prev.matches) {
    currentSessionSearchMatches = next.matches;
    currentSessionSearchUnavailable = next.matches ? replacedUnavailable : 0;
  }
  currentSessionSearchState = next.status;
}

function scheduleSessionPromptSearch(value, { immediate = false, background = false } = {}) {
  const query = String(value || '').trim();

  // 排程即新意圖（query／context 變更或資料驅動重跑）：沿用既有 abort＋
  // 重啟語意，狀態機一併歸零，避免被中止的舊 run 殘留 dirty／inFlight。
  sessionSearchRunState = nextSessionSearchRunState(sessionSearchRunState, 'reset');

  if (sessionSearchDebounceTimer) {
    clearTimeout(sessionSearchDebounceTimer);
    sessionSearchDebounceTimer = null;
  }
  if (sessionSearchAbortController) {
    sessionSearchAbortController.abort();
    sessionSearchAbortController = null;
  }

  currentSessionSearchQuery = query;

  // 可見狀態交換取自純函式：背景重跑（同查詢、資料驅動）保留已完成命中與
  // 'complete' 續顯至新結果原子替換（comment 4433948840）；query／context
  // 變更維持 clear-and-load（新查詢的舊命中無意義）。
  const runnable = Boolean(query) && Boolean(currentUsageData?.date);
  applySessionSearchDisplayState(
    background && runnable
      ? { type: 'background-rerun' }
      : { type: 'new-intent', hasQuery: runnable },
  );

  if (!query) {
    sortAndRenderSessionTable();
    return;
  }

  if (!currentUsageData?.date) {
    return;
  }

  sortAndRenderSessionTable();
  const delay = immediate ? 0 : 250;
  sessionSearchDebounceTimer = setTimeout(() => {
    sessionSearchDebounceTimer = null;
    executeSessionPromptSearch(query, currentSessionSearchContext, { background });
  }, delay);
}

async function executeSessionPromptSearch(query, searchContext, { background = false } = {}) {
  sessionSearchRunState = nextSessionSearchRunState(sessionSearchRunState, 'run-started');
  const controller = new AbortController();
  sessionSearchAbortController = controller;
  const date = currentUsageData?.date;
  const params = new URLSearchParams({ q: query });

  try {
    const response = await fetch(
      `/api/${encodeURIComponent(currentAssistant)}/usage/${encodeURIComponent(date)}/session-search?${params}`,
      { signal: controller.signal }
    );
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const result = await response.json();

    if (
      searchContext !== currentSessionSearchContext
      || query !== currentSessionSearchQuery
    ) {
      return;
    }

    // 成功完成：新命中原子替換可見結果（單次交換＋一次重繪，無空集合
    // 中間態）；背景重跑期間舊結果續顯，直到此刻才被取代。
    applySessionSearchDisplayState(
      {
        type: 'complete',
        matches: new Set(
          (result.matches || []).map(match => sessionSearchMatchKey(match))
        ),
      },
      Number(result.unavailable_sessions) || 0,
    );
    sortAndRenderSessionTable();
  } catch (error) {
    if (error.name === 'AbortError') return;
    if (
      searchContext !== currentSessionSearchContext
      || query !== currentSessionSearchQuery
    ) {
      return;
    }

    console.error('搜尋 USER 提示詞失敗:', error);
    // 已有完成結果的背景重跑失敗保留既有命中與 'complete'（舊命中仍較未過濾
    // 正確）；無完成結果的失敗（首跑、或首搜 debounce 期間被資料刷新翻成背景）
    // 轉既有 null+'error'，不得凍結 'loading'（comment 4434003894）。無論
    // 哪種失敗都照常發錯誤通知。
    applySessionSearchDisplayState({ type: 'fail', background });
    // 失敗使「已搜尋」指紋失效（顯示結果原樣不動）：下次資料刷新視為未搜尋
    // 而重試，避免 run-completed（dirty=false）後同資料永不重搜、舊命中集合
    // 凍結、新符合 session 永久隱藏（comment 4434003880）。重試時機是下次
    // 資料刷新而非立即重試：持續性故障下最多每個刷新週期一次重試＋一顆
    // session_search_failed toast，無緊密重試迴圈。
    currentSessionSearchDataFingerprint = nextSessionSearchSearchedFingerprint(
      currentSessionSearchDataFingerprint,
      { type: 'fail' },
    );
    sortAndRenderSessionTable();
    showNotification(t('session_search_failed'), 'error');
  } finally {
    if (sessionSearchAbortController === controller) {
      sessionSearchAbortController = null;
    }
  }

  // 完成後合併處理：執行期間累積的資料變更（dirty）合併成恰好一次重跑，
  // 而非每筆變更各取消重啟一次（comment 4433863686）。AbortError 與
  // stale（query／context 已變更）的提前回傳不經過這裡：那些路徑已由
  // scheduleSessionPromptSearch／resetSessionPromptSearch 歸零狀態機。
  sessionSearchRunState = nextSessionSearchRunState(sessionSearchRunState, 'run-completed');
  if (sessionSearchRunState.startRun) {
    // 資料驅動重跑走背景路徑：不清空剛取得的命中、不切 'loading'，保留
    // 已完成結果與篩選狀態至新結果原子替換（comment 4433948840）。
    scheduleSessionPromptSearch(query, { immediate: true, background: true });
  }
}

// 依當代 sessions 陣列取得（或建立）父層／根節點查找索引。索引以陣列
// 參照識別世代：同一陣列重複查詢直接重用，衍生出的新陣列（篩選、扁平化）
// 各自重建，確保查找結果與當代資料一致（comment 4436837586）。
let sessionParentIndexSource = null;
let sessionParentIndexValue = null;

function sessionParentIndexFor(sessions) {
  if (sessionParentIndexValue && sessionParentIndexSource === sessions) {
    return sessionParentIndexValue;
  }
  sessionParentIndexValue = buildSessionParentIndex(sessions);
  sessionParentIndexSource = sessions;
  return sessionParentIndexValue;
}

function sortAndGetFlatSessions(sessions, sortCol, sortDir) {
  const parentIndex = sessionParentIndexFor(sessions);
  const map = new Map();
  sessions.forEach(s => {
    map.set(sessionIdentityKey(s), { ...s, children: [] });
  });

  const nodes = [...map.values()];
  const roots = [];
  nodes.forEach(item => {
    const parentKey = parentIndex.parentKeyOf(item);
    const parent = parentKey ? map.get(parentKey) : null;
    if (parent && parent !== item) {
      parent.children.push(item);
    } else {
      roots.push(item);
    }
  });

  const compare = (a, b) => compareSessionRows(a, b, sortCol, sortDir);

  // 排序 Root 節點
  roots.sort(compare);
  nodes.sort(compare);

  // 扁平化
  const flat = [];
  const visited = new Set();
  const traverse = (node, depth, parentName) => {
    const nodeKey = sessionIdentityKey(node);
    if (visited.has(nodeKey)) return;
    visited.add(nodeKey);
    flat.push({
      ...node,
      depth,
      isSubagent: depth > 0 || Boolean(node.parent_session_id),
      parentName: parentName || node.parent_session_id || null
    });
    node.children
      .sort(compare)
      .forEach(child => traverse(child, depth + 1, node.session_name));
  };
  roots.forEach(r => traverse(r, 0, null));
  nodes.forEach(node => {
    if (!visited.has(sessionIdentityKey(node))) {
      traverse(node, 0, null);
    }
  });

  return flat;
}

function sortAndRenderSessionTable() {
  if (!currentSessions || currentSessions.length === 0) {
    renderSessionTable([]);
    return;
  }

  const filteredSessions = getSearchFilteredSessions();
  const flatSessions = sortAndGetFlatSessions(filteredSessions, currentSortColumn, currentSortDirection);
  renderSessionTable(flatSessions);
  updateSortHeadersUI();
}

function updateSortHeadersUI() {
  const headers = document.querySelectorAll('.premium-table th.sortable:not([data-table="monthly"])');
  headers.forEach(th => {
    const column = th.getAttribute('data-sort');
    const icon = th.querySelector('.sort-icon');
    if (!icon) return;

    th.classList.remove('sorted-asc', 'sorted-desc');
    
    if (column === currentSortColumn) {
      if (currentSortDirection === 'asc') {
        th.classList.add('sorted-asc');
        icon.innerHTML = iconMarkup('chevron-up', 'sort-glyph');
      } else {
        th.classList.add('sorted-desc');
        icon.innerHTML = iconMarkup('chevron-down', 'sort-glyph');
      }
    } else {
      icon.innerHTML = `<span class="sort-icon-placeholder">${iconMarkup('chevron-up', 'sort-glyph')}${iconMarkup('chevron-down', 'sort-glyph')}</span>`;
    }
  });
}

// =========================================================================
// 渲染 Session 列表 Table
// =========================================================================
function getSessionSourceBadge(session) {
  if (session.source_kind === 'vscode-chat') {
    return '<span class="badge source-badge" title="GitHub Copilot in VS Code">VS Code</span>';
  }
  if (session.source_kind === 'copilot-app') {
    return '<span class="badge source-badge" title="GitHub Copilot App">App</span>';
  }
  if (session.source_kind === 'antigravity-app') {
    return '<span class="badge source-badge" title="Antigravity App">App</span>';
  }
  if (session.assistant_type === 'antigravity') {
    return '<span class="badge source-badge" title="Antigravity CLI">CLI</span>';
  }
  if (session.assistant_type === 'copilot') {
    return '<span class="badge source-badge" title="GitHub Copilot CLI">CLI</span>';
  }
  if (session.source_kind === 'codex-desktop') {
    return '<span class="badge source-badge" title="Codex Desktop">Desktop</span>';
  }
  if (session.source_kind === 'codex-cli') {
    return '<span class="badge source-badge" title="Codex CLI">CLI</span>';
  }
  if (session.source_kind === 'cursor-agent') {
    return `<span class="badge source-badge cursor-mode-badge cursor-mode-agent" title="${escapeHtml(t('source_cursor_agent_title'))}">${escapeHtml(t('source_cursor_agent'))}</span>`;
  }
  if (session.source_kind === 'cursor-ide') {
    return `<span class="badge source-badge cursor-mode-badge cursor-mode-ide" title="${escapeHtml(t('source_cursor_ide_title'))}">${escapeHtml(t('source_cursor_ide'))}</span>`;
  }
  if (session.source_kind === 'grok-build-usage') {
    return `<span class="badge source-badge" title="${escapeHtml(t('grok_source_usage_title'))}">${escapeHtml(t('grok_source_usage'))}</span>`;
  }
  if (session.source_kind === 'grok-build-context') {
    return `<span class="badge source-badge" title="${escapeHtml(t('grok_source_context_title'))}">${escapeHtml(t('grok_source_context'))}</span>`;
  }
  return '';
}

function getCursorModeBadge(mode) {
  if (mode === 'agent') {
    return getSessionSourceBadge({ source_kind: 'cursor-agent' });
  }
  if (mode === 'ide') {
    return getSessionSourceBadge({ source_kind: 'cursor-ide' });
  }
  return '';
}

function renderSessionTable(sessions) {
  const parentIndex = sessionParentIndexFor(sessions);
  const tbody = document.getElementById('session-list-body');
  const sessionCount = document.getElementById('session-count');
  const cwdFilteredTotal = currentSessionCwdFilter
    ? currentSessions.filter(session => sessionCwdMatchKey(session.cwd) === currentSessionCwdFilter).length
    : currentSessions.length;
  if (currentSessionSearchQuery && currentSessionSearchState === 'loading') {
    sessionCount.textContent = t('session_search_loading');
  } else if (currentSessionSearchQuery && currentSessionSearchState === 'complete') {
    const countKey = currentSessionSearchUnavailable > 0 && !currentSessionCwdFilter
      ? 'session_search_count_partial'
      : 'session_search_count';
    sessionCount.textContent = t(countKey)
      .replace('{matched}', sessions.length)
      .replace('{total}', cwdFilteredTotal)
      .replace('{unavailable}', currentSessionSearchUnavailable);
  } else if (currentSessionCwdFilter) {
    sessionCount.textContent = t('session_cwd_filter_count')
      .replace('{matched}', sessions.length)
      .replace('{total}', currentSessions.length);
  } else {
    sessionCount.textContent = t('session_count').replace('{count}', sessions.length);
  }
  tbody.innerHTML = '';

  const colHeader = document.getElementById('col-assistant-header');
  if (colHeader) {
    if (currentAssistant === 'all' || currentAssistant.includes(',')) {
      colHeader.classList.remove('hidden');
    } else {
      colHeader.classList.add('hidden');
    }
  }

  if (sessions.length === 0) {
    let placeholderKey = 'placeholder_no_sessions';
    if (currentSessionSearchQuery && currentSessionSearchState === 'complete') {
      placeholderKey = currentSessionCwdFilter
        ? 'placeholder_no_session_cwd_search_results'
        : 'placeholder_no_session_search_results';
    } else if (currentSessionCwdFilter) {
      placeholderKey = 'placeholder_no_session_cwd_results';
    }
    tbody.innerHTML = `<tr><td colspan="13" class="placeholder-text">${t(placeholderKey)}</td></tr>`;
    return;
  }

  // 逐列建立 Session 資料列（身分／父層／根節點鍵由預建索引 O(1) 取得）
  sessions.forEach(s => {
    const tr = document.createElement('tr');
    tr.setAttribute('data-session-id', s.session_id);
    tr.setAttribute('data-parent-id', s.parent_session_id || '');
    tr.setAttribute('data-session-key', sessionIdentityKey(s));
    tr.setAttribute('data-parent-key', parentIndex.parentKeyOf(s) || '');
    tr.setAttribute('data-root-key', parentIndex.rootKeyOf(s) || '');

    if (s.isSubagent) {
      tr.classList.add('subagent-row');
    }
    
    // 格式化時間
    const timeFormatted = s.timestamp ? formatLocalTime(s.timestamp, true) : '-';
    const displayCwd = abbreviateHomePath(s.cwd) || '-';

    let assistantBadge = "";
    if (isSupportedAssistant(s.assistant_type)) {
      const meta = getAssistantMeta(s.assistant_type);
      assistantBadge = `<span class="badge" style="${meta.badgeStyle}">${getAssistantLogoHtml(s.assistant_type)} ${meta.shortLabel}</span>`;
    }
    const sourceBadge = getSessionSourceBadge(s);
    const nameSourceBadge = s.assistant_type === 'cursor' ? '' : sourceBadge;
    const modelSourceBadge = s.assistant_type === 'cursor' ? sourceBadge : '';

    const astColumn = (currentAssistant === 'all' || currentAssistant.includes(',')) ? `<td class="session-agent-column">${assistantBadge}</td>` : '';

    // 依據 depth 縮排會話名稱，並呈現樹狀連接線與子代理標籤
    let nameCellContent = '';
    if (s.isSubagent) {
      const paddingLeft = s.depth * 16;
      const connectorLeft = (s.depth - 1) * 16 + 4;
      const nickname = s.agent_nickname || '';
      // Subagent 第一列只顯示具實際語意的角色，排除與 Subagent badge 重複的 sub-agent/subagent
      const rawRole = (s.agent_role || '').trim();
      const semanticRole = rawRole && !['sub-agent', 'subagent'].includes(rawRole.toLowerCase()) ? rawRole : '';
      const subagentDisplayName = s.session_name || s.session_id;
      nameCellContent = `
        <div class="session-name-wrapper is-subagent" style="padding-left: ${paddingLeft}px;">
          ${s.depth > 0 ? `<span class="tree-connector" style="left: ${connectorLeft}px;" aria-hidden="true"></span>` : ''}
          <div style="display: flex; flex-wrap: wrap; gap: 4px; align-items: center; margin-bottom: 3px;">
            <span class="badge subagent-badge" title="${escapeHtml(t('subagent_parent_label'))}: ${escapeHtml(s.parentName || '')}">${escapeHtml(t('subagent_label'))}</span>
            ${nameSourceBadge}
            ${nickname ? `<span class="badge agent-nickname-badge" title="${escapeHtml(t('assistant_nickname_label'))}: ${escapeHtml(nickname)}">${escapeHtml(nickname)}</span>` : ''}
            ${semanticRole ? `<span class="badge agent-role-badge" title="${escapeHtml(t('assistant_role_label'))}: ${escapeHtml(semanticRole)}">${escapeHtml(semanticRole)}</span>` : ''}
          </div>
          <button type="button" class="session-name-text" aria-haspopup="dialog" title="${escapeHtml(subagentDisplayName)}">${escapeHtml(subagentDisplayName)}</button>
          <span class="session-id-sub">${escapeHtml(String(s.session_id))}</span>
        </div>
      `;
    } else {
      nameCellContent = `
        <div class="session-name-wrapper">
          <button type="button" class="session-name-text" aria-haspopup="dialog" title="${escapeHtml(s.session_name || s.session_id)}">${escapeHtml(s.session_name || s.session_id)}</button>
          ${nameSourceBadge}
          <span class="session-id-sub">${escapeHtml(String(s.session_id))}</span>
        </div>
      `;
    }

    tr.innerHTML = `
      <td class="session-name-cell">
        ${nameCellContent}
      </td>
      ${astColumn}
      <td class="model-column">
        <div class="model-cell-content">
          <span class="badge highlight">${escapeHtml(s.model)}</span>
          ${modelSourceBadge}
          ${s.reasoning_effort ? `<span class="badge" style="background: rgba(127, 142, 163, 0.15); color: #aeb9c8; font-size: 11px; font-weight: 600;">${escapeHtml(s.reasoning_effort)}</span>` : ''}
        </div>
      </td>
      <td><span class="badge">${s.max_turn_no}</span></td>
      <td style="color: var(--text-secondary);">${formatToken(s.total_input_tokens || 0)}</td>
      <td style="color: var(--text-secondary);">${formatToken(s.total_output_tokens || 0)}</td>
      <td style="color: #aeb9c8;">${formatToken(s.total_reasoning_tokens || 0)}</td>
      <td style="color: #34d399;">${formatToken(s.total_cache_read_tokens || 0)}</td>
      <td style="font-weight: 700; color: #fbbf24;">${formatToken(s.total_tokens)}</td>
      <td style="font-weight: 700; color: var(--accent-cyan);">${formatCost(s.cost_usd || 0)}</td>
      <td>${formatDuration(s.duration_ms)}</td>
      <td style="color: var(--text-secondary);">${timeFormatted}</td>
      <td class="session-cwd-column">
        <span class="session-cwd-value" title="${escapeHtml(displayCwd)}">${escapeHtml(displayCwd)}</span>
      </td>
    `;

    // 當點擊 Session 時，開啟對話詳細還原
    tr.addEventListener('click', () => {
      openSessionTimeline(s, tr.querySelector('.session-name-text'));
    });

    // 群組 Hover 高亮：比對預先寫入的 data-root-key／data-parent-key／
    // data-session-key，每次 mouseenter 只做 O(列數) DOM 操作，不再逐列
    // 重算根節點（comment 4436837586）。
    tr.addEventListener('mouseenter', () => {
      const rootKey = tr.getAttribute('data-root-key');
      tbody.querySelectorAll('tr').forEach(row => {
        const sid = row.getAttribute('data-session-key');
        const pid = row.getAttribute('data-parent-key');
        const rowRootKey = row.getAttribute('data-root-key');

        if (sid === rootKey || pid === rootKey || rowRootKey === rootKey) {
          row.classList.add('family-highlight');
        }
      });
    });

    tr.addEventListener('mouseleave', () => {
      tbody.querySelectorAll('tr').forEach(row => {
        row.classList.remove('family-highlight');
      });
    });

    tbody.appendChild(tr);
  });
}

// =========================================================================
// 會話對話抽屜
// =========================================================================
function initSessionDrawer(drawer) {
  const search = document.getElementById('timeline-search-input');
  const clear = document.getElementById('timeline-search-clear');
  let pointerOnBackdrop = false;

  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_CHAT_PREFERENCES_KEY));
    for (const key of Object.keys(sessionChatOptions)) {
      if (typeof saved?.[key] === 'boolean') sessionChat.preferences[key] = saved[key];
    }
  } catch {
    // 瀏覽器禁止儲存偏好或格式無效時，仍可調整目前頁面的顯示選項。
  }

  for (const [key, id] of Object.entries(sessionChatOptions)) {
    const checkbox = document.getElementById(id);
    checkbox.checked = sessionChat.preferences[key];
    checkbox.addEventListener('change', () => {
      sessionChat.preferences[key] = checkbox.checked;
      try {
        localStorage.setItem(SESSION_CHAT_PREFERENCES_KEY, JSON.stringify(sessionChat.preferences));
      } catch {
        // 偏好仍保留在目前頁面。
      }
      updateSessionChatView();
    });
  }

  const updateSearch = () => {
    updateSessionChatView();
    drawer.querySelector('.drawer-body').scrollTop = 0;
  };
  search.addEventListener('input', updateSearch);
  clear.addEventListener('click', () => {
    search.value = '';
    search.focus();
    updateSearch();
  });

  document.getElementById('close-drawer-btn').addEventListener('click', closeDrawer);
  drawer.addEventListener('cancel', event => {
    event.preventDefault();
    closeDrawer();
  });
  drawer.addEventListener('pointerdown', event => {
    const bounds = drawer.getBoundingClientRect();
    pointerOnBackdrop = event.target === drawer && (
      event.clientX < bounds.left || event.clientX >= bounds.right
      || event.clientY < bounds.top || event.clientY >= bounds.bottom
    );
  });
  drawer.addEventListener('click', event => {
    if (pointerOnBackdrop && event.target === drawer) closeDrawer();
    pointerOnBackdrop = false;
  });

  let conversationWidth = 0;
  const observer = new ResizeObserver(([entry]) => {
    if (!drawer.open || entry.contentRect.width === conversationWidth) return;
    conversationWidth = entry.contentRect.width;
    measureSessionChatPreviews(true);
  });
  observer.observe(document.getElementById('timeline-items'));
  updateSessionChatView();
}

async function openSessionTimeline(session, trigger = document.activeElement, options = null) {
  const drawer = document.getElementById('timeline-drawer');
  const search = document.getElementById('timeline-search-input');
  const timeline = document.getElementById('timeline-items');
  const title = document.getElementById('drawer-session-name');
  const assistant = session.assistant_type || currentAssistant;

  sessionChat.request?.abort();
  const request = new AbortController();
  sessionChat.request = request;
  if (!drawer.open || !drawer.contains(trigger)) {
    sessionChat.trigger = trigger;
  }
  sessionChat.rows = null;

  title.textContent = session.session_name || session.session_id;
  title.title = title.textContent;
  document.getElementById('drawer-session-id').textContent = session.session_id;
  document.getElementById('timeline-session-details').open = false;
  search.value = '';
  search.disabled = true;
  timeline.replaceChildren();
  updateSessionChatView();
  updateSessionChatSummary(session);
  setSessionChatStatus(t('drawer_loading'), 'loading');

  if (!drawer.open) drawer.showModal();
  drawer.querySelector('.drawer-body').scrollTop = 0;

  // 同一個 session ID 可能出現在不同來源，或同時是主會話及合成子代理。
  const params = new URLSearchParams();
  if (session.source_kind) params.set('source_kind', session.source_kind);
  if (session.source_dir_key) params.set('source_dir_key', session.source_dir_key);
  if (session.parent_session_id !== undefined) {
    params.set('parent_session_id', session.parent_session_id || '');
  }
  const query = params.toString();
  const url = `/api/${encodeURIComponent(assistant)}/session/${encodeURIComponent(session.session_id)}${query ? `?${query}` : ''}`;

  try {
    const response = await fetch(url, { signal: request.signal });
    if (response.status === 404) {
      const error = await response.json().catch(() => ({}));
      if (request.signal.aborted) return;
      const reasonMessage = {
        no_events_yet: 'drawer_no_events_yet',
        file_missing: assistant === 'codex'
          ? 'drawer_codex_file_missing'
          : 'drawer_file_missing',
        content_unavailable: assistant === 'codex'
          ? 'drawer_codex_content_unavailable'
          : 'drawer_content_unavailable',
      }[error.reason];
      const message = reasonMessage
        ? t(reasonMessage)
        : (typeof error.error === 'string' && error.error.trim()) || t('drawer_load_failed_cleaned');
      setSessionChatStatus(message, error.reason === 'no_events_yet' ? 'empty' : 'error');
      return;
    }

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (request.signal.aborted) return;

    const metadata = data?.metadata || {};
    const events = Array.isArray(data?.timeline) ? data.timeline : [];
    updateSessionChatSummary(session, metadata);
    const fragment = document.createDocumentFragment();
    sessionChat.rows = events.map((item, index) => createSessionChatRow(
      item, index, metadata.assistant_type || assistant,
    )).filter(Boolean);
    for (const row of sessionChat.rows) fragment.append(row.element);
    timeline.append(fragment);
    search.disabled = !sessionChat.rows.some(row => row.searchText);
    updateSessionChatView();
    if (options && typeof options.targetItemIndex === 'number') {
      focusTimelineSearchTarget(options);
    }
  } catch (error) {
    if (request.signal.aborted) return;
    console.error('獲取會話細節失敗:', error);
    setSessionChatStatus(t('drawer_load_failed'), 'error');
  } finally {
    if (sessionChat.request === request) sessionChat.request = null;
  }
}

function focusTimelineSearchTarget(options) {
  if (!sessionChat.rows) return;
  const targetRow = sessionChat.rows.find(row => row.itemIndex === options.targetItemIndex);
  if (!targetRow) return;

  if (targetRow.kind !== 'message') {
    sessionChat.preferences.chatOnly = false;
    const chatOnlyCheckbox = document.getElementById(sessionChatOptions.chatOnly);
    if (chatOnlyCheckbox) chatOnlyCheckbox.checked = false;
    if (Object.hasOwn(sessionChatOptions, targetRow.kind)) {
      sessionChat.preferences[targetRow.kind] = true;
      const kindCheckbox = document.getElementById(sessionChatOptions[targetRow.kind]);
      if (kindCheckbox) kindCheckbox.checked = true;
    }
    updateSessionChatView();
  }

  if (targetRow.detail) {
    targetRow.detail.open = true;
  }
  if (targetRow.reasoning) {
    const queryLower = String(options.highlightQuery || '').trim().toLowerCase();
    const inReplyBody = queryLower && targetRow.searchText
      ? targetRow.searchText.toLowerCase().includes(queryLower)
      : false;
    if (!inReplyBody) {
      targetRow.reasoning.hidden = false;
      targetRow.reasoning.open = true;
    }
  }
  if (targetRow.preview) {
    targetRow.preview.expanded = true;
    showSessionChatPreview(targetRow.preview);
  }

  targetRow.element.classList.add('chat-row-search-target');
  requestAnimationFrame(() => {
    targetRow.element.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  setTimeout(() => {
    targetRow.element.classList.remove('chat-row-search-target');
  }, 3000);
}

function closeDrawer() {
  const drawer = document.getElementById('timeline-drawer');
  if (!drawer.open) return;

  sessionChat.request?.abort();
  sessionChat.request = null;
  sessionChat.rows = null;
  document.getElementById('timeline-items').replaceChildren();
  drawer.close();
  const trigger = sessionChat.trigger;
  const sessionKey = trigger?.closest('tr')?.dataset.sessionKey;
  const focusTarget = trigger?.isConnected
    ? trigger
    : sessionKey && document.querySelector(`[data-session-key="${CSS.escape(sessionKey)}"] .session-name-text`);
  focusTarget?.focus({ preventScroll: true });
  sessionChat.trigger = null;
}

function setSessionChatStatus(text, state = 'idle') {
  const status = document.getElementById('timeline-status');
  status.dataset.state = state;
  status.textContent = text;
}

function updateSessionChatSummary(session, metadata) {
  const values = {
    cwd: abbreviateHomePath(metadata?.cwd || session.cwd) || '-',
    repo: metadata?.repository || '-',
    branch: metadata?.git_branch || '-',
    model: metadata?.selected_model || session.model || '-',
    effort: metadata?.reasoning_effort || session.reasoning_effort || '',
    nickname: metadata?.agent_nickname || session.agent_nickname || '',
    role: metadata?.agent_role || session.agent_role || '',
    input: formatToken(metadata?.total_input_tokens || session.total_input_tokens || 0),
    output: formatToken(metadata?.total_output_tokens || session.total_output_tokens || 0),
    reasoning: formatToken(metadata?.total_reasoning_tokens || session.total_reasoning_tokens || 0),
    cache: formatToken(metadata?.total_cache_read_tokens || session.total_cache_read_tokens || 0),
    tokens: formatToken(metadata?.total_tokens || session.total_tokens || 0),
    compaction: metadata ? formatNumber(metadata.compaction_count ?? 0) : '-',
    cost: formatCost(session.cost_usd),
  };

  for (const [key, value] of Object.entries(values)) {
    const element = document.getElementById(`meta-${key}`);
    element.textContent = value;
    element.title = value === '-' ? '' : value;
  }
  document.getElementById('meta-effort').hidden = !values.effort;
  for (const key of ['nickname', 'role']) {
    document.getElementById(`drawer-meta-${key}-container`).hidden = !values[key];
  }
}

function updateSessionChatView() {
  const drawer = document.getElementById('timeline-drawer');
  const search = document.getElementById('timeline-search-input');
  const preferences = sessionChat.preferences;
  const pattern = createSessionChatSearch(search.value);
  const showDetails = !preferences.chatOnly;
  const showReasoning = showDetails && preferences.reasoning && !pattern;
  drawer.dataset.showMetadata = preferences.metadata;
  document.getElementById('timeline-detail-options').hidden = !showDetails;
  document.getElementById('timeline-search-clear').hidden = !search.value;

  if (!sessionChat.rows) return;
  let visibleCount = 0;

  for (const row of sessionChat.rows) {
    const match = pattern && row.searchText ? pattern.exec(row.searchText) : null;
    const visible = pattern
      ? Boolean(match)
      : row.kind === 'message' || row.kind === 'notice' || (showDetails && preferences[row.kind]);
    row.element.hidden = !visible;
    if (!visible) continue;
    visibleCount++;

    if (row.reasoning) row.reasoning.hidden = !showReasoning;
    if (row.preview) {
      row.preview.excerpt = match ? sessionChatSearchExcerpt(row.searchText, match) : null;
      row.preview.searchExpanded = pattern ? row.preview.searchExpanded ?? false : null;
      showSessionChatPreview(row.preview);
    }
  }

  if (pattern) {
    const count = new Intl.NumberFormat(localeForFormatting[currentLang]).format(visibleCount);
    setSessionChatStatus(visibleCount
      ? t('drawer_search_results').replace('{count}', count)
      : t('drawer_search_no_results'), visibleCount ? 'results' : 'empty');
  } else {
    const emptyMessage = sessionChat.rows.length ? 'drawer_no_visible_messages' : 'drawer_no_events';
    setSessionChatStatus(visibleCount ? '' : t(emptyMessage), visibleCount ? 'idle' : 'empty');
  }
  measureSessionChatPreviews();
}

function chatElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function chatTime(timestamp) {
  const date = parseUsageTimestamp(timestamp);
  if (!date) return null;
  const time = chatElement('time', 'chat-time chat-metadata', formatLocalTime(timestamp));
  time.dateTime = date.toISOString();
  time.title = date.toLocaleString(localeForFormatting[currentLang]);
  return time;
}

function createSessionChatRow(item, index, assistantType) {
  const row = buildSessionChatRow(item, index, assistantType);
  if (row) row.itemIndex = index;
  return row;
}

function buildSessionChatRow(item, index, assistantType) {
  const data = item?.event_data || {};
  const time = chatTime(data.timestamp);

  if (item?.event_type === 'ToolStep') return createChatToolRow(data, time);
  if (item?.event_type === 'SystemStatus') return createChatSystemRow(data, time);
  if (item?.event_type === 'Reasoning') {
    return createChatDetailRow('reasoning', t('drawer_reasoning_text'), data.reasoning, time);
  }
  if (item?.event_type !== 'UserPrompt' && item?.event_type !== 'AssistantReply') return null;

  const user = item.event_type === 'UserPrompt';
  const reply = user ? null : readSessionChatReply(data);
  const text = user ? data.prompt_text ?? data.prompt ?? '' : reply.text;
  if (user && data.sender_role === 'agent') {
    return createChatDetailRow('system', t('drawer_agent_context'), text, time);
  }

  const row = chatElement('li', `chat-row chat-row-${user ? 'user' : 'assistant'}`);
  const message = chatElement('article', 'chat-message');
  const heading = chatElement('div', 'chat-message-heading');
  const body = chatElement('div', user ? 'chat-text' : 'reply-content');

  const tokens = user ? null : createChatTokenStats(data);
  const reasoningText = reply?.reasoning.trim();
  const hasAttachments = user && Array.isArray(data.attachments) && data.attachments.length > 0;

  if (!text.trim() && !hasAttachments) {
    if (reasoningText) {
      const reasoningRow = createChatDetailRow('reasoning', t('drawer_reasoning_text'), reasoningText, time);
      if (tokens) reasoningRow.element.firstElementChild.append(tokens);
      return reasoningRow;
    }
    if (!tokens) return null;
    row.className = 'chat-row chat-row-detail';
    heading.append(chatElement('span', 'chat-sender', t('drawer_tokens_only')));
    if (time) heading.append(time);
    message.append(heading, tokens);
    row.append(message);
    return { kind: 'metadata', element: row };
  }

  const sender = chatElement('span', 'chat-sender', user ? t('sender_user') : getAssistantMeta(assistantType).senderName);
  if (!user && isSupportedAssistant(assistantType)) {
    sender.insertAdjacentHTML('afterbegin', getAssistantLogoHtml(assistantType));
  }
  heading.append(sender);
  if (!user && data.model) {
    const model = chatElement('span', 'chat-model chat-metadata', data.model);
    if (data.reasoning_effort) model.title = `${t('drawer_effort')} · ${data.reasoning_effort}`;
    heading.append(model);
  }
  if (time) heading.append(time);
  if (!user) heading.append(createChatCopyButton(text));
  message.append(heading);

  if (user) body.textContent = text;
  else body.innerHTML = renderSafeMarkdown(text);
  if (text.trim()) message.append(body);
  const preview = text.trim() ? createSessionChatPreview(body, index) : null;
  if (preview) message.append(preview.text, preview.button);
  if (hasAttachments) message.append(createChatAttachments(data.attachments));
  if (tokens) message.append(tokens);
  const reasoning = reasoningText
    ? createChatDetail(t('drawer_reasoning_text'), null, () => chatElement('pre', null, reasoningText))
    : null;
  if (reasoning) message.append(reasoning);

  row.append(message);
  return {
    kind: 'message',
    element: row,
    searchText: normalizeSessionChatText(body.textContent),
    reasoning,
    preview,
  };
}

function createSessionChatPreview(body, index) {
  const original = body.textContent.trim().slice(0, 1500);
  const text = chatElement('div', 'chat-text chat-preview', original);
  const button = chatElement('button', 'chat-disclosure-button');
  const preview = {
    body, text, button, original, long: null, expanded: false, searchExpanded: null, excerpt: null,
  };
  body.id = `timeline-message-${index}`;
  button.type = 'button';
  button.setAttribute('aria-controls', body.id);
  button.addEventListener('click', () => {
    const key = preview.searchExpanded === null ? 'expanded' : 'searchExpanded';
    preview[key] = !preview[key];
    showSessionChatPreview(preview);
    if (!preview[key]) button.scrollIntoView({ block: 'nearest' });
  });
  showSessionChatPreview(preview);
  return preview;
}

function showSessionChatPreview(preview) {
  const expanded = preview.searchExpanded ?? preview.expanded;
  const cropped = preview.long && !expanded;
  const showExcerpt = cropped && Boolean(preview.excerpt);
  preview.body.hidden = Boolean(cropped);
  preview.text.hidden = !cropped;
  preview.button.hidden = !preview.long;
  preview.button.setAttribute('aria-expanded', String(Boolean(preview.long && expanded)));
  const label = t(expanded ? 'drawer_show_less' : 'drawer_show_more');
  if (preview.button.textContent !== label) preview.button.textContent = label;
  if (showExcerpt) {
    const { before, match, after } = preview.excerpt;
    preview.text.replaceChildren(before, chatElement('mark', null, match), after);
  } else if (preview.text.textContent !== preview.original || preview.text.childElementCount) {
    preview.text.textContent = preview.original;
  }
  preview.text.classList.toggle('chat-search-excerpt', showExcerpt);
}

function measureSessionChatPreviews(widthChanged = false) {
  const previews = [];

  for (const row of sessionChat.rows || []) {
    if (!row.preview) continue;
    if (widthChanged) row.preview.long = null;
    if (row.element.hidden || row.preview.long !== null) continue;
    row.preview.body.hidden = false;
    row.preview.text.hidden = true;
    row.preview.button.hidden = true;
    previews.push(row.preview);
  }

  // 先統一顯示內文再量測，避免每則訊息交錯觸發排版。
  for (const preview of previews) {
    const lineHeight = Number.parseFloat(getComputedStyle(preview.body).lineHeight);
    preview.long = preview.body.scrollHeight > lineHeight * 6 + 1;
  }
  for (const preview of previews) showSessionChatPreview(preview);
}

function createChatAttachments(attachments) {
  const list = chatElement('div', 'bubble-attachments');
  for (const attachment of attachments) {
    const path = attachment?.filePath || attachment?.path || t('attachment_unknown_filename');
    const basename = path.split(/[\\/]/).pop();
    const badge = chatElement('span', 'attachment-badge', `[${attachment?.type || 'file'}] ${basename}`);
    badge.title = path;
    list.append(badge);
  }
  return list;
}

function createChatTokenStats(data) {
  const stats = chatElement('div', 'turn-token-stats chat-metadata');
  const fields = [
    ['input_tokens', 'input_tokens_label', 'input'],
    ['output_tokens', 'output_tokens_label', 'output'],
    ['reasoning_tokens', 'reasoning_tokens_label', 'reasoning'],
    ['cache_read_tokens', 'cache_read_label', 'cache'],
    ['cache_write_tokens', 'cache_write_label', 'cache'],
    ['total_tokens', 'total_tokens_label', 'total'],
  ];
  for (const [key, label, type] of fields) {
    const value = data[key];
    if (typeof value !== 'number' || value === 0) continue;
    const badge = chatElement('span', `token-badge ${type}`, `${t(label)} ${formatToken(value)}`);
    badge.title = `${t(label)} ${formatNumber(value)}`;
    stats.append(badge);
  }
  const duration = formatDuration(data.duration_ms);
  if (duration !== '-') {
    stats.append(chatElement('span', 'token-badge', `${t('drawer_duration')} ${duration}`));
  }
  return stats.childElementCount ? stats : null;
}

function createChatCopyButton(markdown) {
  const button = chatElement('button', 'copy-markdown-btn', t('copy_markdown'));
  button.type = 'button';
  button.title = t('copy_markdown_title');
  let resetTimer;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      button.textContent = t('copy_success');
      button.classList.add('copied');
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        button.textContent = t('copy_markdown');
        button.classList.remove('copied');
      }, 2000);
    } catch (error) {
      console.error('Failed to copy text:', error);
      button.textContent = t('copy_failed');
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => { button.textContent = t('copy_markdown'); }, 2000);
    }
  });
  return button;
}

function createChatDetail(label, time, makeContent) {
  const detail = chatElement('details', 'chat-detail');
  const summary = chatElement('summary');
  summary.append(label);
  if (time) summary.append(' ', time);
  detail.append(summary);

  function reveal() {
    if (!detail.open) return;
    const body = chatElement('div', 'chat-detail-body');
    body.append(makeContent());
    detail.append(body);
    detail.removeEventListener('toggle', reveal);
  }
  detail.addEventListener('toggle', reveal);
  return detail;
}

function createChatDetailRow(kind, label, text, time) {
  if (!text?.trim()) return null;
  const row = chatElement('li', 'chat-row chat-row-detail');
  const detail = createChatDetail(label, time, () => chatElement('pre', null, text));
  row.append(detail);
  return { kind, element: row, detail };
}

function createChatSystemRow(data, time) {
  // 缺口提示不屬於可隱藏的系統訊息，只看對話時也要顯示。
  if (data.status_type === 'segment_missing') {
    const notice = chatElement('li', 'chat-row chat-row-detail');
    notice.append(chatElement('div', 'chat-system-status', t('drawer_codex_segment_missing')));
    return { kind: 'notice', element: notice };
  }

  const knownMessages = {
    '會話開始 (Session Started)': 'session_started',
    '會話結束 (Session Ended)': 'session_ended',
    '會話狀態壓縮完成 (Session Compaction Completed)': 'session_compaction',
  };
  const message = Object.hasOwn(knownMessages, data.message) ? t(knownMessages[data.message]) : data.message;
  const label = {
    system_prompt: 'drawer_system_instructions',
    developer_instruction: 'drawer_developer_instructions',
    compaction: 'system_compaction',
  }[data.status_type];
  if (label || message?.length > 160 || message?.includes('\n')) {
    return createChatDetailRow('system', t(label || 'system_status'), message, time);
  }
  if (!message?.trim()) return null;

  const row = chatElement('li', 'chat-row chat-row-detail');
  const summary = chatElement('div', 'chat-system-status', message);
  if (time) summary.append(time);
  row.append(summary);
  return { kind: 'system', element: row };
}

function createChatToolRow(data, time) {
  const status = data.status || (data.result ? 'success' : 'running');
  const statusLabel = {
    running: 'tool_status_executing',
    success: 'tool_status_success',
    failed: 'tool_status_failed',
  }[status] || 'tool_status_executing';
  const label = chatElement('span', 'tool-info');
  label.append(chatElement('span', 'tool-name', data.tool_name || t('drawer_tools')));
  const badge = chatElement('span', 'chat-tool-status', t(statusLabel));
  badge.dataset.status = status;
  label.append(' ', badge);

  const detail = createChatDetail(label, time, () => {
    const args = stringifyToolValue(data.arguments, '{}');
    const result = stringifyToolValue(data.result?.textResultForLlm ?? data.result?.content ?? data.result);
    const content = document.createDocumentFragment();
    for (const [text, label, sizeLabel] of [
      [args, 'tool_arguments', 'tool_args_size'],
      [result, 'tool_result', 'tool_output_size'],
    ]) {
      const section = chatElement('div', 'detail-section');
      const size = formatHumanBytes(getUtf8ByteLength(text));
      section.append(
        chatElement('span', null, `${t(label)} · ${t(sizeLabel)} ${size}`),
        chatElement('pre', null, text || t('no_returned_data')),
      );
      content.append(section);
    }
    return content;
  });
  const row = chatElement('li', 'chat-row chat-row-detail');
  row.append(detail);
  return { kind: 'tools', element: row, detail };
}

// =========================================================================
// Helpers / Utilities
// =========================================================================
function formatNumber(num) {
  if (num === null || num === undefined) return '-';
  return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function getUtf8ByteLength(value) {
  if (value === null || value === undefined) return 0;
  return utf8TextEncoder.encode(String(value)).length;
}

function stringifyToolValue(value, fallback = '') {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') return value;
  const json = JSON.stringify(value, null, 2);
  return json === undefined ? String(value) : json;
}

function formatHumanBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${formatNumber(n)} B`;

  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = n / 1024;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }

  const formatted = value < 10 ? value.toFixed(1) : Math.round(value).toString();
  return `${formatted} ${units[unitIndex]}`;
}

function formatToken(num) {
  if (num === null || num === undefined) return '-';
  const n = Number(num);
  if (isNaN(n)) return '-';
  const thousand = 1000;
  const million = 1000000;
  const billion = 1000000000;
  const billionThreshold = 1024 * million;
  const formatCompactValue = (value) => {
    const rounded = Number(value.toFixed(1));
    return Number.isInteger(rounded) ? rounded.toString() : rounded.toFixed(1);
  };

  if (n > billionThreshold) {
    return `${(n / billion).toFixed(2)}b`;
  }
  if (n >= million) {
    return `${formatCompactValue(n / million)}m`;
  }
  if (n >= thousand) {
    return `${formatCompactValue(n / thousand)}k`;
  }
  return n.toString();
}

function calculatePercentage(part, total) {
  const denominator = Number(total) || 0;
  if (!denominator) return '0.00%';
  const percent = ((Number(part) || 0) / denominator) * 100;
  if (percent < 10) return `${percent.toFixed(2)}%`;
  if (percent < 100) return `${percent.toFixed(1)}%`;
  return `${Math.round(percent)}%`;
}

function formatDuration(ms) {
  if (ms === null || ms === undefined || ms === 0) return '-';
  if (ms < 1000) return `${ms}ms`;
  
  const totalSecs = ms / 1000;
  if (totalSecs < 60) {
    return `${totalSecs.toFixed(1)}s`;
  }
  
  const totalSecsInt = Math.floor(totalSecs);
  const hours = Math.floor(totalSecsInt / 3600);
  const minutes = Math.floor((totalSecsInt % 3600) / 60);
  const seconds = totalSecsInt % 60;
  
  const pad = (num) => String(num).padStart(2, '0');
  
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  } else {
    return `${minutes}:${pad(seconds)}`;
  }
}

function formatLocalTime(isoString, includeSeconds = true) {
  if (!isoString) return '';
  try {
    const date = parseUsageTimestamp(isoString);
    if (!date) return '';
    const pad = (num) => String(num).padStart(2, '0');
    const hours = pad(date.getHours());
    const minutes = pad(date.getMinutes());
    if (includeSeconds) {
      const seconds = pad(date.getSeconds());
      return `${hours}:${minutes}:${seconds}`;
    }
    return `${hours}:${minutes}`;
  } catch (err) {
    return '';
  }
}

function escapeHtml(unsafe) {
  if (!unsafe) return '';
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// =========================================================================
// API 呼叫: 載入月份清單
// =========================================================================
async function fetchMonths(selectedMonth = null, assistant = currentAssistant, keepMonth = false) {
  try {
    const resolvedAssistant = normalizeAssistant(assistant);
    const res = await fetch(`/api/${resolvedAssistant}/months`);
    const data = await res.json();

    if (currentAssistant !== resolvedAssistant) return;
    
    const monthSelect = document.getElementById('month-select');
    if (!monthSelect) return;

    const currentMonthVal = /^\d{4}-\d{2}$/.test(monthSelect.value) ? monthSelect.value : null;
    const urlMonth = getUrlDateForTab('monthly');
    const now = new Date();
    const thisMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const targetMonth = selectedMonth || (keepMonth ? (currentMonthVal || urlMonth || thisMonthStr) : (urlMonth || currentMonthVal));
    
    monthSelect.innerHTML = '';

    if (!data.months || data.months.length === 0) {
      monthSelect.innerHTML = `<option value="" disabled selected>${t('no_month_logs')}</option>`;
      if (activeTab === 'monthly') {
        currentMonthlyData = null;
        toggleEmptyState(true, resolvedAssistant);
      }
      return;
    }

    const availableMonths = [...data.months];
    if (targetMonth && /^\d{4}-\d{2}$/.test(targetMonth) && !availableMonths.includes(targetMonth)) {
      availableMonths.push(targetMonth);
      availableMonths.sort((a, b) => b.localeCompare(a));
    }

    let monthToLoad = targetMonth && /^\d{4}-\d{2}$/.test(targetMonth) ? targetMonth : availableMonths[0];
    let hasSelected = false;

    availableMonths.forEach((month) => {
      const opt = document.createElement('option');
      opt.value = month;
      opt.textContent = month;
      if (targetMonth && month === targetMonth) {
        opt.selected = true;
        monthToLoad = month;
        hasSelected = true;
      }
      monthSelect.appendChild(opt);
    });

    if (!hasSelected && monthSelect.options.length > 0) {
      monthSelect.options[0].selected = true;
      monthToLoad = monthSelect.options[0].value;
    }

    if (activeTab === 'monthly') {
      await loadMonthlyData(monthToLoad, resolvedAssistant);
    }

  } catch (err) {
    console.error('獲取月份清單失敗:', err);
    showNotification(t('load_failed'), 'error');
  }
}

async function reloadMonthlyData() {
  const monthSelect = document.getElementById('month-select');
  const selectedMonth = monthSelect.value;
  await fetchMonths(selectedMonth);
}

// =========================================================================
// API 呼叫: 載入年份清單
// =========================================================================
async function fetchYears(selectedYear = null, assistant = currentAssistant, keepYear = false) {
  try {
    const resolvedAssistant = normalizeAssistant(assistant);
    const res = await fetch(`/api/${resolvedAssistant}/years`);
    const data = await res.json();

    if (currentAssistant !== resolvedAssistant) return;
    
    const yearSelect = document.getElementById('year-select');
    if (!yearSelect) return;

    const currentYearVal = /^\d{4}$/.test(yearSelect.value) ? yearSelect.value : null;
    const urlYear = getUrlDateForTab('yearly');
    const now = new Date();
    const thisYearStr = String(now.getFullYear());
    const targetYear = selectedYear || (keepYear ? (currentYearVal || urlYear || thisYearStr) : (urlYear || currentYearVal));
    
    yearSelect.innerHTML = '';

    if (!data.years || data.years.length === 0) {
      yearSelect.innerHTML = `<option value="" disabled selected>${t('no_year_logs')}</option>`;
      if (activeTab === 'yearly') {
        currentYearlyData = null;
        toggleEmptyState(true, resolvedAssistant);
      }
      return;
    }

    const availableYears = [...data.years];
    if (targetYear && /^\d{4}$/.test(targetYear) && !availableYears.includes(targetYear)) {
      availableYears.push(targetYear);
      availableYears.sort((a, b) => b.localeCompare(a));
    }

    let yearToLoad = targetYear && /^\d{4}$/.test(targetYear) ? targetYear : availableYears[0];
    let hasSelected = false;

    availableYears.forEach((year) => {
      const opt = document.createElement('option');
      opt.value = year;
      opt.textContent = year;
      if (targetYear && year === targetYear) {
        opt.selected = true;
        yearToLoad = year;
        hasSelected = true;
      }
      yearSelect.appendChild(opt);
    });

    if (!hasSelected && yearSelect.options.length > 0) {
      yearSelect.options[0].selected = true;
      yearToLoad = yearSelect.options[0].value;
    }

    if (activeTab === 'yearly') {
      await loadYearlyData(yearToLoad, resolvedAssistant);
    }

  } catch (err) {
    console.error('獲取年份清單失敗:', err);
    showNotification(t('load_failed'), 'error');
  }
}

async function reloadYearlyData() {
  const yearSelect = document.getElementById('year-select');
  if (yearSelect) {
    const selectedYear = yearSelect.value;
    await fetchYears(selectedYear);
  }
}

// =========================================================================
// API 呼叫: 載入單年彙整數據
// =========================================================================
async function loadYearlyData(year, assistant = currentAssistant) {
  if (activeTab !== 'yearly') return;
  if (!year || year === 'undefined' || year === 'null') {
    return;
  }
  const resolvedAssistant = normalizeAssistant(assistant);
  updateUrlParams();
  const mySeq = ++yearlyRequestSeq;
  const isCurrent = () => mySeq === yearlyRequestSeq
    && currentAssistant === resolvedAssistant && activeTab === 'yearly';
  const dimView = !currentYearlyData || currentYearlyData.year !== year;
  yearlyInFlightTarget = year;
  showViewLoading(dimView);
  try {
    setTitleMarkup('sync', year);

    const res = await fetch(`/api/${resolvedAssistant}/yearly/${year}`);
    if (!isCurrent()) return;
    if (res.status === 404) {
      showNoDataForYear(year, resolvedAssistant);
      return;
    }
    
    const data = await res.json();
    if (!isCurrent()) return;
    modelSessionDetailsCache.clear();
    toggleEmptyState(false, resolvedAssistant);
    renderYearlyDashboard(data);

  } catch (err) {
    console.error('載入年份彙整失敗:', err);
    if (isCurrent()) showNotification(t('yearly_load_failed'), 'error');
  } finally {
    if (mySeq === yearlyRequestSeq) yearlyInFlightTarget = null;
    if (isCurrent()) {
      hideViewLoading();
      clearTitleSpinner();
    }
  }
}

// =========================================================================
// 渲染年報看板數據
// =========================================================================
function renderYearlyDashboard(data) {
  currentYearlyData = data;
  const { year, summary, monthly_breakdown, models, projects, agent_breakdown } = data;

  // 1. 更新標題
  setTitleMarkup('calendar', year);

  // 2. 更新指標卡片
  const activeAgents = getActiveAgents();
  const isMulti = activeAgents.length > 1;
  const yearlyInputTokens = summary.total_input_tokens || 0;

  if (!isMulti) {
    const totalTokensEl = document.getElementById('yearly-stat-total-tokens');
    const inputTokensEl = document.getElementById('yearly-stat-input-tokens');
    const outputTokensEl = document.getElementById('yearly-stat-output-tokens');
    const sessionsEl = document.getElementById('yearly-stat-sessions');
    const totalCostEl = document.getElementById('yearly-stat-total-cost');

    if (totalTokensEl) totalTokensEl.textContent = formatToken(summary.total_tokens);
    if (inputTokensEl) inputTokensEl.textContent = formatToken(yearlyInputTokens);
    if (outputTokensEl) outputTokensEl.textContent = formatToken(summary.total_output_tokens);
    if (sessionsEl) sessionsEl.textContent = summary.total_sessions;
    if (totalCostEl) totalCostEl.textContent = formatCost(summary.total_cost_usd || 0);
  } else {
    renderYearlyMetricValue('yearly-stat-total-tokens', a => a.total_tokens, formatToken, agent_breakdown, activeAgents);
    renderYearlyMetricValue('yearly-stat-input-tokens', a => a.total_input_tokens || 0, formatToken, agent_breakdown, activeAgents);
    renderYearlyMetricValue('yearly-stat-output-tokens', a => a.total_output_tokens, formatToken, agent_breakdown, activeAgents);
    renderYearlyMetricValue('yearly-stat-total-cost', a => a.total_cost_usd, formatCost, agent_breakdown, activeAgents);
    
    // For sessions: show individual session count list
    let sessionsHtml = '<div class="stat-value-list">';
    activeAgents.forEach(a => {
      const meta = getAssistantMeta(a);
      let logoUrl = meta.logo;
      let displayName = meta.label;
      const val = (agent_breakdown && agent_breakdown[a]) ? agent_breakdown[a].total_sessions : 0;
      sessionsHtml += `
        <div class="stat-value-item">
          <span class="agent-name" title="${displayName}"><img class="badge-logo" src="${logoUrl}" alt="${displayName}" /></span>
          <span class="val">${formatNumber(val)}</span>
        </div>
      `;
    });
    sessionsHtml += '</div>';
    const sessionsEl = document.getElementById('yearly-stat-sessions');
    if (sessionsEl) sessionsEl.innerHTML = sessionsHtml;
  }

  const statCacheRead = document.getElementById('yearly-stat-cache-read');
  const statInputPct = document.getElementById('yearly-stat-input-pct');
  const statOutputPct = document.getElementById('yearly-stat-output-pct');
  const statRequests = document.getElementById('yearly-stat-requests');

  if (isMulti) {
    if (statCacheRead) statCacheRead.classList.add('hidden');
    if (statInputPct) statInputPct.classList.add('hidden');
    if (statOutputPct) statOutputPct.classList.add('hidden');
    if (statRequests) statRequests.classList.add('hidden');
  } else {
    if (statCacheRead) {
      statCacheRead.classList.remove('hidden');
      statCacheRead.textContent = `${t('cache_read_label')}: ${formatToken(summary.total_cache_read_tokens)} (${calculatePercentage(summary.total_cache_read_tokens, summary.total_tokens)})`;
    }
    if (statInputPct) {
      statInputPct.classList.remove('hidden');
      statInputPct.textContent = `${t('ratio_label')}: ${calculatePercentage(yearlyInputTokens, summary.total_tokens)}`;
    }
    if (statOutputPct) {
      statOutputPct.classList.remove('hidden');
      statOutputPct.textContent = `${t('ratio_label')}: ${calculatePercentage(summary.total_output_tokens, summary.total_tokens)}`;
    }
    if (statRequests) {
      statRequests.classList.remove('hidden');
      statRequests.textContent = t('yearly_requests_count').replace('{count}', formatNumber(summary.total_requests));
    }
  }

  // 3. 繪製單年每月趨勢圖
  renderYearlyChart(monthly_breakdown);

  // 3-1. 合併全部 Agent 時的用量分佈與依 Agent 堆疊的每月趨勢
  renderAgentShareSection('yearly', buildAgentShareRowsFromBreakdown(agent_breakdown));
  renderAgentTrendChart('yearly', monthly_breakdown);

  // 4. 渲染最常活動專案列表
  renderYearlyProjectsTable(projects);

  // 5. 渲染模型佔比列表
  renderYearlyModelsTable(models, year);

  // 6. 渲染當年每月彙總列表
  yearlyMonthlySortColumn = 'month';
  yearlyMonthlySortDirection = 'desc';
  sortAndRenderYearlyMonthlyTable();
}

function renderYearlyMetricValue(elementId, getter, formatter, agentBreakdown, activeAgents) {
  let html = '<div class="stat-value-list">';
  activeAgents.forEach(a => {
    const meta = getAssistantMeta(a);
      let logoUrl = meta.logo;
      let displayName = meta.label;
    const val = (agentBreakdown && agentBreakdown[a]) ? getter(agentBreakdown[a]) : 0;
    html += `
      <div class="stat-value-item">
        <span class="agent-name" title="${displayName}"><img class="badge-logo" src="${logoUrl}" alt="${displayName}" /></span>
        <span class="val">${formatter(val)}</span>
      </div>
    `;
  });
  html += '</div>';
  const el = document.getElementById(elementId);
  if (el) el.innerHTML = html;
}

// =========================================================================
// 渲染單年每月 Token 與 Session 趨勢圖
// =========================================================================
function renderYearlyChart(monthlyBreakdown) {
  currentYearlyBreakdown = monthlyBreakdown;
  currentYearlyChartData = [...monthlyBreakdown];
  const canvas = document.getElementById('yearlyTokenChart');
  if (!canvas) return;

  const labels = monthlyBreakdown.map(entry => entry.month);
  const tokenData = monthlyBreakdown.map(entry => entry.total_tokens);
  const cacheData = monthlyBreakdown.map(entry => entry.total_cache_read_tokens || 0);
  const sessionData = monthlyBreakdown.map(entry => entry.sessions_count);

  if (yearlyChartInstance) {
    yearlyChartInstance.data.labels = labels;
    yearlyChartInstance.data.datasets[0].label = t('chart_yearly_token_label');
    yearlyChartInstance.data.datasets[1].label = t('chart_cache_label');
    yearlyChartInstance.data.datasets[2].label = t('chart_yearly_session_label');
    yearlyChartInstance.data.datasets[0].data = tokenData;
    yearlyChartInstance.data.datasets[1].data = cacheData;
    yearlyChartInstance.data.datasets[2].data = sessionData;
    if (yearlyChartInstance.options.scales && yearlyChartInstance.options.scales.y && yearlyChartInstance.options.scales.y.title) {
      yearlyChartInstance.options.scales.y.title.text = t('col_total');
    }
    if (yearlyChartInstance.options.scales && yearlyChartInstance.options.scales.y1 && yearlyChartInstance.options.scales.y1.title) {
      yearlyChartInstance.options.scales.y1.title.text = t('col_sessions_count');
    }
    yearlyChartInstance.update();
    return;
  }

  yearlyChartInstance = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [
        {
          label: t('chart_yearly_token_label'),
          data: tokenData,
          backgroundColor: chartPalette.tokenFill,
          borderColor: chartPalette.tokenStroke,
          borderWidth: 1.5,
          borderRadius: 6,
          yAxisID: 'y',
          grouped: false,
          barPercentage: 0.8,
        },
        {
          label: t('chart_cache_label'),
          data: cacheData,
          backgroundColor: chartPalette.cacheFill,
          borderColor: chartPalette.cacheStroke,
          borderWidth: 1.5,
          borderRadius: 6,
          yAxisID: 'y',
          grouped: false,
          barPercentage: 0.8,
        },
        {
          label: t('chart_yearly_session_label'),
          data: sessionData,
          type: 'line',
          borderColor: chartPalette.trendStroke,
          backgroundColor: chartPalette.trendFill,
          borderWidth: 3,
          pointBackgroundColor: chartPalette.trendStroke,
          pointBorderColor: '#fff',
          pointBorderWidth: 1.5,
          pointRadius: 4,
          pointHoverRadius: 6,
          yAxisID: 'y1',
          tension: 0.35,
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      onClick: (event, elements) => {
        if (elements && elements.length > 0) {
          const index = elements[0].index;
          const selectedEntry = currentYearlyChartData[index];
          if (selectedEntry && selectedEntry.month) {
            switchToMonthlyMonth(selectedEntry.month);
          }
        }
      },
      onHover: (event, activeElements) => {
        canvas.style.cursor = activeElements.length ? 'pointer' : 'default';
      },
      interaction: {
        mode: 'index',
        intersect: false,
      },
      plugins: {
        legend: {
          position: 'top',
          labels: {
            color: '#94a3b8',
            font: { family: chartFontFamily, size: 12 }
          }
        },
        tooltip: {
          backgroundColor: 'rgba(15, 23, 42, 0.92)',
          borderColor: 'rgba(255, 255, 255, 0.08)',
          borderWidth: 1,
          titleColor: chartPalette.tokenStroke,
          titleFont: { size: 14, weight: 'bold' },
          bodyFont: { size: 13 },
          padding: 12,
          cornerRadius: 8,
          callbacks: {
            label: function(context) {
              let label = context.dataset.label || '';
              if (label) {
                label += ': ';
              }
              if (context.dataset.type === 'line') {
                label += formatNumber(context.parsed.y) + ' Sessions';
              } else {
                label += formatToken(context.parsed.y);
              }
              return label;
            }
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: '#94a3b8', font: { size: 11 } }
        },
        y: {
          type: 'linear',
          display: true,
          position: 'left',
          grid: { color: 'rgba(255, 255, 255, 0.04)' },
          ticks: {
            color: '#94a3b8',
            font: { size: 11 },
            callback: value => formatToken(value)
          },
          title: {
            display: true,
            text: t('col_total'),
            color: '#94a3b8',
            font: { size: 11 }
          }
        },
        y1: {
          type: 'linear',
          display: true,
          position: 'right',
          grid: { drawOnChartArea: false },
          ticks: {
            color: '#94a3b8',
            font: { size: 11 },
            callback: value => formatNumber(value)
          },
          title: {
            display: true,
            text: t('col_sessions_count'),
            color: '#94a3b8',
            font: { size: 11 }
          }
        }
      }
    }
  });

  const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
  updateChartsTheme(currentTheme);
}

// =========================================================================
// 渲染年度專案列表 Table
// =========================================================================
function renderYearlyProjectsTable(projects) {
  const tbody = document.getElementById('yearly-projects-body');
  if (!tbody) return;
  tbody.innerHTML = '';

  if (projects.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="placeholder-text">${t('placeholder_no_projects')}</td></tr>`;
    return;
  }

  // 僅取前 15 名
  const displayProjects = projects.slice(0, 15);

  displayProjects.forEach((p, idx) => {
    const tr = document.createElement('tr');
    tr.style.cursor = 'default';

    tr.innerHTML = `
      <td style="text-align: center;"><span class="badge ${idx < 3 ? 'highlight' : ''}">${idx + 1}</span></td>
      <td class="cwd-cell" title="${escapeHtml(p.cwd)}">${escapeHtml(p.cwd)}</td>
      <td><span class="badge">${p.sessions_count} Sessions</span></td>
      <td style="font-weight: 700; color: var(--accent-cyan);">
        ${formatToken(p.total_tokens)}
        ${p.total_cache_read_tokens ? `<div style="font-size: 0.72rem; font-weight: normal; color: #a5b4fc; margin-top: 3px;" title="${t('chart_cache_label')}">${t('cache_prefix')}${formatToken(p.total_cache_read_tokens)}</div>` : ''}
      </td>
      <td style="font-weight: 700; color: var(--neon-gold);">${formatCost(p.cost_usd || 0)}</td>
    `;
    tbody.appendChild(tr);
  });
}

// =========================================================================
// 渲染年度模型佔比列表 Table
// =========================================================================
function normalizedModelMode(mode) {
  return mode === 'agent' || mode === 'ide' ? mode : 'unclassified';
}

function modelSessionCacheKey(period, model, mode) {
  return [currentAssistant, period, model, normalizedModelMode(mode)].join('\u0000');
}

async function fetchModelSessions(period, model, mode) {
  const normalizedMode = normalizedModelMode(mode);
  const cacheKey = modelSessionCacheKey(period, model, normalizedMode);
  if (modelSessionDetailsCache.has(cacheKey)) {
    return modelSessionDetailsCache.get(cacheKey);
  }

  const params = new URLSearchParams({ period, model, mode: normalizedMode });
  const response = await fetch(
    `/api/${encodeURIComponent(currentAssistant)}/model-sessions?${params.toString()}`
  );
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error || `HTTP ${response.status}`);
  }

  const payload = await response.json();
  const sessions = Array.isArray(payload.sessions) ? payload.sessions : [];
  modelSessionDetailsCache.set(cacheKey, sessions);
  return sessions;
}

function groupModelSessionsByDate(sessions) {
  const groups = new Map();
  sessions.forEach(session => {
    const date = isValidDateKey(session.date) ? session.date : null;
    const key = date || '';
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key).push(session);
  });

  return Array.from(groups, ([date, dateSessions]) => ({ date, sessions: dateSessions }))
    .sort((left, right) => {
      if (!left.date) return 1;
      if (!right.date) return -1;
      return right.date.localeCompare(left.date);
    });
}

// 合併模式下，同一模型可能來自多個 Agent，需標示每個 Session 的來源 Agent
function getAllScopeAgentBadge(assistantType) {
  if (!isAllAssistantsScope() || !isSupportedAssistant(assistantType)) return '';
  const meta = getAssistantMeta(assistantType);
  return `<span class="badge" style="${meta.badgeStyle}">${getAssistantLogoHtml(assistantType)} ${escapeHtml(meta.shortLabel)}</span>`;
}

function renderModelSessionDrilldown(sessions) {
  if (sessions.length === 0) {
    return `<div class="model-session-state">${escapeHtml(t('model_sessions_unavailable'))}</div>`;
  }

  const dateGroups = groupModelSessionsByDate(sessions);
  const summary = t('model_sessions_summary')
    .replace('{sessions}', String(sessions.length))
    .replace('{dates}', String(dateGroups.length));

  return `
    <div class="model-session-drilldown">
      <div class="model-session-summary">${escapeHtml(summary)}</div>
      <div class="model-date-groups">
        ${dateGroups.map(group => {
          const dateTokens = group.sessions.reduce(
            (total, session) => total + (session.total_tokens || 0),
            0
          );
          const dateLabel = group.date || t('unknown_date');
          const dateControl = group.date
            ? `<button type="button" class="model-date-button" data-date="${escapeHtml(group.date)}" title="${escapeHtml(t('view_date'))}">${escapeHtml(group.date)}</button>`
            : `<span class="model-date-label">${escapeHtml(dateLabel)}</span>`;
          const sessionsLabel = t('model_sessions_count')
            .replace('{count}', String(group.sessions.length));
          const tokensLabel = t('model_tokens_count')
            .replace('{tokens}', formatToken(dateTokens));

          return `
            <section class="model-date-group">
              <div class="model-date-header">
                ${dateControl}
                <span>${escapeHtml(sessionsLabel)}</span>
                <span>${escapeHtml(tokensLabel)}</span>
              </div>
              <div class="model-session-list">
                ${group.sessions.map(session => {
                  const name = session.session_name || session.session_id;
                  const cwd = session.cwd || t('unknown_cwd');
                  const time = formatLocalTime(session.timestamp, true) || '—';
                  return `
                    <button type="button" class="model-session-link" aria-haspopup="dialog" data-session-id="${escapeHtml(session.session_id)}" data-assistant-type="${escapeHtml(session.assistant_type || '')}" data-source-kind="${escapeHtml(session.source_kind || '')}" data-source-dir-key="${escapeHtml(session.source_dir_key || '')}" data-parent-session-id="${escapeHtml(session.parent_session_id || '')}" aria-label="${escapeHtml(`${t('open_session')}: ${name}`)}">
                      <span class="model-session-primary">
                        <span class="model-session-name-row">
                          <span class="model-session-name">${escapeHtml(name)}</span>
                          ${getAllScopeAgentBadge(session.assistant_type)}
                          ${getSessionSourceBadge(session)}
                        </span>
                        <span class="model-session-cwd" title="${escapeHtml(cwd)}">${escapeHtml(cwd)}</span>
                      </span>
                      <span class="model-session-time">${escapeHtml(time)}</span>
                      <span class="model-session-tokens">${escapeHtml(formatToken(session.total_tokens || 0))}</span>
                    </button>
                  `;
                }).join('')}
              </div>
            </section>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

async function populateModelSessionDetails(detailsRow, period, model, mode) {
  detailsRow.dataset.state = 'loading';
  detailsRow.innerHTML = `
    <td colspan="5">
      <div class="model-session-state" role="status">${escapeHtml(t('model_sessions_loading'))}</div>
    </td>
  `;

  try {
    const sessions = await fetchModelSessions(period, model, mode);
    if (!detailsRow.isConnected) return;
    detailsRow.modelSessions = sessions;
    detailsRow.dataset.state = 'loaded';
    detailsRow.innerHTML = `<td colspan="5">${renderModelSessionDrilldown(sessions)}</td>`;
  } catch (error) {
    console.error('載入模型 Session 明細失敗:', error);
    if (!detailsRow.isConnected) return;
    detailsRow.dataset.state = 'error';
    detailsRow.innerHTML = `
      <td colspan="5">
        <div class="model-session-state model-session-error" role="alert">
          <span>${escapeHtml(t('model_sessions_failed'))}</span>
          <button type="button" class="model-session-retry">${escapeHtml(t('model_sessions_retry'))}</button>
        </div>
      </td>
    `;
  }
}

function appendModelSummaryRows(tbody, models, period) {
  const preserved = expandedModelDrilldowns.get(tbody.id);
  if (preserved && preserved.period !== period) {
    expandedModelDrilldowns.delete(tbody.id);
  }

  models.forEach((model, index) => {
    const modelMode = model.mode || null;
    const summaryRow = document.createElement('tr');
    summaryRow.className = 'model-summary-row';
    const detailsId = `${tbody.id}-details-${index}`;
    summaryRow.innerHTML = `
      <td style="text-align: center;"><span class="badge ${index < 3 ? 'highlight' : ''}">${index + 1}</span></td>
      <td>
        <button type="button" class="model-drilldown-toggle" aria-expanded="false" aria-controls="${detailsId}" title="${escapeHtml(t('model_drilldown_hint'))}">
          <span class="model-drilldown-chevron" aria-hidden="true">›</span>
          <span class="badge highlight model-badge">${escapeHtml(model.model)}</span>
          ${getCursorModeBadge(modelMode)}
        </button>
      </td>
      <td><span class="badge">${model.sessions_count} Sessions</span></td>
      <td style="font-weight: 700; color: var(--accent-purple);">
        ${formatToken(model.total_tokens)}
        ${model.total_cache_read_tokens ? `<div style="font-size: 0.72rem; font-weight: normal; color: #a5b4fc; margin-top: 3px;" title="${t('chart_cache_label')}">${t('cache_prefix')}${formatToken(model.total_cache_read_tokens)}</div>` : ''}
      </td>
      <td style="font-weight: 700; color: var(--neon-gold);">${formatCost(model.cost_usd || 0)}</td>
    `;

    const detailsRow = document.createElement('tr');
    detailsRow.id = detailsId;
    detailsRow.className = 'model-details-row';
    detailsRow.hidden = true;

    const toggle = summaryRow.querySelector('.model-drilldown-toggle');
    const openDetails = async () => {
      tbody.querySelectorAll('.model-summary-row.is-expanded').forEach(row => {
        row.classList.remove('is-expanded');
        row.querySelector('.model-drilldown-toggle')?.setAttribute('aria-expanded', 'false');
      });
      tbody.querySelectorAll('.model-details-row').forEach(row => {
        row.hidden = true;
      });
      summaryRow.classList.add('is-expanded');
      toggle.setAttribute('aria-expanded', 'true');
      detailsRow.hidden = false;
      expandedModelDrilldowns.set(tbody.id, { period, model: model.model, mode: modelMode });
      if (!detailsRow.dataset.state) {
        await populateModelSessionDetails(detailsRow, period, model.model, modelMode);
      }
    };

    toggle.addEventListener('click', async () => {
      const shouldOpen = toggle.getAttribute('aria-expanded') !== 'true';
      if (!shouldOpen) {
        summaryRow.classList.remove('is-expanded');
        toggle.setAttribute('aria-expanded', 'false');
        detailsRow.hidden = true;
        expandedModelDrilldowns.delete(tbody.id);
        return;
      }
      await openDetails();
    });

    detailsRow.addEventListener('click', async event => {
      const retryButton = event.target.closest('.model-session-retry');
      if (retryButton) {
        await populateModelSessionDetails(detailsRow, period, model.model, modelMode);
        return;
      }

      const dateButton = event.target.closest('.model-date-button');
      if (dateButton) {
        switchToDailyDate(dateButton.dataset.date);
        return;
      }

      const sessionButton = event.target.closest('.model-session-link');
      if (!sessionButton || !Array.isArray(detailsRow.modelSessions)) return;
      const session = detailsRow.modelSessions.find(item => matchesSessionIdentity(item, {
        session_id: sessionButton.dataset.sessionId,
        assistant_type: sessionButton.dataset.assistantType,
        source_kind: sessionButton.dataset.sourceKind,
        source_dir_key: sessionButton.dataset.sourceDirKey,
        parent_session_id: sessionButton.dataset.parentSessionId || null,
      }));
      if (session) {
        openSessionTimeline({
          ...session,
          model: session.session_model || session.model,
          total_tokens: session.session_total_tokens ?? session.total_tokens,
          total_input_tokens: session.session_total_input_tokens ?? session.total_input_tokens,
          total_output_tokens: session.session_total_output_tokens ?? session.total_output_tokens,
          total_cache_read_tokens:
            session.session_total_cache_read_tokens ?? session.total_cache_read_tokens,
          total_cache_write_tokens:
            session.session_total_cache_write_tokens ?? session.total_cache_write_tokens,
          total_reasoning_tokens:
            session.session_total_reasoning_tokens ?? session.total_reasoning_tokens,
          cost_usd: session.session_cost_usd ?? session.cost_usd,
        }, sessionButton);
      }
    });

    tbody.appendChild(summaryRow);
    tbody.appendChild(detailsRow);

    const restore = expandedModelDrilldowns.get(tbody.id);
    if (
      restore?.period === period
      && restore.model === model.model
      && (restore.mode || null) === modelMode
    ) {
      void openDetails();
    }
  });

  const active = expandedModelDrilldowns.get(tbody.id);
  if (
    active
    && !models.some(
      model => model.model === active.model && (model.mode || null) === (active.mode || null)
    )
  ) {
    expandedModelDrilldowns.delete(tbody.id);
  }
}

function renderYearlyModelsTable(models, period) {
  const tbody = document.getElementById('yearly-models-body');
  if (!tbody) return;
  tbody.innerHTML = '';

  if (models.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="placeholder-text">${t('placeholder_no_models')}</td></tr>`;
    return;
  }

  appendModelSummaryRows(tbody, models, period);
}

// =========================================================================
// 渲染當年每月彙總 Table
// =========================================================================
function renderYearlyMonthlySummaryTable(monthlyBreakdown) {
  const tbody = document.getElementById('yearly-monthly-summary-body');
  if (!tbody) return;
  tbody.innerHTML = '';

  if (!monthlyBreakdown || monthlyBreakdown.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="placeholder-text">${t('placeholder_no_monthly_summary')}</td></tr>`;
    return;
  }

  monthlyBreakdown.forEach(entry => {
    const tr = document.createElement('tr');
    tr.style.cursor = 'pointer';
    
    // 點選整列可跳轉並帶入該月份查詢
    tr.addEventListener('click', () => {
      switchToMonthlyMonth(entry.month);
    });

    tr.innerHTML = `
      <td style="font-weight: 600; color: var(--accent-cyan);">${escapeHtml(entry.month)}</td>
      <td style="color: var(--text-secondary);">${formatToken(entry.total_input_tokens || 0)}</td>
      <td style="color: var(--text-secondary);">${formatToken(entry.total_output_tokens || 0)}</td>
      <td style="color: #aeb9c8;">${formatToken(entry.total_reasoning_tokens || 0)}</td>
      <td style="color: #34d399;">${formatToken(entry.total_cache_read_tokens || 0)}</td>
      <td style="font-weight: 700; color: #fbbf24;">${formatToken(entry.total_tokens)}</td>
      <td style="font-weight: 700; color: var(--neon-gold);">${formatCost(entry.cost_usd || 0)}</td>
    `;
    tbody.appendChild(tr);
  });
}

function switchToMonthlyMonth(monthStr) {
  const monthSelect = document.getElementById('month-select');
  if (!monthSelect) return;
  
  // 檢查 option 是否存在，若不存在則動態加入
  let exists = false;
  for (let i = 0; i < monthSelect.options.length; i++) {
    if (monthSelect.options[i].value === monthStr) {
      exists = true;
      break;
    }
  }
  if (!exists) {
    const opt = document.createElement('option');
    opt.value = monthStr;
    opt.textContent = monthStr;
    let inserted = false;
    for (let i = 0; i < monthSelect.options.length; i++) {
      if (monthSelect.options[i].value < monthStr) {
        monthSelect.insertBefore(opt, monthSelect.options[i]);
        inserted = true;
        break;
      }
    }
    if (!inserted) {
      monthSelect.appendChild(opt);
    }
  }
  
  monthSelect.value = monthStr;
  switchTab('monthly');
}

function sortAndRenderYearlyMonthlyTable() {
  if (!currentYearlyBreakdown || currentYearlyBreakdown.length === 0) {
    renderYearlyMonthlySummaryTable([]);
    return;
  }

  currentYearlyBreakdown.sort((a, b) => {
    let valA, valB;
    if (yearlyMonthlySortColumn === 'month') {
      valA = a.month;
      valB = b.month;
    } else {
      const keyMap = {
        'input': 'total_input_tokens',
        'output': 'total_output_tokens',
        'reasoning': 'total_reasoning_tokens',
        'cache': 'total_cache_read_tokens',
        'total': 'total_tokens',
        'cost': 'cost_usd'
      };
      const field = keyMap[yearlyMonthlySortColumn] || yearlyMonthlySortColumn;
      valA = a[field];
      valB = b[field];
    }

    if (valA === undefined || valA === null) valA = 0;
    if (valB === undefined || valB === null) valB = 0;

    if (typeof valA === 'string' && typeof valB === 'string') {
      return yearlyMonthlySortDirection === 'asc' 
        ? valA.localeCompare(valB) 
        : valB.localeCompare(valA);
    }

    return yearlyMonthlySortDirection === 'asc' ? valA - valB : valB - valA;
  });

  renderYearlyMonthlySummaryTable(currentYearlyBreakdown);
  updateYearlySortHeadersUI();
}

function updateYearlySortHeadersUI() {
  const headers = document.querySelectorAll('.premium-table th.sortable[data-table="yearly"]');
  headers.forEach(th => {
    const column = th.getAttribute('data-sort');
    const icon = th.querySelector('.sort-icon');
    if (!icon) return;

    th.classList.remove('sorted-asc', 'sorted-desc');
    
    if (column === yearlyMonthlySortColumn) {
      if (yearlyMonthlySortDirection === 'asc') {
        th.classList.add('sorted-asc');
        icon.innerHTML = iconMarkup('chevron-up', 'sort-glyph');
      } else {
        th.classList.add('sorted-desc');
        icon.innerHTML = iconMarkup('chevron-down', 'sort-glyph');
      }
    } else {
      icon.innerHTML = `<span class="sort-icon-placeholder">${iconMarkup('chevron-up', 'sort-glyph')}${iconMarkup('chevron-down', 'sort-glyph')}</span>`;
    }
  });
}

// =========================================================================
// 週 (ISO) / 自訂區間：沿用月報看板，改以 /api/:assistant/range/:start/:end 取得資料
// =========================================================================
const RANGE_MAX_DAYS = 366;
let rangeRequestSeq = 0;
let rangeInFlightTarget = null;

const MONTHLY_RANGE_LABEL_KEYS = {
  monthly_tokens_label: 'range_tokens_label',
  monthly_input_label: 'range_input_label',
  monthly_cache_input_label: 'range_cache_input_label',
  monthly_output_label: 'range_output_label',
  monthly_sessions_label: 'range_sessions_label',
  chart_monthly_title: 'chart_range_title',
  monthly_daily_summary_title: 'range_daily_summary_title',
};

// 月報看板在「月度」與「週/區間」之間共用，切換時改寫標籤的 i18n key
function applyMonthlyViewMode(mode = activeTab) {
  const container = document.getElementById('monthly-view-container');
  if (!container) return;
  const toRange = mode === 'range';
  Object.entries(MONTHLY_RANGE_LABEL_KEYS).forEach(([monthlyKey, rangeKey]) => {
    const from = toRange ? monthlyKey : rangeKey;
    const to = toRange ? rangeKey : monthlyKey;
    container.querySelectorAll(`[data-i18n="${from}"]`).forEach(el => {
      el.setAttribute('data-i18n', to);
      el.textContent = t(to);
    });
  });
}

function formatUtcDate(date) {
  return getUtcDateString(date);
}

function parseUtcDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return formatUtcDate(date) === value ? date : null;
}

function addUtcDays(date, days) {
  return new Date(date.getTime() + days * 86400000);
}

// ISO 週：週一開始、週日結束；offsetWeeks 為 0 表本週，-1 表上週
function getIsoWeekRange(offsetWeeks = 0, today = new Date()) {
  const base = parseUtcDate(formatUtcDate(today));
  const mondayOffset = (base.getUTCDay() + 6) % 7;
  const monday = addUtcDays(base, -mondayOffset + offsetWeeks * 7);
  return { start: formatUtcDate(monday), end: formatUtcDate(addUtcDays(monday, 6)) };
}

// 最近 N 週：以今日為結束日往前推 N*7 天（含今日）
function getRecentWeeksRange(weeks, today = new Date()) {
  const base = parseUtcDate(formatUtcDate(today));
  return { start: formatUtcDate(addUtcDays(base, -(weeks * 7 - 1))), end: formatUtcDate(base) };
}

function getRangeInputs() {
  const startInput = document.getElementById('range-start');
  const endInput = document.getElementById('range-end');
  return { start: startInput?.value || '', end: endInput?.value || '' };
}

function setRangeInputs(range) {
  const startInput = document.getElementById('range-start');
  const endInput = document.getElementById('range-end');
  if (startInput) startInput.value = range.start;
  if (endInput) endInput.value = range.end;
}

function isValidRange(start, end) {
  const startDate = parseUtcDate(start);
  const endDate = parseUtcDate(end);
  if (!startDate || !endDate || startDate > endDate) return false;
  return Math.round((endDate - startDate) / 86400000) < RANGE_MAX_DAYS;
}

// 依目前區間天數整段平移（前一個／後一個區間）
function shiftRange(direction) {
  const { start, end } = getRangeInputs();
  if (!isValidRange(start, end)) {
    showNotification(t('range_invalid'), 'error');
    return;
  }
  const startDate = parseUtcDate(start);
  const endDate = parseUtcDate(end);
  const spanDays = Math.round((endDate - startDate) / 86400000) + 1;
  setRangeInputs({
    start: formatUtcDate(addUtcDays(startDate, direction * spanDays)),
    end: formatUtcDate(addUtcDays(endDate, direction * spanDays)),
  });
  return loadRangeData();
}

function initRangeControls() {
  const params = new URLSearchParams(window.location.search);
  const urlStart = params.get('start');
  const urlEnd = params.get('end');
  setRangeInputs(isValidRange(urlStart, urlEnd) ? { start: urlStart, end: urlEnd } : getIsoWeekRange(0));

  const bindPreset = (id, getRange) => {
    document.getElementById(id)?.addEventListener('click', () => {
      setRangeInputs(getRange());
      loadRangeData();
    });
  };
  bindPreset('btn-range-this-week', () => getIsoWeekRange(0));
  bindPreset('btn-range-last-week', () => getIsoWeekRange(-1));
  bindPreset('btn-range-last-2w', () => getRecentWeeksRange(2));
  bindPreset('btn-range-last-4w', () => getRecentWeeksRange(4));

  document.getElementById('btn-range-apply')?.addEventListener('click', () => loadRangeData());
  document.getElementById('btn-range-prev')?.addEventListener('click', () => shiftRange(-1));
  document.getElementById('btn-range-next')?.addEventListener('click', () => shiftRange(1));
  ['range-start', 'range-end'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', () => {
      const { start, end } = getRangeInputs();
      if (start && end) loadRangeData();
    });
  });

  const btnReloadRange = document.getElementById('btn-reload-range');
  if (btnReloadRange) {
    btnReloadRange.addEventListener('click', async () => {
      btnReloadRange.classList.add('loading');
      try {
        if (await loadRangeData()) {
          showNotification(t('range_reload_success'), 'success');
        }
      } catch (err) {
        console.error('Reload failed:', err);
        showNotification(t('reload_failed'), 'error');
      } finally {
        btnReloadRange.classList.remove('loading');
      }
    });
  }
}

async function loadRangeData(assistant = currentAssistant) {
  if (activeTab !== 'range') return false;
  const { start, end } = getRangeInputs();
  if (!isValidRange(start, end)) {
    showNotification(t('range_invalid'), 'error');
    return false;
  }
  const label = `${start}~${end}`;
  const resolvedAssistant = normalizeAssistant(assistant);
  updateUrlParams();
  const mySeq = ++rangeRequestSeq;
  const isCurrent = () => mySeq === rangeRequestSeq
    && currentAssistant === resolvedAssistant && activeTab === 'range';
  const dimView = !currentMonthlyData || currentMonthlyData.year_month !== label;
  rangeInFlightTarget = label;
  showViewLoading(dimView);
  let updated = false;
  try {
    setTitleMarkup('sync', escapeHtml(label));

    const res = await fetch(`/api/${resolvedAssistant}/range/${start}/${end}`);
    if (!isCurrent()) return false;
    if (res.status === 404) {
      showNoDataForMonth(label, resolvedAssistant);
      return true;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const data = await res.json();
    if (!isCurrent()) return false;
    modelSessionDetailsCache.clear();
    toggleEmptyState(false, resolvedAssistant);
    applyMonthlyViewMode('range');
    renderMonthlyDashboard(data);
    updated = true;
  } catch (err) {
    console.error('載入區間彙整失敗:', err);
    if (isCurrent()) showNotification(t('range_load_failed'), 'error');
  } finally {
    if (mySeq === rangeRequestSeq) rangeInFlightTarget = null;
    if (isCurrent()) {
      hideViewLoading();
      clearTitleSpinner();
    }
  }
  return updated;
}

// =========================================================================
// API 呼叫: 載入單月彙整數據
// =========================================================================
async function loadMonthlyData(month, assistant = currentAssistant) {
  if (activeTab !== 'monthly') return;
  if (!month || month === 'undefined' || month === 'null') {
    return;
  }
  const resolvedAssistant = normalizeAssistant(assistant);
  updateUrlParams();
  const mySeq = ++monthlyRequestSeq;
  const isCurrent = () => mySeq === monthlyRequestSeq
    && currentAssistant === resolvedAssistant && activeTab === 'monthly';
  const dimView = !currentMonthlyData || currentMonthlyData.year_month !== month;
  monthlyInFlightTarget = month;
  showViewLoading(dimView);
  try {
    setTitleMarkup('sync', month);

    const res = await fetch(`/api/${resolvedAssistant}/monthly/${month}`);
    if (!isCurrent()) return;
    if (res.status === 404) {
      showNoDataForMonth(month, resolvedAssistant);
      return;
    }
    
    const data = await res.json();
    if (!isCurrent()) return;
    modelSessionDetailsCache.clear();
    toggleEmptyState(false, resolvedAssistant);
    renderMonthlyDashboard(data);

  } catch (err) {
    console.error('載入月份彙整失敗:', err);
    if (isCurrent()) showNotification(t('monthly_load_failed'), 'error');
  } finally {
    if (mySeq === monthlyRequestSeq) monthlyInFlightTarget = null;
    if (isCurrent()) {
      hideViewLoading();
      clearTitleSpinner();
    }
  }
}

// =========================================================================
// 渲染月報看板數據
// =========================================================================
function renderMonthlyDashboard(data) {
  currentMonthlyData = data;
  const { year_month, summary, daily_breakdown, models, projects, agent_breakdown } = data;

  // 1. 更新標題
  setTitleMarkup('calendar', escapeHtml(year_month));

  // 2. 更新指標卡片
  const activeAgents = getActiveAgents();
  const isMulti = activeAgents.length > 1;
  const monthlyInputTokens = summary.total_input_tokens || 0;

  if (!isMulti) {
    document.getElementById('monthly-stat-total-tokens').textContent = formatToken(summary.total_tokens);
    document.getElementById('monthly-stat-input-tokens').textContent = formatToken(monthlyInputTokens);
    document.getElementById('monthly-stat-cache-input-tokens').textContent = formatToken(summary.total_cache_read_tokens || 0);
    document.getElementById('monthly-stat-output-tokens').textContent = formatToken(summary.total_output_tokens);
    document.getElementById('monthly-stat-total-cost').textContent = formatCost(summary.total_cost_usd || 0);
  } else {
    renderMonthlyMetricValue('monthly-stat-total-tokens', a => a.total_tokens, formatToken, agent_breakdown, activeAgents);
    renderMonthlyMetricValue('monthly-stat-input-tokens', a => a.total_input_tokens || 0, formatToken, agent_breakdown, activeAgents);
    renderMonthlyMetricValue('monthly-stat-cache-input-tokens', a => a.total_cache_read_tokens || 0, formatToken, agent_breakdown, activeAgents);
    renderMonthlyMetricValue('monthly-stat-output-tokens', a => a.total_output_tokens, formatToken, agent_breakdown, activeAgents);
    renderMonthlyMetricValue('monthly-stat-total-cost', a => a.total_cost_usd, formatCost, agent_breakdown, activeAgents);
  }

  const statInputPct = document.getElementById('monthly-stat-input-pct');
  const statCacheInputPct = document.getElementById('monthly-stat-cache-input-pct');
  const statOutputPct = document.getElementById('monthly-stat-output-pct');
  const chartTotalSessions = document.getElementById('monthly-chart-total-sessions');

  if (chartTotalSessions) {
    chartTotalSessions.textContent = formatNumber(summary.total_sessions || 0);
  }

  if (isMulti) {
    if (statInputPct) statInputPct.classList.add('hidden');
    if (statCacheInputPct) statCacheInputPct.classList.add('hidden');
    if (statOutputPct) statOutputPct.classList.add('hidden');
  } else {
    if (statInputPct) {
      statInputPct.classList.remove('hidden');
      statInputPct.textContent = `${t('ratio_label')}: ${calculatePercentage(monthlyInputTokens, summary.total_tokens)}`;
    }
    if (statCacheInputPct) {
      statCacheInputPct.classList.remove('hidden');
      statCacheInputPct.textContent = `${t('ratio_label')}: ${calculatePercentage(summary.total_cache_read_tokens, summary.total_tokens)}`;
    }
    if (statOutputPct) {
      statOutputPct.classList.remove('hidden');
      statOutputPct.textContent = `${t('ratio_label')}: ${calculatePercentage(summary.total_output_tokens, summary.total_tokens)}`;
    }
  }

  // 3. 繪製單月每日趨勢圖
  renderMonthlyChart(daily_breakdown);

  // 3-1. 合併全部 Agent 時的用量分佈與依 Agent 堆疊的每日趨勢
  renderAgentShareSection('monthly', buildAgentShareRowsFromBreakdown(agent_breakdown));
  renderAgentTrendChart('monthly', daily_breakdown);

  // 4. 渲染最常活動專案列表
  renderMonthlyProjectsTable(projects);

  // 5. 渲染模型佔比列表
  renderMonthlyModelsTable(models, year_month);

  // 6. 渲染當月每日彙總列表
  monthlyDailySortColumn = 'date';
  monthlyDailySortDirection = 'desc';
  sortAndRenderMonthlyDailyTable();
}

// =========================================================================
// 渲染單月每日 Token 與 Session 趨勢圖
// =========================================================================
function renderMonthlyChart(dailyBreakdown) {
  currentMonthlyBreakdown = dailyBreakdown;
  currentMonthlyChartData = [...dailyBreakdown];
  const canvas = document.getElementById('monthlyTokenChart');

  // 提取標籤與數據
  const labels = dailyBreakdown.map(entry => entry.date.substring(5)); // 只顯示 MM-DD
  const tokenData = dailyBreakdown.map(entry => entry.total_tokens);
  const cacheData = dailyBreakdown.map(entry => entry.total_cache_read_tokens || 0);
  const sessionData = dailyBreakdown.map(entry => entry.sessions_count);

  // 若圖表已存在，則動態更新數據以達到平滑變動效果
  if (monthlyChartInstance) {
    monthlyChartInstance.data.labels = labels;
    monthlyChartInstance.data.datasets[0].label = t('chart_monthly_token_label');
    monthlyChartInstance.data.datasets[1].label = t('chart_cache_label');
    monthlyChartInstance.data.datasets[2].label = t('chart_monthly_session_label');
    monthlyChartInstance.data.datasets[0].data = tokenData;
    monthlyChartInstance.data.datasets[1].data = cacheData;
    monthlyChartInstance.data.datasets[2].data = sessionData;
    if (monthlyChartInstance.options.scales && monthlyChartInstance.options.scales.y && monthlyChartInstance.options.scales.y.title) {
      monthlyChartInstance.options.scales.y.title.text = t('col_total');
    }
    if (monthlyChartInstance.options.scales && monthlyChartInstance.options.scales.y1 && monthlyChartInstance.options.scales.y1.title) {
      monthlyChartInstance.options.scales.y1.title.text = t('col_sessions_count');
    }
    monthlyChartInstance.update();
    return;
  }

  monthlyChartInstance = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [
        {
          label: t('chart_monthly_token_label'),
          data: tokenData,
          backgroundColor: chartPalette.tokenFill,
          borderColor: chartPalette.tokenStroke,
          borderWidth: 1.5,
          borderRadius: 6,
          yAxisID: 'y',
          grouped: false,
          barPercentage: 0.8,
        },
        {
          label: t('chart_cache_label'),
          data: cacheData,
          backgroundColor: chartPalette.cacheFill,
          borderColor: chartPalette.cacheStroke,
          borderWidth: 1.5,
          borderRadius: 6,
          yAxisID: 'y',
          grouped: false,
          barPercentage: 0.8,
        },
        {
          label: t('chart_monthly_session_label'),
          data: sessionData,
          type: 'line',
          borderColor: chartPalette.trendStroke,
          backgroundColor: chartPalette.trendFill,
          borderWidth: 2,
          pointBackgroundColor: chartPalette.trendStroke,
          pointRadius: 4,
          tension: 0.2,
          yAxisID: 'y1',
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      onClick: (event, elements) => {
        if (elements && elements.length > 0) {
          const index = elements[0].index;
          const selectedEntry = currentMonthlyChartData[index];
          if (selectedEntry && selectedEntry.date) {
            switchToDailyDate(selectedEntry.date);
          }
        }
      },
      onHover: (event, activeElements) => {
        canvas.style.cursor = activeElements.length ? 'pointer' : 'default';
      },
      plugins: {
        legend: {
          labels: {
            color: '#f3f4f6',
            font: {
              family: chartFontFamily
            }
          }
        },
        tooltip: {
          padding: 12,
          backgroundColor: 'rgba(15, 18, 29, 0.95)',
          titleColor: chartPalette.tokenStroke,
          bodyColor: '#f3f4f6',
          borderColor: 'rgba(255, 255, 255, 0.1)',
          borderWidth: 1,
          callbacks: {
            label: (context) => {
              const label = context.dataset.label || '';
              const value = context.parsed.y;
              if (label.includes('Token')) {
                return `${label}: ${formatToken(value)} (${formatNumber(value)})`;
              }
              return `${label}: ${formatNumber(value)}`;
            }
          }
        }
      },
      scales: {
        x: {
          stacked: false,
          grid: {
            color: 'rgba(255, 255, 255, 0.05)'
          },
          ticks: {
            color: '#9ca3af',
            font: {
              size: 10
            }
          }
        },
        y: {
          stacked: false,
          type: 'linear',
          position: 'left',
          grid: {
            color: 'rgba(255, 255, 255, 0.05)'
          },
          ticks: {
            color: '#9ca3af',
            callback: (value) => formatToken(value)
          },
          title: {
            display: true,
            text: t('col_total'),
            color: '#f3f4f6'
          }
        },
        y1: {
          stacked: false,
          type: 'linear',
          position: 'right',
          grid: {
            drawOnChartArea: false,
          },
          ticks: {
            color: '#9ca3af',
            stepSize: 1
          },
          title: {
            display: true,
            text: t('col_sessions_count')
          }
        }
      }
    }
  });

  // 根據當前主題更新圖表樣式
  const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
  updateChartsTheme(currentTheme);
}

// =========================================================================
// 渲染最常活動專案列表 Table
// =========================================================================
function renderMonthlyProjectsTable(projects) {
  const tbody = document.getElementById('monthly-projects-body');
  tbody.innerHTML = '';

  if (projects.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="placeholder-text">${t('placeholder_no_projects')}</td></tr>`;
    return;
  }

  // 僅取前 15 名
  const displayProjects = projects.slice(0, 15);

  displayProjects.forEach((p, idx) => {
    const tr = document.createElement('tr');
    tr.style.cursor = 'default';

    tr.innerHTML = `
      <td style="text-align: center;"><span class="badge ${idx < 3 ? 'highlight' : ''}">${idx + 1}</span></td>
      <td class="cwd-cell" title="${escapeHtml(p.cwd)}">${escapeHtml(p.cwd)}</td>
      <td><span class="badge">${p.sessions_count} Sessions</span></td>
      <td style="font-weight: 700; color: var(--accent-cyan);">
        ${formatToken(p.total_tokens)}
        ${p.total_cache_read_tokens ? `<div style="font-size: 0.72rem; font-weight: normal; color: #a5b4fc; margin-top: 3px;" title="${t('chart_cache_label')}">${t('cache_prefix')}${formatToken(p.total_cache_read_tokens)}</div>` : ''}
      </td>
      <td style="font-weight: 700; color: var(--neon-gold);">${formatCost(p.cost_usd || 0)}</td>
    `;
    tbody.appendChild(tr);
  });
}

// =========================================================================
// 渲染模型佔比列表 Table
// =========================================================================
function renderDailyModelsTable(models, period) {
  const tbody = document.getElementById('daily-models-body');
  if (!tbody) return;
  tbody.innerHTML = '';

  if (!Array.isArray(models) || models.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="placeholder-text">${t('placeholder_no_daily_models')}</td></tr>`;
    return;
  }

  appendModelSummaryRows(tbody, models, period);
}

function renderMonthlyModelsTable(models, period) {
  const tbody = document.getElementById('monthly-models-body');
  tbody.innerHTML = '';

  if (models.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="placeholder-text">${t('placeholder_no_models')}</td></tr>`;
    return;
  }

  appendModelSummaryRows(tbody, models, period);
}

// =========================================================================
// 渲染當月每日彙總 Table
// =========================================================================
function renderMonthlyDailySummaryTable(dailyBreakdown) {
  const tbody = document.getElementById('monthly-daily-summary-body');
  tbody.innerHTML = '';

  if (!dailyBreakdown || dailyBreakdown.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="placeholder-text">${t('placeholder_no_daily_summary')}</td></tr>`;
    return;
  }

  dailyBreakdown.forEach(entry => {
    const tr = document.createElement('tr');
    tr.style.cursor = 'pointer';
    
    // 點選整列可跳轉並帶入該日期查詢
    tr.addEventListener('click', () => {
      switchToDailyDate(entry.date);
    });

    tr.innerHTML = `
      <td style="font-weight: 600; color: var(--accent-cyan);">${escapeHtml(entry.date)}</td>
      <td style="color: var(--text-secondary);">${formatToken(entry.total_input_tokens || 0)}</td>
      <td style="color: var(--text-secondary);">${formatToken(entry.total_output_tokens || 0)}</td>
      <td style="color: #aeb9c8;">${formatToken(entry.total_reasoning_tokens || 0)}</td>
      <td style="color: #34d399;">${formatToken(entry.total_cache_read_tokens || 0)}</td>
      <td style="font-weight: 700; color: #fbbf24;">${formatToken(entry.total_tokens)}</td>
      <td style="font-weight: 700; color: var(--neon-gold);">${formatCost(entry.cost_usd || 0)}</td>
    `;
    tbody.appendChild(tr);
  });
}

function sortAndRenderMonthlyDailyTable() {
  if (!currentMonthlyBreakdown || currentMonthlyBreakdown.length === 0) {
    renderMonthlyDailySummaryTable([]);
    return;
  }

  currentMonthlyBreakdown.sort((a, b) => {
    let valA, valB;
    if (monthlyDailySortColumn === 'date') {
      valA = a.date;
      valB = b.date;
    } else {
      const keyMap = {
        'input': 'total_input_tokens',
        'output': 'total_output_tokens',
        'reasoning': 'total_reasoning_tokens',
        'cache': 'total_cache_read_tokens',
        'total': 'total_tokens',
        'cost': 'cost_usd'
      };
      const field = keyMap[monthlyDailySortColumn] || monthlyDailySortColumn;
      valA = a[field];
      valB = b[field];
    }

    // 空值處理
    if (valA === undefined || valA === null) valA = 0;
    if (valB === undefined || valB === null) valB = 0;

    if (typeof valA === 'string' && typeof valB === 'string') {
      return monthlyDailySortDirection === 'asc' 
        ? valA.localeCompare(valB) 
        : valB.localeCompare(valA);
    }

    return monthlyDailySortDirection === 'asc' ? valA - valB : valB - valA;
  });

  renderMonthlyDailySummaryTable(currentMonthlyBreakdown);
  updateMonthlySortHeadersUI();
}

function updateMonthlySortHeadersUI() {
  const headers = document.querySelectorAll('.premium-table th.sortable[data-table="monthly"]');
  headers.forEach(th => {
    const column = th.getAttribute('data-sort');
    const icon = th.querySelector('.sort-icon');
    if (!icon) return;

    th.classList.remove('sorted-asc', 'sorted-desc');
    
    if (column === monthlyDailySortColumn) {
      if (monthlyDailySortDirection === 'asc') {
        th.classList.add('sorted-asc');
        icon.innerHTML = iconMarkup('chevron-up', 'sort-glyph');
      } else {
        th.classList.add('sorted-desc');
        icon.innerHTML = iconMarkup('chevron-down', 'sort-glyph');
      }
    } else {
      icon.innerHTML = `<span class="sort-icon-placeholder">${iconMarkup('chevron-up', 'sort-glyph')}${iconMarkup('chevron-down', 'sort-glyph')}</span>`;
    }
  });
}

// =========================================================================
// 顯示精緻浮動通知 (Toast)
// =========================================================================
function showNotification(message, type = 'info') {
  console.log(`[${type.toUpperCase()}] ${message}`);
  
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.style.position = 'fixed';
    container.style.bottom = '24px';
    container.style.right = '24px';
    container.style.zIndex = '9999';
    container.style.display = 'flex';
    container.style.flexDirection = 'column';
    container.style.gap = '10px';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = 'glass-card';
  toast.style.padding = '12px 20px';
  toast.style.borderRadius = '10px';
  toast.style.boxShadow = 'var(--shadow-lg)';
  toast.style.border = '1px solid var(--glass-border)';
  toast.style.animation = 'slideIn 0.3s cubic-bezier(0.4, 0, 0.2, 1)';
  toast.style.display = 'flex';
  toast.style.alignItems = 'center';
  toast.style.gap = '10px';
  toast.style.fontSize = '13px';
  toast.style.fontWeight = '500';

  if (!document.getElementById('toast-animation-styles')) {
    const style = document.createElement('style');
    style.id = 'toast-animation-styles';
    style.innerHTML = `
      @keyframes slideIn {
        from { opacity: 0; transform: translateY(20px); }
        to { opacity: 1; transform: translateY(0); }
      }
      @keyframes fadeOut {
        from { opacity: 1; transform: translateY(0); }
        to { opacity: 0; transform: translateY(-20px); }
      }
    `;
    document.head.appendChild(style);
  }

  let icon = 'INFO';
  let color = 'var(--accent-cyan)';
  if (type === 'success') {
    icon = 'OK';
    color = 'var(--neon-green)';
  } else if (type === 'error') {
    icon = 'ERR';
    color = 'var(--neon-red)';
  }

  toast.innerHTML = `<span class="toast-kind" style="color: ${color};">${icon}</span> <span style="color: ${color}; font-family: var(--font-display);"></span>`;
  toast.lastElementChild.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.animation = 'fadeOut 0.3s cubic-bezier(0.4, 0, 0.2, 1)';
    toast.addEventListener('animationend', () => {
      toast.remove();
    });
  }, 3000);
}

// =========================================================================
// 主題切換 (Light / Dark Theme Toggle)
// =========================================================================
function initThemeToggle() {
  const savedTheme = localStorage.getItem('theme') || 'dark';
  document.documentElement.setAttribute('data-theme', savedTheme);
  updateThemeButton(savedTheme);

  const themeBtn = document.getElementById('theme-toggle-btn');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
      const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', newTheme);
      localStorage.setItem('theme', newTheme);
      updateThemeButton(newTheme);
      
      // 動態更新 Chart.js 顏色
      updateChartsTheme(newTheme);
    });
  }
}

function updateThemeButton(theme) {
  const themeBtn = document.getElementById('theme-toggle-btn');
  if (themeBtn) {
    const isDark = theme === 'dark';
    const title = isDark ? t('theme_toggle_title_dark') : t('theme_toggle_title_light');
    const modeClass = isDark ? 'icon-theme-sun' : 'icon-theme-moon';
    const iconContainer = document.getElementById('theme-toggle-icon');
    const labelEl = document.getElementById('theme-toggle-label');
    if (iconContainer && labelEl) {
      iconContainer.innerHTML = iconMarkup('theme', modeClass);
      labelEl.textContent = title;
    } else {
      themeBtn.innerHTML = iconMarkup('theme', modeClass);
    }
    themeBtn.title = title;
    themeBtn.setAttribute('aria-label', title);
    themeBtn.setAttribute('aria-pressed', String(!isDark));
  }
}

function updateChartsTheme(theme) {
  const isLight = theme === 'light';
  const textColor = isLight ? '#1e293b' : '#f3f4f6';
  const mutedColor = isLight ? '#64748b' : '#9ca3af';
  const gridColor = isLight ? 'rgba(15, 23, 42, 0.05)' : 'rgba(255, 255, 255, 0.05)';
  const tooltipBg = isLight ? 'rgba(255, 255, 255, 0.95)' : 'rgba(15, 18, 29, 0.95)';
  const tooltipBorder = isLight ? 'rgba(15, 23, 42, 0.1)' : 'rgba(255, 255, 255, 0.1)';

  [tokenChartInstance, monthlyChartInstance, yearlyChartInstance, ...agentTrendCharts.values()].forEach(chart => {
    if (chart) {
      // 更新標籤文字顏色
      if (chart.options.plugins.legend && chart.options.plugins.legend.labels) {
        chart.options.plugins.legend.labels.color = textColor;
      }
      // 更新 Tooltip 樣式
      if (chart.options.plugins.tooltip) {
        chart.options.plugins.tooltip.backgroundColor = tooltipBg;
        chart.options.plugins.tooltip.titleColor = chartPalette.tokenStroke;
        chart.options.plugins.tooltip.bodyColor = textColor;
        chart.options.plugins.tooltip.borderColor = tooltipBorder;
      }
      // 更新軸線刻度與網格顏色
      if (chart.options.scales) {
        Object.keys(chart.options.scales).forEach(scaleKey => {
          const scale = chart.options.scales[scaleKey];
          if (scale.grid) {
            scale.grid.color = gridColor;
          }
          if (scale.ticks) {
            scale.ticks.color = mutedColor;
          }
          if (scale.title) {
            scale.title.color = textColor;
          }
        });
      }
      chart.update();
    }
  });
}

// =========================================================================
// Setup Guide Modal & Clipboard Dynamic Logic
// =========================================================================
function initSetupGuide() {
  const setupBtn = document.getElementById('btn-setup-guide');
  const closeBtn = document.getElementById('close-setup-modal-btn');
  const modalOverlay = document.getElementById('setup-guide-modal');

  if (setupBtn && modalOverlay) {
    setupBtn.addEventListener('click', () => openSetupModal(currentAssistant));
  }

  // 合併模式的資料來源清單：可進入個別 Agent 的教學，再返回清單
  const sourceList = document.getElementById('all-agent-source-list');
  if (sourceList) {
    sourceList.addEventListener('click', event => {
      const guideButton = event.target.closest('.agent-source-guide');
      if (guideButton && sourceList.contains(guideButton)) {
        openSetupModal(guideButton.dataset.assistant);
      }
    });
  }
  const backBtn = document.getElementById('setup-modal-back-btn');
  if (backBtn) {
    backBtn.addEventListener('click', () => openSetupModal(ALL_ASSISTANTS));
  }

  if (closeBtn && modalOverlay) {
    closeBtn.addEventListener('click', closeSetupModal);
    modalOverlay.addEventListener('click', (e) => {
      if (e.target === modalOverlay) {
        closeSetupModal();
      }
    });
  }

  // Bind Escape key to close setup modal
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeSetupModal();
    }
  });

  // Load absolute script path info and build clipboard configs dynamically
  loadSetupInfo();

  // Bind clipboard copy buttons
  initClipboardButtons();
}

function openSetupModal(assistant = currentAssistant) {
  const modal = document.getElementById('setup-guide-modal');
  if (!modal) return;

  const resolvedAssistant = normalizeAssistant(assistant);
  if (!isSelectableAssistant(resolvedAssistant)) return;

  setupModalAssistant = resolvedAssistant;
  setSetupModalTitle(resolvedAssistant);
  setSetupModalBody(resolvedAssistant);
  // 從合併模式的資料來源清單進入個別 Agent 教學時，提供返回清單的按鈕
  const backBtn = document.getElementById('setup-modal-back-btn');
  if (backBtn) {
    backBtn.classList.toggle('hidden', !isAllAssistantsScope() || isAllAssistantsScope(resolvedAssistant));
  }
  modal.classList.add('active');
  loadSetupInfo(resolvedAssistant);
}

function isSetupModalOpen() {
  return Boolean(document.getElementById('setup-guide-modal')?.classList.contains('active'));
}

function renderAllAgentSourceList(data) {
  const list = document.getElementById('all-agent-source-list');
  if (!list) return;

  list.innerHTML = Object.keys(assistantMeta).map(assistant => {
    const meta = getAssistantMeta(assistant);
    const sources = (assistant === 'copilot' ? [data?.copilot, data?.copilot_app]
      : assistant === 'antigravity' ? [data?.antigravity, data?.antigravity_app]
      : [data?.[assistant]])
      .filter(source => source && typeof source === 'object');
    const detected = sources.some(source => source.exists === true);
    const paths = sources
      .map(source => abbreviateHomePath(typeof source.data_path === 'string' ? source.data_path : ''))
      .filter(Boolean);
    const statusLabel = t(detected ? 'agent_source_detected' : 'agent_source_missing');
    const guideButton = setupModalTitleKeys[assistant]
      ? `<button type="button" class="agent-source-guide" data-assistant="${assistant}">${escapeHtml(t('agent_source_guide'))}</button>`
      : '';
    return `
      <li class="agent-source-item${detected ? ' is-detected' : ''}">
        <span class="agent-source-name">${getAssistantLogoHtml(assistant)}<span>${escapeHtml(meta.label)}</span></span>
        <span class="agent-source-paths">${paths.map(path => `<code title="${escapeHtml(path)}">${escapeHtml(path)}</code>`).join('') || '—'}</span>
        <span class="agent-source-status"><span class="agent-source-dot" aria-hidden="true"></span>${escapeHtml(statusLabel)}</span>
        ${guideButton}
      </li>`;
  }).join('');
}

function closeSetupModal() {
  const modal = document.getElementById('setup-guide-modal');
  if (modal) {
    modal.classList.remove('active');
  }
}

async function loadSetupInfo(assistant = currentAssistant) {
  try {
    const resolvedAssistant = normalizeAssistant(assistant);
    if (!isSelectableAssistant(resolvedAssistant)) return;

    const res = await fetch(`/api/${resolvedAssistant}/setup-info`);
    const data = await res.json();
    // Modal 開啟時以其顯示的 Agent 為準，否則以目前 Agent 為準；不符即為過期回應
    const expectedAssistant = isSetupModalOpen() ? setupModalAssistant : currentAssistant;
    if (expectedAssistant !== resolvedAssistant) return;
    currentSessionHomeDir = typeof data.home_dir === 'string' ? data.home_dir : currentSessionHomeDir;
    
    const isWindows = data.platform === 'windows';
    const quotePowerShell = value => `'${String(value).replace(/'/g, "''")}'`;
    const quoteShell = value => `'${String(value).replace(/'/g, `'"'"'`)}'`;

    setSetupModalTitle(resolvedAssistant);
    
    if (resolvedAssistant === ALL_ASSISTANTS) {
      latestAllAgentSetupInfo = data;
      renderAllAgentSourceList(data);
    } else if (resolvedAssistant === 'antigravity') {
      const pathLabel = document.getElementById('lbl-detected-home-antigravity');
      if (pathLabel) pathLabel.textContent = abbreviateHomePath(data.antigravity?.data_path || '');
      const appPathLabel = document.getElementById('lbl-detected-home-antigravity-app');
      if (appPathLabel) appPathLabel.textContent = abbreviateHomePath(data.antigravity_app?.data_path || '');
    } else if (resolvedAssistant === 'copilot') {
      const assistantSetup = data[resolvedAssistant] || {};
      const targetScriptPath = assistantSetup.script_path || '';
      const sourceScriptPath = assistantSetup.source_script_path || '';
      const settingsPath = assistantSetup.settings_path || '';
      // 命令字串由後端依平台產生（見 src/statusline_command.rs）：Windows 不可用雙引號包住路徑，
      // 否則 Antigravity CLI / Copilot CLI 會把引號原樣傳給 powershell.exe -File 而找不到檔案（issue #64）。
      const targetScriptCommand = assistantSetup.statusline_command || targetScriptPath;

      const settingsJson = JSON.stringify({
        "statusLine": {
          "type": "command",
          "command": targetScriptCommand,
          "padding": 1
        }
      }, null, 2);

      const mergedJson = JSON.stringify({
        "footer": {
          "showDirectory": true,
          "showBranch": true
        },
        "statusLine": {
          "type": "command",
          "command": targetScriptCommand,
          "padding": 1
        }
      }, null, 2);

      // Localize step instructions dynamically
      const introP = document.getElementById('setup-modal-intro');
      const stepCloneH3 = document.getElementById('setup-step-clone');
      const stepCloneDescP = document.getElementById('setup-step-clone-desc');
      const step1H3 = document.getElementById('setup-step-1');
      const step1DescP = document.getElementById('setup-step-1-desc');
      const step2H3 = document.getElementById('setup-step-2');
      const step2DescP = document.getElementById('setup-step-2-desc');
      const step3H3 = document.getElementById('setup-step-3');
      const step4H3 = document.getElementById('setup-step-4');
      const step4DescP = document.getElementById('setup-step-4-desc');
      const step5H3 = document.getElementById('setup-step-5');
      const step5DescP = document.getElementById('setup-step-5-desc');

      if (introP) introP.setAttribute('data-i18n', 'copilot_setup_modal_intro');
      if (stepCloneH3) stepCloneH3.setAttribute('data-i18n', 'copilot_setup_step_clone');
      if (stepCloneDescP) stepCloneDescP.setAttribute('data-i18n', 'copilot_setup_step_clone_desc');
      if (step1H3) step1H3.setAttribute('data-i18n', 'copilot_setup_step_1');
      if (step1DescP) step1DescP.setAttribute('data-i18n', 'copilot_setup_step_1_desc');
      if (step2H3) step2H3.setAttribute('data-i18n', 'copilot_setup_step_2');
      if (step2DescP) step2DescP.setAttribute('data-i18n', 'copilot_setup_step_2_desc');
      if (step3H3) step3H3.setAttribute('data-i18n', 'copilot_setup_step_3');
      if (step4H3) step4H3.setAttribute('data-i18n', 'copilot_setup_step_4');
      if (step4DescP) step4DescP.setAttribute('data-i18n', 'copilot_setup_step_4_desc');
      if (step5H3) step5H3.setAttribute('data-i18n', 'copilot_setup_step_5');
      if (step5DescP) step5DescP.setAttribute('data-i18n', 'copilot_setup_step_5_desc');

      // Render to DOM
      const jsonCodeEl = document.getElementById('code-setup-json');
      const mergeCodeEl = document.getElementById('code-setup-json-merge');
      const setupCmdEl = document.getElementById('code-setup-cmd');
      const troubleshootAEl = document.getElementById('code-troubleshoot-a');
      const troubleshootBEl = document.getElementById('code-troubleshoot-b');

      const copyJsonBtn = document.getElementById('btn-copy-json');
      const copyMergeBtn = document.getElementById('btn-copy-json-merge');

      if (jsonCodeEl) jsonCodeEl.textContent = settingsJson;
      if (copyJsonBtn) copyJsonBtn.setAttribute('data-clipboard-text', settingsJson);
      
      if (mergeCodeEl) mergeCodeEl.textContent = mergedJson;
      if (copyMergeBtn) copyMergeBtn.setAttribute('data-clipboard-text', mergedJson);

      const editCmdEl = document.getElementById('code-edit-settings');
      if (editCmdEl) {
        editCmdEl.textContent = isWindows
          ? `notepad ${quotePowerShell(settingsPath)}`
          : `vi ${quoteShell(settingsPath)}`;
      }

      if (setupCmdEl) {
        setupCmdEl.textContent = isWindows
          ? `New-Item -ItemType Directory -Force -Path ${quotePowerShell(assistantSetup.dir_path)} | Out-Null; Copy-Item -LiteralPath ${quotePowerShell(sourceScriptPath)} -Destination ${quotePowerShell(targetScriptPath)} -Force`
          : `mkdir -p ${quoteShell(assistantSetup.dir_path)} && cp ${quoteShell(sourceScriptPath)} ${quoteShell(targetScriptPath)} && chmod +x ${quoteShell(targetScriptPath)}`;
      }
      if (troubleshootAEl) {
        troubleshootAEl.textContent = isWindows
          ? `Write-Output '{}' | powershell.exe -NoProfile -ExecutionPolicy Bypass -File ${quotePowerShell(targetScriptPath)} -Assistant ${resolvedAssistant}`
          : `echo '{}' | ${quoteShell(targetScriptPath)}`;
      }
      if (troubleshootBEl) {
        troubleshootBEl.textContent = isWindows
          ? `Get-Content -Raw -LiteralPath ${quotePowerShell(settingsPath)} | ConvertFrom-Json | Out-Null`
          : `jq . ${quoteShell(settingsPath)}`;
      }
    } else if (resolvedAssistant === 'codex') {
      const homeLabelCodex = document.getElementById('lbl-detected-home-codex');
      if (homeLabelCodex) homeLabelCodex.textContent = abbreviateHomePath(data.codex?.data_path || '');
    } else if (resolvedAssistant === 'claude') {
      const homeLabelClaude = document.getElementById('lbl-detected-home-claude');
      if (homeLabelClaude) homeLabelClaude.textContent = abbreviateHomePath(data.claude?.data_path || '');
    } else if (resolvedAssistant === 'cursor') {
      const homeLabelCursor = document.getElementById('lbl-detected-home-cursor');
      if (homeLabelCursor) homeLabelCursor.textContent = abbreviateHomePath(data.cursor?.data_path || '');
    } else if (resolvedAssistant === 'grok') {
      const homeLabelGrok = document.getElementById('lbl-detected-home-grok');
      if (homeLabelGrok) homeLabelGrok.textContent = abbreviateHomePath(data.grok?.data_path || '');
    } else if (resolvedAssistant === 'pi') {
      const homeLabelPi = document.getElementById('lbl-detected-home-pi');
      if (homeLabelPi) homeLabelPi.textContent = abbreviateHomePath(data.pi?.data_path || '');
    } else if (resolvedAssistant === 'omp') {
      const homeLabelOmp = document.getElementById('lbl-detected-home-omp');
      if (homeLabelOmp) homeLabelOmp.textContent = abbreviateHomePath(data.omp?.data_path || '');
    } else if (resolvedAssistant === 'mcode') {
      const homeLabelMcode = document.getElementById('lbl-detected-home-mcode');
      if (homeLabelMcode) homeLabelMcode.textContent = abbreviateHomePath(data.mcode?.data_path || '');
    }

    // Apply updated language translations
    updateLanguageUI();

  } catch (err) {
    console.error('Failed to load dynamic setup paths:', err);
  }
}

function initClipboardButtons() {
  const copyButtons = document.querySelectorAll('.copy-code-btn');
  
  copyButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      // Prioritize data-clipboard-text, fallback to next code/pre element's textContent
      let textToCopy = btn.getAttribute('data-clipboard-text');
      if (!textToCopy) {
        const codeEl = btn.nextElementSibling.querySelector('code') || btn.nextElementSibling;
        textToCopy = codeEl ? codeEl.textContent : '';
      }
      
      navigator.clipboard.writeText(textToCopy.trim()).then(() => {
        const originalText = btn.textContent;
        btn.textContent = t('copy_success');
        btn.classList.add('copied');
        
        setTimeout(() => {
          btn.textContent = originalText;
          btn.classList.remove('copied');
        }, 2000);
      }).catch((err) => {
        console.error('Failed to copy text: ', err);
        showNotification(t('copy_failed'), 'error');
      });
    });
  });
}

function toggleEmptyState(showEmpty, assistant = currentAssistant) {
  isEmptyState = showEmpty;
  const resolvedAssistant = normalizeAssistant(assistant);
  const emptyContainer = document.getElementById('empty-state-container');
  const dailyView = document.getElementById('daily-view-container');
  const monthlyView = document.getElementById('monthly-view-container');
  const yearlyView = document.getElementById('yearly-view-container');
  
  if (showEmpty) {
    hideViewLoading();
    resetMiniStats();
    clearTitleSpinner();
    if (emptyContainer) {
      emptyContainer.classList.remove('hidden');
      if (resolvedAssistant === 'none') {
        emptyContainer.innerHTML = `
          <div class="welcome-setup-card no-agent-card">
            ${cardIconMarkup('alert')}
            <h2>${t('no_agent_selected_title', resolvedAssistant)}</h2>
            <p>${t('no_agent_selected_desc', resolvedAssistant)}</p>
          </div>
        `;
      } else {
        emptyContainer.innerHTML = `
          <div class="welcome-setup-card">
            <div class="card-icon" style="display: flex; justify-content: center; align-items: center; filter: drop-shadow(0 0 10px rgba(255,255,255,0.1)); margin-bottom: 12px;">
              ${getAssistantLogoHtml(resolvedAssistant, 'empty-agent-logo')}
            </div>
            <h2>${t('empty_title', resolvedAssistant)}</h2>
            <p>${t('empty_desc', resolvedAssistant)}</p>
            <div class="action-buttons">
              <button class="primary-btn" id="btn-empty-setup-guide">${t('btn_empty_setup', resolvedAssistant)}</button>
              <button class="secondary-btn" id="btn-empty-refresh">${t('btn_empty_refresh', resolvedAssistant)}</button>
            </div>
          </div>
        `;
        
        const emptyGuideBtn = document.getElementById('btn-empty-setup-guide');
        if (emptyGuideBtn) {
          emptyGuideBtn.addEventListener('click', () => openSetupModal(resolvedAssistant));
        }
        
        const emptyRefreshBtn = document.getElementById('btn-empty-refresh');
        if (emptyRefreshBtn) {
          emptyRefreshBtn.addEventListener('click', async () => {
            emptyRefreshBtn.classList.add('loading');
            await fetchDates(null, false, resolvedAssistant);
            emptyRefreshBtn.classList.remove('loading');
          });
        }
      }
    }
    
    if (dailyView) dailyView.classList.add('hidden');
    if (monthlyView) monthlyView.classList.add('hidden');
    if (yearlyView) yearlyView.classList.add('hidden');
  } else {
    if (emptyContainer) {
      emptyContainer.classList.add('hidden');
    }
    
    if (dailyView) dailyView.classList.add('hidden');
    if (monthlyView) monthlyView.classList.add('hidden');
    if (yearlyView) yearlyView.classList.add('hidden');

    if (activeTab === 'daily') {
      if (dailyView) dailyView.classList.remove('hidden');
    } else if (activeTab === 'monthly' || activeTab === 'range') {
      if (monthlyView) monthlyView.classList.remove('hidden');
    } else if (activeTab === 'yearly') {
      if (yearlyView) yearlyView.classList.remove('hidden');
    }
  }
  updateCodexRateLimit();
}

// 點擊月度彙整圖表跳轉到每日即時
function isValidDateKey(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function switchToDailyDate(date) {
  if (!isValidDateKey(date)) {
    console.warn('Ignored invalid daily date:', date);
    return;
  }
  const dateSelect = document.getElementById('date-select');
  if (!dateSelect) return;

  dateSelect.value = date;

  // 切換 Tab 到 daily
  if (activeTab === 'daily') {
    loadUsageData(date);
  } else {
    // switchTab('daily') 內部會自動載入 dateSelect.value
    switchTab('daily', { preserveDate: true });
  }
}

// =========================================================================
// Pricing Rules & Modal Logic
// =========================================================================
async function fetchPricingRules() {
  try {
    const res = await fetch(`/api/${currentAssistant}/pricing`);
    if (res.ok) {
      pricingRules = await res.json();
      console.log('Loaded pricing rules:', pricingRules);
    } else {
      console.error('Failed to fetch pricing rules');
    }
  } catch (err) {
    console.error('Error fetching pricing rules:', err);
  }
}

function initPricingModal() {
  const pricingBtn = document.getElementById('btn-pricing-sheet');
  const closeBtn = document.getElementById('close-pricing-modal-btn');
  const modalOverlay = document.getElementById('pricing-modal');

  if (pricingBtn && modalOverlay) {
    pricingBtn.addEventListener('click', openPricingModal);
  }

  if (closeBtn && modalOverlay) {
    closeBtn.addEventListener('click', closePricingModal);
    modalOverlay.addEventListener('click', (e) => {
      if (e.target === modalOverlay) {
        closePricingModal();
      }
    });
  }

  // Bind Escape key to close pricing modal
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closePricingModal();
    }
  });
}

function openPricingModal() {
  const modal = document.getElementById('pricing-modal');
  if (modal) {
    modal.classList.add('active');
    renderPricingModalTable();
  }
}

function closePricingModal() {
  const modal = document.getElementById('pricing-modal');
  if (modal) {
    modal.classList.remove('active');
  }
}

function renderPricingModalTable() {
  const tbody = document.getElementById('pricing-table-body');
  if (!tbody) return;
  tbody.innerHTML = '';

  if (!pricingRules || pricingRules.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="placeholder-text">${escapeHtml(t('pricing_loading'))}</td></tr>`;
    return;
  }

  // 單價可能小於一美分，保留費率精度，報表總額仍以美分顯示。
  const unitPrice = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 20,
  });
  pricingRules.forEach(r => {
    const tr = document.createElement('tr');
    tr.style.cursor = 'default';
    tr.innerHTML = `
      <td style="font-weight: 600;"><span class="badge highlight">${escapeHtml(r.model_name)}</span></td>
      <td>${escapeHtml(r.deployment_type)}</td>
      <td>${escapeHtml(r.unit)}</td>
      <td style="color: var(--accent-cyan); font-weight: 600;">${unitPrice.format(r.input_price)}</td>
      <td style="color: #34d399; font-weight: 600;">${unitPrice.format(r.cache_input_price)}</td>
      <td style="color: #aeb9c8; font-weight: 600;">${unitPrice.format(r.output_price)}</td>
      <td style="color: var(--text-secondary);">${escapeHtml(r.batch_api_price)}</td>
    `;
    tbody.appendChild(tr);
  });
}

function formatCost(cost) {
  if (cost === null || cost === undefined) return '-';
  const c = Number(cost);
  if (isNaN(c)) return '-';
  if (Number(c.toFixed(2)) < 1000) return '$' + c.toFixed(2);
  return '$' + formatNumber(c.toFixed(0));
}

async function updateCodexRateLimit() {
  const container = document.getElementById('codex-control-panel');
  if (container) container.classList.add('hidden');
}

async function updateCodexResets(forceRefresh = false) {
  return Promise.resolve(forceRefresh);
}

function renderCodexResets(cachedData) {
  return cachedData;
}

function formatDateTime(dateObj) {
  if (!dateObj || isNaN(dateObj.getTime())) return '';
  return new Intl.DateTimeFormat(localeForFormatting[currentLang] || 'zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(dateObj).replace(',', '');
}

async function updateCodexAuthSwitcher() {
  return Promise.resolve();
}

// =========================================================================
// Header "..." More Menu
// =========================================================================
function initHeaderMoreMenu() {
  const trigger = document.getElementById('btn-header-more');
  const menu = document.getElementById('header-more-menu');
  if (!trigger || !menu) return;

  const isOpen = () => !menu.hidden;
  const visibleMenuItems = () => [...menu.querySelectorAll('[role="menuitem"]')]
    .filter(el => !el.classList.contains('hidden') && !el.disabled && el.offsetParent !== null);

  const closeMenu = ({ restoreFocus = false } = {}) => {
    if (!isOpen()) return;
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) {
      trigger.focus({ preventScroll: true });
    }
  };

  const openMenu = () => {
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
  };

  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    if (isOpen()) {
      closeMenu();
    } else {
      openMenu();
    }
  });

  menu.addEventListener('click', (event) => {
    const actionItem = event.target.closest('.header-menu-item');
    if (actionItem && menu.contains(actionItem)) {
      closeMenu();
    }
  });

  document.addEventListener('click', (event) => {
    if (!isOpen()) return;
    if (!menu.contains(event.target) && !trigger.contains(event.target)) {
      closeMenu();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (!isOpen()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu({ restoreFocus: true });
      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      const items = visibleMenuItems();
      if (!items.length) return;
      event.preventDefault();
      const currentIdx = items.indexOf(document.activeElement);
      let nextIdx = 0;
      if (event.key === 'Home') nextIdx = 0;
      else if (event.key === 'End') nextIdx = items.length - 1;
      else if (event.key === 'ArrowDown') nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % items.length;
      else if (event.key === 'ArrowUp') nextIdx = currentIdx <= 0 ? items.length - 1 : currentIdx - 1;
      items[nextIdx].focus();
    }
  });
}

// =========================================================================
// Global Keyword Search Dialog
// =========================================================================
const globalSearchState = {
  debounceTimer: null,
  abortController: null,
  results: [],
  offset: 0,
  limit: 40,
  totalMatches: 0,
  hasMore: false,
  activeIndex: -1,
  lastQuery: '',
};

function openGlobalSearchDialog() {
  const dialog = document.getElementById('global-search-dialog');
  const input = document.getElementById('global-search-input');
  const assistantSelect = document.getElementById('global-search-assistant');
  if (!dialog || !input) return;

  if (assistantSelect) {
    const candidate = isSelectableAssistant(currentAssistant) ? currentAssistant : 'all';
    if ([...assistantSelect.options].some(opt => opt.value === candidate)) {
      assistantSelect.value = candidate;
    }
  }

  if (!dialog.open) {
    dialog.showModal();
  }
  input.focus();
  input.select();
}

function closeGlobalSearchDialog() {
  const dialog = document.getElementById('global-search-dialog');
  if (!dialog || !dialog.open) return;
  globalSearchState.abortController?.abort();
  globalSearchState.abortController = null;
  dialog.close();
  document.getElementById('btn-global-search')?.focus({ preventScroll: true });
}

function getSelectedGlobalSearchScopes() {
  return [...document.querySelectorAll('input[name="global-search-scope"]:checked')]
    .map(el => el.value);
}

function resolveGlobalSearchDateBounds() {
  const preset = document.getElementById('global-search-date-preset')?.value || 'all';
  if (preset === '7d' || preset === '30d') {
    const days = preset === '7d' ? 6 : 29;
    const now = new Date();
    const start = new Date(now.getTime() - days * 86400 * 1000);
    return {
      dateFrom: getUtcDateString(start),
      dateTo: getUtcDateString(now),
    };
  }
  if (preset === 'custom') {
    return {
      dateFrom: document.getElementById('global-search-date-from')?.value || '',
      dateTo: document.getElementById('global-search-date-to')?.value || '',
    };
  }
  return { dateFrom: '', dateTo: '' };
}

function setGlobalSearchStatus(text) {
  const statusEl = document.getElementById('global-search-status');
  if (statusEl) statusEl.textContent = text;
}

function updateGlobalSearchIndexNotice(indexStatus) {
  const notice = document.getElementById('global-search-index-notice');
  const noticeText = document.getElementById('global-search-index-text');
  if (!notice || !noticeText) return;
  if (indexStatus && indexStatus.indexing && indexStatus.total_sessions > 0) {
    noticeText.textContent = t('global_search_indexing_progress')
      .replace('{indexed}', formatNumber(indexStatus.indexed_sessions))
      .replace('{total}', formatNumber(indexStatus.total_sessions));
    notice.hidden = false;
  } else {
    notice.hidden = true;
  }
}

function formatGlobalSearchKindBadge(contentKind, toolName) {
  const keyMap = {
    user_prompt: 'search_kind_user_prompt',
    agent_reply: 'search_kind_agent_reply',
    tool_request: 'search_kind_tool_request',
    tool_response: 'search_kind_tool_response',
  };
  const label = t(keyMap[contentKind] || 'search_kind_user_prompt');
  return toolName ? `${label} · ${toolName}` : label;
}

function renderGlobalSearchResults() {
  const listEl = document.getElementById('global-search-results');
  const footerEl = document.getElementById('global-search-footer');
  if (!listEl) return;

  listEl.replaceChildren();
  const fragment = document.createDocumentFragment();

  globalSearchState.results.forEach((hit, idx) => {
    const li = document.createElement('li');
    li.className = 'search-result-card';
    if (idx === globalSearchState.activeIndex) li.classList.add('is-active');
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', String(idx === globalSearchState.activeIndex));
    li.tabIndex = -1;

    const top = document.createElement('div');
    top.className = 'search-result-top';

    const agentEl = document.createElement('span');
    agentEl.className = 'search-result-agent';
    const meta = getAssistantMeta(hit.assistant_type);
    const logo = document.createElement('img');
    logo.src = meta.logo;
    logo.alt = meta.alt;
    const agentLabel = document.createElement('span');
    agentLabel.textContent = meta.shortLabel || meta.label;
    agentEl.append(logo, agentLabel);

    const badge = document.createElement('span');
    badge.className = 'search-kind-badge';
    badge.dataset.kind = hit.content_kind;
    badge.textContent = formatGlobalSearchKindBadge(hit.content_kind, hit.tool_name);

    const sessionTitle = document.createElement('span');
    sessionTitle.className = 'search-result-session';
    sessionTitle.textContent = hit.session_name || hit.session_id;
    sessionTitle.title = hit.session_name || hit.session_id;

    const timeEl = document.createElement('span');
    timeEl.className = 'search-result-time';
    const parsedTime = hit.timestamp ? new Date(hit.timestamp) : null;
    timeEl.textContent = parsedTime && !Number.isNaN(parsedTime.getTime())
      ? formatDateTime(parsedTime)
      : (hit.date || '');

    top.append(agentEl, badge, sessionTitle, timeEl);

    const snippetEl = document.createElement('p');
    snippetEl.className = 'search-result-snippet';
    if (hit.snippet_before) {
      snippetEl.append(document.createTextNode(hit.snippet_before));
    }
    if (hit.snippet_match) {
      const mark = document.createElement('mark');
      mark.className = 'search-highlight';
      mark.textContent = hit.snippet_match;
      snippetEl.append(mark);
    }
    if (hit.snippet_after) {
      snippetEl.append(document.createTextNode(hit.snippet_after));
    }

    const metaRow = document.createElement('div');
    metaRow.className = 'search-result-meta';
    if (hit.cwd) {
      const cwdEl = document.createElement('span');
      cwdEl.textContent = abbreviateHomePath(hit.cwd);
      cwdEl.title = hit.cwd;
      metaRow.append(cwdEl);
    }
    if (hit.turn_no > 0) {
      const turnEl = document.createElement('span');
      turnEl.textContent = t('global_search_turn_label').replace('{turn}', formatNumber(hit.turn_no));
      metaRow.append(turnEl);
    }

    li.append(top, snippetEl);
    if (metaRow.childElementCount > 0) li.append(metaRow);

    li.addEventListener('click', () => {
      openGlobalSearchHit(hit);
    });
    fragment.append(li);
  });

  listEl.append(fragment);
  if (footerEl) {
    footerEl.hidden = !globalSearchState.hasMore;
  }
}

function openGlobalSearchHit(hit) {
  if (!hit) return;
  const query = globalSearchState.lastQuery;
  closeGlobalSearchDialog();
  openSessionTimeline(
    {
      session_id: hit.session_id,
      session_name: hit.session_name || hit.session_id,
      assistant_type: hit.assistant_type,
      source_kind: hit.source_kind,
      source_dir_key: hit.source_dir_key,
      parent_session_id: hit.parent_session_id,
      cwd: hit.cwd,
    },
    document.getElementById('btn-global-search'),
    {
      targetItemIndex: hit.item_index,
      targetContentKind: hit.content_kind,
      highlightQuery: query,
    },
  );
}

async function runGlobalSearch({ append = false } = {}) {
  const input = document.getElementById('global-search-input');
  if (!input) return;
  const query = input.value.trim();

  if (!query) {
    globalSearchState.abortController?.abort();
    globalSearchState.abortController = null;
    globalSearchState.results = [];
    globalSearchState.totalMatches = 0;
    globalSearchState.hasMore = false;
    globalSearchState.activeIndex = -1;
    globalSearchState.lastQuery = '';
    renderGlobalSearchResults();
    setGlobalSearchStatus(t('global_search_hint_empty'));
    updateGlobalSearchIndexNotice(null);
    return;
  }

  const scopes = getSelectedGlobalSearchScopes();
  if (scopes.length === 0) {
    setGlobalSearchStatus(t('global_search_scope_min_one'));
    return;
  }

  const assistant = document.getElementById('global-search-assistant')?.value || 'all';
  const { dateFrom, dateTo } = resolveGlobalSearchDateBounds();
  const offset = append ? globalSearchState.results.length : 0;

  globalSearchState.abortController?.abort();
  const controller = new AbortController();
  globalSearchState.abortController = controller;

  if (!append) {
    setGlobalSearchStatus(t('global_search_searching'));
  }

  const params = new URLSearchParams({
    q: query,
    scopes: scopes.join(','),
    limit: String(globalSearchState.limit),
    offset: String(offset),
  });
  if (dateFrom) params.set('date_from', dateFrom);
  if (dateTo) params.set('date_to', dateTo);

  try {
    const response = await fetch(`/api/${encodeURIComponent(assistant)}/search?${params.toString()}`, {
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => ({}));
    if (controller.signal.aborted) return;

    if (!response.ok) {
      throw new Error(payload?.error || `HTTP ${response.status}`);
    }

    const incoming = Array.isArray(payload.results) ? payload.results : [];
    globalSearchState.lastQuery = query;
    globalSearchState.totalMatches = Number(payload.total_matches) || 0;
    globalSearchState.hasMore = Boolean(payload.has_more);
    globalSearchState.results = append
      ? [...globalSearchState.results, ...incoming]
      : incoming;
    globalSearchState.activeIndex = globalSearchState.results.length > 0 && !append ? 0 : globalSearchState.activeIndex;

    renderGlobalSearchResults();
    updateGlobalSearchIndexNotice(payload.index_status);

    if (globalSearchState.totalMatches === 0) {
      setGlobalSearchStatus(t('global_search_no_results'));
    } else {
      setGlobalSearchStatus(
        t('global_search_results_count').replace('{count}', formatNumber(globalSearchState.totalMatches)),
      );
    }
  } catch (error) {
    if (controller.signal.aborted) return;
    console.error('全域搜尋失敗:', error);
    setGlobalSearchStatus(t('global_search_error').replace('{error}', error.message || 'Unknown error'));
  } finally {
    if (globalSearchState.abortController === controller) {
      globalSearchState.abortController = null;
    }
  }
}

function scheduleGlobalSearch(immediate = false) {
  clearTimeout(globalSearchState.debounceTimer);
  if (immediate) {
    void runGlobalSearch({ append: false });
    return;
  }
  globalSearchState.debounceTimer = setTimeout(() => {
    void runGlobalSearch({ append: false });
  }, 250);
}

function initGlobalSearch() {
  const triggerBtn = document.getElementById('btn-global-search');
  const dialog = document.getElementById('global-search-dialog');
  const input = document.getElementById('global-search-input');
  const clearBtn = document.getElementById('btn-global-search-clear');
  const closeBtn = document.getElementById('btn-global-search-close');
  const assistantSelect = document.getElementById('global-search-assistant');
  const datePresetSelect = document.getElementById('global-search-date-preset');
  const customDatesBox = document.getElementById('global-search-custom-dates');
  const dateFromInput = document.getElementById('global-search-date-from');
  const dateToInput = document.getElementById('global-search-date-to');
  const loadMoreBtn = document.getElementById('btn-global-search-more');
  const retryBtn = document.getElementById('btn-global-search-retry');
  const scopeCheckboxes = [...document.querySelectorAll('input[name="global-search-scope"]')];

  if (!triggerBtn || !dialog || !input) return;

  triggerBtn.addEventListener('click', openGlobalSearchDialog);
  closeBtn?.addEventListener('click', closeGlobalSearchDialog);

  let pointerOnBackdrop = false;
  dialog.addEventListener('pointerdown', (event) => {
    const bounds = dialog.getBoundingClientRect();
    pointerOnBackdrop = event.target === dialog && (
      event.clientX < bounds.left || event.clientX >= bounds.right
      || event.clientY < bounds.top || event.clientY >= bounds.bottom
    );
  });
  dialog.addEventListener('click', (event) => {
    if (pointerOnBackdrop && event.target === dialog) closeGlobalSearchDialog();
    pointerOnBackdrop = false;
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeGlobalSearchDialog();
  });

  const syncClearButton = () => {
    if (clearBtn) clearBtn.hidden = !input.value;
  };

  input.addEventListener('input', () => {
    syncClearButton();
    scheduleGlobalSearch(false);
  });

  clearBtn?.addEventListener('click', () => {
    input.value = '';
    syncClearButton();
    input.focus();
    scheduleGlobalSearch(true);
  });

  scopeCheckboxes.forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      if (getSelectedGlobalSearchScopes().length === 0) {
        checkbox.checked = true;
        setGlobalSearchStatus(t('global_search_scope_min_one'));
        return;
      }
      if (input.value.trim()) scheduleGlobalSearch(true);
    });
  });

  assistantSelect?.addEventListener('change', () => {
    if (input.value.trim()) scheduleGlobalSearch(true);
  });

  datePresetSelect?.addEventListener('change', () => {
    if (customDatesBox) {
      customDatesBox.hidden = datePresetSelect.value !== 'custom';
    }
    if (input.value.trim()) scheduleGlobalSearch(true);
  });

  [dateFromInput, dateToInput].forEach((dateEl) => {
    dateEl?.addEventListener('change', () => {
      if (input.value.trim()) scheduleGlobalSearch(true);
    });
  });

  loadMoreBtn?.addEventListener('click', () => {
    void runGlobalSearch({ append: true });
  });

  retryBtn?.addEventListener('click', () => {
    scheduleGlobalSearch(true);
  });

  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!globalSearchState.results.length) return;
      event.preventDefault();
      const total = globalSearchState.results.length;
      if (event.key === 'ArrowDown') {
        globalSearchState.activeIndex = (globalSearchState.activeIndex + 1) % total;
      } else {
        globalSearchState.activeIndex = globalSearchState.activeIndex <= 0
          ? total - 1
          : globalSearchState.activeIndex - 1;
      }
      renderGlobalSearchResults();
      const activeEl = document.querySelector('#global-search-results .search-result-card.is-active');
      activeEl?.scrollIntoView({ block: 'nearest' });
      return;
    }

    if (event.key === 'Enter' && document.activeElement === input) {
      event.preventDefault();
      if (globalSearchState.activeIndex >= 0 && globalSearchState.lastQuery === input.value.trim() && globalSearchState.results[globalSearchState.activeIndex]) {
        openGlobalSearchHit(globalSearchState.results[globalSearchState.activeIndex]);
      } else {
        scheduleGlobalSearch(true);
      }
    }
  });

  syncClearButton();
}
