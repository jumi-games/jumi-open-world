import { test } from "node:test";
import assert from "node:assert/strict";
import { createSim, step, verbMeow, verbScratch, verbEat, verbShare, verbGrabDrop,
  verbHide, verbTilt, spawnFood, staticObstacles, layoutHash, serialize, deserialize,
  senseClues, currentQuest, friendsCount, HUNGER, WORLD, ZONES, SPAWN, SPOTS,
  MAIN_QUESTS, SIDE_QUESTS, ENDINGS } from "../src/sim.js";

const DT = 1 / 60;
const run = (sim, sec) => { for (let i = 0; i < sec * 60; i++) step(sim, DT); };
const has = (sim, type) => sim.events.some((e) => e.type === type);
function walkTo(sim, x, y, maxSec = 25) {
  for (let i = 0; i < maxSec * 60; i++) {
    const dx = x - sim.player.x, dy = y - sim.player.y, d = Math.hypot(dx, dy);
    if (d < 30) { sim.input = { mx: 0, my: 0 }; return true; }
    sim.input = { mx: dx / d, my: dy / d }; step(sim, DT);
  }
  sim.input = { mx: 0, my: 0 }; return false;
}
const npc = (sim, id) => sim.npcs.find((n) => n.id === id);
const put = (sim, x, y) => { sim.player.x = x; sim.player.y = y; };

test("種子決定性：同種子同佈局、同輸入同結果；100 種子 ≥90 種佈局", () => {
  assert.equal(layoutHash(createSim("jumi001")), layoutHash(createSim("jumi001")));
  const script = () => {
    const s = createSim("飯呢42");
    walkTo(s, 1300, 500); verbMeow(s); run(s, 2); walkTo(s, 1600, 1100); verbScratch(s); run(s, 2);
    return JSON.stringify({ p: [s.player.x.toFixed(2), s.player.y.toFixed(2)],
      ev: s.events.map((e) => e.type), hunger: s.player.hunger.toFixed(3) });
  };
  assert.equal(script(), script());
  const hashes = new Set(Array.from({ length: 100 }, (_, i) => layoutHash(createSim("seed-" + i))));
  assert.ok(hashes.size >= 90, `只有 ${hashes.size} 種`);
});

test("五區全開：開場 BFS 全可達（不鎖區），50 種子", () => {
  assert.equal(ZONES.length, 5);
  assert.deepEqual(ZONES.map((z) => z.name), ["舊公寓巷", "市場街", "廢棄停車場", "小公園", "河堤"]);
  for (let i = 0; i < 50; i++) {
    const sim = createSim("reach-" + i);
    const cell = 40, cols = WORLD.w / cell, rows = WORLD.h / cell;
    const blocked = new Uint8Array(cols * rows);
    for (const o of staticObstacles(sim))
      for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
        const x = cx * cell + cell / 2, y = cy * cell + cell / 2;
        if (x > o.x - 26 && x < o.x + o.w + 26 && y > o.y - 26 && y < o.y + o.h + 26) blocked[cy * cols + cx] = 1;
      }
    const seen = new Set(), q = [[Math.floor(SPAWN.x / cell), Math.floor(SPAWN.y / cell)]];
    while (q.length) {
      const [cx, cy] = q.pop(), k = cy * cols + cx;
      if (cx < 0 || cy < 0 || cx >= cols || cy >= rows || blocked[k] || seen.has(k)) continue;
      seen.add(k); q.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
    for (const z of ZONES) {
      let ok = false;
      for (let cy = Math.floor(z.rect.y / cell); cy < (z.rect.y + z.rect.h) / cell && !ok; cy++)
        for (let cx = Math.floor(z.rect.x / cell); cx < (z.rect.x + z.rect.w) / cell; cx++)
          if (seen.has(cy * cols + cx)) { ok = true; break; }
      assert.ok(ok, `種子 ${i} ${z.name} 走不到`);
    }
    for (const z of ZONES) assert.ok(sim.stalls.some((s) => s.zone === z.id), `${z.name} 沒食物來源`);
  }
});

test("飢餓數學 v3.1：+1.2/真實分鐘、標準餐 -30、小點 -12、大餐 -45", () => {
  assert.equal(HUNGER.perMinute, 1.2); assert.equal(HUNGER.standard, 30);
  const sim = createSim("hunger");
  sim.player.hunger = 50; sim.timeScale = 60;
  run(sim, 10);
  assert.ok(Math.abs(sim.player.hunger - 62) < 0.05, `10分鐘後應 62，實際 ${sim.player.hunger}`);
  sim.timeScale = 1;
  put(sim, 600, 600);
  spawnFood(sim, "fish", 610, 600); verbEat(sim);
  assert.ok(Math.abs(sim.player.hunger - 32) < 0.1, `標準餐後應約 32，實際 ${sim.player.hunger}`);
  spawnFood(sim, "corn", 610, 600); verbEat(sim);
  assert.ok(Math.abs(sim.player.hunger - 20) < 0.1, `小點後應約 20，實際 ${sim.player.hunger}`);
  sim.player.hunger = 90;
  spawnFood(sim, "fish", 610, 600, 0, 0, { cooked: true }); verbEat(sim);
  assert.ok(Math.abs(sim.player.hunger - 45) < 0.1, `大餐後應約 45，實際 ${sim.player.hunger}`);
  assert.equal(HUNGER.standard / HUNGER.perMinute, 25);
});

test("自動叫：飢餓≥80 先 4 秒預警才叫，45 秒冷卻；預警中吃東西取消", () => {
  const sim = createSim("automeow");
  sim.player.hunger = 82;
  run(sim, 0.1);
  assert.ok(has(sim, "auto-meow-warn"), "應先預警");
  assert.ok(!has(sim, "auto-meow"), "預警中不該已經叫");
  run(sim, 4.2);
  assert.ok(has(sim, "auto-meow"), "4 秒後應自動叫");
  assert.ok(sim.player.autoMeowCd > 40 && sim.player.autoMeowCd <= 45, `冷卻應約45，實際 ${sim.player.autoMeowCd}`);
  const n1 = sim.counters["auto-meow"];
  run(sim, 10);
  assert.equal(sim.counters["auto-meow"], n1, "冷卻中不該再叫");
  const s2 = createSim("automeow2");
  s2.player.hunger = 85; run(s2, 0.1);
  assert.ok(has(s2, "auto-meow-warn"));
  put(s2, 600, 600); spawnFood(s2, "fish", 610, 600); verbEat(s2);
  run(s2, 6);
  assert.ok(!has(s2, "auto-meow"), "吃下去應取消自動叫");
  assert.ok(has(s2, "auto-meow-cancelled"));
});

test("歪頭：模糊線索（方向+遠近，無精確座標）+ 移動代價 + 會誤判", () => {
  const sim = createSim("tilt");
  put(sim, 600, 600); sim.player.hunger = 75; sim.foods.length = 0;
  spawnFood(sim, "fish", 1200, 600);
  let misjudged = 0, correct = 0;
  for (let i = 0; i < 40; i++) {
    sim.player.tiltT = 0; verbTilt(sim);
    const e = [...sim.events].reverse().find((x) => x.type === "tilt");
    assert.equal(e.type, "tilt");
    assert.ok(e.clue && e.clue.dir && e.clue.near, "線索要模糊：方向+遠近");
    assert.ok(!("x" in e.clue) && !("y" in e.clue), "不准給精確座標");
    if (e.clue.misjudged) misjudged++; else if (e.clue.dir === "右邊") correct++;
  }
  assert.ok(correct > 15, `多數應判對，實際 ${correct}/40`);
  assert.ok(misjudged > 0, "應有誤判");
  const s2 = createSim("tilt2"); put(s2, 600, 600); verbTilt(s2);
  s2.input = { mx: 1, my: 0 }; run(s2, 0.5);
  const s3 = createSim("tilt2"); put(s3, 600, 600);
  s3.input = { mx: 1, my: 0 }; run(s3, 0.5);
  assert.ok(s2.player.x - 600 < (s3.player.x - 600) * 0.6, "歪頭移動應明顯變慢");
});

test("動詞組合即時連動 ≥3 種不同結果（同動詞、不同情境）", () => {
  const s1 = createSim("combo1");
  const g = npc(s1, "grandma"); g.attitude = 60; put(s1, g.x + 80, g.y);
  verbMeow(s1); run(s1, 0.5);
  assert.ok(has(s1, "npc-gift"), "朋友聽到喵應送飯");
  const s2 = createSim("combo1");
  const pk = npc(s2, "pigeonking"); pk.attitude = -50; put(s2, pk.x + 80, pk.y);
  verbMeow(s2);
  assert.ok(has(s2, "npc-scold") && pk.attitude < -50, "討厭你的聽到喵應罵+態度降");
  assert.ok(!has(s2, "npc-gift"));
  const shareGain = (kind, opts) => {
    const s = createSim("combo2"); const n = npc(s, "olddog"); n.attitude = 0;
    put(s, n.x + 60, n.y); spawnFood(s, kind, s.player.x + 10, s.player.y, 0, 0, opts);
    verbShare(s); return { s, n };
  };
  const snack = shareGain("corn"), feast = shareGain("fish", { cooked: true });
  assert.ok(feast.n.attitude > snack.n.attitude, `大餐(${feast.n.attitude})應比小點(${snack.n.attitude})漲更多`);
  assert.ok(has(feast.s, "return-gift"), "態度夠高應交易回禮");
  const s3 = createSim("combo3");
  const stall = s3.stalls.find((x) => x.id === "mkt-chicken");
  put(s3, stall.x, stall.y + 88); verbScratch(s3);
  assert.ok(has(s3, "stall-tipped") && s3.foods.length > 1, "抓攤應震出食物");
  const s4 = createSim("combo3");
  const boss = npc(s4, "boss"); put(s4, boss.x + 60, boss.y); verbScratch(s4);
  assert.ok(has(s4, "npc-scratched") && boss.attitude < -10, "抓 NPC 應惹毛");
  const s5 = createSim("combo4"); put(s5, 1150, 650); s5.player.hidden = true;
  for (let i = 0; i < 5; i++) { s5.player.meowCd = 0; verbMeow(s5); }
  assert.ok(!has(s5, "keeper-coming"), "躲著叫不該引管理員");
  const s6 = createSim("combo4"); put(s6, 1150, 650);
  for (let i = 0; i < 5; i++) { s6.player.meowCd = 0; verbMeow(s6); }
  assert.ok(has(s6, "keeper-coming") || has(s6, "keeper-chase"), "站著狂喵應引管理員");
});

test("NPC 7 隻態度會變：分享漲、抓降、朋友老闆補貨", () => {
  const sim = createSim("npc");
  assert.equal(sim.npcs.length, 7);
  const boss = npc(sim, "boss"); const before = boss.attitude;
  put(sim, boss.x + 60, boss.y);
  spawnFood(sim, "chicken", sim.player.x + 10, sim.player.y); verbShare(sim);
  assert.ok(boss.attitude > before, "分享應漲態度");
  sim.player.scratchCd = 0; verbScratch(sim);
  assert.ok(boss.attitude < before + 20, "抓應降態度");
  const s2 = createSim("npc2"); const b2 = npc(s2, "boss");
  const stall = s2.stalls.find((x) => x.owner === "boss"); stall.stock = 1;
  put(s2, b2.x + 60, b2.y); b2.attitude = 25;
  spawnFood(s2, "chicken", s2.player.x + 10, s2.player.y); verbShare(s2);
  assert.ok(stall.stock >= 8 && has(s2, "stall-restocked"), "老闆變朋友應補貨");
});

test("主線 bot：走路吃第一口→逛三區→喝水休息→歪頭三次（真走）", () => {
  const sim = createSim("bot-main");
  const fish = sim.foods[0];
  assert.ok(walkTo(sim, fish.x, fish.y, 6), "應走得到第一口");
  assert.ok(verbEat(sim)); assert.ok(sim.questsDone.has("q1-eat"));
  assert.ok(walkTo(sim, 1500, 450, 20)); assert.ok(walkTo(sim, 1500, 1100, 20));
  assert.ok(sim.visited.size >= 3 && sim.questsDone.has("q2-explore"), `visited=${[...sim.visited]}`);
  const tap = SPOTS.find((s) => s.id === "alley-tap");
  assert.ok(walkTo(sim, tap.x + 60, tap.y, 25)); sim.foods.length = 0;
  assert.ok(verbEat(sim) && sim.player.drinks >= 1, "水邊按吃應喝水");
  const bench = SPOTS.find((s) => s.id === "bench");
  assert.ok(walkTo(sim, bench.x, bench.y + 40, 25));
  assert.ok(verbHide(sim) && sim.player.rests >= 1);
  assert.ok(sim.questsDone.has("q4-water-rest"));
  for (let i = 0; i < 3; i++) { sim.player.tiltT = 0; verbTilt(sim); }
  assert.ok(sim.sideDone.has("s5-tilt"));
});

function playToEnding(style) {
  const sim = createSim("ending-" + style);
  const give = (id, kind = "fish", opts) => {
    const n = npc(sim, id); put(sim, n.x + 60, n.y);
    spawnFood(sim, kind, sim.player.x + 10, sim.player.y, 0, 0, opts);
    n.giftCd = 0; return verbShare(sim);
  };
  put(sim, 600, 600); spawnFood(sim, "fish", 610, 600); verbEat(sim);
  for (const [x, y] of [[500, 400], [1500, 400], [1500, 1100]]) { put(sim, x, y); run(sim, 0.1); }
  const tap = SPOTS.find((s) => s.id === "alley-tap");
  put(sim, tap.x + 50, tap.y); sim.foods.length = 0; verbEat(sim);
  const bench = SPOTS.find((s) => s.id === "bench");
  put(sim, bench.x, bench.y + 40); verbHide(sim); sim.player.hidden = false;
  give("grandma"); // q3 交一個朋友（三條路都要）
  if (style === "home") {
    give("olddog"); give("fisher"); give("straycat"); give("grandma");
  } else if (style === "market") {
    for (let i = 0; i < 8; i++) { put(sim, 600, 600); spawnFood(sim, "fish", 610, 600); verbEat(sim); }
    for (let i = 0; i < 7; i++) { sim.player.meowCd = 0; sim.player.hidden = true; verbMeow(sim); }
    sim.player.hidden = false;
    const gm = npc(sim, "grandma"); put(sim, gm.x + 60, gm.y);
    sim.player.scratchCd = 0; verbScratch(sim); // 跟阿嬤鬧翻，朋友歸零
    for (const id of ["boss", "fishboss", "pigeonking", "boss", "fishboss"]) {
      give(id, "corn"); const n = npc(sim, id); n.attitude = Math.min(n.attitude, 10);
    }
  } else {
    for (let i = 0; i < 5; i++) { give("pigeonking", "corn"); npc(sim, "pigeonking").attitude = 0; }
  }
  assert.ok(sim.questsDone.has("q5-feed"), `${style} q5 未完成 shares=${sim.player.shares} friends=${friendsCount(sim)}`);
  const home = SPOTS.find((s) => s.id === "home-box");
  put(sim, home.x, home.y + 60); sim.player.hidden = false;
  verbHide(sim);
  return sim;
}

test("三結局都可達：分享→巷口的家／狂吃狂喵→市場之王／低調→河堤流浪者", () => {
  assert.deepEqual(Object.keys(ENDINGS).sort(), ["home", "market", "river"]);
  assert.equal(MAIN_QUESTS.length, 6); assert.equal(SIDE_QUESTS.length, 6);
  for (const style of ["home", "market", "river"]) {
    const sim = playToEnding(style);
    assert.equal(sim.ending, style, `${style} 路線結局錯誤：${sim.ending}`);
    assert.ok(sim.questsDone.has("q6-sleep"));
    assert.equal(currentQuest(sim), null, "主線應全完成");
  }
});

test("失敗回復：餓昏醒在紙箱窩；被管理員抓丟回巷口；都不刪進度", () => {
  const sim = createSim("fail");
  sim.player.eats = 3; sim.questsDone.add("q1-eat");
  put(sim, 2000, 1000); sim.player.hunger = 99.99; sim.timeScale = 60;
  run(sim, 1);
  assert.ok(has(sim, "fainted") && sim.day === 2);
  assert.ok(Math.abs(sim.player.x - 300) < 60 && sim.player.hunger < 75, "應醒在紙箱窩附近");
  assert.equal(sim.player.eats, 3, "進度不該被刪");
  const s2 = createSim("fail2");
  put(s2, 1200, 600); s2.keeper.x = 1230; s2.keeper.y = 600; s2.noise = 8;
  run(s2, 1.5);
  assert.ok(has(s2, "caught"), "管理員應抓到吵鬧的貓");
  assert.ok(Math.hypot(s2.player.x - SPAWN.x, s2.player.y - SPAWN.y) < 80, "應丟回巷口出生點");
});

test("躲藏連動：追捕中躲起來→管理員放棄（支線 s6）", () => {
  const sim = createSim("escape");
  put(sim, 1200, 600); sim.keeper.x = 1450; sim.keeper.y = 600; sim.noise = 8;
  run(sim, 0.5);
  assert.ok(sim.keeper.state === "chase" || has(sim, "keeper-chase"), "應開始追");
  const bush = SPOTS.find((s) => s.id === "bush1");
  put(sim, bush.x, bush.y); verbHide(sim);
  assert.ok(sim.player.hidden);
  run(sim, 1);
  assert.ok(has(sim, "keeper-escaped") && sim.sideDone.has("s6-escape"), "躲成功應完成支線");
});

test("存檔往返：serialize→deserialize 狀態一致（delta+版本）", () => {
  const sim = createSim("save1");
  put(sim, 1500, 1100); run(sim, 0.2);
  sim.player.hunger = 42.5; sim.player.eats = 4; sim.player.shares = 2;
  npc(sim, "grandma").attitude = 55; sim.visited.add("park");
  sim.questsDone.add("q1-eat");
  const json = serialize(sim);
  const back = deserialize(json);
  assert.equal(back.seed, "save1");
  assert.equal(back.player.hunger, 42.5);
  assert.equal(back.player.eats, 4);
  assert.equal(npc(back, "grandma").attitude, 55);
  assert.ok(back.visited.has("park") && back.questsDone.has("q1-eat"));
  assert.equal(Math.round(back.player.x), Math.round(sim.player.x));
  assert.equal(serialize(back), json, "往返應完全一致");
  assert.throws(() => deserialize(JSON.stringify({ v: 1, seed: "x" })), /version/);
});

test("聲音氣味字幕：只給方向+種類（白內障輔助，不給座標）", () => {
  const sim = createSim("sense");
  put(sim, 600, 600); spawnFood(sim, "fish", 1000, 600);
  const clues = senseClues(sim);
  assert.ok(clues.length >= 1);
  for (const c of clues) { assert.ok(c.dir && c.label); assert.ok(!("x" in c)); }
});

test("隨機 bot soak：5 種子 × 90 秒亂玩不崩、數值在範圍內", () => {
  for (let i = 0; i < 5; i++) {
    const sim = createSim("soak-" + i);
    let s = 12345 + i * 999;
    const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let t = 0; t < 90 * 60; t++) {
      if (t % 45 === 0) sim.input = { mx: rnd() * 2 - 1, my: rnd() * 2 - 1 };
      if (t % 200 === 0) [verbMeow, verbScratch, verbEat, verbShare, verbGrabDrop, verbTilt][Math.floor(rnd() * 6)](sim);
      step(sim, DT);
      assert.ok(sim.player.hunger >= 0 && sim.player.hunger <= 100);
      assert.ok(sim.player.x >= 0 && sim.player.x <= WORLD.w && sim.player.y >= 0 && sim.player.y <= WORLD.h);
    }
    for (const n of sim.npcs) assert.ok(n.attitude >= -100 && n.attitude <= 100);
  }
});
