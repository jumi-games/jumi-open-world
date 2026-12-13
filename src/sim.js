// 焗米大世界 — 垂直切片模擬核心（純邏輯，無 DOM）
// 三區相連自由逛：屋頂／夜市／漁港。玩家動詞簡單，世界連鎖複雜。
// 決定性：同種子 + 同輸入序列 = 同世界（存檔/分享/重播/bot 測試的地基）。
import { makeRng } from "./worldgen.js";

export const WORLD = { w: 2400, h: 1600 };
export const ZONES = [
  { id: "rooftop", name: "屋頂", rect: { x: 0, y: 0, w: 1020, h: 640 }, landmark: { kind: "watertower", name: "水塔", x: 310, y: 230, r: 74 } },
  { id: "night-market", name: "夜市", rect: { x: 0, y: 640, w: 1320, h: 960 }, landmark: { kind: "lantern", name: "大燈籠", x: 500, y: 1080, r: 66 } },
  { id: "fishing-port", name: "漁港", rect: { x: 1320, y: 0, w: 1080, h: 1600 }, landmark: { kind: "lighthouse", name: "燈塔", x: 2030, y: 320, r: 70 } },
];
export const SPAWN = { x: 1090, y: 780 };

const FOOD_KINDS = {
  fish: { sprite: "food2-fish", value: 1 }, salmon: { sprite: "food3-salmon", value: 1 },
  chicken: { sprite: "food2-chicken", value: 1 }, corn: { sprite: "food3-sausage", value: 1 },
  bubbletea: { sprite: "food2-bubbletea", value: 1 }, can: { sprite: "food2-can", value: 1 },
  shrimp: { sprite: "food3-shrimp", value: 1 }, oyster: { sprite: "food5-oyster", value: 1 },
  stinkytofu: { sprite: "food5-stinkytofu", value: 1 }, wheelcake: { sprite: "food5-wheelcake", value: 1 },
  watermelon: { sprite: "food3-watermelon", value: 1 },
};

// 攤位錨點（種子只抖動位置/食物/配色，結構保證可達與連鎖可發生）
const STALL_DEFS = [
  { id: "roof-boxhouse", zone: "rooftop", name: "紙箱豪宅", x: 640, y: 300, foods: ["fish"], closed: true, owner: "grandma", opens: "boxhouse" },
  { id: "roof-pigeon", zone: "rooftop", name: "鴿子食堂", x: 480, y: 470, foods: ["corn", "wheelcake"] },
  { id: "roof-laundry", zone: "rooftop", name: "曬衣場", x: 170, y: 480, foods: ["fish", "can"] },
  { id: "mkt-chicken", zone: "night-market", name: "鹽酥雞攤", x: 330, y: 860, foods: ["chicken", "stinkytofu"], owner: "boss" },
  { id: "mkt-tea", zone: "night-market", name: "珍奶攤", x: 760, y: 830, foods: ["bubbletea", "wheelcake"] },
  { id: "mkt-grill", zone: "night-market", name: "烤玉米攤", x: 300, y: 1330, foods: ["corn", "shrimp"], grill: true },
  { id: "mkt-shutter", zone: "night-market", name: "鐵門攤", x: 900, y: 1180, foods: ["chicken", "bubbletea", "wheelcake"], closed: true, owner: "boss", opens: "stall" },
  { id: "mkt-tofu", zone: "night-market", name: "臭豆腐攤", x: 1080, y: 1420, foods: ["stinkytofu", "corn"] },
  { id: "port-fish", zone: "fishing-port", name: "魚攤", x: 1620, y: 620, foods: ["fish", "salmon", "shrimp"], owner: "captain" },
  { id: "port-ice", zone: "fishing-port", name: "冰庫", x: 1860, y: 980, foods: ["salmon", "oyster"], ice: true },
  { id: "port-dock", zone: "fishing-port", name: "碼頭攤", x: 2050, y: 1300, foods: ["oyster", "shrimp", "watermelon"] },
  { id: "port-can", zone: "fishing-port", name: "罐頭小舖", x: 1520, y: 1180, foods: ["can", "fish"] },
];
const NPC_DEFS = [
  { id: "grandma", name: "屋頂阿嬤", sprite: "customer-rabbit", x: 700, y: 430, zone: "rooftop" },
  { id: "pigeonboss", name: "老鴿子", sprite: "customer-penguin", x: 420, y: 360, zone: "rooftop" },
  { id: "boss", name: "鹽酥雞老闆", sprite: "customer-pig", x: 430, y: 960, zone: "night-market" },
  { id: "chief", name: "里長", sprite: "customer-dog", x: 860, y: 1000, zone: "night-market" },
  { id: "captain", name: "船長", sprite: "customer-dog", x: 1720, y: 760, zone: "fishing-port" },
  { id: "gullboss", name: "海鷗幫老大", sprite: "customer-penguin", x: 1960, y: 1120, zone: "fishing-port" },
  { id: "uncle", name: "夾娃娃機大叔", sprite: "customer-rabbit", x: 620, y: 1280, zone: "night-market" },
];

let UID = 1;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function createSim(seedStr) {
  const seed = String(seedStr ?? "jumi001");
  const rng = makeRng("slice:" + seed);
  const jit = (n) => (rng() * 2 - 1) * n;

  const sim = {
    seed, rng, t: 0, events: [], chains: new Set(), counters: {},
    player: { x: SPAWN.x, y: SPAWN.y, vx: 0, vy: 0, r: 30, face: 1, belly: 0, carrying: null,
      meowCd: 0, dashCd: 0, dashT: 0, hurtCd: 0, shares: 0, eats: 0, meows: 0, zone: null },
    fame: { noisy: 0, kind: 0, greedy: 0 }, rumor: 0,
    gateOpen: false, boxhouseOpen: false,
    stalls: [], npcs: [], gulls: [], foods: [], boxes: [], vacuum: null,
    input: { mx: 0, my: 0 },
  };

  for (const d of STALL_DEFS) {
    sim.stalls.push({ ...d, x: d.x + jit(36), y: d.y + jit(28), w: 150, h: 96,
      stock: 6, tipped: 0, repairT: 0, hue: Math.floor(rng() * 360), tributeCd: 0 });
  }
  for (const d of NPC_DEFS) {
    sim.npcs.push({ ...d, x: d.x + jit(50), y: d.y + jit(50), r: 26, vx: 0, vy: 0,
      favor: 0, rumor: 0, hopT: 0, wanderT: rng() * 3, tx: d.x, ty: d.y, home: { x: d.x, y: d.y } });
  }
  for (let i = 0; i < 5; i++) {
    sim.gulls.push({ id: "gull" + i, x: 1500 + rng() * 700, y: 300 + rng() * 900, r: 22,
      state: "circle", cx: 1700 + rng() * 400, cy: 500 + rng() * 700, ang: rng() * 6.28,
      carrying: null, diveCd: 2 + rng() * 4, tx: 0, ty: 0, scaredT: 0 });
  }
  const boxSpots = [[SPAWN.x - 130, SPAWN.y + 40, "fish"], [560, 700], [980, 520], [1450, 900], [700, 1480], [1880, 560]];
  for (const [x, y, inside] of boxSpots) sim.boxes.push({ id: "box" + UID++, x, y, r: 34, inside: inside || null, vx: 0, vy: 0 });
  sim.vacuum = { x: 620, y: 1520, r: 34, state: "patrol", tx: 620, ty: 1100, stuckT: 0, coolT: 0, lastX: 620, lastY: 1520, progT: 0 };
  // 出生旁先放一口魚乾：3-10 秒吃到第一口，不用讀字
  const firstFish = spawnFood(sim, "fish", SPAWN.x - 190, SPAWN.y + 90, 0, 0);
  firstFish.protected = true; // 第一口不准海鷗搶，10 秒內要吃到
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
    state: "loose", cooked: !!opts.cooked, chilled: !!opts.chilled, cookT: 0, age: 0, born: sim.t };
  sim.foods.push(f);
  if (sim.foods.length > 70) sim.foods.splice(0, sim.foods.length - 70);
  return f;
}
const foodValue = (f) => FOOD_KINDS[f.kind].value + (f.cooked || f.chilled ? 1 : 0);

// 靜態障礙（導航/碰撞共用）：攤位、地標、水域、柵欄（捷徑門關閉時）
export function staticObstacles(sim) {
  const obs = [];
  for (const s of sim.stalls) obs.push({ x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h, kind: "stall", id: s.id });
  for (const z of ZONES) { const L = z.landmark; obs.push({ x: L.x - L.r * 0.55, y: L.y - L.r * 0.55, w: L.r * 1.1, h: L.r * 1.1, kind: "landmark", id: L.kind }); }
  obs.push({ x: 2190, y: 0, w: 210, h: WORLD.h, kind: "water" }); // 漁港水域
  // 屋頂↔漁港捷徑柵欄：門沒開也能繞廣場走，永遠不是線性鎖
  obs.push({ x: 1306, y: 0, w: 28, h: 370, kind: "fence" });
  obs.push({ x: 1306, y: 480, w: 28, h: 170, kind: "fence" });
  if (!sim.gateOpen) obs.push({ x: 1306, y: 370, w: 28, h: 110, kind: "gate" });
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

// ---------- 玩家動詞 ----------
export function verbMeow(sim) {
  const p = sim.player;
  if (p.meowCd > 0) return false;
  p.meowCd = 1.1; p.meows++;
  const amp = p.belly >= 5;
  const radius = amp ? 380 : 240;
  sim.fame.noisy++;
  emit(sim, "meow", { radius, amp });
  if (amp) chain(sim, "belly-amp-meow", { radius });
  let tipped = 0;
  for (const s of sim.stalls) {
    if (s.closed || s.tipped > 0) continue;
    if (dist(p, s) < radius + 60) { tipStall(sim, s, "meow"); tipped++; }
  }
  for (const g of sim.gulls) {
    if (dist(p, g) < radius) {
      g.scaredT = 2.5; g.state = "flee";
      if (g.carrying) { // 連鎖1：喵嚇海鷗 → 食物掉下 → 砸中 NPC → 傳聞
        const f = g.carrying; g.carrying = null;
        f.state = "falling"; f.x = g.x; f.y = g.y; f.vx = (sim.rng() * 2 - 1) * 60; f.vy = 40; f.fallT = 0.55;
        emit(sim, "gull-drop", { kind: f.kind });
      }
    }
  }
  for (const n of sim.npcs) if (dist(p, n) < radius) { n.hopT = 0.5; witness(sim, n, "meow"); }
  for (const f of sim.foods) if (f.state === "loose" && dist(p, f) < radius * 0.7) {
    const d = Math.max(30, dist(p, f)); f.vx += ((f.x - p.x) / d) * 260; f.vy += ((f.y - p.y) / d) * 260;
  }
  return true;
}
function tipStall(sim, s, cause) {
  s.tipped = 1; s.repairT = 14;
  const n = Math.min(s.stock, 3); s.stock -= n;
  for (let i = 0; i < n; i++) {
    const kind = s.foods[Math.floor(sim.rng() * s.foods.length)];
    const a = sim.rng() * Math.PI * 2, sp = 240 + sim.rng() * 260;
    spawnFood(sim, kind, s.x, s.y + 40, Math.cos(a) * sp, Math.abs(Math.sin(a)) * sp * 0.7 + 60);
  }
  emit(sim, "stall-tipped", { stall: s.id, cause, foods: n });
  for (const npc of sim.npcs) if (dist(npc, s) < 420) witness(sim, npc, "wreck");
}
function witness(sim, npc, what) {
  if (what === "wreck" && npc.rumor < 3) {
    npc.rumor++; sim.rumor = Math.max(sim.rumor, npc.rumor);
    emit(sim, "rumor", { npc: npc.id, level: npc.rumor });
    // 連鎖：傳聞夠響 → 攤商自己送飯（tribute），吵也是生產力
    if (sim.rumor >= 2) for (const s of sim.stalls) {
      if (!s.closed && s.tributeCd <= 0 && s.stock > 0) {
        s.tributeCd = 45; s.stock--;
        spawnFood(sim, s.foods[0], s.x, s.y + s.h / 2 + 46, 0, 30);
        emit(sim, "tribute", { stall: s.id });
        chain(sim, "rumor-tribute", { stall: s.id });
      }
    }
  }
}
export function verbDash(sim) {
  const p = sim.player;
  if (p.dashCd > 0) return false;
  p.dashCd = 0.85; p.dashT = 0.22;
  emit(sim, "dash", {});
  return true;
}
export function nearestLooseFood(sim, x, y, maxD) {
  let best = null, bd = maxD;
  for (const f of sim.foods) if (f.state === "loose") { const d = Math.hypot(f.x - x, f.y - y); if (d < bd) { bd = d; best = f; } }
  return best;
}
export function verbGrabDrop(sim) {
  const p = sim.player;
  if (p.carrying) {
    const f = p.carrying; p.carrying = null;
    f.state = "loose"; f.x = p.x + p.face * 44; f.y = p.y + 10; f.vx = p.face * 130; f.vy = 20;
    emit(sim, "drop", { kind: f.kind }); return true;
  }
  const f = nearestLooseFood(sim, p.x, p.y, 95);
  if (!f) return false;
  f.state = "carried"; p.carrying = f;
  emit(sim, "grab", { kind: f.kind }); return true;
}
export function verbEat(sim) {
  const p = sim.player;
  const f = p.carrying || nearestLooseFood(sim, p.x, p.y, 95);
  if (!f) return false;
  if (p.carrying === f) p.carrying = null;
  sim.foods.splice(sim.foods.indexOf(f), 1);
  p.belly = clamp(p.belly + foodValue(f), 0, 10); p.eats++;
  sim.fame.greedy++;
  emit(sim, "eat", { kind: f.kind, belly: p.belly, cooked: f.cooked, chilled: f.chilled });
  return true;
}
export function verbShare(sim) {
  const p = sim.player;
  const f = p.carrying || nearestLooseFood(sim, p.x, p.y, 110);
  if (!f) return false;
  let npc = null, bd = 190;
  for (const n of sim.npcs) { const d = dist(p, n); if (d < bd) { bd = d; npc = n; } }
  if (!npc) return false;
  if (p.carrying === f) p.carrying = null;
  sim.foods.splice(sim.foods.indexOf(f), 1);
  const gain = foodValue(f);
  npc.favor += gain; npc.hopT = 0.8; p.shares++; sim.fame.kind += gain;
  emit(sim, "share", { npc: npc.id, kind: f.kind, favor: npc.favor });
  // 連鎖：分享給老闆 → 開新攤／開捷徑／紙箱豪宅
  for (const s of sim.stalls) {
    if (s.closed && s.owner === npc.id && npc.favor >= 2) {
      s.closed = false; s.stock = 8;
      if (s.opens === "boxhouse") sim.boxhouseOpen = true;
      emit(sim, "stall-opened", { stall: s.id });
      chain(sim, "share-opens", { stall: s.id });
    }
  }
  if (npc.id === "captain" && npc.favor >= 2 && !sim.gateOpen) {
    sim.gateOpen = true; emit(sim, "gate-opened", {});
    chain(sim, "share-opens", { gate: true });
  }
  // 連鎖：人情回禮 — 每分享 3 次，NPC 丟一份食物回來
  if (p.shares % 3 === 0) {
    const gift = spawnFood(sim, "can", npc.x, npc.y, (p.x - npc.x) * 1.6, (p.y - npc.y) * 1.6 - 60);
    emit(sim, "return-gift", { npc: npc.id, kind: gift.kind });
    chain(sim, "return-gift", { npc: npc.id });
  }
  return true;
}

// ---------- 世界步進（固定 dt，決定性） ----------
export function step(sim, dt) {
  sim.t += dt;
  const p = sim.player;
  p.meowCd = Math.max(0, p.meowCd - dt); p.dashCd = Math.max(0, p.dashCd - dt);
  p.hurtCd = Math.max(0, p.hurtCd - dt);
  // 移動 + 推箱子（推/撞動詞的一部分：走過去就推）
  let mx = sim.input.mx, my = sim.input.my;
  const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
  const speed = p.dashT > 0 ? 640 : 275;
  if (p.dashT > 0) { p.dashT -= dt; if (ml < 0.1) { mx = p.face; my = 0; } }
  p.vx = mx * speed; p.vy = my * speed;
  if (Math.abs(mx) > 0.1) p.face = mx > 0 ? 1 : -1;
  const px = p.x, py = p.y;
  p.x += p.vx * dt; p.y += p.vy * dt;
  for (const b of sim.boxes) {
    const d = dist(p, b), min = p.r + b.r;
    if (d < min && d > 0.01) {
      const push = (min - d);
      const bx = b.x + ((b.x - p.x) / d) * push * 1.6, by = b.y + ((b.y - p.y) / d) * push * 1.6;
      const oldX = b.x, oldY = b.y; b.x = bx; b.y = by;
      collideCircle(sim, b, false);
      if (Math.hypot(b.x - oldX, b.y - oldY) > 0.5) emit(sim, "push-box", { box: b.id });
      if (b.inside) { // 撞開紙箱 → 魚乾飛出來（前 10 秒的第一口）
        const kind = b.inside; b.inside = null;
        spawnFood(sim, kind, b.x, b.y - 20, (sim.rng() * 2 - 1) * 160, -140);
        emit(sim, "box-food", { kind });
      }
      if (p.dashT > 0) { b.x += p.face * 26; collideCircle(sim, b, false); }
    }
  }
  collideCircle(sim, p);
  // 撞攤（dash 撞上攤位 → 震翻出食物；連鎖：食物飛上烤架/冰桶）
  if (p.dashT > 0) for (const s of sim.stalls) {
    if (!s.closed && s.tipped === 0 && Math.abs(p.x - s.x) < s.w / 2 + p.r + 6 && Math.abs(p.y - s.y) < s.h / 2 + p.r + 6) {
      tipStall(sim, s, "dash"); p.dashT = 0;
    }
  }
  if (p.carrying) { p.carrying.x = p.x + p.face * 34; p.carrying.y = p.y - 34; }
  const zone = ZONES.find((z) => p.x >= z.rect.x && p.x < z.rect.x + z.rect.w && p.y >= z.rect.y && p.y < z.rect.y + z.rect.h);
  if (zone && zone.id !== p.zone) { p.zone = zone.id; emit(sim, "zone-enter", { zone: zone.id }); }
  if (Math.hypot(p.x - px, p.y - py) > 0.01) sim.counters.moved = (sim.counters.moved || 0) + 1;

  // 食物物理 + 落點連鎖（烤架/冰桶）
  for (const f of [...sim.foods]) {
    f.age += dt;
    if (f.state === "falling") {
      f.fallT -= dt; f.x += f.vx * dt; f.y += f.vy * dt;
      if (f.fallT <= 0) {
        f.state = "loose"; f.vx *= 0.3; f.vy *= 0.3;
        for (const n of sim.npcs) if (dist(f, n) < 52) { // 砸中 NPC → 好感/傳聞變化
          n.hopT = 0.7; n.favor = Math.max(0, n.favor - 1); witness(sim, n, "wreck");
          emit(sim, "food-hit-npc", { npc: n.id, kind: f.kind });
          chain(sim, "gull-drop-hit", { npc: n.id });
        }
      }
      continue;
    }
    if (f.state !== "loose") continue;
    f.x += f.vx * dt; f.y += f.vy * dt;
    f.vx *= Math.pow(0.12, dt); f.vy *= Math.pow(0.12, dt);
    f.x = clamp(f.x, 24, WORLD.w - 24); f.y = clamp(f.y, 24, WORLD.h - 24);
    const slow = Math.hypot(f.vx, f.vy) < 60;
    if (slow) for (const s of sim.stalls) {
      if (Math.abs(f.x - s.x) < s.w / 2 && Math.abs(f.y - s.y) < s.h / 2 + 26) {
        if (s.grill && !f.cooked) { // 連鎖：食物飛上烤架 → 烤熟 → 香氣引 NPC 聚集
          f.cookT += dt;
          if (f.cookT > 1.6) {
            f.cooked = true; emit(sim, "cooked", { kind: f.kind });
            chain(sim, "grill-cook", { kind: f.kind });
            for (const n of sim.npcs) if (dist(n, f) < 560) { n.tx = f.x + (sim.rng() * 2 - 1) * 90; n.ty = f.y + 90; n.wanderT = 4; }
            emit(sim, "npc-gather", {});
          }
        }
        if (s.ice && !f.chilled) { // 連鎖：食物掉進冰桶 → 冰鎮加倍
          f.chilled = true; emit(sim, "chilled", { kind: f.kind });
          chain(sim, "ice-chill", { kind: f.kind });
        }
      }
    }
  }
  // 攤位修復/補貨
  for (const s of sim.stalls) {
    s.tributeCd = Math.max(0, s.tributeCd - dt);
    if (s.tipped > 0) { s.repairT -= dt; if (s.repairT <= 0) { s.tipped = 0; s.stock = Math.max(s.stock, 4); emit(sim, "stall-repaired", { stall: s.id }); } }
  }
  if (sim.boxhouseOpen && sim.rng() < dt / 25) spawnFood(sim, "fish", 640, 420, 0, 40); // 紙箱豪宅每日魚乾

  // NPC 閒逛/聚集/傳聞擴散
  for (const n of sim.npcs) {
    n.hopT = Math.max(0, n.hopT - dt); n.wanderT -= dt;
    if (n.wanderT <= 0) { n.wanderT = 2.5 + sim.rng() * 3; n.tx = n.home.x + (sim.rng() * 2 - 1) * 190; n.ty = n.home.y + (sim.rng() * 2 - 1) * 150; }
    const d = Math.hypot(n.tx - n.x, n.ty - n.y);
    if (d > 14) { n.x += ((n.tx - n.x) / d) * 72 * dt; n.y += ((n.ty - n.y) / d) * 72 * dt; collideCircle(sim, n); }
    for (const m of sim.npcs) if (m !== n && dist(n, m) < 90 && m.rumor < n.rumor && sim.rng() < dt * 0.5) {
      m.rumor = n.rumor; emit(sim, "rumor-spread", { from: n.id, to: m.id });
    }
  }
  // 海鷗：盤旋 → 俯衝搶食物 → 叼走
  for (const g of sim.gulls) {
    g.diveCd -= dt; g.scaredT = Math.max(0, g.scaredT - dt);
    if (g.state === "circle" || g.state === "flee") {
      g.ang += dt * (g.state === "flee" ? 2.2 : 0.9);
      const R = g.state === "flee" ? 320 : 190;
      const tx = g.cx + Math.cos(g.ang) * R, ty = g.cy + Math.sin(g.ang) * R * 0.6;
      g.x += (tx - g.x) * Math.min(1, dt * 2.2); g.y += (ty - g.y) * Math.min(1, dt * 2.2);
      if (g.state === "flee" && g.scaredT <= 0) g.state = "circle";
      if (g.state === "circle" && g.diveCd <= 0 && !g.carrying) {
        const f = sim.foods.filter((x) => x.state === "loose" && !x.protected)
          .sort((a, b) => dist(g, a) - dist(g, b))[0];
        const inRange = f && dist(g, f) < 620;
        if (inRange && Math.hypot(f.vx, f.vy) < 80) { g.state = "dive"; g.target = f; }
        else g.diveCd = 1.5;
      }
    } else if (g.state === "dive") {
      const f = g.target;
      if (!f || f.state !== "loose") { g.state = "circle"; g.diveCd = 2; }
      else {
        const d = dist(g, f), sp = 430 * dt;
        g.x += ((f.x - g.x) / Math.max(1, d)) * sp; g.y += ((f.y - g.y) / Math.max(1, d)) * sp;
        if (d < 30) { f.state = "gull"; g.carrying = f; g.state = "carry"; emit(sim, "gull-grab", { kind: f.kind }); }
      }
    } else if (g.state === "carry") {
      g.ang += dt * 1.4;
      const tx = 2060 + Math.cos(g.ang) * 160, ty = 240 + Math.sin(g.ang) * 90; // 叼回燈塔巢
      g.x += (tx - g.x) * Math.min(1, dt * 1.4); g.y += (ty - g.y) * Math.min(1, dt * 1.4);
      if (g.carrying) { g.carrying.x = g.x; g.carrying.y = g.y + 18; }
      if (Math.hypot(tx - g.x, ty - g.y) < 60 && g.carrying) {
        const f = g.carrying; g.carrying = null;
        sim.foods.splice(sim.foods.indexOf(f), 1);
        emit(sim, "gull-ate", { kind: f.kind }); g.state = "circle"; g.diveCd = 5;
      }
    }
  }
  // 吸塵器：巡邏/追貓；被箱子堵住就卡住（連鎖：推箱子堵吸塵器）
  const v = sim.vacuum;
  v.coolT = Math.max(0, v.coolT - dt);
  const dp = dist(v, p);
  v.state = v.coolT > 0 ? "retreat" : dp < 470 && p.y > 560 && p.meows >= 1 ? "chase" : "patrol"; // 不追上屋頂；沒喵過不吵醒它，出生點安全
  let vtx = v.tx, vty = v.ty;
  if (v.state === "chase") { vtx = p.x; vty = p.y; }
  if (v.state === "retreat") { vtx = 620; vty = 1520; }
  if (v.state === "patrol" && Math.hypot(vtx - v.x, vty - v.y) < 40) { v.tx = 300 + sim.rng() * 800; v.ty = 800 + sim.rng() * 650; }
  const vd = Math.hypot(vtx - v.x, vty - v.y);
  if (vd > 8) {
    const sp = (v.state === "chase" ? 215 : 130) * dt;
    v.x += ((vtx - v.x) / vd) * sp; v.y += ((vty - v.y) / vd) * sp;
    collideCircle(sim, v); // 箱子/攤位都擋得住它
  }
  v.progT += dt;
  if (v.progT > 1) {
    const moved = Math.hypot(v.x - v.lastX, v.y - v.lastY);
    if (v.state === "chase" && moved < 26 && dp > 90) {
      emit(sim, "vacuum-blocked", { moved: Math.round(moved) });
      chain(sim, "box-blocks-vacuum", {});
      v.coolT = 3; // 堵住了，它退回去重新巡邏
    }
    v.lastX = v.x; v.lastY = v.y; v.progT = 0;
  }
  if (dp < v.r + p.r - 6 && p.hurtCd <= 0) {
    p.hurtCd = 2; p.belly = Math.max(0, p.belly - 1);
    p.x += ((p.x - v.x) / Math.max(1, dp)) * 90; p.y += ((p.y - v.y) / Math.max(1, dp)) * 90;
    collideCircle(sim, p); v.coolT = 2.5;
    emit(sim, "vacuum-hit", { belly: p.belly });
  }
  return sim;
}

export function layoutHash(sim) {
  const parts = sim.stalls.map((s) => `${s.id}:${s.x.toFixed(1)},${s.y.toFixed(1)},${s.hue}`).join("|")
    + sim.npcs.map((n) => `${n.id}:${n.home.x},${n.home.y}`).join("|");
  let h = 2166136261 >>> 0;
  for (let i = 0; i < parts.length; i++) { h ^= parts.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}
