import { test } from "node:test";
import assert from "node:assert/strict";
import { generateWorld, reachableDistricts } from "../src/worldgen.js";

test("同種子同世界（決定性）", () => {
  for (const seed of ["jumi001", "飯呢", "abc", ""]) {
    assert.deepEqual(generateWorld(seed), generateWorld(seed));
  }
});

test("不同種子長出不同世界", () => {
  const worlds = new Set(
    Array.from({ length: 100 }, (_, i) =>
      JSON.stringify(generateWorld("seed-" + i).districts.map((d) => d.stalls)),
    ),
  );
  assert.ok(worlds.size > 50, `100 種子只長出 ${worlds.size} 種佈局`);
});

test("1000 種子 property：三區全可達、出生看見 3 地標、無死區", () => {
  for (let i = 0; i < 1000; i++) {
    const w = generateWorld("prop-" + i);
    assert.equal(w.districts.length, 3);
    assert.equal(reachableDistricts(w).size, 3, `種子 ${i} 有區走不到`);
    assert.equal(
      w.districts.filter((d) => d.visibleFromSpawn).length,
      3,
      `種子 ${i} 出生看不見 3 地標`,
    );
    for (const d of w.districts) {
      assert.ok(d.stalls.length >= 2, `種子 ${i} ${d.id} 攤位太少`);
      assert.ok(d.foods.length >= 1, `種子 ${i} ${d.id} 沒食物`);
      assert.ok(d.games.length >= 1, `種子 ${i} ${d.id} 沒小遊戲入口`);
      assert.ok(d.eventSpot, `種子 ${i} ${d.id} 是死區`);
      assert.equal(d.neighbors.length, 2, `種子 ${i} ${d.id} 鄰居不對`);
    }
  }
});
