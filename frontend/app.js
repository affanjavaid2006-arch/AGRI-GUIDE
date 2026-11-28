/* ==================== 1. CONFIGURATION & PERSISTENT STATE ==================== */
const API_BASE =
  window.location.protocol === "file:" || window.location.port === "5173"
    ? "http://127.0.0.1:8000"
    : "";
const SESSION_STORAGE_KEY = "agri_guide_session_id";
const RECENT_CHECKS_KEY = "agri_guide_recent_checks";
const RECENT_CHECKS_MAX = 5;
const DEFAULT_COORDS = { lat: 31.5204, lon: 74.3587 }; // Initial default until GPS / map pick

/*
  Anonymous session (NO login / signup): a random id is generated on first load
  and kept in localStorage. It is sent to /api/analyze-farm and /api/chat so the
  backend can group a visitor's requests without knowing who they are.
  If localStorage is blocked (private mode), the id lives in memory for the tab.
*/
let memorySessionId = null;

function newSessionId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : "sess-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

function getOrCreateSessionId() {
  try {
    const existing = (localStorage.getItem(SESSION_STORAGE_KEY) || "").trim();
    if (existing.length > 0 && existing.length <= 128) return existing;
    const created = newSessionId();
    localStorage.setItem(SESSION_STORAGE_KEY, created);
    return created;
  } catch {
    if (!memorySessionId) memorySessionId = newSessionId();
    return memorySessionId;
  }
}

const state = {
  lang: "en", // "en" | "ur"
  selectedCropId: "wheat",
  province: "punjab",
  locationLabel: { en: "Lahore, Punjab", ur: "لاہور، پنجاب" },
  gpsAccuracyMeters: null,
  coords: { ...DEFAULT_COORDS },
  sessionId: getOrCreateSessionId(),
  analysisId: null,
  crops: [],
  lastAnalysis: null,
  lastAnalysisAt: null,
  isAnalyzing: false,
  analyzeAbortController: null,
  analyzeRequestSeq: 0,
  reverseGeoAbortController: null,
  reverseGeoSeq: 0,
  backendOnline: false,
};

const PROVINCES = {
  punjab: {
    name_en: "Punjab",
    short_en: "Punjab",
    name_ur: "پنجاب",
    lat: 31.5204,
    lon: 74.3587,
    accent: "#d99b26",
    secondary: "#3b5931",
  },
  sindh: {
    name_en: "Sindh",
    short_en: "Sindh",
    name_ur: "سندھ",
    lat: 27.7052,
    lon: 68.8574,
    accent: "#9e2a2b",
    secondary: "#1e3a5f",
  },
  kpk: {
    name_en: "Khyber Pakhtunkhwa",
    short_en: "KPK",
    name_ur: "خیبر پختونخوا",
    lat: 34.0151,
    lon: 71.5249,
    accent: "#2d5a43",
    secondary: "#b85d3b",
  },
  balochistan: {
    name_en: "Balochistan",
    short_en: "Balochistan",
    name_ur: "بلوچستان",
    lat: 30.1798,
    lon: 66.975,
    accent: "#c86d2d",
    secondary: "#6b4423",
  },
  gb: {
    name_en: "Gilgit-Baltistan",
    short_en: "Gilgit-Baltistan",
    name_ur: "گلگت بلتستان",
    lat: 35.9208,
    lon: 74.3089,
    accent: "#2b6cb0",
    secondary: "#1e4e5f",
  },
  islamabad: {
    name_en: "Islamabad",
    short_en: "Islamabad",
    name_ur: "اسلام آباد",
    lat: 33.6844,
    lon: 73.0479,
    accent: "#0f766e",
    secondary: "#e9b44c",
  },
  kashmir: {
    name_en: "Kashmir",
    short_en: "Kashmir",
    name_ur: "کشمیر",
    lat: 34.37,
    lon: 73.4711,
    accent: "#15803d",
    secondary: "#14532d",
  },
};

/*
  Known agricultural hubs across Pakistan for instant coordinate-based fallback
  when offline or while reverse-geocoding resolves.
*/
const KNOWN_LOCATIONS = [
  { name_en: "Lahore", name_ur: "لاہور", lat: 31.5204, lon: 74.3587 },
  { name_en: "Multan", name_ur: "ملتان", lat: 30.1575, lon: 71.5249 },
  { name_en: "Faisalabad", name_ur: "فیصل آباد", lat: 31.4504, lon: 73.1350 },
  { name_en: "Bahawalpur", name_ur: "بہاولپور", lat: 29.3956, lon: 71.6836 },
  { name_en: "Gujranwala", name_ur: "گوجرانوالہ", lat: 32.1877, lon: 74.1945 },
  { name_en: "Sialkot", name_ur: "سیالکوٹ", lat: 32.4945, lon: 74.5229 },
  { name_en: "Sargodha", name_ur: "سرگودھا", lat: 32.0740, lon: 72.6861 },
  { name_en: "Sahiwal", name_ur: "ساہیوال", lat: 30.6682, lon: 73.1114 },
  { name_en: "Rawalpindi", name_ur: "راولپنڈی", lat: 33.5651, lon: 73.0169 },
  { name_en: "Islamabad", name_ur: "اسلام آباد", lat: 33.6844, lon: 73.0479 },
  { name_en: "Jhelum", name_ur: "جہلم", lat: 32.9425, lon: 73.7257 },
  { name_en: "Chakwal", name_ur: "چکوال", lat: 32.9328, lon: 72.8630 },
  { name_en: "Attock", name_ur: "اٹک", lat: 33.7660, lon: 72.3609 },
  { name_en: "D.G. Khan", name_ur: "ڈیرہ غازی خان", lat: 30.0489, lon: 70.6455 },
  { name_en: "Rahim Yar Khan", name_ur: "رحیم یار خان", lat: 28.4212, lon: 70.2989 },
  { name_en: "Muzaffargarh", name_ur: "مظفرگڑھ", lat: 30.0736, lon: 71.1805 },
  { name_en: "Okara", name_ur: "اوکاڑہ", lat: 30.8090, lon: 73.4508 },
  { name_en: "Kasur", name_ur: "قصور", lat: 31.1179, lon: 74.4408 },
  { name_en: "Vehari", name_ur: "وہاڑی", lat: 30.0442, lon: 72.3441 },
  { name_en: "Sukkur", name_ur: "سکھر", lat: 27.7052, lon: 68.8574 },
  { name_en: "Karachi", name_ur: "کراچی", lat: 24.8607, lon: 67.0011 },
  { name_en: "Hyderabad", name_ur: "حیدرآباد", lat: 25.3960, lon: 68.3578 },
  { name_en: "Larkana", name_ur: "لاڑکانہ", lat: 27.5570, lon: 68.2028 },
  { name_en: "Nawabshah", name_ur: "نواب شاہ", lat: 26.2483, lon: 68.4096 },
  { name_en: "Mirpurkhas", name_ur: "میرپور خاص", lat: 25.5276, lon: 69.0159 },
  { name_en: "Thatta", name_ur: "ٹھٹھہ", lat: 24.7475, lon: 67.9235 },
  { name_en: "Badin", name_ur: "بدین", lat: 24.6560, lon: 68.8370 },
  { name_en: "Jacobabad", name_ur: "جیکب آباد", lat: 28.2819, lon: 68.4376 },
  { name_en: "Peshawar", name_ur: "پشاور", lat: 34.0151, lon: 71.5249 },
  { name_en: "Mardan", name_ur: "مردان", lat: 34.1986, lon: 72.0404 },
  { name_en: "Kohat", name_ur: "کوہاٹ", lat: 33.5889, lon: 71.4429 },
  { name_en: "D.I. Khan", name_ur: "ڈیرہ اسماعیل خان", lat: 31.8626, lon: 70.9019 },
  { name_en: "Abbottabad", name_ur: "ایبٹ آباد", lat: 34.1688, lon: 73.2215 },
  { name_en: "Swat", name_ur: "سوات", lat: 34.7717, lon: 72.3602 },
  { name_en: "Bannu", name_ur: "بنوں", lat: 32.9889, lon: 70.6056 },
  { name_en: "Quetta", name_ur: "کوئٹہ", lat: 30.1798, lon: 66.9750 },
  { name_en: "Turbat", name_ur: "تربت", lat: 26.0031, lon: 63.0544 },
  { name_en: "Khuzdar", name_ur: "خضدار", lat: 27.8120, lon: 66.6161 },
  { name_en: "Gwadar", name_ur: "گوادر", lat: 25.1264, lon: 62.3225 },
  { name_en: "Sibi", name_ur: "سبی", lat: 29.5430, lon: 67.8773 },
  { name_en: "Zhob", name_ur: "ژوب", lat: 31.3417, lon: 69.4486 },
  { name_en: "Gilgit", name_ur: "گلگت", lat: 35.9208, lon: 74.3089 },
  { name_en: "Skardu", name_ur: "سکردو", lat: 35.2971, lon: 75.6333 },
  { name_en: "Hunza", name_ur: "ہنزہ", lat: 36.3167, lon: 74.6500 },
  { name_en: "Chilas", name_ur: "چلاس", lat: 35.4206, lon: 74.0967 },
  { name_en: "Muzaffarabad", name_ur: "مظفرآباد", lat: 34.3700, lon: 73.4711 },
  { name_en: "Mirpur", name_ur: "میرپور", lat: 33.1480, lon: 73.7518 },
  { name_en: "Rawalakot", name_ur: "راولاکوٹ", lat: 33.8578, lon: 73.7604 },
  { name_en: "Kotli", name_ur: "کوٹلی", lat: 33.5184, lon: 73.9022 },
];

const PROVINCE_OUTLINES = [
  ["islamabad", [
    [72.80, 33.61], [73.00, 33.61], [73.00, 33.645], [73.12, 33.645],
    [73.15, 33.52], [73.38, 33.52], [73.38, 33.84], [72.80, 33.84],
  ]],
  ["kashmir", [
    [73.45, 33.0], [74.2, 32.85], [74.25, 33.4], [74.1, 34.0],
    [74.35, 34.6], [74.7, 34.85], [73.7, 34.85], [73.45, 34.4], [73.5, 33.7],
  ]],
  ["gb", [[72.6, 37.2], [72.6, 35.95], [73.4, 35.7], [73.55, 35.0], [73.7, 34.85], [77.9, 34.85], [77.9, 37.2]]],
  ["kpk", [
    [69.9, 31.2], [69.8, 32.4], [69.95, 33.2], [70.1, 34.0], [71.1, 34.3], [71.4, 34.9], [71.2, 35.5], [71.1, 37.0],
    [72.6, 37.1], [72.6, 35.95], [73.4, 35.7], [73.55, 35.0], [73.7, 34.85], [73.4, 34.5], [73.4, 34.0], [73.15, 33.85],
    [72.25, 33.9], [71.55, 32.96], [71.15, 32.4], [70.95, 31.7], [70.5, 31.3],
  ]],
  ["sindh", [
    [69.55, 28.7], [69.8, 28.3], [70.2, 27.95], [70.35, 27.5], [70.25, 26.6], [70.15, 25.7], [70.9, 24.9], [71.2, 24.4],
    [70.0, 23.9], [68.5, 23.6], [67.6, 23.9], [66.8, 24.4], [66.65, 25.0], [67.0, 25.8], [67.1, 26.7], [67.3, 27.5],
    [67.95, 27.9], [68.1, 28.4], [68.5, 28.5],
  ]],
  ["balochistan", [
    [60.9, 24.5], [66.7, 24.5], [66.65, 25.0], [67.0, 25.8], [67.1, 26.7], [67.3, 27.5], [67.95, 27.9], [68.1, 28.4],
    [68.5, 28.5], [69.55, 28.7], [69.8, 29.2], [70.1, 29.8], [70.2, 30.6], [69.9, 31.2], [69.8, 32.4], [69.4, 32.2],
    [68.2, 31.8], [67.5, 31.3], [66.3, 30.95], [65.5, 30.0], [64.5, 29.5], [62.4, 29.4], [60.9, 29.5],
  ]],
  ["punjab", [
    [70.35, 27.5], [70.7, 27.7], [72.0, 28.4], [73.2, 29.0], [74.0, 29.9], [74.7, 30.8], [75.2, 31.6], [75.2, 32.3],
    [74.7, 32.8], [74.0, 32.8], [73.7, 33.2], [73.6, 33.7], [73.5, 34.05], [73.15, 33.85], [72.25, 33.9], [71.55, 32.96],
    [71.15, 32.4], [70.95, 31.7], [70.5, 31.3], [69.9, 31.2], [70.2, 30.6], [70.1, 29.8], [69.8, 29.2], [69.55, 28.7],
    [69.8, 28.3], [70.2, 27.95],
  ]],
];

function pointInPolygon(lon, lat, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function detectProvince(lat, lon) {
  for (const [key, outline] of PROVINCE_OUTLINES) {
    if (pointInPolygon(lon, lat, outline)) return key;
  }
  let nearest = "punjab";
  let minDist = Infinity;
  for (const [key, p] of Object.entries(PROVINCES)) {
    const d = Math.hypot(lat - p.lat, lon - p.lon);
    if (d < minDist) {
      minDist = d;
      nearest = key;
    }
  }
  return nearest;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isWithinPakistanBounds(lat, lon) {
  return lat >= 23.4 && lat <= 37.3 && lon >= 60.8 && lon <= 77.9;
}

function resolveLocationLabel(lat, lon, provinceKey) {
  const prov = PROVINCES[provinceKey] || PROVINCES.punjab;

  if (!isWithinPakistanBounds(lat, lon)) {
    return {
      en: `Field (${lat.toFixed(2)}, ${lon.toFixed(2)})`,
      ur: `کھیت (${lat.toFixed(2)}, ${lon.toFixed(2)})`,
    };
  }

  let nearest = null;
  let minKm = Infinity;
  for (const loc of KNOWN_LOCATIONS) {
    const km = haversineKm(lat, lon, loc.lat, loc.lon);
    if (km < minKm) {
      minKm = km;
      nearest = loc;
    }
  }

  if (nearest && minKm <= 14) {
    return {
      en: nearest.name_en.toLowerCase() === prov.short_en.toLowerCase()
        ? nearest.name_en
        : `${nearest.name_en}, ${prov.short_en}`,
      ur: nearest.name_ur === prov.name_ur
        ? nearest.name_ur
        : `${nearest.name_ur}، ${prov.name_ur}`,
    };
  }
  if (nearest && minKm <= 38) {
    return {
      en: `Near ${nearest.name_en}, ${prov.short_en}`,
      ur: `${nearest.name_ur} کے قریب، ${prov.name_ur}`,
    };
  }
  return {
    en: `${prov.short_en} (${lat.toFixed(2)}°, ${lon.toFixed(2)}°)`,
    ur: `${prov.name_ur} (${lat.toFixed(2)}°, ${lon.toFixed(2)}°)`,
  };
}

/*
  Non-blocking reverse geocoding via OpenStreetMap Nominatim so GPS/map clicks
  show the real town/tehsil/district name when reachable, falling back cleanly
  to resolveLocationLabel when offline.
*/
async function reverseGeocodeArea(lat, lon, provinceKey) {
  if (state.reverseGeoAbortController) {
    state.reverseGeoAbortController.abort();
  }
  const controller = new AbortController();
  state.reverseGeoAbortController = controller;
  const seq = ++state.reverseGeoSeq;

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=12&accept-language=en`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return;
    const data = await res.json();
    if (seq !== state.reverseGeoSeq || !data || !data.address) return;

    const a = data.address;
    const place = a.suburb || a.city || a.town || a.village || a.county || a.state_district || a.state;
    if (!place) return;

    const stateLower = (a.state || "").toLowerCase();
    let effectiveKey = provinceKey;
    if (stateLower.includes("islamabad")) effectiveKey = "islamabad";
    else if (stateLower.includes("kashmir")) effectiveKey = "kashmir";

    if (effectiveKey !== state.province) {
      state.province = effectiveKey;
      updateProvinceTheme(effectiveKey);
    }

    const prov = PROVINCES[effectiveKey] || PROVINCES.punjab;
    const labelEn = isWithinPakistanBounds(lat, lon)
      ? place.toLowerCase().includes(prov.short_en.toLowerCase())
        ? place
        : `${place}, ${prov.short_en}`
      : place;

    state.locationLabel = {
      en: labelEn,
      ur: state.locationLabel.ur,
    };
    if (isWithinPakistanBounds(lat, lon)) {
      const matched = KNOWN_LOCATIONS.find((k) => k.name_en.toLowerCase() === place.toLowerCase());
      if (matched) {
        state.locationLabel.ur = `${matched.name_ur}، ${prov.name_ur}`;
      } else {
        state.locationLabel.ur = `${place}، ${prov.name_ur}`;
      }
    } else {
      state.locationLabel.ur = place;
    }

    syncSharedLocationViews();
  } catch {
    // Silent fallback to coordinate-based label when offline or aborted
  }
}

/*
  Self-contained botanical SVG visuals so crop cards never break offline
  or display off-topic stock photos.
*/
const CROP_VISUALS = {
  wheat: {
    bg: "linear-gradient(145deg, #213B22 0%, #34441E 100%)",
    border: "#5E7B3B",
    badgeBg: "#3A2F13",
    badgeText: "#E9B44C",
    svg: `<svg viewBox="0 0 48 48" class="w-9 h-9" fill="none" aria-hidden="true">
      <path d="M24 41V11" stroke="#8a5a19" stroke-width="2.4" stroke-linecap="round"/>
      <ellipse cx="24" cy="10" rx="3" ry="5" fill="#d99b26"/>
      <ellipse cx="18.5" cy="16" rx="2.8" ry="4.5" transform="rotate(-32 18.5 16)" fill="#e3ad3b"/>
      <ellipse cx="29.5" cy="16" rx="2.8" ry="4.5" transform="rotate(32 29.5 16)" fill="#d99b26"/>
      <ellipse cx="18" cy="23" rx="2.8" ry="4.5" transform="rotate(-32 18 23)" fill="#d99b26"/>
      <ellipse cx="30" cy="23" rx="2.8" ry="4.5" transform="rotate(32 30 23)" fill="#e3ad3b"/>
      <ellipse cx="18.5" cy="30" rx="2.6" ry="4.2" transform="rotate(-30 18.5 30)" fill="#c9881d"/>
      <ellipse cx="29.5" cy="30" rx="2.6" ry="4.2" transform="rotate(30 29.5 30)" fill="#c9881d"/>
    </svg>`,
  },
  rice: {
    bg: "linear-gradient(145deg, #11382B 0%, #194E3B 100%)",
    border: "#2D7A5C",
    badgeBg: "#0D2B20",
    badgeText: "#7CE0B5",
    svg: `<svg viewBox="0 0 48 48" class="w-9 h-9" fill="none" aria-hidden="true">
      <path d="M16 40c0-11 4-20 11-28M24 40c1-9 5-17 11-22" stroke="#4ade80" stroke-width="2.2" stroke-linecap="round"/>
      <ellipse cx="28" cy="12" rx="2.3" ry="3.8" transform="rotate(25 28 12)" fill="#e8d699" stroke="#9e8740" stroke-width="0.9"/>
      <ellipse cx="31" cy="17" rx="2.3" ry="3.8" transform="rotate(42 31 17)" fill="#f3e6b8" stroke="#9e8740" stroke-width="0.9"/>
      <ellipse cx="35" cy="21" rx="2.3" ry="3.8" transform="rotate(52 35 21)" fill="#e8d699" stroke="#9e8740" stroke-width="0.9"/>
      <path d="M11 39c4 2.5 8 2.5 13 0s9-2.5 13 0" stroke="#60a5fa" stroke-width="2" stroke-linecap="round"/>
    </svg>`,
  },
  cotton: {
    bg: "linear-gradient(145deg, #16333D 0%, #1E4654 100%)",
    border: "#3B7A8C",
    badgeBg: "#0E232B",
    badgeText: "#93C5FD",
    svg: `<svg viewBox="0 0 48 48" class="w-9 h-9" fill="none" aria-hidden="true">
      <path d="M24 40v-9" stroke="#4ade80" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M14 29c3 4 17 4 20 0-3-2-7-1-10 1-3-2-7-3-10-1z" fill="#4c7a3f"/>
      <circle cx="18" cy="22" r="6" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.2"/>
      <circle cx="30" cy="22" r="6" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.2"/>
      <circle cx="24" cy="16" r="6.5" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.2"/>
      <circle cx="24" cy="24" r="5.5" fill="#f8fafc"/>
    </svg>`,
  },
  sugarcane: {
    bg: "linear-gradient(145deg, #193C21 0%, #26542B 100%)",
    border: "#4B8B4F",
    badgeBg: "#102B16",
    badgeText: "#A7F3D0",
    svg: `<svg viewBox="0 0 48 48" class="w-9 h-9" fill="none" aria-hidden="true">
      <path d="M19 41V13M29 41V16" stroke="#65a30d" stroke-width="4.2" stroke-linecap="round"/>
      <path d="M16.5 22h5M16.5 31h5M26.5 24h5M26.5 33h5" stroke="#d8eab8" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M19 14c-4-5-9-6-11-5 3 3 7 6 11 5zM29 17c4-5 9-6 11-5-3 3-7 6-11 5z" fill="#84cc16"/>
    </svg>`,
  },
  maize: {
    bg: "linear-gradient(145deg, #2D3818 0%, #444B1A 100%)",
    border: "#7E822B",
    badgeBg: "#242A0F",
    badgeText: "#FCD34D",
    svg: `<svg viewBox="0 0 48 48" class="w-9 h-9" fill="none" aria-hidden="true">
      <ellipse cx="24" cy="22" rx="7" ry="13" fill="#f4b41a" stroke="#c8890f" stroke-width="1.4"/>
      <path d="M19 16h10M18 21h12M18 26h12M24 10v24" stroke="#d99411" stroke-width="1.1"/>
      <path d="M14 23c0 9 5 15 10 17-3-5-4-11-4-17-2-1-4-1-6 0z" fill="#4f7f38"/>
      <path d="M34 23c0 9-5 15-10 17 3-5 4-11 4-17 2-1 4-1 6 0z" fill="#5d9442"/>
    </svg>`,
  },
  potato: {
    bg: "linear-gradient(145deg, #2E251B 0%, #453525 100%)",
    border: "#856746",
    badgeBg: "#241B12",
    badgeText: "#F5D0A9",
    svg: `<svg viewBox="0 0 48 48" class="w-9 h-9" fill="none" aria-hidden="true">
      <ellipse cx="21" cy="27" rx="11" ry="8" transform="rotate(-14 21 27)" fill="#c99a62" stroke="#996b38" stroke-width="1.5"/>
      <ellipse cx="31" cy="29" rx="8" ry="6" transform="rotate(15 31 29)" fill="#d6ab74" stroke="#996b38" stroke-width="1.4"/>
      <circle cx="17" cy="26" r="1.1" fill="#7c5227"/>
      <circle cx="24" cy="29" r="1.1" fill="#7c5227"/>
      <path d="M22 19c0-5 2-8 5-10M22 19c-2-4-5-6-8-6" stroke="#4ade80" stroke-width="2" stroke-linecap="round"/>
    </svg>`,
  },
  tomato: {
    bg: "linear-gradient(145deg, #3A1D1B 0%, #562723 100%)",
    border: "#9E463F",
    badgeBg: "#2B1210",
    badgeText: "#FCA5A5",
    svg: `<svg viewBox="0 0 48 48" class="w-9 h-9" fill="none" aria-hidden="true">
      <circle cx="24" cy="27" r="11.5" fill="#dc3b2f" stroke="#a8241b" stroke-width="1.4"/>
      <ellipse cx="19.5" cy="23" rx="2.2" ry="3.5" transform="rotate(-25 19.5 23)" fill="#f88e86" opacity="0.7"/>
      <path d="M24 16v-5M19 16l5-1 5 1-3 3h-4l-3-3z" stroke="#4ade80" stroke-width="2" stroke-linejoin="round" fill="#4f8f45"/>
    </svg>`,
  },
  onion: {
    bg: "linear-gradient(145deg, #321E33 0%, #4B2B4C 100%)",
    border: "#8D5490",
    badgeBg: "#261327",
    badgeText: "#F0ABFC",
    svg: `<svg viewBox="0 0 48 48" class="w-9 h-9" fill="none" aria-hidden="true">
      <path d="M24 14v-6M21 15l-2-5M27 15l2-5" stroke="#4ade80" stroke-width="2" stroke-linecap="round"/>
      <path d="M24 14c6 4 11 10 11 16 0 6-5 10-11 10s-11-4-11-10c0-6 5-12 11-16z" fill="#9f4a8f" stroke="#752c68" stroke-width="1.4"/>
      <path d="M24 15c3 5 5 10 5 15 0 4-2 8-5 10M24 15c-3 5-5 10-5 15 0 4 2 8 5 10" stroke="#c884bc" stroke-width="1.2"/>
    </svg>`,
  },
  chilli: {
    bg: "linear-gradient(145deg, #3B1E18 0%, #572920 100%)",
    border: "#A34B3B",
    badgeBg: "#2B130E",
    badgeText: "#FDBA74",
    svg: `<svg viewBox="0 0 48 48" class="w-9 h-9" fill="none" aria-hidden="true">
      <path d="M27 12c1-3 3-5 6-5" stroke="#4ade80" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M24 13c4-1 8 1 8 5 0 9-6 17-16 21-3 1-5-1-3-3 5-5 7-11 7-18 0-3 2-5 4-5z" fill="#d93226" stroke="#991c13" stroke-width="1.4"/>
      <path d="M24 13c2-1 5 0 6 2" stroke="#4b833f" stroke-width="3" stroke-linecap="round"/>
    </svg>`,
  },
  citrus: {
    bg: "linear-gradient(145deg, #362815 0%, #523B1B 100%)",
    border: "#9E722A",
    badgeBg: "#291D0D",
    badgeText: "#FDE68A",
    svg: `<svg viewBox="0 0 48 48" class="w-9 h-9" fill="none" aria-hidden="true">
      <circle cx="24" cy="27" r="11.5" fill="#f58b1f" stroke="#c6690b" stroke-width="1.4"/>
      <circle cx="20" cy="23" r="1" fill="#ffd9a6"/>
      <circle cx="28" cy="29" r="1" fill="#ffd9a6"/>
      <path d="M24 15v-4M24 14c4-4 9-4 11-1-3 3-7 3-11 1z" fill="#4f8c3d" stroke="#4ade80" stroke-width="1.5" stroke-linejoin="round"/>
    </svg>`,
  },
};

const TRANSLATIONS = {
  en: {
    navHome: "Home",
    navDashboard: "Dashboard",
    navWeather: "Weather Forecast",
    homeHeroBadge: "Free Irrigation Guidance · Pakistan",
    homeProvincesHeading: "PAKISTAN AGRICULTURAL ZONES · پاکستان کے زرعی خطے",
    homeHeroTitle: "Smarter Watering Decisions Without Field Sensors",
    homeHeroSub:
      "Check root-zone moisture, 7-day rain outlook, and watering depth right from your phone.",
    homeGetStarted: "Get Started",
    homeWeatherBtn: "Weather Forecast",
    homeHowTitle: "How Agri-Guide Helps Farmers",
    homeHowSub: "Tap your field on the map to get clear watering advice in seconds.",
    homeStep1Title: "Check Root-Zone Moisture",
    homeStep1Desc: "See live soil moisture and drying rates for your exact field.",
    homeStep2Title: "Local Soil & 7-Day Outlook",
    homeStep2Desc: "Combines soil type with upcoming rain and temperature forecasts.",
    homeStep3Title: "Clear Watering Depth",
    homeStep3Desc: "Actionable Hold, Light, Standard, or Deep guidance — no sensors needed.",
    homeContextTitle: "Built for Pakistani Fields",
    homeContextSub: "Tailored to local seasons, water turns, and everyday languages.",
    homeCtx1Title: "🌾 Rabi & Kharif Crops",
    homeCtx1Desc: "Wheat, Rice, Cotton, Sugarcane, Maize, Vegetables & Citrus.",
    homeCtx2Title: "🗺️ Every Farming Zone",
    homeCtx2Desc: "From Punjab plains and Sindh delta to KPK, Balochistan, GB, Islamabad & Kashmir.",
    homeCtx3Title: "⏱️ Warabandi & Tubewells",
    homeCtx3Desc: "Helps align watering depth with canal turns and tubewell hours.",
    homeCtx4Title: "🗣️ English & اردو (RTL)",
    homeCtx4Desc: "Switch effortlessly between English and clear Urdu Nastaliq.",
    homeRoadmapTitle: "Future Vision",
    homeRoadmapBadge: "Roadmap · Coming Next",
    homeRoadmapSub: "Ideas we aim to build next alongside Pakistani farming communities:",
    homeRoad1Title: "🌱 Growth-Stage Advice",
    homeRoad1Desc: "Tailoring watering guidance from sowing through grain filling.",
    homeRoad2Title: "📲 Voice & SMS Alerts",
    homeRoad2Desc: "Simple Urdu and regional voice or SMS updates for low-signal areas.",
    homeRoad3Title: "🤝 Local Field Feedback",
    homeRoad3Desc: "Refining guidance together with farmers and agri-extension teams.",
    cropAnalysisHeading: "Crop Analysis",
    cropAnalysisSub: "Live irrigation & soil guidance for your field",
    cropSelectionTitle: "Select Your Crop",
    cropSelectionSub: "Tap any crop to update watering likelihood",
    farmLocationTitle: "Field Location",
    editLatLonBtn: "Lat/Lon",
    applyCoordBtn: "Apply",
    mapHint: "Tap map or drag pin to update field",
    gpsBtn: "Use GPS",
    gpsLocating: "Locating...",
    gpsUpdated: "GPS Active",
    gpsUnavailable: "No GPS",
    analyzeBtn: "Refresh",
    analyzingBtn: "Updating...",
    updatingText: "Updating",
    irrigationTitle: "Irrigation Recommendation",
    likelihoodLabel: "Watering Need Likelihood:",
    hintLabel: "Recommended watering:",
    soilInfoTitle: "Soil Information",
    soilMoistureLabel: "Soil Moisture",
    soilTempLabel: "Soil Temp",
    soilTempSub: "Root zone",
    soilTypeLabel: "Soil Type",
    soilTypeSub: "Texture",
    soilPhLabel: "Soil pH",
    weatherTitle: "Weather Forecast",
    weatherSub: "7-Day Temp, Rain & ET₀",
    connected: "Online",
    offline: "Offline",
    offlineBanner: "Unable to reach FastAPI backend at http://127.0.0.1:8000. Ensure the server is running.",
    retry: "Retry",
    recentTitle: "Recent Checks",
    recentSub: "Quick history of your latest field checks.",
    recentEmpty: "No checks yet. Pick a crop or tap the map to run one.",
    hintLevels: { Hold: "Hold", Light: "Light", Standard: "Standard", Deep: "Deep" },
    soilStatuses: { Dry: "Dry", Optimal: "Optimal", Wet: "Wet" },
    sources: { soilgrids_live: "SoilGrids Live", regional_fallback: "Regional Fallback" },
    sensitivity: { low: "Low need", medium: "Moderate", high: "High need" },
    streetMapBtn: "Street Map",
    satelliteBtn: "Satellite",
  },
  ur: {
    navHome: "ہوم",
    navDashboard: "ڈیش بورڈ",
    navWeather: "موسم کی پیشگوئی",
    homeHeroBadge: "پاکستان کے کسانوں کے لیے مفت رہنمائی",
    homeProvincesHeading: "پاکستان کے زرعی خطے · PAKISTAN AGRICULTURAL ZONES",
    homeHeroTitle: "بغیر مہنگے سینسرز کے بہتر آبپاشی کے فیصلے",
    homeHeroSub:
      "اپنے موبائل سے جڑوں کی نمی، 7 دن کا موسم اور پانی کی مقدار جانیں۔",
    homeGetStarted: "شروع کریں",
    homeWeatherBtn: "موسم کی پیشگوئی",
    homeHowTitle: "زرعی رہنما کسانوں کی کیسے مدد کرتا ہے",
    homeHowSub: "نقشے پر اپنا کھیت چنیں اور چند سیکنڈ میں واضح مشورہ پائیں۔",
    homeStep1Title: "جڑوں کی نمی کی جانچ",
    homeStep1Desc: "اپنے کھیت کی مٹی میں موجود نمی اور خشک ہونے کی رفتار دیکھیں۔",
    homeStep2Title: "مقامی مٹی اور 7 دن کا موسم",
    homeStep2Desc: "مٹی کی قسم کے ساتھ آنے والی بارش اور درجہ حرارت کا جائزہ۔",
    homeStep3Title: "پانی کی واضح مقدار",
    homeStep3Desc: "روکیں، ہلکی، معمول یا گہری آبپاشی کا فوری مشورہ — بغیر سینسر۔",
    homeContextTitle: "پاکستانی کھیتوں کے لیے تیار کردہ",
    homeContextSub: "مقامی فصلوں، پانی کی باری اور آسان زبانوں کے مطابق۔",
    homeCtx1Title: "🌾 ربیع اور خریف کی فصلیں",
    homeCtx1Desc: "گندم، چاول، کپاس، گنا، مکئی، سبزیاں اور ترش پھل۔",
    homeCtx2Title: "🗺️ ہر زرعی علاقہ",
    homeCtx2Desc: "پنجاب کے میدانوں، سندھ، خیبرپختونخوا، بلوچستان، گلگت بلتستان، اسلام آباد اور کشمیر تک۔",
    homeCtx3Title: "⏱️ وارہ بندی اور ٹیوب ویل",
    homeCtx3Desc: "نہری باری اور ٹیوب ویل کے اوقات کے مطابق بہتر آبپاشی۔",
    homeCtx4Title: "🗣️ اردو اور انگریزی (RTL)",
    homeCtx4Desc: "آسان انگریزی اور واضح نستعلیق اردو میں فوری تبدیلی۔",
    homeRoadmapTitle: "مستقبل کا وژن",
    homeRoadmapBadge: "آئندہ کے مراحل",
    homeRoadmapSub: "پاکستانی کسانوں کے ساتھ مل کر آئندہ شامل کیے جانے والے خیالات:",
    homeRoad1Title: "🌱 فصل کے مرحلے کے مطابق مشورہ",
    homeRoad1Desc: "بوائی سے لے کر دانہ بننے تک ہر مرحلے کے لیے موزوں رہنمائی۔",
    homeRoad2Title: "📲 آواز اور SMS الرٹس",
    homeRoad2Desc: "کمزور انٹرنیٹ والے علاقوں کے لیے اردو اور مقامی زبانوں میں پیغامات۔",
    homeRoad3Title: "🤝 مقامی کسانوں کی رائے",
    homeRoad3Desc: "کسانوں اور زرعی ماہرین کے تجربے سے رہنمائی کو مزید بہتر بنانا۔",
    cropAnalysisHeading: "فصل کا تجزیہ",
    cropAnalysisSub: "آپ کے کھیت کے لیے لائیو آبپاشی اور مٹی کی رہنمائی",
    cropSelectionTitle: "فصل منتخب کریں",
    cropSelectionSub: "پانی کی ضرورت جاننے کے لیے فصل چنیں",
    farmLocationTitle: "کھیت کا مقام",
    editLatLonBtn: "نقاط",
    applyCoordBtn: "لاگو کریں",
    mapHint: "مقام بدلنے کے لیے نقشے پر کلک کریں",
    gpsBtn: "جی پی ایس",
    gpsLocating: "تلاش...",
    gpsUpdated: "جی پی ایس فعال",
    gpsUnavailable: "دستیاب نہیں",
    analyzeBtn: "تازہ کریں",
    analyzingBtn: "جاری...",
    updatingText: "اپڈیٹ",
    irrigationTitle: "آبپاشی کی سفارش",
    likelihoodLabel: "پانی کی ضرورت کا امکان:",
    hintLabel: "تجویز کردہ آبپاشی:",
    soilInfoTitle: "مٹی کی معلومات",
    soilMoistureLabel: "مٹی کی نمی",
    soilTempLabel: "مٹی کا درجہ حرارت",
    soilTempSub: "جڑوں کا علاقہ",
    soilTypeLabel: "مٹی کی قسم",
    soilTypeSub: "بناوٹ",
    soilPhLabel: "مٹی کا پی ایچ",
    weatherTitle: "موسم کی پیشگوئی",
    weatherSub: "7 دن کا درجہ حرارت، بارش اور ET₀",
    connected: "آن لائن",
    offline: "آف لائن",
    offlineBanner: "http://127.0.0.1:8000 پر بیک اینڈ سرور سے رابطہ نہیں ہو سکا۔ براہ کرم سرور چلائیں۔",
    retry: "دوبارہ کوشش",
    recentTitle: "حالیہ جانچ",
    recentSub: "آپ کی حالیہ کھیت کی جانچ کا مختصر ریکارڈ۔",
    recentEmpty: "ابھی کوئی جانچ نہیں۔ فصل چنیں یا نقشے پر کلک کریں۔",
    hintLevels: { Hold: "روکیں (Hold)", Light: "ہلکی (Light)", Standard: "معمول (Standard)", Deep: "گہری (Deep)" },
    soilStatuses: { Dry: "خشک (Dry)", Optimal: "مناسب (Optimal)", Wet: "تر (Wet)" },
    sources: { soilgrids_live: "SoilGrids لائیو", regional_fallback: "علاقائی ڈیٹا" },
    sensitivity: { low: "کم پانی", medium: "درمیانی", high: "زیادہ پانی" },
    streetMapBtn: "سڑکوں کا نقشہ",
    satelliteBtn: "سیٹلائٹ",
  },
};

/* ==================== 2. DOM HELPERS ==================== */
const $ = (id) => document.getElementById(id);

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function getSelectedCrop() {
  return state.crops.find((c) => c.id === state.selectedCropId) || null;
}

function setBackendStatus(online, customError) {
  state.backendOnline = online;
  const badge = $("api-status-badge");
  const badgeText = $("api-status-text");
  const banner = $("offline-banner");
  const bannerText = $("offline-banner-text");
  const t = TRANSLATIONS[state.lang];

  if (online) {
    if (badge) {
      badge.className = "inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 h-7 rounded-full bg-emerald-950/80 text-emerald-300 border border-emerald-500/40 whitespace-nowrap shrink-0";
    }
    if (badgeText) badgeText.textContent = t.connected;
    if (banner) banner.classList.add("hidden");
  } else {
    if (badge) {
      badge.className = "inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 h-7 rounded-full bg-red-950/80 text-red-200 border border-red-500/50 whitespace-nowrap shrink-0";
    }
    if (badgeText) badgeText.textContent = t.offline;
    if (banner) banner.classList.remove("hidden");
    if (bannerText) bannerText.textContent = customError || t.offlineBanner;
  }
}

/* ==================== 3. NAVIGATION & INITIALIZATION ==================== */
let leafletMap = null;
let farmMarker = null;
let farmCircle = null;
let satelliteLayer = null;
let streetLayer = null;
let isSatelliteLayer = true;

function initMap() {
  if (leafletMap || typeof L === "undefined") return;

  leafletMap = L.map("leaflet-map", {
    center: [state.coords.lat, state.coords.lon],
    zoom: 13,
    zoomControl: false,
  });

  satelliteLayer = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    {
      attribution: "Tiles &copy; Esri",
      maxZoom: 19,
    }
  ).addTo(leafletMap);

  streetLayer = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap",
    maxZoom: 19,
  });

  farmCircle = L.circle([state.coords.lat, state.coords.lon], {
    color: "#f3df79",
    fillColor: "#ead36b",
    fillOpacity: 0.25,
    weight: 2,
    radius: 450,
  }).addTo(leafletMap);

  farmMarker = L.marker([state.coords.lat, state.coords.lon], {
    draggable: true,
  }).addTo(leafletMap);

  farmMarker.on("dragend", (e) => {
    const pos = e.target.getLatLng();
    setCoordsAndAnalyze(pos.lat, pos.lng, { source: "map" });
  });

  leafletMap.on("click", (e) => {
    setCoordsAndAnalyze(e.latlng.lat, e.latlng.lng, { source: "map" });
  });
}

async function initApp() {
  syncLocationFromCoords();
  applyLanguageUI();
  renderRecentChecks();

  initMap();
  switchPage("home");

  await fetchCrops();
  await analyzeFarm();
  reverseGeocodeArea(state.coords.lat, state.coords.lon, state.province);
}

/*
  Single source of truth for location state:
  province and location label are ALWAYS derived from state.coords.
*/
function syncLocationFromCoords() {
  const provinceKey = detectProvince(state.coords.lat, state.coords.lon);
  state.locationLabel = resolveLocationLabel(state.coords.lat, state.coords.lon, provinceKey);
  applyProvinceTheme(provinceKey);
  syncSharedLocationViews();
}

function syncSharedLocationViews() {
  const latStr = state.coords.lat.toFixed(4);
  const lonStr = state.coords.lon.toFixed(4);
  const isUr = state.lang === "ur";
  const locText = isUr ? state.locationLabel.ur : state.locationLabel.en;

  if ($("display-lat")) $("display-lat").textContent = latStr;
  if ($("display-lon")) $("display-lon").textContent = lonStr;
  if ($("map-badge-lat")) $("map-badge-lat").textContent = latStr;
  if ($("map-badge-lon")) $("map-badge-lon").textContent = lonStr;
  if ($("input-lat")) $("input-lat").value = latStr;
  if ($("input-lon")) $("input-lon").value = lonStr;

  if ($("location-area-name")) {
    $("location-area-name").textContent = locText;
    $("location-area-name").classList.toggle("font-urdu", isUr);
  }
  if ($("field-loc-label")) {
    $("field-loc-label").textContent = locText;
    $("field-loc-label").classList.toggle("font-urdu", isUr);
  }
  if ($("weather-location-label")) {
    $("weather-location-label").textContent = locText;
    $("weather-location-label").classList.toggle("font-urdu", isUr);
  }

  const gpsBadge = $("gps-accuracy-badge");
  if (gpsBadge) {
    if (state.gpsAccuracyMeters !== null) {
      gpsBadge.textContent = state.gpsAccuracyMeters > 0 ? `GPS ±${state.gpsAccuracyMeters}m` : "GPS";
      gpsBadge.classList.remove("hidden");
    } else {
      gpsBadge.classList.add("hidden");
    }
  }

  syncContextLabels();
}

function syncContextLabels() {
  const crop = getSelectedCrop();
  const isUr = state.lang === "ur";
  const cropName = crop
    ? isUr
      ? crop.name_ur
      : crop.name_en
    : state.selectedCropId.charAt(0).toUpperCase() + state.selectedCropId.slice(1);
  const locText = isUr ? state.locationLabel.ur : state.locationLabel.en;

  if ($("recommendation-context")) {
    $("recommendation-context").textContent = `${cropName} · ${locText}`;
  }
  if ($("analysis-active-crop-pill")) {
    $("analysis-active-crop-pill").textContent = `🌱 ${cropName}`;
  }
}

/* Static, non-clickable province indicator badge */
function applyProvinceTheme(provinceKey) {
  const p = PROVINCES[provinceKey];
  if (!p) return;
  state.province = provinceKey;

  document.documentElement.style.setProperty("--province-accent", p.accent);
  document.documentElement.style.setProperty("--province-secondary", p.secondary);

  const pill = $("province-static-pill");
  if (pill) {
    const isUr = state.lang === "ur";
    pill.textContent = isUr ? p.name_ur : p.short_en;
    pill.classList.toggle("font-urdu", isUr);
  }
}

function switchPage(pageName) {
  const valid = ["home", "dashboard", "weather"];
  const target = valid.includes(pageName) ? pageName : "home";
  document.querySelectorAll(".app-page").forEach((section) => {
    section.classList.toggle("hidden", section.id !== `page-${target}`);
  });

  document.querySelectorAll(".nav-tab").forEach((tab) => {
    const isActive = tab.getAttribute("data-page-tab") === target;
    tab.classList.toggle("is-active", isActive);
    if (isActive) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  });

  const scroller = $("app-scroll");
  if (scroller) scroller.scrollTo({ top: 0, behavior: "smooth" });
  if (typeof window !== "undefined" && window.innerWidth >= 768) {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (target === "dashboard" && leafletMap) {
    setTimeout(() => {
      leafletMap.invalidateSize();
      leafletMap.setView([state.coords.lat, state.coords.lon], leafletMap.getZoom(), { animate: false });
    }, 80);
  }
  if (target === "weather" && !state.lastAnalysis && !state.isAnalyzing) {
    analyzeFarm();
  }
}

/* ==================== 4. API CALLS ==================== */
async function fetchCrops() {
  try {
    const res = await fetch(`${API_BASE}/api/crops`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error("Invalid /api/crops payload");
    }
    state.crops = data;
    if (!state.crops.some((c) => c.id === state.selectedCropId)) {
      state.selectedCropId = state.crops[0].id;
    }
    setBackendStatus(true);
    renderCrops();
    syncContextLabels();
  } catch (err) {
    setBackendStatus(false, `${TRANSLATIONS[state.lang].offlineBanner} (${err.message})`);
    if (state.crops.length === 0) {
      renderCropsEmpty();
    }
  }
}

function setAnalyzingUI(analyzing) {
  const btn = $("analyze-btn");
  const btnText = $("analyze-btn-text");
  const spinner = $("analyze-spinner");
  const updatingBadge = $("analysis-updating-badge");
  const weatherUpdatingBadge = $("weather-updating-badge");
  const t = TRANSLATIONS[state.lang];

  if (btn) btn.disabled = analyzing;
  if (btnText) btnText.textContent = analyzing ? t.analyzingBtn : t.analyzeBtn;
  if (spinner) spinner.classList.toggle("hidden", !analyzing);
  if (updatingBadge) updatingBadge.classList.toggle("hidden", !analyzing);
  if (weatherUpdatingBadge) weatherUpdatingBadge.classList.toggle("hidden", !analyzing);
}

async function analyzeFarm() {
  if (state.analyzeAbortController) {
    state.analyzeAbortController.abort();
  }
  const controller = new AbortController();
  state.analyzeAbortController = controller;
  const reqSeq = ++state.analyzeRequestSeq;
  state.isAnalyzing = true;
  setAnalyzingUI(true);

  const payload = {
    lat: state.coords.lat,
    lon: state.coords.lon,
    crop_id: state.selectedCropId,
    session_id: state.sessionId,
  };

  try {
    const res = await fetch(`${API_BASE}/api/analyze-farm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(
        typeof errBody.detail === "string" ? errBody.detail : `HTTP ${res.status}`
      );
    }

    const data = await res.json();
    if (reqSeq !== state.analyzeRequestSeq) return;

    state.lastAnalysis = data;
    state.lastAnalysisAt = new Date();
    state.analysisId = data.analysis_id;
    setBackendStatus(true);
    updateDashboardUI(data);
    recordRecentCheck(payload, data.guidance);
  } catch (err) {
    if (err && err.name === "AbortError") return;
    if (reqSeq === state.analyzeRequestSeq) {
      setBackendStatus(false, `${TRANSLATIONS[state.lang].offlineBanner} (${err.message})`);
    }
  } finally {
    if (reqSeq === state.analyzeRequestSeq) {
      state.isAnalyzing = false;
      state.analyzeAbortController = null;
      setAnalyzingUI(false);
    }
  }
}

async function askChat(question) {
  if (!state.analysisId) throw new Error("Run a farm analysis first.");
  const res = await fetch(`${API_BASE}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      analysis_id: state.analysisId,
      question,
      language: state.lang,
      session_id: state.sessionId,
    }),
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(typeof errBody.detail === "string" ? errBody.detail : `HTTP ${res.status}`);
  }
  return res.json();
}

/* ==================== 4b. RECENT CHECKS (anonymous, localStorage only) ==================== */
let memoryChecks = [];

function isValidCheck(c) {
  return (
    c &&
    typeof c === "object" &&
    Number.isFinite(c.ts) &&
    Number.isFinite(c.lat) &&
    Number.isFinite(c.lon) &&
    Number.isFinite(c.likelihood_pct) &&
    typeof c.crop_id === "string" &&
    typeof c.province === "string" &&
    PROVINCES[c.province] !== undefined
  );
}

function readRecentChecks() {
  try {
    const raw = localStorage.getItem(RECENT_CHECKS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isValidCheck).slice(0, RECENT_CHECKS_MAX) : [];
  } catch {
    return memoryChecks.slice();
  }
}

function writeRecentChecks(list) {
  memoryChecks = list.slice();
  try {
    localStorage.setItem(RECENT_CHECKS_KEY, JSON.stringify(list));
  } catch {
    /* storage blocked or full */
  }
}

function recordRecentCheck(req, guidance) {
  if (!guidance) return;
  const provKey = detectProvince(req.lat, req.lon);
  const entry = {
    ts: Date.now(),
    province: provKey,
    lat: req.lat,
    lon: req.lon,
    crop_id: req.crop_id,
    likelihood_pct: Math.round(Number(guidance.likelihood_pct) || 0),
    hint_level: guidance.hint_level || "",
  };
  const list = readRecentChecks();
  const top = list[0];
  if (top && top.lat === entry.lat && top.lon === entry.lon && top.crop_id === entry.crop_id) {
    list[0] = entry;
  } else {
    list.unshift(entry);
  }
  writeRecentChecks(list.slice(0, RECENT_CHECKS_MAX));
  renderRecentChecks();
}

function formatCheckTime(ts) {
  try {
    return new Date(ts).toLocaleString(state.lang === "ur" ? "ur-PK" : "en-GB", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return new Date(ts).toISOString().slice(0, 16).replace("T", " ");
  }
}

function renderRecentChecks() {
  const listEl = $("recent-checks-list");
  const emptyEl = $("recent-checks-empty");
  const countEl = $("recent-checks-count");
  if (!listEl) return;

  const t = TRANSLATIONS[state.lang];
  const checks = readRecentChecks();
  const isUr = state.lang === "ur";

  if (countEl) countEl.textContent = `${checks.length}/${RECENT_CHECKS_MAX}`;
  if (emptyEl) emptyEl.classList.toggle("hidden", checks.length > 0);

  listEl.innerHTML = checks
    .map((c) => {
      const crop = state.crops.find((x) => x.id === c.crop_id);
      const cropName = crop
        ? isUr
          ? crop.name_ur
          : crop.name_en
        : c.crop_id.charAt(0).toUpperCase() + c.crop_id.slice(1);
      const loc = resolveLocationLabel(c.lat, c.lon, c.province);
      const locName = isUr ? loc.ur : loc.en;
      const pct = Math.max(0, Math.min(100, c.likelihood_pct));
      const tone = pct >= 70 ? "bg-[#5E2414] text-[#FDBA74] border border-[#C85A32]/50" : pct >= 40 ? "bg-[#1D472E] text-[#E9B44C] border border-[#E9B44C]/40" : "bg-[#133342] text-[#7DD3FC] border border-[#38BDF8]/40";
      return `
        <li class="check-row" data-check-ts="${c.ts}">
          <span dir="ltr" class="shrink-0 w-11 text-center text-xs font-bold rounded-lg py-1.5 ${tone}">${pct}%</span>
          <div class="min-w-0 flex-1">
            <div class="text-xs font-bold text-[#F5F1E6] truncate ${isUr ? "font-urdu" : ""}">${escapeHtml(cropName)} · ${escapeHtml(locName)}</div>
            <div dir="ltr" class="text-[10px] text-[#9DB5A8] font-mono truncate ${isUr ? "text-right" : ""}">${c.lat.toFixed(4)}, ${c.lon.toFixed(4)}</div>
          </div>
          <div class="shrink-0 text-[10px] text-[#9DB5A8] text-end whitespace-nowrap">${escapeHtml(formatCheckTime(c.ts))}</div>
        </li>`;
    })
    .join("");

  $("recent-checks-title").textContent = t.recentTitle;
  $("recent-checks-sub").textContent = t.recentSub;
  if (emptyEl) emptyEl.textContent = t.recentEmpty;
}

/* ==================== 5. UI RENDERING ==================== */
function selectCrop(cropId) {
  if (!cropId) return;
  state.selectedCropId = cropId;
  renderCrops();
  syncContextLabels();
  analyzeFarm();
}

function buildCropCardHtml(crop) {
  const isSelected = crop.id === state.selectedCropId;
  const visual = CROP_VISUALS[crop.id] || CROP_VISUALS.wheat;
  const t = TRANSLATIONS[state.lang];
  const isUr = state.lang === "ur";
  const sensLabel = t.sensitivity[crop.water_sensitivity] || crop.water_sensitivity;

  return `
    <button
      type="button"
      data-crop-id="${crop.id}"
      aria-pressed="${isSelected}"
      style="background:${visual.bg}; border-color:${isSelected ? "#E9B44C" : visual.border};"
      class="crop-card rounded-xl p-2.5 border-2 cursor-pointer ${
        isSelected ? "ring-2 ring-[#E9B44C]/40 shadow-md" : "opacity-95 hover:opacity-100"
      }"
    >
      <div class="flex items-center justify-between gap-1.5 w-full min-w-0">
        <div class="shrink-0 w-9 h-9 rounded-lg bg-[#0F2A1D]/70 border border-white/10 flex items-center justify-center shadow-xs">
          ${visual.svg}
        </div>
        <div class="min-w-0 flex-1 text-end">
          ${
            isSelected
              ? '<span class="inline-block text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-[#E9B44C] text-[#0F2A1D]">✓</span>'
              : `<span class="inline-block text-[9px] font-semibold px-1.5 py-0.5 rounded-full truncate max-w-full" style="background:${visual.badgeBg}; color:${visual.badgeText};">${escapeHtml(sensLabel)}</span>`
          }
        </div>
      </div>
      <div class="mt-2 w-full min-w-0">
        <div class="text-xs font-bold text-[#F5F1E6] truncate ${isUr ? "font-urdu leading-relaxed" : ""}">${escapeHtml(isUr ? crop.name_ur : crop.name_en)}</div>
        <div class="text-[10.5px] text-[#C9D6CE] truncate ${isUr ? "" : "font-urdu leading-relaxed"}">${escapeHtml(isUr ? crop.name_en : crop.name_ur)}</div>
      </div>
    </button>
  `;
}

function renderCrops() {
  const grid = $("crop-grid");
  if (!grid) return;
  grid.innerHTML = state.crops.map((c) => buildCropCardHtml(c)).join("");
  grid.querySelectorAll(".crop-card").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cropId = btn.getAttribute("data-crop-id");
      selectCrop(cropId);
    });
  });
}

function renderCropsEmpty() {
  const grid = $("crop-grid");
  if (grid) {
    grid.innerHTML = `<div class="col-span-full text-xs text-[#6d786a] py-6 text-center">Unable to load crops from /api/crops. Check backend connection.</div>`;
  }
}

function updateDashboardUI(data) {
  if (!data) return;
  const t = TRANSLATIONS[state.lang];

  syncContextLabels();

  const pct = Math.max(0, Math.min(100, Number(data.guidance.likelihood_pct) || 0));
  $("likelihood-pct").textContent = `${pct}%`;
  $("likelihood-text").textContent = `${pct}%`;
  $("hint-level").textContent = t.hintLevels[data.guidance.hint_level] || data.guidance.hint_level;

  const arc = $("gauge-arc");
  const circumference = 251.2;
  arc.style.strokeDashoffset = circumference - (circumference * pct) / 100;
  arc.style.stroke = pct >= 70 ? "#E07A5F" : pct >= 40 ? "#E9B44C" : "#7DD3FC";

  const summaryEl = $("guidance-summary");
  if (state.lang === "ur") {
    summaryEl.textContent = data.guidance.summary_ur;
    summaryEl.setAttribute("dir", "rtl");
    summaryEl.classList.add("font-urdu", "text-right");
  } else {
    summaryEl.textContent = data.guidance.summary_en;
    summaryEl.setAttribute("dir", "ltr");
    summaryEl.classList.remove("font-urdu", "text-right");
  }

  const soil = data.soil;
  $("soil-moisture").textContent = `${soil.moisture_pct}%`;
  $("soil-status").textContent = t.soilStatuses[soil.status] || soil.status;
  $("soil-temp").textContent = soil.temp_c !== null && soil.temp_c !== undefined ? `${soil.temp_c}°C` : "--";
  $("soil-texture").textContent = soil.texture;
  $("soil-ph").textContent = soil.ph;
  $("soil-ph-sub").textContent = getPhLabel(soil.ph);
  $("soil-source").textContent = t.sources[soil.source] || soil.source;

  if (Array.isArray(data.forecast_7d) && data.forecast_7d.length > 0) {
    renderForecast(data.forecast_7d);
    renderForecastTrendSVG(data.forecast_7d);
  }
  updateWeatherTimestamp();
}

function updateWeatherTimestamp() {
  const el = $("weather-updated-at");
  if (!el) return;
  const dt = state.lastAnalysisAt;
  if (!dt) {
    el.textContent = `${state.coords.lat.toFixed(4)}, ${state.coords.lon.toFixed(4)}`;
    return;
  }
  const timeStr = dt.toLocaleTimeString(state.lang === "ur" ? "ur-PK" : "en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const dateStr = dt.toLocaleDateString(state.lang === "ur" ? "ur-PK" : "en-GB", {
    day: "numeric",
    month: "short",
  });
  const prefix = state.lang === "ur" ? "اپڈیٹ" : "Updated";
  el.textContent = `${prefix}: ${dateStr}, ${timeStr} · ${state.coords.lat.toFixed(4)}, ${state.coords.lon.toFixed(4)}`;
}

function getPhLabel(ph) {
  if (state.lang === "ur") {
    if (ph < 6.5) return "تیزابی";
    if (ph <= 7.4) return "معتدل";
    return "ہلکی الکلائن";
  }
  if (ph < 6.5) return "Slightly Acidic";
  if (ph <= 7.4) return "Neutral";
  return "Slightly Alkaline";
}

function renderForecast(days) {
  const strip = $("forecast-strip");
  const dayNamesEn = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dayNamesUr = ["اتوار", "پیر", "منگل", "بدھ", "جمعرات", "جمعہ", "ہفتہ"];

  strip.innerHTML = days
    .slice(0, 7)
    .map((d) => {
      const dt = new Date(`${d.date}T00:00:00Z`);
      const dayIdx = isNaN(dt.getTime()) ? -1 : dt.getUTCDay();
      const label =
        dayIdx >= 0
          ? state.lang === "ur"
            ? dayNamesUr[dayIdx]
            : dayNamesEn[dayIdx]
          : d.date.slice(5);
      const shortDate = !isNaN(dt.getTime())
        ? dt.toLocaleDateString(state.lang === "ur" ? "ur-PK" : "en-GB", {
            day: "numeric",
            month: "short",
            timeZone: "UTC",
          })
        : d.date.slice(5);
      const isRainy = d.rain_prob >= 40 || d.rain_mm >= 1.0;
      const isCloudy = !isRainy && d.rain_prob >= 20;
      const icon = isRainy ? "🌧️" : isCloudy ? "⛅" : "☀️";

      return `
        <div class="bg-[#0F2A1D] rounded-xl py-3 px-1.5 flex flex-col items-center justify-center gap-1 border border-[#2D5A43] min-w-0">
          <span class="text-xs font-semibold text-[#F5F1E6] truncate max-w-full ${state.lang === "ur" ? "font-urdu" : ""}">${label}</span>
          <span class="text-[10px] text-[#9DB5A8] truncate max-w-full" dir="ltr">${shortDate}</span>
          <span class="text-xl leading-tight">${icon}</span>
          <span class="text-sm font-bold text-[#F5F1E6]" dir="ltr">${Math.round(d.temp_max_c)}°C</span>
          <span class="text-[10.5px] text-[#7DD3FC] font-medium truncate max-w-full" dir="ltr">${d.rain_prob}%${d.rain_mm > 0 ? ` · ${d.rain_mm}mm` : ""}</span>
          <span class="text-[10px] text-[#9DB5A8] truncate max-w-full" dir="ltr">ET₀ ${d.et0_mm}</span>
        </div>
      `;
    })
    .join("");
}

function renderForecastTrendSVG(days) {
  const svg = $("forecast-trend-svg");
  if (!svg || days.length === 0) return;

  const slice = days.slice(0, 7);
  const width = 280;
  const height = 46;
  const padX = 16;
  const padY = 8;
  const usableW = width - padX * 2;
  const usableH = height - padY * 2;

  const temps = slice.map((d) => Number(d.temp_max_c));
  const minT = Math.min(...temps);
  const maxT = Math.max(...temps);
  const rangeT = maxT - minT || 1;

  const et0s = slice.map((d) => Number(d.et0_mm));
  const minE = Math.min(...et0s);
  const maxE = Math.max(...et0s);
  const rangeE = maxE - minE || 1;

  const stepX = slice.length > 1 ? usableW / (slice.length - 1) : 0;

  const tempPoints = slice.map((d, i) => {
    const x = padX + i * stepX;
    const y = padY + usableH - ((Number(d.temp_max_c) - minT) / rangeT) * usableH;
    return { x, y, val: d.temp_max_c };
  });

  const et0Points = slice.map((d, i) => {
    const x = padX + i * stepX;
    const y = padY + usableH - ((Number(d.et0_mm) - minE) / rangeE) * usableH;
    return { x, y, val: d.et0_mm };
  });

  const toPath = (pts) =>
    pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");

  svg.innerHTML = `
    <path d="${toPath(et0Points)}" fill="none" stroke="#7DD3FC" stroke-width="1.8" stroke-dasharray="3 2" stroke-linecap="round" />
    <path d="${toPath(tempPoints)}" fill="none" stroke="#E9B44C" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
    ${tempPoints
      .map(
        (p) =>
          `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3" fill="#0F2A1D" stroke="#E9B44C" stroke-width="2"><title>${p.val}°C</title></circle>`
      )
      .join("")}
  `;
}

/* ==================== 6. COORDINATES, GPS & LANGUAGE ==================== */
function setCoordsAndAnalyze(lat, lon, { source = "manual", accuracy = null } = {}) {
  state.coords.lat = Number(lat.toFixed(4));
  state.coords.lon = Number(lon.toFixed(4));

  if (source === "gps") {
    state.gpsAccuracyMeters = Math.round(accuracy || 0);
  } else {
    state.gpsAccuracyMeters = null;
    const t = TRANSLATIONS[state.lang];
    if ($("gps-btn-text")) $("gps-btn-text").textContent = t.gpsBtn;
    if (farmMarker) farmMarker.closePopup();
  }

  syncLocationFromCoords();
  reverseGeocodeArea(state.coords.lat, state.coords.lon, state.province);

  if (leafletMap && farmMarker && farmCircle) {
    const latLng = [state.coords.lat, state.coords.lon];
    farmMarker.setLatLng(latLng);
    farmCircle.setLatLng(latLng);
    if (source !== "gps") {
      farmCircle.setRadius(450);
    }
    leafletMap.panTo(latLng, { animate: true });
  }
  analyzeFarm();
}

function requestGpsLocation() {
  const gpsBtn = $("gps-btn");
  const gpsText = $("gps-btn-text");
  const t = TRANSLATIONS[state.lang];

  if (!navigator.geolocation) {
    if (gpsText) gpsText.textContent = t.gpsUnavailable;
    return;
  }

  if (gpsBtn) gpsBtn.disabled = true;
  if (gpsText) gpsText.textContent = t.gpsLocating;

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      if (gpsBtn) gpsBtn.disabled = false;

      const { latitude, longitude, accuracy } = pos.coords;
      const accMeters = Math.round(accuracy || 0);
      if (gpsText) gpsText.textContent = accMeters ? `${t.gpsUpdated} (±${accMeters}m)` : t.gpsUpdated;

      setCoordsAndAnalyze(latitude, longitude, { source: "gps", accuracy });

      if (leafletMap && farmCircle && farmMarker) {
        if (accuracy) {
          farmCircle.setRadius(Math.max(40, Math.min(accuracy, 1500)));
        }
        leafletMap.setView([latitude, longitude], accMeters <= 200 ? 16 : 14, { animate: true });
        const locText = state.lang === "ur" ? state.locationLabel.ur : state.locationLabel.en;
        farmMarker
          .bindPopup(
            `<div class="font-semibold text-[#1e291d] truncate max-w-[165px]">${escapeHtml(locText)}</div>` +
              `<div class="text-[10px] font-mono text-[#5a6557]">${latitude.toFixed(4)}, ${longitude.toFixed(4)}${accMeters ? ` · ±${accMeters}m` : ""}</div>`,
            {
              maxWidth: 185,
              offset: [0, -18],
              autoPanPaddingTopLeft: [10, 58],
              autoPanPaddingBottomRight: [10, 14],
              className: "agri-map-popup",
            }
          )
          .openPopup();
      }
    },
    (err) => {
      if (gpsBtn) gpsBtn.disabled = false;
      if (gpsText) gpsText.textContent = t.gpsBtn;

      let msg = "Unable to detect GPS location.";
      if (err.code === 1) {
        msg =
          state.lang === "ur"
            ? "براہ کرم براؤزر میں لوکیشن (Location) کی اجازت دیں۔"
            : "Location permission denied. Please allow Location access in your browser & Windows Settings, or click your field on the map.";
      } else if (err.code === 2) {
        msg =
          state.lang === "ur"
            ? "جی پی ایس سگنل دستیاب نہیں ہے۔ براہ کرم نقشے پر کلک کریں۔"
            : "Position unavailable (turn on Wi-Fi / Windows Location Services or click your field on the map).";
      } else if (err.code === 3) {
        msg =
          state.lang === "ur"
            ? "لوکیشن حاصل کرنے میں وقت ختم ہو گیا۔ دوبارہ کوشش کریں۔"
            : "GPS request timed out. Please try again or click your field on the map.";
      }
      alert(msg);
    },
    {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0,
    }
  );
}

function applyLanguageUI() {
  const t = TRANSLATIONS[state.lang];
  const isUr = state.lang === "ur";

  document.documentElement.lang = isUr ? "ur" : "en";
  document.documentElement.dir = isUr ? "rtl" : "ltr";
  $("app-frame").classList.toggle("is-ur", isUr);

  const setNav = (page, text) => {
    document.querySelectorAll(`[data-page-tab="${page}"] .nav-txt`).forEach((el) => {
      el.textContent = text;
    });
  };
  setNav("home", t.navHome);
  setNav("dashboard", t.navDashboard);
  setNav("weather", t.navWeather);

  const homeTextMap = {
    "home-hero-badge": t.homeHeroBadge,
    "home-provinces-heading": t.homeProvincesHeading,
    "home-hero-title": t.homeHeroTitle,
    "home-hero-sub": t.homeHeroSub,
    "home-get-started-text": t.homeGetStarted,
    "home-weather-btn-text": t.homeWeatherBtn,
    "home-how-title": t.homeHowTitle,
    "home-how-sub": t.homeHowSub,
    "home-step1-title": t.homeStep1Title,
    "home-step1-desc": t.homeStep1Desc,
    "home-step2-title": t.homeStep2Title,
    "home-step2-desc": t.homeStep2Desc,
    "home-step3-title": t.homeStep3Title,
    "home-step3-desc": t.homeStep3Desc,
    "home-context-title": t.homeContextTitle,
    "home-context-sub": t.homeContextSub,
    "home-ctx1-title": t.homeCtx1Title,
    "home-ctx1-desc": t.homeCtx1Desc,
    "home-ctx2-title": t.homeCtx2Title,
    "home-ctx2-desc": t.homeCtx2Desc,
    "home-ctx3-title": t.homeCtx3Title,
    "home-ctx3-desc": t.homeCtx3Desc,
    "home-ctx4-title": t.homeCtx4Title,
    "home-ctx4-desc": t.homeCtx4Desc,
    "home-roadmap-title": t.homeRoadmapTitle,
    "home-roadmap-badge": t.homeRoadmapBadge,
    "home-roadmap-sub": t.homeRoadmapSub,
    "home-road1-title": t.homeRoad1Title,
    "home-road1-desc": t.homeRoad1Desc,
    "home-road2-title": t.homeRoad2Title,
    "home-road2-desc": t.homeRoad2Desc,
    "home-road3-title": t.homeRoad3Title,
    "home-road3-desc": t.homeRoad3Desc,
  };
  for (const [id, val] of Object.entries(homeTextMap)) {
    const el = $(id);
    if (el) el.textContent = val;
  }
  const homePage = $("page-home");
  if (homePage) homePage.classList.toggle("font-urdu", isUr);

  $("crop-analysis-heading").textContent = t.cropAnalysisHeading;
  $("crop-analysis-sub").textContent = t.cropAnalysisSub;
  $("crop-analysis-heading").classList.toggle("font-urdu", isUr);
  $("crop-analysis-sub").classList.toggle("font-urdu", isUr);

  $("crop-selection-title").textContent = t.cropSelectionTitle;
  $("crop-selection-sub").textContent = t.cropSelectionSub;

  $("farm-location-title").textContent = t.farmLocationTitle;
  $("toggle-coord-edit").textContent = t.editLatLonBtn;
  $("apply-coord-btn").textContent = t.applyCoordBtn;
  $("map-hint").textContent = t.mapHint;
  $("gps-btn-text").textContent =
    state.gpsAccuracyMeters !== null
      ? state.gpsAccuracyMeters > 0
        ? `${t.gpsUpdated} (±${state.gpsAccuracyMeters}m)`
        : t.gpsUpdated
      : t.gpsBtn;
  $("analyze-btn-text").textContent = state.isAnalyzing ? t.analyzingBtn : t.analyzeBtn;
  $("analysis-updating-text").textContent = t.updatingText;
  if ($("weather-updating-text")) $("weather-updating-text").textContent = t.updatingText;
  $("map-layer-toggle").textContent = isSatelliteLayer ? t.streetMapBtn : t.satelliteBtn;

  $("irrigation-title").textContent = t.irrigationTitle;
  $("likelihood-label").textContent = t.likelihoodLabel;
  $("hint-label").textContent = t.hintLabel;

  $("soil-info-title").textContent = t.soilInfoTitle;
  $("soil-moisture-label").textContent = t.soilMoistureLabel;
  $("soil-temp-label").textContent = t.soilTempLabel;
  $("soil-temp-sub").textContent = t.soilTempSub;
  $("soil-type-label").textContent = t.soilTypeLabel;
  $("soil-type-sub").textContent = t.soilTypeSub;
  $("soil-ph-label").textContent = t.soilPhLabel;

  $("weather-title").textContent = t.weatherTitle;
  $("weather-sub").textContent = t.weatherSub;
  $("retry-connection-btn").textContent = t.retry;

  setBackendStatus(state.backendOnline);
  applyProvinceTheme(state.province);
  syncSharedLocationViews();
  renderRecentChecks();
  if (state.crops.length > 0) renderCrops();
  if (state.lastAnalysis) {
    updateDashboardUI(state.lastAnalysis);
  } else {
    updateWeatherTimestamp();
  }
}

/* ==================== 7. EVENT LISTENERS ==================== */
document.addEventListener("DOMContentLoaded", () => {
  $("brand-home-btn").addEventListener("click", () => switchPage("home"));
  if ($("home-get-started-btn")) {
    $("home-get-started-btn").addEventListener("click", () => switchPage("dashboard"));
  }
  if ($("home-weather-btn")) {
    $("home-weather-btn").addEventListener("click", () => switchPage("weather"));
  }

  document.querySelectorAll(".nav-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const targetPage = tab.getAttribute("data-page-tab");
      if (targetPage) switchPage(targetPage);
    });
  });

  $("lang-toggle").addEventListener("click", () => {
    state.lang = state.lang === "en" ? "ur" : "en";
    applyLanguageUI();
  });

  $("retry-connection-btn").addEventListener("click", async () => {
    await fetchCrops();
    await analyzeFarm();
  });

  $("analyze-btn").addEventListener("click", analyzeFarm);
  $("gps-btn").addEventListener("click", requestGpsLocation);

  $("toggle-coord-edit").addEventListener("click", () => {
    $("manual-coord-form").classList.toggle("hidden");
  });

  $("manual-coord-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const lat = parseFloat($("input-lat").value);
    const lon = parseFloat($("input-lon").value);
    if (!isNaN(lat) && !isNaN(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      setCoordsAndAnalyze(lat, lon, { source: "manual" });
      $("manual-coord-form").classList.add("hidden");
    }
  });

  $("map-layer-toggle").addEventListener("click", () => {
    if (!leafletMap || !satelliteLayer || !streetLayer) return;
    const t = TRANSLATIONS[state.lang];
    if (isSatelliteLayer) {
      leafletMap.removeLayer(satelliteLayer);
      streetLayer.addTo(leafletMap);
      $("map-layer-toggle").textContent = t.satelliteBtn;
    } else {
      leafletMap.removeLayer(streetLayer);
      satelliteLayer.addTo(leafletMap);
      $("map-layer-toggle").textContent = t.streetMapBtn;
    }
    isSatelliteLayer = !isSatelliteLayer;
  });

  initApp();
});

window.AgriGuide = {
  askChat,
  getSessionId: () => state.sessionId,
  getRecentChecks: readRecentChecks,
  detectProvince,
  getState: () => ({
    lat: state.coords.lat,
    lon: state.coords.lon,
    crop_id: state.selectedCropId,
    province: state.province,
    locationLabel: { ...state.locationLabel },
  }),
};
