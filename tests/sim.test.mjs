import { test } from "node:test";
import assert from "node:assert/strict";
import { createSim, step, verbMeow, verbDash, verbEat, verbShare, verbGrabDrop,
  spawnFood, staticObstacles, layoutHash, WORLD, ZONES, SPAWN } from "../src/sim.js";

const DT = 1 / 60;
function run(sim, seconds) { for (let i = 0; i < seconds * 60; i++) step(sim, DT); }
function walkTo(sim, x, y, maxSec = 20) {
  for (let i = 0; i < maxSec * 60; i++) {
    const dx = x - sim.player.x, dy = y - sim.player.y, d = Math.hypot(dx, dy);
    if (d < 26) { sim.input = { mx: 0, my: 0 }; return true; }
    sim.input = { mx: dx / d, my: dy / d }; step(sim, DT);
  }
  sim.input = { mx: 0, my: 0 }; return false;
}
const has = (sim, type) => sim.events.some((e) => e.type === type);

test("種子決定性：同種子同佈局、同輸入同結果", () => {
  assert.equal(layoutHash(createSim("jumi001")), layoutHash(createSim("jumi001")));
  const runScript = () => {
    const s = createSim("飯呢42");
    walkTo(s, 500, 900); verbMeow(s); run(s, 2); walkTo(s, 1700, 700); verbDash(s); run(s, 2);
    return JSON.stringify({ p: [s.player.x.toFixed(2), s.player.y.toFixed(2)], ev: s.events.map((e) => e.type), chains: [...s.chains].sort() });
  };
  assert.equal(runScript(), runScript());
});

test("不同種子長出不同世界（100 種子 ≥90 種佈局）", () => {
  const hashes = new Set(Array.from({ length: 100 }, (_, i) => layoutHash(createSim("seed-" + i))));
  assert.ok(hashes.size >= 90, `只有 ${hashes.size} 種`);
});

test("三區可達（捷徑門關閉也走得到）+ 出生看見 3 地標，50 種子", () => {
  for (let i = 0; i < 50; i++) {
    const sim = createSim("reach-" + i);
    assert.equal(sim.gateOpen, false);
    assert.equal(ZONES.length, 3);
    assert.equal(ZONES.filter((z) => z.landmark).length, 3);
    const cell = 40, cols = WORLD.w / cell, rows = WORLD.h / cell;
    const blocked = new Uint8Array(cols * rows);
    for (const o of staticObstacles(sim))
      for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
        const x = cx * cell + cell / 2, y = cy * cell + cell / 2;
        if (x > o.x - 26 && x < o.x + o.w + 26 && y > o.y - 26 && y < o.y + o.h + 26) blocked[cy * cols + cx] = 1;
      }
    const seen = new Set(); const q = [[Math.floor(SPAWN.x / cell), Math.floor(SPAWN.y / cell)]];
    while (q.length) {
      const [cx, cy] = q.pop(), k = cy * cols + cx;
      if (cx < 0 || cy < 0 || cx >= cols || cy >= rows || blocked[k] || seen.has(k)) continue;
      seen.add(k); q.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
    const reach = (x, y) => seen.has(Math.floor(y / cell) * cols + Math.floor(x / cell));
    for (const z of ZONES) assert.ok(reach(z.rect.x + z.rect.w / 2, z.rect.y + z.rect.h / 2), `種子${i} ${z.id} 走不到`);
    for (const s of sim.stalls) assert.ok(reach(s.x, s.y + s.h / 2 + 70), `種子${i} 攤位 ${s.id} 前走不到`);
  }
});

test("核心循環自動跑通：走→吃第一口→大喵震翻→叼→分享", () => {
  const sim = createSim("core-loop");
  const fish = sim.foods[0];
  assert.ok(walkTo(sim, fish.x, fish.y), "走不到第一口魚");
  assert.ok(verbEat(sim)); assert.ok(sim.player.belly >= 1, "沒吃到");
  const stall = sim.stalls.find((s) => s.id === "mkt-tea");
  assert.ok(walkTo(sim, stall.x, stall.y + 150), "走不到夜市攤");
  assert.ok(verbMeow(sim)); run(sim, 1.5);
  assert.ok(has(sim, "stall-tipped"), "喵沒震翻攤");
  const loose = sim.foods.find((f) => f.state === "loose");
  assert.ok(loose, "震翻後沒食物");
  assert.ok(walkTo(sim, loose.x, loose.y, 10));
  run(sim, 0.6);
  assert.ok(verbGrabDrop(sim) || verbEat(sim), "叼不到也吃不到");
  if (!sim.player.carrying) { const f2 = sim.foods.find((f) => f.state === "loose"); if (f2) { walkTo(sim, f2.x, f2.y, 10); run(sim, 0.5); verbGrabDrop(sim); } }
  const npc = sim.npcs.find((n) => n.id === "chief");
  npc.tx = npc.x; npc.ty = npc.y;
  assert.ok(walkTo(sim, npc.x + 60, npc.y, 25), "走不到 NPC");
  assert.ok(verbShare(sim), "分享失敗");
  assert.ok(npc.favor >= 1 && sim.fame.kind >= 1);
});

test("連鎖1：喵嚇海鷗→食物掉下→砸中NPC→傳聞", () => {
  const sim = createSim("chain-gull");
  const npc = sim.npcs.find((n) => n.id === "captain");
  npc.x = 1700; npc.y = 800; npc.tx = 1700; npc.ty = 800; npc.home = { x: 1700, y: 800 };
  const gull = sim.gulls[0];
  const f = spawnFood(sim, "fish", 1700, 790);
  f.state = "gull"; gull.carrying = f; gull.state = "carry"; gull.x = 1700; gull.y = 790;
  sim.player.x = 1620; sim.player.y = 860;
  assert.ok(verbMeow(sim)); run(sim, 1.2);
  assert.ok(has(sim, "gull-drop") && has(sim, "food-hit-npc"), JSON.stringify(sim.events.map((e) => e.type)));
  assert.ok(sim.chains.has("gull-drop-hit"));
  assert.ok(npc.rumor >= 1, "傳聞沒起來");
});

test("連鎖2：推箱子堵吸塵器", () => {
  const sim = createSim("chain-box");
  const box = sim.boxes[1];
  box.x = 600; box.y = 1000; box.inside = null;
  sim.vacuum.x = 600; sim.vacuum.y = 1150; sim.vacuum.lastX = 600; sim.vacuum.lastY = 1150;
  sim.player.x = 600; sim.player.y = 860; sim.player.meows = 1; // 箱子正好擋在吸塵器追貓的路上
  run(sim, 4);
  assert.ok(has(sim, "vacuum-blocked"), JSON.stringify(sim.events.map((e) => e.type)));
  assert.ok(sim.chains.has("box-blocks-vacuum"));
  assert.ok(!has(sim, "vacuum-hit"), "堵住了還被吸到");
});

test("連鎖3：叼魚分享給老闆→開新攤+開捷徑門", () => {
  const sim = createSim("chain-share");
  const boss = sim.npcs.find((n) => n.id === "boss");
  boss.x = 500; boss.y = 1000; boss.tx = 500; boss.ty = 1000; boss.home = { x: 500, y: 1000 };
  sim.player.x = 560; sim.player.y = 1000;
  for (let i = 0; i < 2; i++) {
    const f = spawnFood(sim, "fish", sim.player.x, sim.player.y); f.state = "carried"; sim.player.carrying = f;
    assert.ok(verbShare(sim));
  }
  const shutter = sim.stalls.find((s) => s.id === "mkt-shutter");
  assert.equal(shutter.closed, false, "鐵門攤沒開");
  assert.ok(sim.chains.has("share-opens"));
  const cap = sim.npcs.find((n) => n.id === "captain");
  cap.x = 1700; cap.y = 800; cap.tx = 1700; cap.ty = 800; cap.home = { x: 1700, y: 800 };
  sim.player.x = 1760; sim.player.y = 800;
  for (let i = 0; i < 2; i++) {
    const f = spawnFood(sim, "salmon", sim.player.x, sim.player.y); f.state = "carried"; sim.player.carrying = f;
    assert.ok(verbShare(sim));
  }
  assert.equal(sim.gateOpen, true, "捷徑門沒開");
});

test("連鎖4+5：食物掉冰桶→冰鎮；飛上烤架→烤熟引NPC聚集", () => {
  const sim = createSim("chain-cook");
  const ice = sim.stalls.find((s) => s.id === "port-ice");
  const f1 = spawnFood(sim, "salmon", ice.x, ice.y + 30, 0, 0);
  const grill = sim.stalls.find((s) => s.id === "mkt-grill");
  const f2 = spawnFood(sim, "corn", grill.x, grill.y + 30, 0, 0);
  run(sim, 2.5);
  assert.ok(f1.chilled && sim.chains.has("ice-chill"));
  assert.ok(f2.cooked && sim.chains.has("grill-cook") && has(sim, "npc-gather"));
});

test("連鎖6：拆攤傳聞夠響→攤商自己送飯", () => {
  const sim = createSim("chain-rumor");
  const stall = sim.stalls.find((s) => s.id === "mkt-chicken");
  const boss = sim.npcs.find((n) => n.id === "boss");
  boss.x = stall.x + 160; boss.y = stall.y + 120; boss.tx = boss.x; boss.ty = boss.y; boss.home = { x: boss.x, y: boss.y };
  sim.player.x = stall.x; sim.player.y = stall.y + 150;
  assert.ok(verbMeow(sim)); run(sim, 1.3);
  stall.tipped = 0; stall.repairT = 0; stall.stock = 6; // 修好了再拆一次
  assert.ok(verbMeow(sim)); run(sim, 0.5);
  assert.ok(sim.rumor >= 2 && has(sim, "tribute"), JSON.stringify(sim.events.map((e) => e.type)));
  assert.ok(sim.chains.has("rumor-tribute"));
});

test("連鎖7：吃飽→飽嗝大喵半徑變大震翻遠攤；連鎖8：分享3次NPC回禮", () => {
  const sim = createSim("chain-belly");
  const stall = sim.stalls.find((s) => s.id === "mkt-tea");
  sim.player.x = stall.x; sim.player.y = stall.y + 330; // 一般喵(240+60)搆不到
  sim.player.belly = 2; assert.ok(verbMeow(sim)); run(sim, 1.3);
  assert.equal(stall.tipped, 0, "沒吃飽不該震翻遠攤");
  sim.player.belly = 6; assert.ok(verbMeow(sim));
  assert.equal(stall.tipped, 1, "飽嗝大喵沒震翻");
  assert.ok(sim.chains.has("belly-amp-meow"));
  const npc = sim.npcs.find((n) => n.id === "chief");
  npc.x = sim.player.x + 80; npc.y = sim.player.y; npc.tx = npc.x; npc.ty = npc.y; npc.home = { x: npc.x, y: npc.y };
  for (let i = 0; i < 3; i++) {
    const f = spawnFood(sim, "can", sim.player.x, sim.player.y); f.state = "carried"; sim.player.carrying = f;
    assert.ok(verbShare(sim));
  }
  assert.ok(has(sim, "return-gift") && sim.chains.has("return-gift"));
});

test("隨機 bot soak：12 種子 × 40 秒亂逛亂喵，不崩、不出界、自然觸發連鎖", () => {
  const natural = new Set();
  for (let i = 0; i < 12; i++) {
    const sim = createSim("soak-" + i);
    let s = 12345 + i * 777;
    const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let t = 0; t < 2400; t++) {
      if (t % 45 === 0) sim.input = { mx: rnd() * 2 - 1, my: rnd() * 2 - 1 };
      if (t % 70 === 0) verbMeow(sim);
      if (t % 110 === 0) verbDash(sim);
      if (t % 90 === 0) verbGrabDrop(sim);
      if (t % 130 === 0) verbEat(sim);
      if (t % 150 === 0) verbShare(sim);
      step(sim, DT);
      const p = sim.player;
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), `種子${i} 座標 NaN`);
      assert.ok(p.x >= 0 && p.x <= WORLD.w && p.y >= 0 && p.y <= WORLD.h, `種子${i} 出界`);
      assert.ok(p.belly >= 0 && p.belly <= 10);
    }
    for (const c of sim.chains) natural.add(c);
    assert.ok(sim.counters.moved > 1000, `種子${i} bot 沒在動`);
  }
  console.log("soak 自然觸發連鎖:", [...natural].join(", ") || "無");
  assert.ok(natural.size >= 2, "亂玩都觸發不了連鎖，世界太死");
});

test("regression：海鷗不准搶第一口魚（截圖驗收抓到的 bug）", () => {
  const sim = createSim("first-bite");
  const fish = sim.foods[0];
  assert.equal(fish.protected, true);
  for (const g of sim.gulls) { g.x = fish.x + 60; g.y = fish.y - 60; g.cx = fish.x; g.cy = fish.y; g.diveCd = 0; }
  run(sim, 6);
  assert.equal(fish.state, "loose", "第一口魚被海鷗叼走了");
  assert.ok(walkTo(sim, fish.x, fish.y, 10));
  assert.ok(verbEat(sim) && sim.player.belly >= 1);
});

test("regression：沒喵過吸塵器不追出生點（截圖驗收抓到的 bug）", () => {
  const sim = createSim("vacuum-sleep");
  sim.vacuum.x = sim.player.x + 200; sim.vacuum.y = sim.player.y + 100;
  run(sim, 5);
  assert.ok(!has(sim, "vacuum-hit"), "還沒喵就被吸");
  assert.equal(sim.vacuum.state, "patrol");
});
