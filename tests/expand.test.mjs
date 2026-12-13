import { test } from "node:test";
import assert from "node:assert/strict";
import { createSim, step, verbMeow, verbScratch, verbEat, verbShare, verbGrabDrop,
  verbTilt, spawnFood, serialize, deserialize, senseClues, phaseForClock, stallPrice,
  npcAnchor, GAME_NODES, nearestGameNode, SAVE_VERSION, ZONES } from "../src/sim.js";

const DT = 1 / 60;
const run = (sim, sec) => { for (let i = 0; i < sec * 60; i++) step(sim, DT); };
const has = (sim, type) => sim.events.some((e) => e.type === type);
const npc = (sim, id) => sim.npcs.find((n) => n.id === id);
const put = (sim, x, y) => { sim.player.x = x; sim.player.y = y; };
const setClock = (sim, h, m = 0) => { sim.env.clockMin = h * 60 + m; };

test("env：9:00 起、phase 推導、步進跨段 emit phase-change", () => {
  const sim = createSim("env1");
  assert.deepEqual(Object.keys(sim.env).sort(), ["clockMin", "phase", "weather"]);
  assert.equal(sim.env.clockMin, 540); assert.equal(sim.env.phase, "day");
  assert.equal(phaseForClock(6 * 60), "dawn");
  assert.equal(phaseForClock(12 * 60), "day");
  assert.equal(phaseForClock(18 * 60), "dusk");
  assert.equal(phaseForClock(23 * 60), "night");
  assert.equal(phaseForClock(2 * 60), "night");
  run(sim, 60); // 1 真實秒 = 1 遊戲分鐘
  assert.ok(Math.abs(sim.env.clockMin - 600) < 0.1, `60秒後應 10:00，實際 ${sim.env.clockMin}`);
  setClock(sim, 16, 59.5); run(sim, 1);
  assert.equal(sim.env.phase, "dusk");
  assert.ok(sim.events.some((e) => e.type === "phase-change" && e.phase === "dusk"));
});

test("天氣：75–120 秒決定性轉換（同種子同序列）", () => {
  const script = () => {
    const s = createSim("weather42"); run(s, 260);
    return s.events.filter((e) => e.type === "weather-change").map((e) => [e.t, e.weather]);
  };
  const a = script(), b = script();
  assert.deepEqual(a, b, "同種子天氣序列應一致");
  assert.ok(a.length >= 2, `260 秒應至少換 2 次，實際 ${a.length}`);
  assert.ok(a[0][0] >= 75 && a[0][0] <= 120, `第一次應在 75–120 秒，實際 ${a[0][0]}`);
  for (let i = 1; i < a.length; i++) {
    const gap = a[i][0] - a[i - 1][0];
    assert.ok(gap >= 74 && gap <= 121, `間隔應 75–120，實際 ${gap}`);
    assert.notEqual(a[i][1], a[i - 1][1], "不該換到同天氣");
  }
});

test("rain 連動：海鷗不俯衝、氣味半徑縮小；wind 推食物", () => {
  const sim = createSim("rain1");
  sim.env.weather = "rain"; sim.weatherT = 999;
  put(sim, 600, 600); sim.foods.length = 0;
  const f = spawnFood(sim, "fish", 900, 600);
  const g = sim.gulls[0]; g.x = 880; g.y = 580; g.cx = 880; g.cy = 580; g.diveCd = 0; g.state = "circle";
  run(sim, 3);
  assert.notEqual(g.state, "dive", "雨天海鷗不該俯衝");
  assert.ok(!has(sim, "gull-grab"), "雨天不該搶食");
  assert.equal(f.state, "loose");
  // 氣味：700 遠的食物晴天聞得到、雨天聞不到
  const s2 = createSim("rain2"); put(s2, 600, 600); s2.foods.length = 0;
  for (const st of s2.stalls) st.stock = 0; // 隔離攤位氣味，只測食物半徑
  spawnFood(s2, "fish", 1300, 600);
  assert.ok(senseClues(s2).some((c) => c.label === "食物香"), "晴天應聞到");
  s2.env.weather = "rain";
  assert.ok(!senseClues(s2).some((c) => c.label === "食物香"), "雨天半徑縮小應聞不到");
  // wind 推 loose 食物
  const s3 = createSim("wind1"); s3.env.weather = "wind"; s3.windAng = 0; s3.weatherT = 999;
  put(s3, 300, 300); s3.foods.length = 0;
  const wf = spawnFood(s3, "corn", 600, 600); run(s3, 1);
  assert.ok(wf.x > 615, `風應把食物往右推，實際 x=${wf.x}`);
});

test("night 市場 closed + dawn 開攤補貨；夜裡震不翻攤", () => {
  const sim = createSim("night1");
  const mkt = sim.stalls.filter((s) => s.zone === "market");
  assert.ok(mkt.length >= 3 && mkt.every((s) => !s.closed), "白天市場應開著");
  setClock(sim, 21); run(sim, 0.2);
  assert.equal(sim.env.phase, "night");
  assert.ok(mkt.every((s) => s.closed), "夜裡市場攤應全 closed");
  assert.ok(sim.stalls.filter((s) => s.zone !== "market").every((s) => !s.closed), "非市場攤不受影響");
  const stall = mkt[0]; put(sim, stall.x, stall.y + 88); verbScratch(sim);
  assert.ok(!has(sim, "stall-tipped"), "夜裡抓關門攤不該震出食物");
  stall.stock = 1;
  setClock(sim, 5, 59.5); run(sim, 1);
  assert.equal(sim.env.phase, "dawn");
  assert.ok(mkt.every((s) => !s.closed && s.stock >= 6), "清晨應開攤補貨");
});

test("NPC 日程：phase 切換錨點（上班/回家、釣客夜活躍）", () => {
  const sim = createSim("sched1");
  const boss = npc(sim, "boss"), fisher = npc(sim, "fisher");
  assert.deepEqual(npcAnchor(boss, "day"), boss.work);
  assert.deepEqual(npcAnchor(boss, "night"), boss.home);
  assert.deepEqual(npcAnchor(fisher, "night"), fisher.work, "釣客夜裡在河堤");
  assert.deepEqual(npcAnchor(fisher, "dawn"), fisher.home);
  for (const n of sim.npcs) assert.ok(n.schedule && n.home && n.work, `${n.id} 應有 schedule/home/work`);
  setClock(sim, 21); run(sim, 2);
  const dHome = Math.hypot(boss.tx - boss.home.x, boss.ty - boss.home.y);
  const dWork = Math.hypot(boss.tx - boss.work.x, boss.ty - boss.work.y);
  assert.ok(dHome < dWork, `夜裡老闆應往家走 tx=(${boss.tx},${boss.ty})`);
});

test("NPC 記憶累計 + 態度回歸 + 朋友跨天記得", () => {
  const sim = createSim("mem1");
  const gm = npc(sim, "grandma");
  assert.deepEqual(gm.memory, { shares: 0, scratches: 0, meows: 0 });
  put(sim, gm.x + 60, gm.y); spawnFood(sim, "fish", sim.player.x + 10, sim.player.y);
  verbShare(sim);
  assert.equal(gm.memory.shares, 1);
  sim.player.meowCd = 0; verbMeow(sim);
  assert.ok(gm.memory.meows >= 1, "聽到喵應記一筆");
  sim.player.scratchCd = 0; verbScratch(sim);
  assert.equal(gm.memory.scratches, 1);
  // 回歸：低於 baseline 每真實分鐘靠 1
  const s2 = createSim("mem2"); const g2 = npc(s2, "grandma");
  g2.attitude = 0; run(s2, 61);
  assert.equal(g2.attitude, 1, `61 秒後應往 baseline 靠 1，實際 ${g2.attitude}`);
  // 朋友跨天（餓昏 day+1）態度保留
  const s3 = createSim("mem3"); const g3 = npc(s3, "grandma");
  g3.attitude = 55; s3.player.hunger = 99.99; s3.timeScale = 60; run(s3, 1);
  assert.equal(s3.day, 2); assert.ok(g3.attitude >= 30, `朋友態度應保留，實際 ${g3.attitude}`);
});

test("經濟 priceMul：庫存少貴、雨天魚便宜熱食貴、黃昏貴；分享增益受影響", () => {
  const sim = createSim("econ1");
  const fish = sim.stalls.find((s) => s.id === "mkt-fish");
  const hot = sim.stalls.find((s) => s.id === "mkt-chicken");
  fish.stock = 6; const full = stallPrice(sim, fish);
  fish.stock = 1; const scarce = stallPrice(sim, fish);
  assert.ok(scarce > full, `庫存少應貴 ${scarce} > ${full}`);
  assert.equal(fish.priceMul, scarce);
  fish.stock = 6; hot.stock = 6;
  const fishSunny = stallPrice(sim, fish), hotSunny = stallPrice(sim, hot);
  sim.env.weather = "rain";
  assert.ok(stallPrice(sim, fish) < fishSunny, "雨天魚攤便宜");
  assert.ok(stallPrice(sim, hot) > hotSunny, "雨天熱食貴");
  sim.env.weather = "sunny"; setClock(sim, 18); sim.env.phase = "dusk";
  assert.ok(stallPrice(sim, hot) > hotSunny, "黃昏尖峰貴");
  // 分享：貴的時候增益大（同食物、同 NPC）
  const gainWith = (stock) => {
    const s = createSim("econ2"); const boss = npc(s, "boss"); boss.attitude = 0;
    s.stalls.find((x) => x.id === "mkt-chicken").stock = stock;
    put(s, boss.x + 60, boss.y); spawnFood(s, "chicken", s.player.x + 10, s.player.y);
    verbShare(s); return boss.attitude;
  };
  assert.ok(gainWith(1) > gainWith(6), `缺貨時分享應更值錢 ${gainWith(1)} > ${gainWith(6)}`);
});

test("GAME_NODES：12 個、slug 合法、五區分散；nearestGameNode + 走近節流 emit", () => {
  assert.equal(GAME_NODES.length, 12);
  const slugs = new Set();
  for (const n of GAME_NODES) {
    const m = n.url.match(/^https:\/\/jumi-games\.pages\.dev\/games\/([a-z-]+)\/$/);
    assert.ok(m, `url 不合法 ${n.url}`); slugs.add(m[1]);
    assert.ok(n.id && n.name && n.icon, "節點要有 id/name/icon");
  }
  assert.equal(slugs.size, 12, "slug 不可重複");
  for (const z of ZONES)
    assert.ok(GAME_NODES.some((n) => n.x >= z.rect.x && n.x < z.rect.x + z.rect.w
      && n.y >= z.rect.y && n.y < z.rect.y + z.rect.h), `${z.name} 應有小遊戲節點`);
  const sim = createSim("node1");
  const node = GAME_NODES[0]; put(sim, node.x + 50, node.y);
  assert.equal(nearestGameNode(sim)?.id, node.id);
  put(sim, 1200, 1450); assert.equal(nearestGameNode(sim), null, "遠處應回 null");
  put(sim, node.x + 50, node.y); run(sim, 2);
  assert.equal(sim.counters["game-node-near"], 1, "站著不動只發一次（節流）");
  put(sim, 1200, 1450); run(sim, 0.2); put(sim, node.x + 50, node.y); run(sim, 0.2);
  assert.equal(sim.counters["game-node-near"], 2, "離開再回來應再發");
});

test("verb-miss：grab/eat/share 無目標、meow/scratch/tilt 冷卻", () => {
  const sim = createSim("miss1");
  put(sim, 600, 600); sim.foods.length = 0;
  assert.equal(verbGrabDrop(sim), false);
  assert.equal(verbEat(sim), false);
  assert.equal(verbShare(sim), false);
  const misses = sim.events.filter((e) => e.type === "verb-miss");
  assert.deepEqual(misses.map((e) => e.verb), ["grab", "eat", "share"]);
  assert.ok(misses.every((e) => e.reason), "verb-miss 要帶 reason");
  // 有食物沒 NPC 分享也 miss
  spawnFood(sim, "fish", 610, 600);
  for (const n of sim.npcs) { n.x = 2200; n.y = 1800; }
  assert.equal(verbShare(sim), false);
  assert.ok(sim.events.some((e) => e.type === "verb-miss" && e.verb === "share" && e.reason === "no-npc"));
  // 冷卻中
  const s2 = createSim("miss2"); put(s2, 600, 600);
  assert.ok(verbMeow(s2)); assert.equal(verbMeow(s2), false);
  assert.ok(verbScratch(s2)); assert.equal(verbScratch(s2), false);
  assert.ok(verbTilt(s2)); assert.equal(verbTilt(s2), false);
  const cd = s2.events.filter((e) => e.type === "verb-miss" && e.reason === "cooldown");
  assert.deepEqual(cd.map((e) => e.verb), ["meow", "scratch", "tilt"]);
});

test("存檔 v4 往返（env+memory）與 v3 遷移", () => {
  assert.equal(SAVE_VERSION, 4);
  const sim = createSim("save4");
  setClock(sim, 19, 30); sim.env.phase = "dusk"; sim.env.weather = "rain";
  npc(sim, "grandma").memory = { shares: 3, scratches: 1, meows: 7 };
  npc(sim, "grandma").attitude = 55;
  const json = serialize(sim);
  const back = deserialize(json);
  assert.equal(back.env.clockMin, 19 * 60 + 30);
  assert.equal(back.env.phase, "dusk"); assert.equal(back.env.weather, "rain");
  assert.deepEqual(npc(back, "grandma").memory, { shares: 3, scratches: 1, meows: 7 });
  assert.equal(serialize(back), json, "v4 往返應完全一致");
  // v3 舊檔：拿掉 env/memory、改版號，應遷移補預設
  const d = JSON.parse(json); d.v = 3; delete d.env;
  for (const n of d.npcs) delete n.memory;
  const migrated = deserialize(JSON.stringify(d));
  assert.deepEqual(migrated.env, { clockMin: 540, phase: "day", weather: "sunny" });
  assert.deepEqual(npc(migrated, "grandma").memory, { shares: 0, scratches: 0, meows: 0 });
  assert.equal(npc(migrated, "grandma").attitude, 55, "v3 態度應保留");
  assert.throws(() => deserialize(JSON.stringify({ v: 2, seed: "x" })), /version/);
});
