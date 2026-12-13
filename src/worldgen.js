// 焗米大世界 — 決定性種子世界生成地基
// 同種子同世界：存檔、防作弊、bug 重現、分享種子碼的地基。
// 垂直切片規格：三區相連自由逛（屋頂／夜市／漁港）、出生看見 3 地標、全區可達、無死區。

export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function makeRng(seedStr) {
  let s = hashSeed(String(seedStr)) || 1;
  return function rng() {
    // mulberry32
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DISTRICTS = [
  { id: "rooftop", name: "屋頂", landmark: "水塔", scent: "曬太陽的紙箱" },
  { id: "night-market", name: "夜市", landmark: "大燈籠", scent: "鹽酥雞" },
  { id: "fishing-port", name: "漁港", landmark: "燈塔", scent: "鮪魚" },
];

// 每區的內容填充表：攤位/NPC/食物點/小遊戲入口依主題抽樣
const CONTENT = {
  rooftop: {
    stalls: ["紙箱豪宅", "鴿子食堂", "曬衣場"],
    npcs: ["老鴿子", "屋頂阿嬤"],
    foods: ["魚乾", "曬乾的小魚"],
    games: ["cat-stack", "dont-wake"],
  },
  "night-market": {
    stalls: ["鹽酥雞攤", "珍奶攤", "地瓜球攤", "烤玉米攤"],
    npcs: ["里長", "鹽酥雞老闆", "夾娃娃機大叔"],
    foods: ["鹽酥雞", "地瓜球", "烤玉米"],
    games: ["dont-press", "meow-shout", "night-market"],
  },
  "fishing-port": {
    stalls: ["魚攤", "冰庫", "漁船碼頭"],
    npcs: ["船長", "海鷗幫老大"],
    foods: ["鮪魚", "鯖魚", "蝦子"],
    games: ["seagull-fries", "mouse-hunt"],
  },
};

function pick(rng, arr, n) {
  const pool = [...arr];
  const out = [];
  while (pool.length && out.length < n) {
    out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  }
  return out;
}

/**
 * 生成一個世界。回傳純資料（可序列化、可重播）：
 * { seed, spawn, districts: [{id,name,landmark,scent,visibleFromSpawn,stalls,npcs,foods,games,neighbors}] }
 */
export function generateWorld(seedStr) {
  const seed = String(seedStr ?? "jumi001");
  const rng = makeRng(seed);

  // 三區環狀相連：任一區都走得到其他兩區，沒有空氣牆擋主路
  const districts = DISTRICTS.map((d, i) => {
    const c = CONTENT[d.id];
    return {
      ...d,
      // 出生點（屋頂）看得到三區地標的香氣——目標永遠可見，不用讀任務字
      visibleFromSpawn: true,
      stalls: pick(rng, c.stalls, 2 + Math.floor(rng() * 2)),
      npcs: pick(rng, c.npcs, 1 + Math.floor(rng() * c.npcs.length)),
      foods: pick(rng, c.foods, 1 + Math.floor(rng() * c.foods.length)),
      games: pick(rng, c.games, 1 + Math.floor(rng() * c.games.length)),
      neighbors: DISTRICTS.filter((_, j) => j !== i).map((x) => x.id),
      // 每區至少一個「有事發生」點，杜絕死區
      eventSpot: pick(rng, c.stalls, 1)[0],
    };
  });

  return { seed, spawn: "rooftop", districts };
}

/** 從 spawn 出發 BFS，檢查全區可達。 */
export function reachableDistricts(world) {
  const byId = new Map(world.districts.map((d) => [d.id, d]));
  const seen = new Set([world.spawn]);
  const queue = [world.spawn];
  while (queue.length) {
    const cur = byId.get(queue.shift());
    for (const n of cur.neighbors) {
      if (!seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return seen;
}
