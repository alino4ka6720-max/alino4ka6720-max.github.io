// ==== Конфигурация улучшений ====
const UPGRADES = [
  { id: 'click1', name: 'Усиленная мышь',   desc: '+1 к клику',   baseCost: 15,     costMult: 1.15, type: 'click', value: 1 },
  { id: 'auto1',  name: 'Кликающий бот',    desc: '+1/сек',       baseCost: 50,     costMult: 1.15, type: 'auto',  value: 1 },
  { id: 'click2', name: 'Кибер-перчатка',   desc: '+5 к клику',   baseCost: 200,    costMult: 1.18, type: 'click', value: 5 },
  { id: 'auto2',  name: 'Ферма ботов',      desc: '+8/сек',       baseCost: 800,    costMult: 1.18, type: 'auto',  value: 8 },
  { id: 'click3', name: 'Плазменный резак', desc: '+25 к клику',  baseCost: 3000,   costMult: 1.20, type: 'click', value: 25 },
  { id: 'auto3',  name: 'Квантовый сервер', desc: '+60/сек',      baseCost: 12000,  costMult: 1.20, type: 'auto',  value: 60 },
  { id: 'click4', name: 'Сингулярность',    desc: '+150 к клику', baseCost: 50000,  costMult: 1.25, type: 'click', value: 150 },
  { id: 'auto4',  name: 'Дайсон-сфера',     desc: '+500/сек',     baseCost: 200000, costMult: 1.25, type: 'auto',  value: 500 },
];

const PRESTIGE_THRESHOLD = 1_000_000;
const SAVE_KEY = 'space_clicker_save_v1';
const OFFLINE_CAP_SEC = 3600;
const MAX_BULK = 1000;

// ==== НОВОЕ: конфиг интерактивных механик ====
const COMBO_WINDOW_MS = 700;      // окно между кликами для комбо
const COMBO_MAX = 50;             // кликов для максимума
const COMBO_MAX_MULT = 3;         // макс множитель комбо
const CRIT_CHANCE = 0.05;         // шанс крита
const CRIT_MULT = 10;             // множитель крита
const FRENZY_MULT = 7;            // множитель ярости
const FRENZY_DURATION_MS = 30000; // длительность ярости
const COMET_MIN_DELAY = 25000;    // мин. задержка между кометами
const COMET_MAX_DELAY = 85000;    // макс. задержка
const COMET_LIFETIME = 8000;      // сколько висит комета
const MAX_PARTICLES = 80;
const MAX_FLOATS = 30;

// ==== Состояние ====
let state = {
  coins: 0,
  totalEarned: 0,
  lifetimeEarned: 0,   // НОВОЕ: для достижений (не сбрасывается престижем)
  clicks: 0,           // НОВОЕ: всего кликов
  achievements: {},    // НОВОЕ: {id: true}
  clickPower: 1,
  cps: 0,
  levels: {},
  prestigePoints: 0,
  buyMode: '1',
};

// НОВОЕ: транзитные состояния (не сохраняются)
let combo = { count: 0, lastClick: 0 };
let frenzy = { endTime: 0 };
let stats = { comets: 0, crits: 0 };

let resetting = false;

const els = {
  coins: document.getElementById('coins'),
  cps: document.getElementById('cps'),
  mult: document.getElementById('mult'),
  clickBtn: document.getElementById('clickBtn'),
  clickPower: document.getElementById('clickPower'),
  shopList: document.getElementById('shopList'),
  buyModes: document.getElementById('buyModes'),
  prestigeBtn: document.getElementById('prestigeBtn'),
  prestigeInfo: document.getElementById('prestigeInfo'),
  resetBtn: document.getElementById('resetBtn'),
  effects: document.getElementById('effects'), // НОВОЕ
};

// ==== Форматирование ====
const UNITS = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];

function formatNum(n) {
  if (!Number.isFinite(n) || n < 0) return '0';
  if (n < 1000) return Math.floor(n).toString();
  if (n >= 1e36) return n.toExponential(2).replace('e+', 'e');
  let i = 0;
  while (n >= 1000 && i < UNITS.length - 1) { n /= 1000; i++; }
  let digits = n < 10 ? 2 : 1;
  let r = Number(n.toFixed(digits));
  if (r >= 1000 && i < UNITS.length - 1) { r /= 1000; i++; digits = 2; }
  return r.toFixed(digits) + UNITS[i];
}

// ==== Расчёты ====
function getMultiplier() {
  return 1 + state.prestigePoints * 0.1;
}

function costAtLevel(upgrade, level) {
  return Math.floor(upgrade.baseCost * Math.pow(upgrade.costMult, level));
}
function getCost(upgrade) {
  return costAtLevel(upgrade, state.levels[upgrade.id] || 0);
}

function getBuyPlan(upgrade) {
  const level = state.levels[upgrade.id] || 0;
  if (state.buyMode === 'max') {
    let count = 0, total = 0, budget = state.coins;
    while (count < MAX_BULK) {
      const c = costAtLevel(upgrade, level + count);
      if (budget < c) break;
      budget -= c; total += c; count++;
    }
    if (count === 0) return { count: 1, cost: costAtLevel(upgrade, level), affordable: false };
    return { count, cost: total, affordable: true };
  }
  const n = Number(state.buyMode) || 1;
  let total = 0;
  for (let i = 0; i < n; i++) total += costAtLevel(upgrade, level + i);
  return { count: n, cost: total, affordable: state.coins >= total };
}

function recalc() {
  let baseClick = 1;
  let baseCps = 0;
  for (const u of UPGRADES) {
    const level = state.levels[u.id] || 0;
    if (u.type === 'click') baseClick += u.value * level;
    else                    baseCps   += u.value * level;
  }
  const m = getMultiplier();
  state.clickPower = baseClick * m;
  state.cps = baseCps * m;
}

// ==== НОВОЕ: множители ====
function getComboMult() {
  if (combo.count <= 1) return 1;
  const t = Math.min((combo.count - 1) / (COMBO_MAX - 1), 1);
  return 1 + t * (COMBO_MAX_MULT - 1);
}
function getFrenzyMult() {
  return Date.now() < frenzy.endTime ? FRENZY_MULT : 1;
}
function isFrenzyActive() {
  return Date.now() < frenzy.endTime;
}
function getEffectiveClickPower() {
  return state.clickPower * getComboMult() * getFrenzyMult();
}
function getEffectiveCps() {
  return state.cps * getFrenzyMult();
}

// ==== Рендер ====
function buildShop() {
  els.shopList.innerHTML = '';
  UPGRADES.forEach((u, idx) => {
    const div = document.createElement('div');
    div.className = 'upgrade disabled';
    div.dataset.id = u.id;
    div.title = `Горячая клавиша: ${idx + 1}`;
    div.innerHTML = `
      <div class="upgrade-info">
        <div class="upgrade-name">${u.name}</div>
        <div class="upgrade-desc">${u.desc} за уровень</div>
      </div>
      <div class="upgrade-buy">
        <div class="upgrade-level">Ур. 0</div>
        <div class="upgrade-cost">0 ⚡</div>
      </div>
    `;
    div.addEventListener('click', () => buyUpgrade(u.id));
    els.shopList.appendChild(div);
  });
}

function renderStats() {
  els.coins.textContent = formatNum(state.coins);

  const effCps = getEffectiveCps();
  els.cps.textContent = formatNum(effCps);
  els.cps.classList.toggle('frenzy', isFrenzyActive());

  els.mult.textContent = 'x' + getMultiplier().toFixed(1);
  els.clickPower.textContent = formatNum(getEffectiveClickPower());
  els.clickPower.classList.toggle('frenzy', isFrenzyActive());

  document.title = `⚡ ${formatNum(state.coins)} · Космическая энергия`;
}

function updateShop() {
  for (const u of UPGRADES) {
    const div = els.shopList.querySelector(`[data-id="${u.id}"]`);
    if (!div) continue;
    const level = state.levels[u.id] || 0;
    const plan = getBuyPlan(u);
    div.classList.toggle('disabled', !plan.affordable);
    div.querySelector('.upgrade-level').textContent =
      plan.count > 1 && plan.affordable ? `Ур. ${level} (+${plan.count})` : `Ур. ${level}`;
    div.querySelector('.upgrade-cost').textContent = `${formatNum(plan.cost)} ⚡`;
  }
}

function updateBuyModes() {
  if (!els.buyModes) return;
  for (const b of els.buyModes.querySelectorAll('button')) {
    b.classList.toggle('active', b.dataset.mode === state.buyMode);
  }
}

function updatePrestige() {
  if (state.totalEarned >= PRESTIGE_THRESHOLD) {
    const gain = getPrestigeGain();
    els.prestigeBtn.disabled = false;
    els.prestigeBtn.textContent = `Престиж +${gain}`;
    els.prestigeInfo.textContent =
      `Сбросить прогресс и получить ${gain} очков (+${gain * 10}% к доходу навсегда)`;
  } else {
    els.prestigeBtn.disabled = true;
    els.prestigeBtn.textContent = 'Престиж';
    els.prestigeInfo.textContent =
      `До престижа: ещё ${formatNum(PRESTIGE_THRESHOLD - state.totalEarned)} заработать`;
  }
}

// НОВОЕ: панель эффектов
function renderEffects() {
  if (!els.effects) return;
  let html = '';

  const comboActive = combo.count > 1 && (Date.now() - combo.lastClick) < COMBO_WINDOW_MS;
  if (comboActive) {
    html += `<span class="effect combo">🔥 Комбо ×${getComboMult().toFixed(2)}</span>`;
  }
  if (isFrenzyActive()) {
    const secLeft = Math.ceil((frenzy.endTime - Date.now()) / 1000);
    html += `<span class="effect frenzy">⚡ Ярость ×${FRENZY_MULT} · ${secLeft}с</span>`;
  }
  els.effects.innerHTML = html;

  // Бейдж комбо на кнопке
  const oldBadge = els.clickBtn.querySelector('.combo-badge');
  if (oldBadge) oldBadge.remove();
  if (comboActive) {
    const badge = document.createElement('span');
    badge.className = 'combo-badge';
    badge.textContent = '×' + getComboMult().toFixed(1);
    els.clickBtn.appendChild(badge);
  }
}

function renderAll() {
  renderStats();
  updateShop();
  updateBuyModes();
  updatePrestige();
  renderEffects();
}

// ==== Тосты ====
function toast(text) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4500);
}

// ==== Действия ====
function getPrestigeGain() {
  return Math.floor(Math.sqrt(state.totalEarned / PRESTIGE_THRESHOLD));
}

function gainCoins(amount) {
  if (!Number.isFinite(amount) || amount <= 0) return;
  state.coins += amount;
  state.totalEarned += amount;
  state.lifetimeEarned = (state.lifetimeEarned || 0) + amount;
}

function buyUpgrade(id) {
  const u = UPGRADES.find(x => x.id === id);
  if (!u) return;
  const plan = getBuyPlan(u);
  if (!plan.affordable || state.coins < plan.cost) return;
  state.coins -= plan.cost;
  state.levels[id] = (state.levels[id] || 0) + plan.count;
  recalc();
  checkAchievements();
  renderAll();
  save();
}

// ==== НОВОЕ: всплывающие числа ====
function showFloat(x, y, text, extraClass) {
  const old = document.querySelectorAll('.float-text');
  if (old.length >= MAX_FLOATS) old[0].remove();
  const el = document.createElement('div');
  el.className = 'float-text' + (extraClass ? ' ' + extraClass : '');
  el.textContent = text;
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), extraClass === 'crit' ? 1200 : 1000);
}

// ==== НОВОЕ: частицы ====
function spawnParticles(x, y, count, isCrit) {
  const existing = document.querySelectorAll('.particle');
  if (existing.length > MAX_PARTICLES) {
    const removeCount = Math.min(existing.length - MAX_PARTICLES + count, existing.length);
    for (let i = 0; i < removeCount; i++) existing[i].remove();
  }
  for (let i = 0; i < count; i++) {
    const p = document.createElement('div');
    p.className = 'particle' + (isCrit ? ' crit' : '');
    p.style.left = x + 'px';
    p.style.top = y + 'px';
    const angle = Math.random() * Math.PI * 2;
    const dist = 40 + Math.random() * 90;
    p.style.setProperty('--dx', Math.cos(angle) * dist + 'px');
    p.style.setProperty('--dy', Math.sin(angle) * dist + 'px');
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 850);
  }
}

function screenShake() {
  document.body.classList.remove('shake');
  void document.body.offsetWidth;
  document.body.classList.add('shake');
  setTimeout(() => document.body.classList.remove('shake'), 350);
}

// ==== НОВОЕ: достижения ====
const ACHIEVEMENTS = [
  { id: 'first_click', name: 'Первый клик',        desc: 'Сделать первый клик',              check: s => s.clicks >= 1 },
  { id: 'click_100',   name: 'Сотня',              desc: '100 кликов',                        check: s => s.clicks >= 100 },
  { id: 'click_1000',  name: 'Тысячник',           desc: '1000 кликов',                       check: s => s.clicks >= 1000 },
  { id: 'earn_1k',     name: 'Первая тысяча',      desc: 'Заработать 1 000 ⚡',               check: s => s.lifetimeEarned >= 1e3 },
  { id: 'earn_100k',   name: 'Энергетик',          desc: 'Заработать 100 000 ⚡',             check: s => s.lifetimeEarned >= 1e5 },
  { id: 'earn_1m',     name: 'Миллионер',          desc: 'Заработать 1 000 000 ⚡',           check: s => s.lifetimeEarned >= 1e6 },
  { id: 'all_upgrades',name: 'Коллекционер',       desc: 'Купить хотя бы по 1 каждого',       check: s => UPGRADES.every(u => (s.levels[u.id] || 0) >= 1) },
  { id: 'prestige_1',  name: 'Перерождение',       desc: 'Первый престиж',                    check: s => s.prestigePoints >= 1 },
  { id: 'crit_1',      name: 'Критический удар',   desc: 'Попасть критическим кликом',        check: () => stats.crits >= 1 },
  { id: 'comet_1',     name: 'Ловец комет',        desc: 'Поймать золотую комету',            check: () => stats.comets >= 1 },
];

function checkAchievements() {
  for (const a of ACHIEVEMENTS) {
    if (!state.achievements[a.id] && a.check(state)) {
      state.achievements[a.id] = true;
      toast(`🏆 Достижение: ${a.name} — ${a.desc}`);
    }
  }
}

// ==== НОВОЕ: золотая комета ====
function scheduleComet(delay) {
  const wait = delay !== undefined
    ? delay
    : COMET_MIN_DELAY + Math.random() * (COMET_MAX_DELAY - COMET_MIN_DELAY);
  setTimeout(spawnComet, wait);
}

function spawnComet() {
  // если уже висит — не плодим
  if (document.querySelector('.comet')) {
    scheduleComet();
    return;
  }
  const comet = document.createElement('button');
  comet.type = 'button';
  comet.className = 'comet';
  comet.textContent = '☄️';
  comet.style.left = (8 + Math.random() * 80) + 'vw';
  comet.style.top  = (8 + Math.random() * 70) + 'vh';
  comet.addEventListener('click', () => collectComet(comet));
  document.body.appendChild(comet);

  setTimeout(() => {
    if (comet.parentNode) comet.remove();
    scheduleComet();
  }, COMET_LIFETIME);
}

function collectComet(comet) {
  if (!comet.parentNode) return;
  comet.remove();
  stats.comets++;

  const r = Math.random();
  if (r < 0.5) {
    // Мгновенный бонус
    const bonus = Math.max(
      state.cps * 180,
      state.clickPower * 50,
      200
    );
    gainCoins(bonus);
    toast(`☄️ Комета! +${formatNum(bonus)} ⚡`);
    showFloat(window.innerWidth / 2, window.innerHeight / 2, '+' + formatNum(bonus), 'crit');
  } else {
    // Ярость
    frenzy.endTime = Date.now() + FRENZY_DURATION_MS;
    toast(`🔥 Ярость! ×${FRENZY_MULT} к доходу на ${FRENZY_DURATION_MS / 1000} секунд`);
  }

  checkAchievements();
  renderAll();
  save();
  scheduleComet();
}

// ==== Обработчик клика (обновлён: комбо, криты, частицы) ====
els.clickBtn.addEventListener('click', (e) => {
  const now = Date.now();

  // Комбо
  if (now - combo.lastClick < COMBO_WINDOW_MS) {
    combo.count = Math.min(combo.count + 1, COMBO_MAX);
  } else {
    combo.count = 1;
  }
  combo.lastClick = now;

  state.clicks = (state.clicks || 0) + 1;

  // Крит
  const isCrit = Math.random() < CRIT_CHANCE;
  if (isCrit) stats.crits++;

  const gain = getEffectiveClickPower() * (isCrit ? CRIT_MULT : 1);
  gainCoins(gain);

  // Позиция
  let x = e.clientX, y = e.clientY;
  if (e.detail === 0 || (x === 0 && y === 0)) {
    const r = els.clickBtn.getBoundingClientRect();
    x = r.left + r.width / 2;
    y = r.top + r.height / 2;
  }

  // Визуал
  const label = (isCrit ? 'КРИТ! ' : '') + '+' + formatNum(gain);
  showFloat(x, y, label, isCrit ? 'crit' : '');
  spawnParticles(x, y, isCrit ? 14 : 6, isCrit);
  if (isCrit) screenShake();

  checkAchievements();
  renderAll();
});

// ==== Престиж ====
els.prestigeBtn.addEventListener('click', () => {
  if (state.totalEarned < PRESTIGE_THRESHOLD) return;
  const gain = getPrestigeGain();
  if (!confirm(`Сбросить прогресс и получить ${gain} очков престижа?`)) return;
  state.prestigePoints += gain;
  state.coins = 0;
  state.totalEarned = 0;
  state.levels = {};
  recalc();
  checkAchievements();
  renderAll();
  save();
  toast(`Престиж! Множитель теперь ×${getMultiplier().toFixed(1)}`);
});

// ==== Режимы покупки ====
if (els.buyModes) {
  els.buyModes.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mode]');
    if (!b) return;
    state.buyMode = b.dataset.mode;
    renderAll();
    save();
  });
}

// ==== Сброс ====
if (els.resetBtn) {
  els.resetBtn.addEventListener('click', () => {
    if (!confirm('Удалить ВСЁ сохранение, включая очки престижа? Это нельзя отменить.')) return;
    resetting = true;
    try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
    location.reload();
  });
}

// ==== Горячие клавиши ====
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (e.key >= '1' && e.key <= String(UPGRADES.length)) {
    buyUpgrade(UPGRADES[Number(e.key) - 1].id);
  }
});

// ==== Игровой цикл ====
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(Math.max((now - lastTick) / 1000, 0), OFFLINE_CAP_SEC);
  lastTick = now;

  const frenzyMult = getFrenzyMult();
  if (state.cps > 0) {
    const gain = state.cps * dt * frenzyMult;
    if (gain > 0) gainCoins(gain);
    renderStats();
    updateShop();
    updatePrestige();
    checkAchievements();
  }
  // панель эффектов и бейдж комбо нужно обновлять всегда
  renderEffects();
}, 200);

// ==== Сохранение ====
function save() {
  if (resetting) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      state,
      stats,
      savedAt: Date.now(),
    }));
  } catch (e) { /* ignore */ }
}

function sanitizeState(saved) {
  const num = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
  const levels = {};
  if (saved.levels && typeof saved.levels === 'object') {
    for (const u of UPGRADES) {
      const lv = Math.floor(Number(saved.levels[u.id]));
      if (Number.isFinite(lv) && lv > 0) levels[u.id] = lv;
    }
  }
  const achievements = {};
  if (saved.achievements && typeof saved.achievements === 'object') {
    for (const a of ACHIEVEMENTS) {
      if (saved.achievements[a.id]) achievements[a.id] = true;
    }
  }
  const total = num(saved.totalEarned);
  return {
    coins: num(saved.coins),
    totalEarned: Math.max(total, num(saved.coins)),
    lifetimeEarned: Math.max(num(saved.lifetimeEarned), total, num(saved.coins)),
    clicks: Math.floor(num(saved.clicks)),
    achievements,
    clickPower: 1,
    cps: 0,
    levels,
    prestigePoints: Math.floor(num(saved.prestigePoints)),
    buyMode: ['1', '10', 'max'].includes(saved.buyMode) ? saved.buyMode : '1',
  };
}

function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (data && data.state) {
      state = { ...state, ...sanitizeState(data.state) };
    }
    if (data && data.stats && typeof data.stats === 'object') {
      stats.comets = Math.max(0, Math.floor(Number(data.stats.comets) || 0));
      stats.crits  = Math.max(0, Math.floor(Number(data.stats.crits)  || 0));
    }
    recalc();

    // офлайн-доход
    if (data && data.savedAt && state.cps > 0) {
      const offlineSec = Math.min((Date.now() - data.savedAt) / 1000, OFFLINE_CAP_SEC);
      if (offlineSec > 30) {
        const offlineGain = state.cps * offlineSec;
        gainCoins(offlineGain);
        setTimeout(() => {
          toast(`Пока тебя не было, накопилось ${formatNum(offlineGain)} ⚡`);
        }, 100);
      }
    }
  } catch (e) { /* ignore */ }
}

window.addEventListener('beforeunload', save);
window.addEventListener('pagehide', save);
setInterval(save, 5000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) save();
});

// ==== Старт ====
load();
recalc();
buildShop();
renderAll();
checkAchievements();   // на случай, если старый сейв уже заслужил достижения
scheduleComet(15000);  // первая комета прилетит не сразу — через ~15 сек