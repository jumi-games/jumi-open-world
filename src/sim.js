// 焗米：今天也要吃飽 — v3.1 模擬核心（純邏輯，無 DOM）
// 五區全開不鎖：舊公寓巷／市場街／廢棄停車場／小公園／河堤與排水通道。
// 焗米是貓：吵、餓、歪頭、白內障（兩眼都霧、程度不同）。不講人話、不站立、
// 不拿武器、不施法、無背包吊墜項圈。衝突只來自食物、水、休息、人類與其他動物。
// 玩家動詞簡單（喵/抓推/躲爬/吃喝/分享/叼/歪頭），組合即時連動，不是生成時決定。
// 決定性：同種子 + 同輸入序列 = 同世界（存檔/重播/bot 測試地基）。
import { makeRng } from "./worldgen.js";

export const WORLD = { w: 2400, h: 2000 }; // 約 120×100m（20px=1m）
export const ZONES = [
  { id: "alley", name: "舊公寓巷", rect: { x: 0, y: 0, w: 1000, h: 760 },
    landmark: { kind: "boxhome", name: "紙箱窩", x: 300, y: 300, r: 64 } },
  { id: "market", name: "市場街", rect: { x: 1000, y: 0, w: 1400, h: 760 },
    landmark: { kind: "lantern", name: "市場招牌", x: 1700, y: 300, r: 70 } },
  { id: "parking", name: "廢棄停車場", rect: { x: 0, y: 760, w: 900, h: 640 },
    landmark: { kind: "oldcar", name: "老車", x: 420, y: 1050, r: 78 } },
  { id: "park", name: "小公園", rect: { x: 900, y: 760, w: 1500, h: 640 },
    landmark: { kind: "bigtree", name: "大樹", x: 1650, y: 1050, r: 84 } },
  { id: "river", name: "河堤", rect: { x: 0, y: 1400, w: 2400, h: 600 },
    landmark: { kind: "drain", name: "排水通道", x: 1900, y: 1620, r: 72 } },
];
export const SPAWN = { x: 520, y: 470 };

// v3.1 飢餓數學（寫死，測試證明）：每真實分鐘 +1.2；標準餐 -30（約 25 分鐘一餐）
export const HUNGER = {
  perMinute: 1.2, start: 55, max: 100,
  snack: 12, standard: 30, feast: 45, drink: 4,
  autoMeowAt: 80, autoMeowWarnSec: 4, autoMeowCooldownSec: 45,
};
export const SAVE_VERSION = 4;

// kind: snack 小點 / standard 標準餐；cooked|chilled 升級 feast
const FOOD_KINDS = {
  fish: { sprite: "food2-fish", tier: "standard" }, salmon: { sprite: "food3-salmon", tier: "standard" },
  chicken: { sprite: "food2-chicken", tier: "standard" }, can: { sprite: "food2-can", tier: "standard" },
  shrimp: { sprite: "food3-shrimp", tier: "standard" }, oyster: { sprite: "food5-oyster", tier: "standard" },
  corn: { sprite: "food2-corn", tier: "snack" }, wheelcake: { sprite: "food5-wheelcake", tier: "snack" },
  bubbletea: { sprite: "food2-bubbletea", tier: "snack" }, stinkytofu: { sprite: "food5-stinkytofu", tier: "snack" },
  sausage: { sprite: "food3-sausage", tier: "snack" }, watermelon: { sprite: "food3-watermelon", tier: "snack" },
};
export const foodRelief = (f) =>
  (f.cooked || f.chilled) ? HUNGER.feast : FOOD_KINDS[f.kind].tier === "standard" ? HUNGER.standard : HUNGER.snack;

// 食物來源錨點（種子只抖位置/配色；五區開場全可達，不鎖區）
const STALL_DEFS = [
  { id: "alley-trash", zone: "alley", name: "巷口垃圾桶", x: 760, y: 240, foods: ["fish", "sausage"] },
  { id: "alley-grandma", zone: "alley", name: "阿嬤的碗", x: 250, y: 610, foods: ["can", "fish"], owner: "grandma" },
  { id: "mkt-chicken", zone: "market", name: "鹽酥雞攤", x: 1250, y: 300, foods: ["chicken", "stinkytofu"], owner: "boss", cat: "hot" },
  { id: "mkt-fish", zone: "market", name: "魚攤", x: 1650, y: 560, foods: ["fish", "salmon", "shrimp"], owner: "fishboss", cat: "fish" },
  { id: "mkt-grill", zone: "market", name: "烤玉米攤", x: 2050, y: 300, foods: ["corn", "sausage"], grill: true, cat: "hot" },
  { id: "mkt-tea", zone: "market", name: "珍奶攤", x: 1300, y: 620, foods: ["bubbletea", "wheelcake"], cat: "drink" },
  { id: "park-trash", zone: "parking", name: "停車場垃圾桶", x: 700, y: 1250, foods: ["sausage", "chicken"] },
  { id: "park-picnic", zone: "park", name: "野餐墊", x: 1250, y: 1200, foods: ["wheelcake", "watermelon", "corn"] },
  { id: "park-ice", zone: "park", name: "冰桶", x: 2050, y: 900, foods: ["salmon", "watermelon"], ice: true },
  { id: "river-fisher", zone: "river", name: "釣客的桶", x: 700, y: 1600, foods: ["fish", "shrimp"], owner: "fisher", cat: "fish" },
  { id: "river-drain", zone: "river", name: "排水口", x: 1900, y: 1750, foods: ["oyster", "fish"] },
];
// NPC 7 隻，態度 -100..100 會變（分享/喵/抓/砸中都改）
const NPC_DEFS = [
  { id: "grandma", name: "巷口阿嬤", sprite: "customer-rabbit", zone: "alley", kind: "human", attitude: 20,
    home: { x: 460, y: 600 }, work: { x: 1150, y: 650 } },
  { id: "boss", name: "鹽酥雞老闆", sprite: "customer-pig", zone: "market", kind: "human", attitude: -10,
    home: { x: 1900, y: 650 }, work: { x: 1250, y: 430 } },
  { id: "fishboss", name: "魚攤老闆", sprite: "customer-dog", zone: "market", kind: "human", attitude: 0,
    home: { x: 2150, y: 620 }, work: { x: 1650, y: 700 } },
  { id: "olddog", name: "停車場老狗", sprite: "customer-dog", zone: "parking", kind: "animal", attitude: 10,
    home: { x: 420, y: 1180 }, work: { x: 700, y: 1100 } },
  { id: "pigeonking", name: "鴿子王", sprite: "customer-penguin", zone: "park", kind: "animal", attitude: -20,
    home: { x: 1650, y: 1000 }, work: { x: 1250, y: 1150 } },
  { id: "straycat", name: "流浪橘貓", sprite: "jumi", zone: "park", kind: "cat", attitude: 0, nightWork: true,
    home: { x: 1850, y: 1250 }, work: { x: 1050, y: 950 } },
  { id: "fisher", name: "河堤釣客", sprite: "customer-rabbit", zone: "river", kind: "human", attitude: 10, nightWork: true,
    home: { x: 1150, y: 1750 }, work: { x: 760, y: 1660 } },
];
// 水／休息／躲藏點（衝突與回復都繞著它們）
export const SPOTS = [
  { id: "home-box", kind: "rest", name: "紙箱窩", x: 300, y: 380, home: true },
  { id: "alley-tap", kind: "water", name: "水龍頭", x: 120, y: 700 },
  { id: "car-under", kind: "rest", name: "車底", x: 420, y: 1180 },
  { id: "bench", kind: "rest", name: "長椅下", x: 1850, y: 1250 },
  { id: "river-bank", kind: "water", name: "河邊淺灘", x: 1150, y: 1780 },
  { id: "drain-hide", kind: "rest", name: "排水通道", x: 1900, y: 1560 },
  { id: "bush1", kind: "hide", name: "草叢", x: 1000, y: 1300 },
  { id: "bush2", kind: "hide", name: "草叢", x: 600, y: 900 },
  { id: "tree-top", kind: "climb", name: "大樹", x: 1650, y: 1140 },
  { id: "car-top", kind: "climb", name: "老車頂", x: 420, y: 960 },
];


// ---------- 環境：日夜＋天氣（真連動，不是裝飾） ----------
// clockMin 從 9:00 起，1 真實秒 = 1 遊戲分鐘（一天 24 分鐘真實時間）
export function phaseForClock(clockMin) {
  const m = ((clockMin % 1440) + 1440) % 1440;
  if (m >= 5 * 60 && m < 8 * 60) return "dawn";
  if (m >= 8 * 60 && m < 17 * 60) return "day";
  if (m >= 17 * 60 && m < 20 * 60) return "dusk";
  return "night";
}
const WEATHERS = ["sunny", "cloudy", "rain", "wind"];
// 夜裡市場攤關門（closed 同步在 step；這裡也即時判斷，防外部直接改 env）
export const stallClosed = (sim, stall) =>
  !!stall.closed || (sim.env.phase === "night" && stall.zone === "market");
// 經濟：庫存少→貴；雨天魚便宜、熱食貴；黃昏晚餐尖峰貴、清晨便宜
export function stallPrice(sim, stall) {
  let mul = stall.stock <= 0 ? 1.6 : stall.stock === 1 ? 1.45 : stall.stock === 2 ? 1.25
    : stall.stock === 3 ? 1.1 : 1;
  if (sim.env.weather === "rain") {
    if (stall.cat === "fish") mul *= 0.8;
    else if (stall.cat === "hot") mul *= 1.3;
  }
  if (sim.env.phase === "dusk") mul *= 1.1;
  else if (sim.env.phase === "dawn") mul *= 0.95;
  else if (sim.env.phase === "night" && stall.zone === "market") mul *= 1.2;
  stall.priceMul = Math.max(0.5, Math.min(2, +mul.toFixed(3)));
  return stall.priceMul;
}
function applyEnv(sim, prevPhase = null) {
  for (const st of sim.stalls) {
    st.closed = sim.env.phase === "night" && st.zone === "market";
    stallPrice(sim, st);
  }
  if (prevPhase && prevPhase !== sim.env.phase) {
    if (sim.env.phase === "dawn") { // 清晨市場開攤補貨
      for (const st of sim.stalls) if (st.zone === "market") st.stock = Math.max(st.stock, 6);
      emit(sim, "market-open", {});
    }
    if (sim.env.phase === "night") emit(sim, "market-closed", {});
    for (const n of sim.npcs) n.wanderT = Math.min(n.wanderT, 0.5); // 換班：往新錨點走
  }
}
// NPC 日程錨點：白天上班、夜裡回家；釣客/流浪貓夜裡反而活躍
export function npcAnchor(npc, phase) {
  return npc.schedule?.[phase] || npc.home;
}
function makeSchedule(d) {
  if (d.nightWork) return { dawn: d.home, day: d.work, dusk: d.work, night: d.work };
  const lateWork = d.id === "boss" || d.id === "fishboss"; // 市場攤做到黃昏
  return { dawn: d.work, day: d.work, dusk: lateWork ? d.work : d.home, night: d.home };
}

// ---------- 小遊戲節點（走近可進既有小遊戲，五區分散） ----------
export const GAME_NODES = [
  { id: "node-dont-press", name: "不要按", icon: "👆", x: 650, y: 180, url: "https://jumi-games.pages.dev/games/dont-press/" },
  { id: "node-photo-ugly", name: "醜照大賽", icon: "📸", x: 180, y: 520, url: "https://jumi-games.pages.dev/games/photo-ugly/" },
  { id: "node-night-market", name: "夜市收音戰", icon: "🏮", x: 1700, y: 180, url: "https://jumi-games.pages.dev/games/night-market/" },
  { id: "node-meow-shout", name: "大聲喵", icon: "📣", x: 1150, y: 520, url: "https://jumi-games.pages.dev/games/meow-shout/" },
  { id: "node-place-first", name: "先到先吃", icon: "🍽", x: 2150, y: 560, url: "https://jumi-games.pages.dev/games/place-first/" },
  { id: "node-racing", name: "巷口賽車", icon: "🏎", x: 650, y: 950, url: "https://jumi-games.pages.dev/games/racing/" },
  { id: "node-beyblade", name: "陀螺大戰", icon: "🌀", x: 250, y: 1350, url: "https://jumi-games.pages.dev/games/beyblade/" },
  { id: "node-cat-stack", name: "疊貓貓", icon: "🐱", x: 1300, y: 950, url: "https://jumi-games.pages.dev/games/cat-stack/" },
  { id: "node-hatch-monster", name: "孵怪物", icon: "🥚", x: 1650, y: 850, url: "https://jumi-games.pages.dev/games/hatch-monster/" },
  { id: "node-belly-rub", name: "摸肚子", icon: "🤲", x: 2000, y: 1250, url: "https://jumi-games.pages.dev/games/belly-rub/" },
  { id: "node-fishing", name: "河堤釣魚", icon: "🎣", x: 700, y: 1700, url: "https://jumi-games.pages.dev/games/fishing/" },
  { id: "node-mouse-hunt", name: "抓老鼠", icon: "🐭", x: 1500, y: 1650, url: "https://jumi-games.pages.dev/games/mouse-hunt/" },
];
export function nearestGameNode(sim, maxD = 140) {
  let best = null, bd = maxD;
  for (const n of GAME_NODES) {
    const d = Math.hypot(n.x - sim.player.x, n.y - sim.player.y);
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}

// 主線 6（開場玩到結局）+ 支線 6；結局 3 由當下狀態決定，不鎖路線
export const MAIN_QUESTS = [
  { id: "q1-eat", text: "吃第一口", icon: "🍗" },
  { id: "q2-explore", text: "逛三個地方", icon: "🐾" },
  { id: "q3-friend", text: "交一個朋友", icon: "♥" },
  { id: "q4-water-rest", text: "喝水＋休息", icon: "💧" },
  { id: "q5-feed", text: "大家都吃飽", icon: "🍱" },
  { id: "q6-sleep", text: "回紙箱睡覺", icon: "🌙" },
];
export const SIDE_QUESTS = [
  { id: "s1-gull", text: "嚇跑海鷗", icon: "🕊" },
  { id: "s2-block", text: "推箱堵管理員", icon: "📦" },
  { id: "s3-cooked", text: "吃烤熟的", icon: "🔥" },
  { id: "s4-chilled", text: "吃冰鎮的", icon: "🧊" },
  { id: "s5-tilt", text: "歪頭找三次", icon: "🐱" },
  { id: "s6-escape", text: "躲過追捕", icon: "💨" },
];
export const ENDINGS = {
  home: { id: "home", title: "巷口的家", line: "大家都記得你。紙箱很暖。" },
  market: { id: "market", title: "市場之王", line: "你一喵，整條街都醒了。" },
  river: { id: "river", title: "河堤流浪者", line: "風很大，肚子是飽的。" },
};

let UID = 1;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function createSim(seedStr) {
  const seed = String(seedStr ?? "jumi001");
  const rng = makeRng("v31:" + seed);
  const jit = (n) => (rng() * 2 - 1) * n;
  const sim = {
    seed, rng, t: 0, day: 1, events: [], chains: new Set(), counters: {},
    timeScale: 1, // 預設真實時間；測試可加速，數學不變
    player: { x: SPAWN.x, y: SPAWN.y, vx: 0, vy: 0, r: 30, face: 1,
      hunger: HUNGER.start, carrying: null, hidden: false, climbing: false,
      meowCd: 0, scratchCd: 0, dashT: 0, hurtCd: 0, tiltT: 0,
      autoMeowWarnT: 0, autoMeowCd: 0,
      eats: 0, shares: 0, meows: 0, drinks: 0, rests: 0, tilts: 0, zone: null },
    fame: { noisy: 0, kind: 0, greedy: 0 }, noise: 0,
    env: { clockMin: 9 * 60, phase: "day", weather: "sunny" },
    weatherT: 90, windAng: 0, _nearNodeId: null, _regressT: 0,
    stalls: [], npcs: [], gulls: [], foods: [], boxes: [], keeper: null,
    visited: new Set(), questsDone: new Set(), sideDone: new Set(), ending: null,
    input: { mx: 0, my: 0 },
  };
  for (const d of STALL_DEFS)
    sim.stalls.push({ ...d, x: d.x + jit(30), y: d.y + jit(24), w: 150, h: 96,
      stock: 6, tipped: 0, repairT: 0, hue: Math.floor(rng() * 360), giftCd: 0,
      closed: false, priceMul: 1 });
  for (const d of NPC_DEFS) {
    const schedule = makeSchedule(d), start = schedule[sim.env.phase];
    sim.npcs.push({ ...d, x: start.x + jit(40), y: start.y + jit(40), r: 26, vx: 0, vy: 0,
      hopT: 0, fleeT: 0, wanderT: rng() * 3, tx: start.x, ty: start.y,
      home: { ...d.home }, work: { ...d.work }, schedule,
      baseline: d.attitude, memory: { shares: 0, scratches: 0, meows: 0 }, giftCd: 0 });
  }
  for (let i = 0; i < 4; i++)
    sim.gulls.push({ id: "gull" + i, x: 1200 + rng() * 900, y: 900 + rng() * 700, r: 22,
      state: "circle", cx: 1300 + rng() * 800, cy: 1000 + rng() * 600, ang: rng() * 6.28,
      carrying: null, diveCd: 3 + rng() * 4, target: null, scaredT: 0 });
  const boxSpots = [[SPAWN.x + 180, SPAWN.y + 70, "fish"], [880, 620], [1500, 760], [350, 1350], [2100, 1300], [500, 1650]];
  for (const [x, y, inside] of boxSpots)
    sim.boxes.push({ id: "box" + UID++, x, y, r: 34, inside: inside || null });
  // 管理員：人類衝突來源。聽到太吵才來，躲起來就找不到你。
  sim.keeper = { x: 1150, y: 500, r: 30, state: "patrol", tx: 1150, ty: 500,
    coolT: 0, stuckT: 0, lastX: 1150, lastY: 500, progT: 0, chaseT: 0 };
  // 出生旁一口魚：10 秒內吃到第一口，不用讀字
  const first = spawnFood(sim, "fish", SPAWN.x - 110, SPAWN.y + 120, 0, 0);
  first.protected = true;
  sim.weatherT = 75 + rng() * 45; // 第一次天氣轉換（決定性）
  applyEnv(sim);
  updateQuests(sim, true);
  return sim;
}

function emit(sim, type, data = {}) {
  sim.events.push({ t: +sim.t.toFixed(2), type, ...data });
  sim.counters[type] = (sim.counters[type] || 0) + 1;
}
function chain(sim, id, data = {}) {
  if (!sim.chains.has(id)) { sim.chains.add(id); emit(sim, "chain:" + id, data); }
  else sim.counters["chain:" + id] = (sim.counters["chain:" + id] || 0) + 1;
}
export function spawnFood(sim, kind, x, y, vx = 0, vy = 0, opts = {}) {
  const f = { id: "food" + UID++, kind, sprite: FOOD_KINDS[kind].sprite, x, y, vx, vy, r: 20,
    state: "loose", cooked: !!opts.cooked, chilled: !!opts.chilled, cookT: 0, age: 0 };
  sim.foods.push(f);
  if (sim.foods.length > 70) sim.foods.splice(0, sim.foods.length - 70);
  return f;
}
export function staticObstacles(sim) {
  const obs = [];
  for (const s of sim.stalls) obs.push({ x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h, kind: "stall", id: s.id });
  for (const z of ZONES) { const L = z.landmark; obs.push({ x: L.x - L.r * 0.5, y: L.y - L.r * 0.5, w: L.r, h: L.r, kind: "landmark", id: L.kind }); }
  obs.push({ x: 0, y: 1860, w: WORLD.w, h: 140, kind: "water" }); // 河水（淺灘在岸邊）
  return obs;
}
function collideCircle(sim, e, extraBoxes = true) {
  e.x = clamp(e.x, e.r, WORLD.w - e.r); e.y = clamp(e.y, e.r, WORLD.h - e.r);
  for (const o of staticObstacles(sim)) {
    const nx = clamp(e.x, o.x, o.x + o.w), ny = clamp(e.y, o.y, o.y + o.h);
    const dx = e.x - nx, dy = e.y - ny, d2 = dx * dx + dy * dy;
    if (d2 < e.r * e.r) {
      if (d2 < 0.01) { e.x = o.x - e.r; continue; }
      const d = Math.sqrt(d2); e.x = nx + (dx / d) * e.r; e.y = ny + (dy / d) * e.r;
    }
  }
  if (extraBoxes) for (const b of sim.boxes) {
    const d = dist(e, b), min = e.r + b.r;
    if (d > 0.01 && d < min) { e.x = b.x + ((e.x - b.x) / d) * min; e.y = b.y + ((e.y - b.y) / d) * min; }
  }
}
const attitude = (sim, id) => sim.npcs.find((n) => n.id === id)?.attitude ?? 0;
function bumpAttitude(sim, npc, delta, why) {
  const before = npc.attitude;
  npc.attitude = clamp(npc.attitude + delta, -100, 100);
  if (npc.attitude !== before) emit(sim, "attitude", { npc: npc.id, delta, value: npc.attitude, why });
}
export function friendsCount(sim) { return sim.npcs.filter((n) => n.attitude >= 30).length; }

// ---------- 任務／結局 ----------
export function currentQuest(sim) {
  return MAIN_QUESTS.find((q) => !sim.questsDone.has(q.id)) || null;
}
function updateQuests(sim, silent = false) {
  const p = sim.player;
  const checks = {
    "q1-eat": p.eats >= 1,
    "q2-explore": sim.visited.size >= 3,
    "q3-friend": sim.npcs.some((n) => n.attitude >= 30),
    "q4-water-rest": p.drinks >= 1 && p.rests >= 1,
    "q5-feed": p.shares >= 5 || friendsCount(sim) >= 3,
    "q6-sleep": !!sim.ending,
  };
  for (const q of MAIN_QUESTS)
    if (checks[q.id] && !sim.questsDone.has(q.id)) {
      sim.questsDone.add(q.id);
      if (!silent) emit(sim, "quest-done", { quest: q.id, text: q.text });
    }
  const side = {
    "s1-gull": (sim.counters["gull-drop"] || 0) + (sim.counters["gull-scared"] || 0) >= 1,
    "s2-block": (sim.counters["keeper-blocked"] || 0) >= 1,
    "s3-cooked": (sim.counters["eat-cooked"] || 0) >= 1,
    "s4-chilled": (sim.counters["eat-chilled"] || 0) >= 1,
    "s5-tilt": p.tilts >= 3,
    "s6-escape": (sim.counters["keeper-escaped"] || 0) >= 1,
  };
  for (const q of SIDE_QUESTS)
    if (side[q.id] && !sim.sideDone.has(q.id)) {
      sim.sideDone.add(q.id);
      if (!silent) emit(sim, "side-done", { quest: q.id, text: q.text });
    }
}
// 結局由狀態決定，三條都可達：朋友多→家；吵+吃得多→市場之王；其餘→河堤
export function decideEnding(sim) {
  const p = sim.player;
  if (friendsCount(sim) >= 2) return "home";
  if (p.eats >= 8 && sim.fame.noisy >= 6) return "market";
  return "river";
}
function finishDay(sim) {
  sim.ending = decideEnding(sim);
  emit(sim, "ending", { ending: sim.ending, title: ENDINGS[sim.ending].title });
  updateQuests(sim);
}

// ---------- 玩家動詞（即時連動） ----------
export function nearestLooseFood(sim, x, y, maxD) {
  let best = null, bd = maxD;
  for (const f of sim.foods) if (f.state === "loose") {
    const d = Math.hypot(f.x - x, f.y - y); if (d < bd) { bd = d; best = f; }
  }
  return best;
}
const nearestSpot = (sim, kinds, maxD = 120) => {
  const p = sim.player; let best = null, bd = maxD;
  for (const s of SPOTS) if (kinds.includes(s.kind)) {
    const d = Math.hypot(s.x - p.x, s.y - p.y); if (d < bd) { bd = d; best = s; }
  }
  return best;
};

function doMeow(sim, auto = false) {
  const p = sim.player;
  p.meows++; sim.fame.noisy++;
  const full = p.hunger <= 35; // 吃飽的喵比較大聲（飽嗝大喵）
  const radius = (full ? 400 : 260) * (p.hidden ? 0.45 : 1); // 躲起來叫，聲音悶住
  sim.noise = clamp(sim.noise + (p.hidden ? 1 : 3), 0, 10);
  emit(sim, auto ? "auto-meow" : "meow", { radius, amp: full, hidden: p.hidden });
  // 連動 A：附近 NPC 依態度反應——朋友送飯、討厭你的跑開/罵
  for (const n of sim.npcs) {
    if (dist(p, n) > radius) continue;
    n.hopT = 0.5; n.memory.meows++;
    const giftAt = (sim.env.phase === "night" && (n.id === "fisher" || n.id === "straycat")) ? 15 : 40;
    if (n.attitude >= giftAt && n.giftCd <= 0) {
      n.giftCd = 40;
      const kind = n.kind === "cat" ? "fish" : "can";
      spawnFood(sim, kind, n.x, n.y, (p.x - n.x) * 1.4, (p.y - n.y) * 1.4 - 50);
      emit(sim, "npc-gift", { npc: n.id, kind }); chain(sim, "meow-friend-gift", { npc: n.id });
    } else if (n.attitude <= -30) {
      n.fleeT = 2; bumpAttitude(sim, n, -4, "meow");
      emit(sim, "npc-scold", { npc: n.id }); chain(sim, "meow-hostile-scold", { npc: n.id });
    } else if (n.kind === "cat") { n.tx = p.x + 70; n.ty = p.y + 30; n.wanderT = 3; emit(sim, "cat-comes", { npc: n.id }); }
  }
  // 連動 B：嚇海鷗掉食物（可能砸中 NPC）
  for (const g of sim.gulls) if (dist(p, g) < radius) {
    g.scaredT = 2.5; g.state = "flee"; emit(sim, "gull-scared", {});
    if (g.carrying) {
      const f = g.carrying; g.carrying = null;
      f.state = "falling"; f.x = g.x; f.y = g.y; f.vx = (sim.rng() * 2 - 1) * 60; f.vy = 40; f.fallT = 0.55;
      emit(sim, "gull-drop", { kind: f.kind });
    }
  }
  // 連動 C：聲波震食物、震攤（吃飽大喵才震得翻攤）
  for (const f of sim.foods) if (f.state === "loose" && dist(p, f) < radius * 0.7) {
    const d = Math.max(30, dist(p, f)); f.vx += ((f.x - p.x) / d) * 240; f.vy += ((f.y - p.y) / d) * 240;
  }
  if (full && !p.hidden) for (const s of sim.stalls)
    if (!stallClosed(sim, s) && s.tipped === 0 && dist(p, s) < radius + 40) tipStall(sim, s, "meow");
  // 連動 D：太吵引管理員（躲起來不引）
  if (!p.hidden && sim.noise >= 6 && sim.keeper.state === "patrol") {
    sim.keeper.state = "investigate"; sim.keeper.tx = p.x; sim.keeper.ty = p.y;
    emit(sim, "keeper-coming", {}); chain(sim, "noise-keeper", {});
  }
  updateQuests(sim);
  return true;
}
export function verbMeow(sim) {
  const p = sim.player;
  if (p.meowCd > 0) { emit(sim, "verb-miss", { verb: "meow", reason: "cooldown" }); return false; }
  p.meowCd = 1.1;
  return doMeow(sim, false);
}
function tipStall(sim, s, cause) {
  if (stallClosed(sim, s)) return; // 夜裡市場關門，震不翻
  s.tipped = 1; s.repairT = 14;
  const n = Math.min(s.stock, 3); s.stock -= n;
  for (let i = 0; i < n; i++) {
    const kind = s.foods[Math.floor(sim.rng() * s.foods.length)];
    const a = sim.rng() * Math.PI * 2, sp = 240 + sim.rng() * 260;
    spawnFood(sim, kind, s.x, s.y + 40, Math.cos(a) * sp, Math.abs(Math.sin(a)) * sp * 0.7 + 60);
  }
  emit(sim, "stall-tipped", { stall: s.id, cause, foods: n });
  const owner = sim.npcs.find((x) => x.id === s.owner);
  if (owner && dist(owner, s) < 520) { bumpAttitude(sim, owner, -12, "wreck"); owner.fleeT = 1; }
  sim.noise = clamp(sim.noise + 2, 0, 10);
}

// 抓/推：抓攤震食物、抓 NPC 惹毛、抓海鷗（躲著偷襲更有效）、推箱子
export function verbScratch(sim) {
  const p = sim.player;
  if (p.scratchCd > 0) { emit(sim, "verb-miss", { verb: "scratch", reason: "cooldown" }); return false; }
  p.scratchCd = 0.7; p.dashT = 0.18; // 小衝刺＝抓的位移
  emit(sim, "scratch", { hidden: p.hidden });
  let acted = false;
  for (const g of sim.gulls) if (dist(p, g) < 130 && g.carrying) {
    const f = g.carrying; g.carrying = null; g.state = "flee"; g.scaredT = 3;
    f.state = "falling"; f.x = g.x; f.y = g.y; f.vx = p.face * 120; f.vy = 60; f.fallT = 0.4;
    emit(sim, "gull-drop", { kind: f.kind, ambush: p.hidden });
    if (p.hidden) chain(sim, "hide-ambush-gull", {});
    acted = true;
  }
  for (const n of sim.npcs) if (dist(p, n) < 110) {
    n.memory.scratches++;
    bumpAttitude(sim, n, n.kind === "cat" ? -8 : -25, "scratch");
    n.fleeT = 2.5; emit(sim, "npc-scratched", { npc: n.id });
    chain(sim, "scratch-npc", { npc: n.id }); acted = true;
  }
  for (const s of sim.stalls)
    if (!stallClosed(sim, s) && s.tipped === 0 && Math.abs(p.x - s.x) < s.w / 2 + 46 && Math.abs(p.y - s.y) < s.h / 2 + 46) {
      tipStall(sim, s, "scratch"); acted = true;
    }
  if (!acted) { // 抓空氣也算：附近食物被撥動
    const f = nearestLooseFood(sim, p.x, p.y, 130);
    if (f) { f.vx += p.face * 300; f.vy -= 80; emit(sim, "food-batted", { kind: f.kind }); }
  }
  if (p.hidden && acted) p.hidden = false; // 偷襲後暴露
  updateQuests(sim);
  return true;
}
export const verbDash = verbScratch; // 舊 API 相容

export function verbGrabDrop(sim) {
  const p = sim.player;
  if (p.carrying) {
    const f = p.carrying; p.carrying = null;
    f.state = "loose"; f.x = p.x + p.face * 44; f.y = p.y + 10; f.vx = p.face * 130; f.vy = 20;
    emit(sim, "drop", { kind: f.kind }); return true;
  }
  const f = nearestLooseFood(sim, p.x, p.y, 95);
  if (!f) { emit(sim, "verb-miss", { verb: "grab", reason: "no-food" }); return false; }
  f.state = "carried"; p.carrying = f;
  emit(sim, "grab", { kind: f.kind }); return true;
}

// 吃／喝：有食物先吃；沒食物在水邊就喝
export function verbEat(sim) {
  const p = sim.player;
  const f = p.carrying || nearestLooseFood(sim, p.x, p.y, 95);
  if (!f) {
    const water = nearestSpot(sim, ["water"], 130);
    if (water) {
      p.drinks++; p.hunger = clamp(p.hunger - HUNGER.drink, 0, HUNGER.max);
      emit(sim, "drink", { spot: water.id, hunger: p.hunger });
      updateQuests(sim); return true;
    }
    emit(sim, "verb-miss", { verb: "eat", reason: "no-food" }); return false;
  }
  if (p.carrying === f) p.carrying = null;
  sim.foods.splice(sim.foods.indexOf(f), 1);
  const relief = foodRelief(f);
  p.hunger = clamp(p.hunger - relief, 0, HUNGER.max); p.eats++; sim.fame.greedy++;
  emit(sim, "eat", { kind: f.kind, relief, hunger: p.hunger, cooked: f.cooked, chilled: f.chilled });
  if (f.cooked) emit(sim, "eat-cooked", { kind: f.kind });
  if (f.chilled) emit(sim, "eat-chilled", { kind: f.kind });
  if (p.autoMeowWarnT > 0 && p.hunger < HUNGER.autoMeowAt) { // 吃下去，自動叫取消
    p.autoMeowWarnT = 0; emit(sim, "auto-meow-cancelled", {}); chain(sim, "eat-cancels-automeow", {});
  }
  updateQuests(sim);
  return true;
}

// 分享／交易：態度依食物等級漲；朋友會回禮更好的；同類分享加倍
export function verbShare(sim) {
  const p = sim.player;
  const f = p.carrying || nearestLooseFood(sim, p.x, p.y, 110);
  if (!f) { emit(sim, "verb-miss", { verb: "share", reason: "no-food" }); return false; }
  let npc = null, bd = 200;
  for (const n of sim.npcs) { const d = dist(p, n); if (d < bd) { bd = d; npc = n; } }
  if (!npc) { emit(sim, "verb-miss", { verb: "share", reason: "no-npc" }); return false; }
  if (p.carrying === f) p.carrying = null;
  sim.foods.splice(sim.foods.indexOf(f), 1);
  const relief = foodRelief(f);
  let gain = relief >= HUNGER.feast ? 30 : relief >= HUNGER.standard ? 20 : 10;
  if (npc.kind === "cat") gain = Math.round(gain * 1.5);
  // 經濟連動：貴的食物分享更值錢（找最近賣這款的攤定價，倍率與增益都夾上下限）
  let priceMul = 1, pd = 650;
  for (const st of sim.stalls) if (st.foods.includes(f.kind)) {
    const d = dist(p, st); if (d < pd) { pd = d; priceMul = stallPrice(sim, st); }
  }
  gain = clamp(Math.round(gain * clamp(priceMul, 0.7, 1.6)), 5, 45);
  npc.memory.shares++;
  bumpAttitude(sim, npc, gain, "share");
  npc.hopT = 0.8; p.shares++; sim.fame.kind += gain;
  emit(sim, "share", { npc: npc.id, kind: f.kind, gain, attitude: npc.attitude });
  // 連動：態度夠高→交易回禮（標準餐）；老闆朋友→攤位補滿+送飯
  if (npc.attitude >= 30 && npc.giftCd <= 0) {
    npc.giftCd = 35;
    spawnFood(sim, "can", npc.x, npc.y, (p.x - npc.x) * 1.5, (p.y - npc.y) * 1.5 - 60);
    emit(sim, "return-gift", { npc: npc.id }); chain(sim, "share-trade", { npc: npc.id });
  }
  for (const s of sim.stalls) if (s.owner === npc.id && npc.attitude >= 30 && s.stock < 6) {
    s.stock = 8; emit(sim, "stall-restocked", { stall: s.id }); chain(sim, "share-restock", { stall: s.id });
  }
  updateQuests(sim);
  return true;
}

// 躲／爬／休息：在躲藏點躲、在高處爬、在休息點睡（回家睡＝結局）
export function verbHide(sim) {
  const p = sim.player;
  if (p.hidden || p.climbing) {
    p.hidden = false; p.climbing = false; emit(sim, "unhide", {}); return true;
  }
  const climb = nearestSpot(sim, ["climb"], 130);
  if (climb) {
    p.climbing = true; p.hidden = true;
    emit(sim, "climb", { spot: climb.id }); chain(sim, "climb-view", { spot: climb.id });
    return true;
  }
  const rest = nearestSpot(sim, ["rest"], 130);
  if (rest) {
    p.rests++; p.hidden = true;
    p.hunger = clamp(p.hunger + 5, 0, HUNGER.max); // 睡覺時間照走
    p.autoMeowCd = Math.max(p.autoMeowCd, 10);
    emit(sim, "rest", { spot: rest.id, home: !!rest.home });
    if (rest.home && sim.questsDone.has("q5-feed") && !sim.ending) finishDay(sim);
    updateQuests(sim); return true;
  }
  const hide = nearestSpot(sim, ["hide"], 140) ||
    (sim.boxes.some((b) => dist(p, b) < 110) ? { id: "box" } : null);
  if (hide) { p.hidden = true; emit(sim, "hide", { spot: hide.id }); return true; }
  // 不在點上：原地趴下（效果弱，管理員近了還是看得到）
  p.hidden = true; emit(sim, "crouch", {}); return true;
}

// 歪頭：模糊線索＋代價（移動變慢、25% 誤判方向）。白內障靠聲音氣味，不變超能力。
const DIRS = ["右邊", "右下", "下面", "左下", "左邊", "左上", "上面", "右上"];
export function verbTilt(sim) {
  const p = sim.player;
  if (p.tiltT > 0) { emit(sim, "verb-miss", { verb: "tilt", reason: "cooldown" }); return false; }
  p.tiltT = 1.2; p.tilts++;
  // 找最近的「有意義的東西」：食物/水/休息/危險
  const cands = [];
  const f = nearestLooseFood(sim, p.x, p.y, 9999);
  if (f) cands.push({ x: f.x, y: f.y, kind: "food", label: "香味" });
  for (const s of SPOTS) if (s.kind === "water") cands.push({ x: s.x, y: s.y, kind: "water", label: "水聲" });
  for (const s of SPOTS) if (s.kind === "rest") cands.push({ x: s.x, y: s.y, kind: "rest", label: "紙箱味" });
  if (sim.keeper.state === "chase" || sim.keeper.state === "investigate")
    cands.push({ x: sim.keeper.x, y: sim.keeper.y, kind: "danger", label: "腳步聲" });
  cands.sort((a, b) => dist(p, a) - dist(p, b));
  // 餓的時候鼻子先找食物；危險近的時候先聽危險
  let pick = cands[0];
  if (p.hunger >= 70) pick = cands.find((c) => c.kind === "food") || pick;
  const danger = cands.find((c) => c.kind === "danger");
  if (danger && dist(p, danger) < 420) pick = danger;
  if (!pick) { emit(sim, "tilt", { clue: null }); updateQuests(sim); return true; }
  const ang = Math.atan2(pick.y - p.y, pick.x - p.x);
  let idx = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
  const misjudged = sim.rng() < 0.25;
  if (misjudged) idx = (idx + (sim.rng() < 0.5 ? 1 : 7)) % 8; // 誤判：偏一個方向
  const d = dist(p, pick);
  const clue = { kind: pick.kind, label: pick.label, dir: DIRS[idx],
    near: d < 320 ? "很近" : d < 750 ? "有點遠" : "很遠", misjudged };
  emit(sim, "tilt", { clue });
  updateQuests(sim);
  return true;
}
// 聲音/氣味方向字幕（白內障輔助）：只給方向+種類，不給精確位置
export function senseClues(sim) {
  const p = sim.player, out = [];
  const radius = sim.env.weather === "rain" ? 450 : 900; // 雨天氣味被沖淡
  const push = (x, y, label) => {
    const d = Math.hypot(x - p.x, y - p.y);
    if (d < 130 || d > radius) return;
    const ang = Math.atan2(y - p.y, x - p.x);
    const idx = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
    out.push({ label, dir: DIRS[idx], d });
  };
  const f = nearestLooseFood(sim, p.x, p.y, radius);
  if (f) push(f.x, f.y, "食物香");
  for (const s of sim.stalls) if (!stallClosed(sim, s) && s.stock > 0) push(s.x, s.y, s.name + "的味道");
  if (sim.keeper.state === "chase") push(sim.keeper.x, sim.keeper.y, "管理員腳步");
  return out.sort((a, b) => a.d - b.d).slice(0, 2);
}

// ---------- 世界步進 ----------
export function step(sim, dt) {
  sim.t += dt;
  const p = sim.player;
  const sdt = dt * sim.timeScale; // 飢餓/自動叫走真實時間軸（可加速測試）
  p.meowCd = Math.max(0, p.meowCd - dt); p.scratchCd = Math.max(0, p.scratchCd - dt);
  p.hurtCd = Math.max(0, p.hurtCd - dt); p.tiltT = Math.max(0, p.tiltT - dt);
  sim.noise = Math.max(0, sim.noise - dt * 0.35);

  // 環境步進：1 真實秒 = 1 遊戲分鐘；天氣每 75–120 秒（步進時間）決定性轉換
  sim.env.clockMin += dt;
  if (sim.env.clockMin >= 1440) { sim.env.clockMin -= 1440; sim.day++; emit(sim, "day-change", { day: sim.day }); }
  const newPhase = phaseForClock(sim.env.clockMin);
  if (newPhase !== sim.env.phase) {
    const prev = sim.env.phase; sim.env.phase = newPhase;
    emit(sim, "phase-change", { phase: newPhase }); applyEnv(sim, prev);
  }
  sim.weatherT -= dt;
  if (sim.weatherT <= 0) {
    const others = WEATHERS.filter((w) => w !== sim.env.weather);
    sim.env.weather = others[Math.floor(sim.rng() * others.length)];
    if (sim.env.weather === "wind") sim.windAng = sim.rng() * Math.PI * 2;
    sim.weatherT = 75 + sim.rng() * 45;
    emit(sim, "weather-change", { weather: sim.env.weather }); applyEnv(sim);
  }
  for (const st of sim.stalls) { st.closed = sim.env.phase === "night" && st.zone === "market"; stallPrice(sim, st); }
  // 態度緩慢回歸基準（每真實分鐘靠 1）；朋友（>=30）記得你，不跌破 30
  sim._regressT += dt;
  while (sim._regressT >= 60) {
    sim._regressT -= 60;
    for (const n of sim.npcs) {
      const floor = n.attitude >= 30 ? Math.max(n.baseline, 30) : n.baseline;
      if (n.attitude > floor) n.attitude = Math.max(floor, n.attitude - 1);
      else if (n.attitude < n.baseline) n.attitude = Math.min(n.baseline, n.attitude + 1);
    }
  }
  // 小遊戲節點走近提示（節流：進範圍只發一次，離開才重置）
  const nearNode = nearestGameNode(sim);
  if ((nearNode?.id || null) !== sim._nearNodeId) {
    sim._nearNodeId = nearNode?.id || null;
    if (nearNode) emit(sim, "game-node-near", { id: nearNode.id });
  }

  // 飢餓數學：+1.2/真實分鐘
  p.hunger = clamp(p.hunger + (HUNGER.perMinute / 60) * sdt, 0, HUNGER.max);
  // 自動叫：飢餓≥80 → 4 秒預警 → 自動大叫 → 45 秒冷卻（吃/躲可改變結果）
  p.autoMeowCd = Math.max(0, p.autoMeowCd - sdt);
  if (p.hunger >= HUNGER.autoMeowAt && p.autoMeowCd <= 0 && p.autoMeowWarnT <= 0) {
    p.autoMeowWarnT = HUNGER.autoMeowWarnSec;
    emit(sim, "auto-meow-warn", { sec: HUNGER.autoMeowWarnSec });
  }
  if (p.autoMeowWarnT > 0) {
    p.autoMeowWarnT -= sdt;
    if (p.hunger < HUNGER.autoMeowAt) { p.autoMeowWarnT = 0; emit(sim, "auto-meow-cancelled", {}); }
    else if (p.autoMeowWarnT <= 0) {
      p.autoMeowWarnT = 0; p.autoMeowCd = HUNGER.autoMeowCooldownSec;
      doMeow(sim, true);
    }
  }
  // 餓昏＝失敗回復：醒在紙箱窩，飢餓 70，叼著的掉了，天數+1（不刪檔、不鎖死）
  if (p.hunger >= HUNGER.max) {
    p.hunger = 70; sim.day++;
    if (p.carrying) { p.carrying.state = "loose"; p.carrying.x = p.x; p.carrying.y = p.y; p.carrying = null; }
    p.x = 300; p.y = 440; p.hidden = false; p.climbing = false;
    emit(sim, "fainted", { day: sim.day }); chain(sim, "faint-recover", {});
  }

  // 移動（歪頭/躲藏有代價：變慢；抓的時候小衝）
  let mx = sim.input.mx, my = sim.input.my;
  const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
  if ((p.hidden || p.climbing) && ml > 0.25) { p.hidden = false; p.climbing = false; emit(sim, "unhide", {}); }
  let speed = 300;
  if (p.tiltT > 0) speed *= 0.45; // 歪頭看世界，走不快
  if (p.dashT > 0) { p.dashT -= dt; speed = 620; if (ml < 0.1) { mx = p.face; my = 0; } }
  p.vx = mx * speed; p.vy = my * speed;
  if (Math.abs(mx) > 0.1) p.face = mx > 0 ? 1 : -1;
  p.x += p.vx * dt; p.y += p.vy * dt;
  for (const b of sim.boxes) { // 推箱子（可堵管理員）
    const d = dist(p, b), min = p.r + b.r;
    if (d < min && d > 0.01) {
      const push = min - d, ox = b.x, oy = b.y;
      b.x += ((b.x - p.x) / d) * push * 1.6; b.y += ((b.y - p.y) / d) * push * 1.6;
      collideCircle(sim, b, false);
      if (Math.hypot(b.x - ox, b.y - oy) > 0.5) emit(sim, "push-box", { box: b.id });
      if (b.inside) {
        const kind = b.inside; b.inside = null;
        spawnFood(sim, kind, b.x, b.y - 20, (sim.rng() * 2 - 1) * 160, -140);
        emit(sim, "box-food", { kind });
      }
    }
  }
  collideCircle(sim, p);
  if (p.carrying) { p.carrying.x = p.x + p.face * 34; p.carrying.y = p.y - 34; }
  const zone = ZONES.find((z) => p.x >= z.rect.x && p.x < z.rect.x + z.rect.w && p.y >= z.rect.y && p.y < z.rect.y + z.rect.h);
  if (zone && zone.id !== p.zone) {
    p.zone = zone.id; sim.visited.add(zone.id);
    emit(sim, "zone-enter", { zone: zone.id }); updateQuests(sim);
  }

  // 食物物理＋烤架/冰桶連鎖
  for (const f of [...sim.foods]) {
    f.age += dt;
    if (f.state === "falling") {
      f.fallT -= dt; f.x += f.vx * dt; f.y += f.vy * dt;
      if (f.fallT <= 0) {
        f.state = "loose"; f.vx *= 0.3; f.vy *= 0.3;
        for (const n of sim.npcs) if (dist(f, n) < 52) {
          n.hopT = 0.7; bumpAttitude(sim, n, -10, "hit");
          emit(sim, "food-hit-npc", { npc: n.id, kind: f.kind });
          chain(sim, "gull-drop-hit", { npc: n.id });
        }
      }
      continue;
    }
    if (f.state !== "loose") continue;
    if (sim.env.weather === "wind") { // 風把散落食物吹走
      f.vx += Math.cos(sim.windAng) * 150 * dt; f.vy += Math.sin(sim.windAng) * 150 * dt;
    }
    f.x += f.vx * dt; f.y += f.vy * dt;
    f.vx *= Math.pow(0.12, dt); f.vy *= Math.pow(0.12, dt);
    f.x = clamp(f.x, 24, WORLD.w - 24); f.y = clamp(f.y, 24, 1840);
    if (Math.hypot(f.vx, f.vy) < 60) for (const s of sim.stalls) {
      if (Math.abs(f.x - s.x) < s.w / 2 && Math.abs(f.y - s.y) < s.h / 2 + 26) {
        if (s.grill && !f.cooked) {
          f.cookT += dt;
          if (f.cookT > 1.6) {
            f.cooked = true; emit(sim, "cooked", { kind: f.kind }); chain(sim, "grill-cook", {});
            for (const n of sim.npcs) if (dist(n, f) < 560) { n.tx = f.x; n.ty = f.y + 100; n.wanderT = 4; }
          }
        }
        if (s.ice && !f.chilled) { f.chilled = true; emit(sim, "chilled", { kind: f.kind }); chain(sim, "ice-chill", {}); }
      }
    }
  }
  for (const s of sim.stalls) {
    s.giftCd = Math.max(0, s.giftCd - dt);
    if (s.tipped > 0) { s.repairT -= dt; if (s.repairT <= 0) { s.tipped = 0; s.stock = Math.max(s.stock, 4); emit(sim, "stall-repaired", { stall: s.id }); } }
    // 朋友老闆偶爾在攤邊留一份（態度改變世界）
    if (s.owner && attitude(sim, s.owner) >= 40 && s.giftCd <= 0 && s.stock > 0 && sim.rng() < dt / 30) {
      s.giftCd = 40; s.stock--;
      spawnFood(sim, s.foods[0], s.x, s.y + s.h / 2 + 46, 0, 30);
      emit(sim, "tribute", { stall: s.id }); chain(sim, "friend-tribute", { stall: s.id });
    }
  }

  // NPC：閒逛/逃跑/態度慢慢回穩（記仇也記恩，但會淡）
  for (const n of sim.npcs) {
    n.hopT = Math.max(0, n.hopT - dt); n.fleeT = Math.max(0, n.fleeT - dt);
    n.giftCd = Math.max(0, n.giftCd - dt); n.wanderT -= dt;
    const anchor = npcAnchor(n, sim.env.phase);
    if (n.fleeT > 0) { n.tx = n.x + (n.x - p.x) * 2; n.ty = n.y + (n.y - p.y) * 2; }
    else if (n.wanderT <= 0) {
      n.wanderT = 2.5 + sim.rng() * 3;
      n.tx = anchor.x + (sim.rng() * 2 - 1) * 200; n.ty = anchor.y + (sim.rng() * 2 - 1) * 160;
    }
    // 夜裡釣客/流浪貓活躍：靠近就可能主動送飯（機率比白天高，態度門檻低）
    if (sim.env.phase === "night" && (n.id === "fisher" || n.id === "straycat")
        && n.giftCd <= 0 && n.attitude >= 0 && dist(p, n) < 560 && sim.rng() < dt / 18) {
      n.giftCd = 45;
      const kind = n.kind === "cat" ? "fish" : "can";
      spawnFood(sim, kind, n.x, n.y, (p.x - n.x) * 1.4, (p.y - n.y) * 1.4 - 50);
      emit(sim, "npc-gift", { npc: n.id, kind, night: true }); chain(sim, "night-gift", { npc: n.id });
    }
    const d = Math.hypot(n.tx - n.x, n.ty - n.y);
    if (d > 14) {
      const sp = n.fleeT > 0 ? 210 : Math.hypot(anchor.x - n.x, anchor.y - n.y) > 300 ? 135 : 72;
      n.x += ((n.tx - n.x) / d) * sp * dt; n.y += ((n.ty - n.y) / d) * sp * dt;
      collideCircle(sim, n);
    }
  }
  // 海鷗搶食
  for (const g of sim.gulls) {
    g.diveCd -= dt; g.scaredT = Math.max(0, g.scaredT - dt);
    if (sim.env.weather === "rain" && g.state === "dive") { g.state = "circle"; g.diveCd = 2; g.target = null; }
    if (g.state === "circle" || g.state === "flee") {
      g.ang += dt * (g.state === "flee" ? 2.2 : 0.9) * (sim.env.weather === "wind" ? 1.6 : 1);
      const R = g.state === "flee" ? 340 : 200;
      const tx = g.cx + Math.cos(g.ang) * R, ty = g.cy + Math.sin(g.ang) * R * 0.6;
      g.x += (tx - g.x) * Math.min(1, dt * 2.2); g.y += (ty - g.y) * Math.min(1, dt * 2.2);
      if (g.state === "flee" && g.scaredT <= 0) g.state = "circle";
      if (g.state === "circle" && g.diveCd <= 0 && !g.carrying && sim.env.weather !== "rain") {
        const f = sim.foods.filter((x) => x.state === "loose" && !x.protected)
          .sort((a, b) => dist(g, a) - dist(g, b))[0];
        if (f && dist(g, f) < 640 && Math.hypot(f.vx, f.vy) < 80) { g.state = "dive"; g.target = f; }
        else g.diveCd = 1.5;
      }
    } else if (g.state === "dive") {
      const f = g.target;
      if (!f || f.state !== "loose") { g.state = "circle"; g.diveCd = 2; }
      else {
        const d = dist(g, f), sp = (sim.env.weather === "wind" ? 580 : 440) * dt;
        g.x += ((f.x - g.x) / Math.max(1, d)) * sp; g.y += ((f.y - g.y) / Math.max(1, d)) * sp;
        if (d < 30) { f.state = "gull"; g.carrying = f; g.state = "carry"; emit(sim, "gull-grab", { kind: f.kind }); }
      }
    } else if (g.state === "carry") {
      g.ang += dt * 1.4;
      const tx = 1650 + Math.cos(g.ang) * 170, ty = 980 + Math.sin(g.ang) * 90;
      g.x += (tx - g.x) * Math.min(1, dt * 1.4); g.y += (ty - g.y) * Math.min(1, dt * 1.4);
      if (g.carrying) { g.carrying.x = g.x; g.carrying.y = g.y + 18; }
      if (Math.hypot(tx - g.x, ty - g.y) < 60 && g.carrying) {
        sim.foods.splice(sim.foods.indexOf(g.carrying), 1); g.carrying = null;
        emit(sim, "gull-ate", {}); g.state = "circle"; g.diveCd = 5;
      }
    }
  }
  // 管理員：巡邏→查吵→追貓（躲著看不到）；被箱子堵住放棄；抓到＝丟回巷口（失敗回復）
  const k = sim.keeper;
  k.coolT = Math.max(0, k.coolT - dt);
  const dp = dist(k, p);
  const canSee = !p.hidden && dp < (sim.env.phase === "night" ? 260 : 460);
  if (k.state === "patrol" && canSee && sim.noise >= 5) { k.state = "chase"; k.chaseT = 0; emit(sim, "keeper-chase", {}); }
  if (k.state === "investigate") {
    if (canSee && dp < (sim.env.phase === "night" ? 220 : 380)) { k.state = "chase"; k.chaseT = 0; emit(sim, "keeper-chase", {}); }
    else if (Math.hypot(k.tx - k.x, k.ty - k.y) < 50) { k.state = "patrol"; sim.noise = Math.min(sim.noise, 3); }
  }
  if (k.state === "chase") {
    k.chaseT += dt;
    if (p.hidden && dp > 150) { // 躲成功
      k.state = "patrol"; k.coolT = 4; sim.noise = 0;
      emit(sim, "keeper-escaped", {}); chain(sim, "hide-escape-keeper", {}); updateQuests(sim);
    } else if (k.chaseT > 14) { k.state = "patrol"; k.coolT = 4; sim.noise = 0; emit(sim, "keeper-gaveup", {}); }
  }
  let ktx = k.tx, kty = k.ty;
  if (k.state === "chase") { ktx = p.x; kty = p.y; }
  if (k.state === "patrol" && Math.hypot(ktx - k.x, kty - k.y) < 50) {
    k.tx = 1050 + sim.rng() * 1100; k.ty = 180 + sim.rng() * 1100;
  }
  const kd = Math.hypot(ktx - k.x, kty - k.y);
  if (kd > 10 && k.coolT <= 0) {
    const sp = (k.state === "chase" ? 252 : 128) * (sim.env.weather === "rain" ? 0.72 : 1) * dt;
    k.x += ((ktx - k.x) / kd) * sp; k.y += ((kty - k.y) / kd) * sp;
    collideCircle(sim, k); // 箱子/攤位擋得住他
  }
  k.progT += dt;
  if (k.progT > 1) {
    const moved = Math.hypot(k.x - k.lastX, k.y - k.lastY);
    if ((k.state === "chase" || k.state === "investigate") && moved < 24 && dp > 110) {
      emit(sim, "keeper-blocked", { moved: Math.round(moved) });
      chain(sim, "box-blocks-keeper", {});
      k.state = "patrol"; k.coolT = 3; sim.noise = 0; updateQuests(sim);
    }
    k.lastX = k.x; k.lastY = k.y; k.progT = 0;
  }
  if (dp < k.r + p.r - 4 && p.hurtCd <= 0 && !p.hidden) {
    p.hurtCd = 2.5; p.hunger = clamp(p.hunger + 8, 0, HUNGER.max);
    if (p.carrying) { p.carrying.state = "loose"; p.carrying.x = p.x; p.carrying.y = p.y; p.carrying = null; }
    p.x = SPAWN.x; p.y = SPAWN.y; sim.noise = 0; k.state = "patrol"; k.coolT = 5;
    for (const n of sim.npcs) if (dist(n, k) < 420) bumpAttitude(sim, n, -3, "caught");
    emit(sim, "caught", { hunger: p.hunger }); chain(sim, "caught-recover", {});
  }
  return sim;
}

// ---------- 存檔（delta：只存跟種子世界不同的狀態，帶版本） ----------
export function serialize(sim) {
  const p = sim.player;
  return JSON.stringify({
    v: SAVE_VERSION, seed: sim.seed, t: +sim.t.toFixed(2), day: sim.day,
    player: { x: Math.round(p.x), y: Math.round(p.y), hunger: +p.hunger.toFixed(2),
      eats: p.eats, shares: p.shares, meows: p.meows, drinks: p.drinks, rests: p.rests, tilts: p.tilts },
    fame: sim.fame, visited: [...sim.visited],
    env: { clockMin: +sim.env.clockMin.toFixed(2), phase: sim.env.phase, weather: sim.env.weather },
    questsDone: [...sim.questsDone], sideDone: [...sim.sideDone], ending: sim.ending,
    npcs: sim.npcs.map((n) => ({ id: n.id, attitude: n.attitude, x: Math.round(n.x), y: Math.round(n.y), memory: { ...n.memory } })),
    stalls: sim.stalls.map((s) => ({ id: s.id, stock: s.stock })),
    boxes: sim.boxes.map((b) => ({ x: Math.round(b.x), y: Math.round(b.y), inside: b.inside })),
    counters: sim.counters,
  });
}
export function deserialize(json) {
  const d = JSON.parse(json);
  if (d.v !== SAVE_VERSION && d.v !== 3) throw new Error("save version mismatch: " + d.v);
  const sim = createSim(d.seed);
  // v3 遷移：env/memory 補預設（createSim 已給）；v4 還原 env，phase 由 clockMin 推導校正
  if (d.env) {
    sim.env.clockMin = d.env.clockMin;
    sim.env.weather = WEATHERS.includes(d.env.weather) ? d.env.weather : "sunny";
    sim.env.phase = phaseForClock(sim.env.clockMin);
  }
  sim.t = d.t; sim.day = d.day; sim.fame = d.fame; sim.ending = d.ending;
  Object.assign(sim.player, d.player);
  sim.visited = new Set(d.visited);
  sim.questsDone = new Set(d.questsDone); sim.sideDone = new Set(d.sideDone);
  for (const sn of d.npcs) {
    const n = sim.npcs.find((x) => x.id === sn.id); if (!n) continue;
    const { memory, ...rest } = sn;
    Object.assign(n, rest);
    n.memory = { shares: 0, scratches: 0, meows: 0, ...(memory || {}) };
  }
  for (const ss of d.stalls) { const s = sim.stalls.find((x) => x.id === ss.id); if (s) s.stock = ss.stock; }
  d.boxes.forEach((sb, i) => { if (sim.boxes[i]) Object.assign(sim.boxes[i], sb); });
  sim.counters = d.counters || {};
  applyEnv(sim);
  sim.events = [];
  return sim;
}
export function layoutHash(sim) {
  const parts = sim.stalls.map((s) => `${s.id}:${s.x.toFixed(1)},${s.y.toFixed(1)},${s.hue}`).join("|")
    + sim.npcs.map((n) => `${n.id}:${n.home.x},${n.home.y}`).join("|");
  let h = 2166136261 >>> 0;
  for (let i = 0; i < parts.length; i++) { h ^= parts.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}
