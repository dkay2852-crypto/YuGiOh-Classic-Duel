import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const chrome = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const shots = "/opt/cursor/artifacts";
const POWER = ["Raigeki", "Dark Hole", "Monster Reborn", "Pot of Greed", "Change of Heart", "Graceful Charity"];

function serve() {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const rel = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    const file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root)) {
      res.writeHead(403);
      res.end();
      return;
    }
    try {
      const body = await readFile(file);
      const type = file.endsWith(".js") ? "text/javascript" : file.endsWith(".jpg") ? "image/jpeg" : "text/html";
      res.writeHead(200, { "content-type": type });
      res.end(body);
    } catch (err) {
      res.writeHead(404);
      res.end(String(err && err.message));
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

test("late duelist decks and smarter play", { timeout: 180000 }, async (t) => {
  const server = await serve();
  const url = "http://127.0.0.1:" + server.address().port + "/index.html";
  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err && err.stack || err)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.ClassicDuel && window.ClassicDuel.card("Obelisk the Tormentor"));
  await page.evaluate(() => {
    window.__FAST = true;
    const filler = [];
    for (let i = 0; i < 35; i++) filler.push("Silver Fang");
    window.playerDeck = {
      id: "t", name: "You",
      main: ["Dark Magician", "Summoned Skull", "Beaver Warrior", "Pot of Greed", "Mirror Force"].concat(filler),
      extra: [],
    };
    window.openDuel = function (who) {
      window.ClassicDuel.begin(window.playerDeck, who, {
        rules: "city", mode: "city", tourneyKey: who,
      });
      const st = window.ClassicDuel.getState();
      st.firstTurn = false;
      st.turnCount = 4;
      st.phase = "main1";
      st.turn = "ai";
      st.busy = false;
      window.duel = st;
    };
    window.grab = function (name) {
      const sides = [window.duel.player, window.duel.ai];
      for (let s = 0; s < sides.length; s++) {
        const piles = [sides[s].hand, sides[s].deck, sides[s].gy];
        for (let n = 0; n < piles.length; n++) {
          const i = piles[n].findIndex((c) => c && c.name === name);
          if (i >= 0) return piles[n].splice(i, 1)[0];
        }
      }
      const card = window.ClassicDuel.card(name);
      if (!card) throw new Error("Missing card: " + name);
      return { uid: "made-" + name + "-" + Math.random(), name: card.name, ref: card };
    };
    window.asMon = function (card, pos) {
      return { uid: card.uid, name: card.name, ref: card.ref, position: pos || "atk", faceup: true };
    };
    window.clearField = function () {
      const st = window.duel;
      st.player.monsters.fill(null);
      st.ai.monsters.fill(null);
      st.player.spells.fill(null);
      st.ai.spells.fill(null);
      st.player.hand = [];
      st.ai.hand = [];
      st.player.lp = 4000;
      st.ai.lp = 4000;
      st.winner = null;
      st.intel = null;
    };
  });
  const failQuiet = () => assert.deepEqual(errors, []);

  try {
    await t.test("finals Kaiba and Marik are 40-card decks with the filler gone", async () => {
      const info = await page.evaluate((power) => {
        const read = (who) => {
          window.openDuel(who);
          const deck = window.duel.aiDeck;
          const tally = {};
          deck.main.concat(deck.extra || []).forEach((name) => { tally[name] = (tally[name] || 0) + 1; });
          const missing = deck.main.concat(deck.extra || []).filter((name) => !window.ClassicDuel.card(name));
          return { main: deck.main.length, extra: (deck.extra || []).length, tally: tally, missing: missing };
        };
        return { kaiba: read("blimp-kaiba"), marik: read("blimp-marik"), power: power };
      }, POWER);
      assert.equal(info.kaiba.main, 40);
      assert.equal(info.kaiba.missing.length, 0);
      assert.equal(info.kaiba.tally["Obelisk the Tormentor"], 1);
      assert.equal(info.kaiba.tally["Blue-Eyes White Dragon"], 3);
      assert.ok(info.kaiba.tally["Lord of D."] >= 1);
      assert.ok(info.kaiba.tally["The Flute of Summoning Dragon"] >= 1);
      assert.ok(info.kaiba.tally["Book of Moon"] >= 1);
      assert.equal(info.kaiba.tally["Lesser Dragon"] || 0, 0);
      assert.equal(info.kaiba.tally["Hitotsu-Me Giant"] || 0, 0);
      assert.equal(info.kaiba.tally["Koumori Dragon"] || 0, 0);
      assert.equal(info.kaiba.tally["XYZ-Dragon Cannon"] || 0, 0);
      assert.equal(info.kaiba.tally["X-Head Cannon"] || 0, 0);
      assert.equal(info.marik.main, 40);
      assert.equal(info.marik.missing.length, 0);
      assert.equal(info.marik.tally["The Winged Dragon of Ra"], 1);
      assert.equal(info.marik.tally["Lava Golem"], 1);
      assert.ok(info.marik.tally["Nightmare Wheel"] >= 2);
      assert.equal(info.marik.tally["Skull Servant"] || 0, 0);
      assert.equal(info.marik.tally["Dark Titan of Terror"] || 0, 0);
      assert.equal(info.marik.tally["Cannon Soldier"] || 0, 0);
      [info.kaiba, info.marik].forEach((deck) => {
        POWER.forEach((name) => assert.ok((deck.tally[name] || 0) <= 1, name));
        Object.keys(deck.tally).forEach((name) => assert.ok(deck.tally[name] <= 3, name));
      });
      failQuiet();
    });

    await t.test("the other retuned decks stay 40 cards and on one copy of the power spells", async () => {
      const info = await page.evaluate((power) => {
        const ids = [
          "yugi", "kaiba", "joey", "weevil", "rex", "mai", "keith", "panik",
          "city-kaiba", "city-mai", "city-joey", "blimp-mai", "blimp-joey", "blimp-odion",
        ];
        return ids.map((id) => {
          window.openDuel(id);
          const main = window.duel.aiDeck.main;
          const tally = {};
          main.forEach((name) => { tally[name] = (tally[name] || 0) + 1; });
          const missing = main.filter((name) => !window.ClassicDuel.card(name));
          const crowded = power.filter((name) => (tally[name] || 0) > 1);
          return { id: id, n: main.length, missing: missing, crowded: crowded, obelisk: tally["Obelisk the Tormentor"] || 0 };
        });
      }, POWER);
      info.forEach((row) => {
        assert.equal(row.n, 40, row.id);
        assert.deepEqual(row.missing, [], row.id);
        assert.deepEqual(row.crowded, [], row.id + " " + row.crowded.join(","));
      });
      const street = info.find((row) => row.id === "city-kaiba");
      assert.equal(street.obelisk, 0);
      failQuiet();
    });

    await t.test("finals Kaiba shares the smarter decisions without reading the hand like Pegasus", async () => {
      const plan = await page.evaluate(async () => {
        window.openDuel("blimp-kaiba");
        window.clearField();
        const st = window.duel;
        st.ai.monsters[0] = window.asMon(window.grab("Spear Dragon"));
        st.ai.monsters[1] = window.asMon(window.grab("Luster Dragon #2"));
        st.player.spells[0] = Object.assign(window.grab("Mirror Force"), { faceup: false, setTurn: 1 });
        st.player.monsters[0] = window.asMon(window.grab("Beaver Warrior"));
        st.ai.hand = [window.grab("Raigeki"), window.grab("Dark Hole"), window.grab("Fissure")];
        const mirror = window.ClassicDuel.pegasusPlan();
        st.player.spells[0] = null;
        const weak = window.ClassicDuel.pegasusPlan();
        st.player.monsters[0] = window.asMon(window.grab("Summoned Skull"));
        const threat = window.ClassicDuel.pegasusPlan();
        window.clearField();
        st.ai.monsters[0] = window.asMon(window.grab("Spear Dragon"));
        st.player.spells[0] = Object.assign(window.grab("Torrential Tribute"), { faceup: false, setTurn: 1 });
        const flood = window.ClassicDuel.pegasusPlan();
        window.clearField();
        st.ai.monsters[0] = window.asMon(window.grab("Battle Ox"));
        st.player.monsters[0] = window.asMon(window.grab("Axe Raider"));
        const even = window.ClassicDuel.pegasusPlan();
        st.player.monsters[0] = window.asMon(window.grab("Beaver Warrior"));
        const better = window.ClassicDuel.pegasusPlan();
        st.player.hand = [window.grab("Dark Hole")];
        const hidden = window.ClassicDuel.pegasusPlan();
        window.clearField();
        st.player.monsters[0] = window.asMon(window.grab("Summoned Skull"));
        st.ai.hand = [window.grab("Raigeki")];
        const removed = await window.ClassicDuel.pegasusAct("removal");
        return {
          play: mirror.play, eye: mirror.eye, attackCap: mirror.attackCap,
          weak: weak.raigeki, threat: threat.raigeki, fissure: threat.fissure,
          flood: flood.floodCap, wipe: flood.wipe,
          even: even.badTrade, better: better.badTrade,
          hiddenWipe: hidden.wipe,
          spent: removed.gy, cleared: removed.foe[0],
        };
      });
      assert.equal(plan.play, 1);
      assert.equal(plan.eye, false);
      assert.equal(plan.attackCap, 0);
      assert.equal(plan.weak, false);
      assert.equal(plan.threat, true);
      assert.equal(plan.fissure, true);
      assert.equal(plan.flood, 1);
      assert.equal(plan.wipe, "Torrential Tribute");
      assert.equal(plan.even, true);
      assert.equal(plan.better, false);
      assert.equal(plan.hiddenWipe, "");
      assert.ok(plan.spent.indexOf("Raigeki") >= 0);
      assert.equal(plan.cleared, "");
      failQuiet();
    });

    await t.test("Marik still waits to summon Lava Golem until the burn can end it", async () => {
      const lava = await page.evaluate(() => {
        window.openDuel("blimp-marik");
        window.clearField();
        const st = window.duel;
        st.player.monsters[0] = window.asMon(window.grab("Celtic Guardian"));
        st.player.monsters[1] = window.asMon(window.grab("Beaver Warrior"));
        st.player.lp = 4000;
        const early = window.ClassicDuel.pegasusPlan().lavaWindow;
        st.player.lp = 1000;
        const ready = window.ClassicDuel.pegasusPlan().lavaWindow;
        st.player.monsters[1] = null;
        st.player.lp = 500;
        const one = window.ClassicDuel.pegasusPlan().lavaWindow;
        return { early: early, ready: ready, one: one, play: window.ClassicDuel.playLevel() };
      });
      assert.equal(lava.play, 1);
      assert.equal(lava.early, false);
      assert.equal(lava.ready, true);
      assert.equal(lava.one, false);
      failQuiet();
    });

    await t.test("a rematch keeps Lord of D., and an older city save still loads", async () => {
      const saved = await page.evaluate(() => {
        window.ClassicDuel.begin(window.playerDeck, "blimp-kaiba", {
          rules: "city", mode: "city", tourneyKey: "blimp-kaiba", rematch: true,
        });
        const main = window.ClassicDuel.getState().aiDeck.main;
        const tally = {};
        main.forEach((name) => { tally[name] = (tally[name] || 0) + 1; });
        localStorage.setItem("classicDuel_battlecity_v1", JSON.stringify({
          place: "pier", seenRules: true, quiet: 2, deck: null, beaten: ["blimp-mai"], champion: false,
        }));
        const city = window.ClassicDuel.reloadCity();
        localStorage.setItem("classicDuel_battlecity_v1", JSON.stringify({
          version: 1, place: "clock", seenRules: true, quiet: 0, deck: null, beaten: [], champion: false,
        }));
        window.ClassicDuel.reloadCity();
        return {
          n: main.length,
          lord: tally["Lord of D."] || 0,
          flute: tally["The Flute of Summoning Dragon"] || 0,
          obelisk: tally["Obelisk the Tormentor"] || 0,
          raigeki: tally.Raigeki || 0,
          beaten: city.beaten,
          next: city.next,
        };
      });
      assert.equal(saved.n, 40);
      assert.ok(saved.lord >= 1);
      assert.ok(saved.flute >= 1);
      assert.equal(saved.obelisk, 1);
      assert.ok(saved.raigeki <= 1);
      assert.deepEqual(saved.beaten, ["blimp-mai"]);
      assert.equal(saved.next, "blimp-joey");
      failQuiet();
    });

    await t.test("a finals duel fits a phone screen", async () => {
      await page.evaluate(() => {
        document.documentElement.setAttribute("data-anim", "off");
        window.openDuel("blimp-kaiba");
        ["menu", "vs", "decks"].forEach((id) => {
          const node = document.getElementById(id);
          if (node) {
            node.hidden = true;
            node.classList.remove("active");
          }
        });
        const duel = document.getElementById("duel");
        duel.hidden = false;
        duel.classList.add("active");
        window.ClassicDuel.render();
      });
      await mkdir(shots, { recursive: true });
      await page.screenshot({ path: path.join(shots, "finals-kaiba-phone.png") });
      const layout = await page.evaluate(() => {
        const duel = document.getElementById("duel");
        const box = (el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
        };
        const vv = window.visualViewport;
        const frameBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
        return {
          vw: window.innerWidth,
          frameBottom: frameBottom,
          bar: box(duel.querySelector(".bar")),
          hand: box(document.getElementById("handWrap")),
          next: box(document.getElementById("btnNext")),
          field: box(duel.querySelector(".field")),
          duelRight: box(duel).right,
          name: document.getElementById("aiName") && document.getElementById("aiName").textContent,
        };
      });
      assert.ok(layout.vw <= 400);
      assert.ok(layout.bar.top >= 0 && layout.bar.top < 80);
      assert.ok(layout.bar.right <= layout.vw + 1);
      assert.ok(layout.field.height > 80);
      assert.ok(layout.hand.top >= layout.field.top);
      assert.ok(layout.next.bottom <= layout.frameBottom + 1, JSON.stringify(layout));
      assert.ok(layout.next.height >= 40);
      assert.ok(layout.next.top >= layout.hand.top);
      assert.ok(layout.duelRight <= layout.vw + 1);
      failQuiet();
    });
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
