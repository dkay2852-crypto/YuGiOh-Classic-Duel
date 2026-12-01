import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const chrome = process.env.CHROME_PATH || "/usr/bin/google-chrome";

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
      const type = file.endsWith(".js") ? "text/javascript" : "text/html";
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

async function boot(browser, url) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err && err.stack || err)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.ClassicDuel && window.ClassicDuel.card("Creature Swap"));
  await page.evaluate(() => {
    window.__FAST = true;
    const filler = [];
    for (let i = 0; i < 30; i++) filler.push("Silver Fang");
    window.ClassicDuel.begin(
      { id: "t", name: "You", main: filler.slice(), extra: [] },
      "yugi",
      { rules: "classic" }
    );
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
    const st = window.ClassicDuel.getState();
    st.firstTurn = false;
    st.turnCount = 4;
    st.phase = "main1";
    st.turn = "player";
    st.busy = false;
    st.prompt = false;
    window.duel = st;
    window.grab = function (name) {
      const sides = [window.duel.player, window.duel.ai];
      for (let s = 0; s < sides.length; s++) {
        const p = sides[s];
        const piles = [p.hand, p.deck, p.gy, p.banished || []];
        for (let n = 0; n < piles.length; n++) {
          const i = piles[n].findIndex((c) => c && c.name === name);
          if (i >= 0) return piles[n].splice(i, 1)[0];
        }
        for (let i = 0; i < p.monsters.length; i++) {
          if (p.monsters[i] && p.monsters[i].name === name) {
            const card = p.monsters[i];
            p.monsters[i] = null;
            return { uid: card.uid, name: card.name, ref: card.ref };
          }
        }
      }
      const card = window.ClassicDuel.card(name);
      if (!card) throw new Error("Missing card: " + name);
      return { uid: "made-" + name + "-" + Math.random(), name: card.name, ref: card };
    };
    window.asMon = function (card, pos, faceup) {
      return {
        uid: card.uid, name: card.name, ref: card.ref,
        position: pos || "atk", faceup: faceup !== false, tempControl: null,
      };
    };
    window.reset = function () {
      const st = window.duel;
      st.player.monsters.fill(null);
      st.ai.monsters.fill(null);
      st.player.spells.fill(null);
      st.ai.spells.fill(null);
      st.player.hand = [];
      st.ai.hand = [];
      st.player.deck = [];
      st.ai.deck = [];
      st.player.gy = [];
      st.ai.gy = [];
      st.player.banished = [];
      st.ai.banished = [];
      st.player.lp = 4000;
      st.ai.lp = 4000;
      st.player.attackedThisTurn = new Set();
      st.ai.attackedThisTurn = new Set();
      st.player.summonedThisTurn = new Set();
      st.ai.summonedThisTurn = new Set();
      st.player.positionChanged = new Set();
      st.ai.positionChanged = new Set();
      st.player.normalSummoned = false;
      st.ai.normalSummoned = false;
      st.player.behemothUsed = false;
      st.ai.behemothUsed = false;
      st.player.skipDraw = false;
      st.ai.skipDraw = false;
      st.battleVictor = null;
      st.forceHeads = undefined;
      st.busy = false;
      st.winner = null;
      st.phase = "main1";
      st.turn = "player";
      st.prompt = false;
      st.battleOver = false;
    };
    window.park = function (side, name, pos, faceup) {
      const p = side === "ai" ? window.duel.ai : window.duel.player;
      const i = p.monsters.findIndex((m) => !m);
      p.monsters[i] = window.asMon(window.grab(name), pos, faceup);
      return i;
    };
    window.make = function (name) {
      const card = window.ClassicDuel.card(name);
      if (!card) throw new Error("Missing card: " + name);
      return { uid: "made-" + name + "-" + Math.random(), name: card.name, ref: card };
    };
    window.topdeck = function (side, name) {
      const p = side === "ai" ? window.duel.ai : window.duel.player;
      p.deck.push(window.make(name));
    };
    window.names = function (list) {
      return (list || []).filter(Boolean).map((c) => c.name || (c.card && c.card.name) || "");
    };
  });
  return { page: page, errors: errors };
}

test("Legacy of Darkness cards and effects", { timeout: 180000 }, async (t) => {
  const server = await serve();
  const address = server.address();
  const url = "http://127.0.0.1:" + address.port + "/index.html";
  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  });
  const { page, errors } = await boot(browser, url);
  const failQuiet = () => assert.deepEqual(errors, []);

  try {
    await t.test("the set is in the card pool, the pack, and nobody owns it yet", async () => {
      const info = await page.evaluate(() => {
        const api = window.ClassicDuel;
        const set = window.PACK_SETS["Legacy of Darkness"];
        const buckets = ["Common", "Rare", "Super Rare", "Ultra Rare", "Secret Rare"];
        const names = [];
        buckets.forEach((rarity) => (set[rarity] || []).forEach((name) => names.push(name)));
        const rows = names.map((name) => {
          const card = api.card(name);
          return card ? { name: name, id: card.id, limit: card.limit } : null;
        });
        const oldRandom = Math.random;
        Math.random = () => 0;
        const pulled = api.pullPack("Legacy of Darkness", [], false, false);
        Math.random = oldRandom;
        const binder = api.binderStats().find((g) => g.title === "Legacy of Darkness");
        const keys = Object.keys(localStorage).filter((key) => key.indexOf("classicDuel") === 0);
        return {
          count: names.length,
          unique: new Set(names).size,
          missing: rows.filter((row) => !row).length,
          robotic: names.indexOf("Robotic Knight") >= 0,
          roboticExtra: (window.PACK_EXTRAS || []).indexOf("Robotic Knight") >= 0,
          rarity: {
            yata: api.card("Yata-Garasu") && "Secret Rare",
            lily: names.filter((name) => set["Secret Rare"].indexOf(name) >= 0),
            rota: api.card("Reinforcement of the Army").limit,
            fiber: api.card("Fiber Jar").limit,
            last: api.card("Last Turn").limit,
            swap: api.card("Creature Swap").id,
          },
          printed: {
            yata: (function () {
              const deal = api.dailyDeal();
              return { deal: !!(deal && deal.name), yataOwned: api.owned("Yata-Garasu"), swapOwned: api.owned("Creature Swap") };
            })(),
          },
          secretPull: pulled[pulled.length - 1],
          binder: binder,
          wallet: api.wallet().sets,
          keys: keys,
          notInSet: ["Don Zaloog", "Dark Scorpion - Gorg the Strong", "Gearfried the Iron Knight", "Ojama Yellow", "Mystic Swordsman LV2"].map((name) => names.indexOf(name)),
        };
      });
      assert.equal(info.count, 101);
      assert.equal(info.unique, 101);
      assert.equal(info.missing, 0);
      assert.equal(info.robotic, true);
      assert.equal(info.roboticExtra, true);
      assert.equal(info.rarity.rota, 1);
      assert.equal(info.rarity.fiber, 0);
      assert.equal(info.rarity.last, 0);
      assert.equal(info.rarity.swap, 31036355);
      assert.deepEqual(info.rarity.lily.slice().sort(), ["Injection Fairy Lily", "Yata-Garasu"]);
      assert.equal(info.secretPull.rarity, "Secret Rare");
      assert.ok(info.rarity.lily.indexOf(info.secretPull.name) >= 0);
      assert.equal(info.printed.yata.yataOwned, 0);
      assert.equal(info.printed.yata.swapOwned, 0);
      assert.ok(info.binder && info.binder.id === "lod");
      assert.equal(info.wallet.indexOf("Legacy of Darkness"), -1);
      assert.ok(info.keys.indexOf("classicDuel_collection_v1") >= 0);
      assert.ok(info.keys.every((key) => key.indexOf("lod") < 0));
      assert.deepEqual(info.notInSet, [-1, -1, -1, -1, -1]);
      failQuiet();
    });

    await t.test("search, swap, warriors, and dragon spells", async () => {
      const result = await page.evaluate(async () => {
        const api = window.ClassicDuel;
        window.reset();
        window.topdeck("ai", "Pot of Greed");
        window.topdeck("ai", "Celtic Guardian");
        const rota = await api.cast("ai", "Reinforcement of the Army");
        const rotaHand = window.names(window.duel.ai.hand);
        const rotaDeck = window.names(window.duel.ai.deck);

        window.reset();
        window.duel.ai.gy.push(window.grab("Celtic Guardian"));
        window.duel.ai.gy.push(window.grab("Pot of Greed"));
        const back = await api.cast("ai", "The Warrior Returning Alive");
        const backHand = window.names(window.duel.ai.hand);

        window.reset();
        window.park("player", "Celtic Guardian");
        window.park("ai", "Blue-Eyes White Dragon");
        const swap = await api.cast("player", "Creature Swap");
        const mine = window.duel.player.monsters[0];
        const theirs = window.duel.ai.monsters[0];
        const locked = await api.changePos("player", 0);

        window.reset();
        window.park("ai", "Luster Dragon #2");
        window.park("player", "Mystical Elf");
        const gun = await api.cast("ai", "Dragon's Gunfire");
        const gunLp = window.duel.player.lp;

        window.reset();
        window.park("ai", "Luster Dragon #2");
        window.duel.player.spells[0] = Object.assign(window.grab("Pot of Greed"), { faceup: true });
        const stamp = await api.cast("ai", "Stamping Destruction");
        const stampSpell = window.duel.player.spells[0];
        const stampLp = window.duel.player.lp;

        window.reset();
        window.park("ai", "Luster Dragon #2");
        window.duel.player.spells[0] = Object.assign(window.grab("Pot of Greed"), { faceup: true });
        window.duel.ai.spells[0] = Object.assign(window.grab("Spring of Rebirth"), { faceup: true });
        const wing = await api.cast("ai", "A Wingbeat of Giant Dragon");
        const wingHand = window.names(window.duel.ai.hand);
        const wingLp = window.duel.ai.lp;
        const wingSpells = window.duel.player.spells.concat(window.duel.ai.spells).filter(Boolean).length;

        window.reset();
        window.duel.player.spells[0] = Object.assign(window.grab("Pot of Greed"), { faceup: true });
        window.duel.player.spells[1] = Object.assign(window.grab("Raigeki"), { faceup: true });
        const provisions = await api.cast("player", "Emergency Provisions");

        return {
          rota: rota, rotaHand: rotaHand, rotaDeck: rotaDeck,
          back: back, backHand: backHand,
          swap: swap, mine: mine && mine.name, theirs: theirs && theirs.name, locked: locked,
          gun: gun, gunLp: gunLp,
          stamp: stamp, stampSpell: stampSpell, stampLp: stampLp,
          wing: wing, wingHand: wingHand, wingLp: wingLp, wingSpells: wingSpells,
          provisions: provisions, provLp: window.duel.player.lp,
          provSpells: window.duel.player.spells.filter(Boolean).length,
        };
      });
      assert.equal(result.rota, true);
      assert.ok(result.rotaHand.indexOf("Celtic Guardian") >= 0);
      assert.equal(result.rotaDeck.indexOf("Celtic Guardian"), -1);
      assert.ok(result.rotaDeck.indexOf("Pot of Greed") >= 0);
      assert.equal(result.back, true);
      assert.deepEqual(result.backHand, ["Celtic Guardian"]);
      assert.equal(result.swap, true);
      assert.equal(result.mine, "Blue-Eyes White Dragon");
      assert.equal(result.theirs, "Celtic Guardian");
      assert.equal(result.locked, false);
      assert.equal(result.gun, true);
      assert.equal(result.gunLp, 3200);
      assert.equal(result.stamp, true);
      assert.equal(result.stampSpell, null);
      assert.equal(result.stampLp, 3500);
      assert.equal(result.wing, true);
      assert.ok(result.wingHand.indexOf("Luster Dragon #2") >= 0);
      assert.equal(result.wingLp, 4500);
      assert.equal(result.wingSpells, 0);
      assert.equal(result.provisions, true);
      assert.equal(result.provLp, 6000);
      assert.equal(result.provSpells, 0);
      failQuiet();
    });

    await t.test("ocean, warriors, the sword, and continuous traps", async () => {
      const result = await page.evaluate(async () => {
        const api = window.ClassicDuel;
        window.reset();
        await api.playFaceup("player", "A Legendary Ocean");
        window.park("player", "Deepsea Warrior");
        const water = api.getStats(window.duel.player.monsters[0]);
        const tributes = api.tributesFor("Deepsea Warrior");
        window.duel.ai.spells[0] = Object.assign(window.grab("Tornado Wall"), { faceup: true });
        window.duel.phase = "battle";
        const before = window.duel.ai.lp;
        await api.battle(window.duel.player, 0, window.duel.ai, -1);
        const wallHeld = window.duel.ai.lp === before;

        window.reset();
        await api.playFaceup("player", "The A. Forces");
        window.park("player", "Celtic Guardian");
        window.park("player", "Marauding Captain");
        const boosted = api.getStats(window.duel.player.monsters[0]).atk;

        window.reset();
        const warrior = window.park("player", "Celtic Guardian");
        const host = window.duel.player.monsters[warrior];
        window.duel.player.spells[0] = Object.assign(window.grab("Fusion Sword Murasame Blade"), {
          faceup: true, equipTo: host.uid, equipAtk: 800, equipDef: 0,
        });
        window.duel.player.spells[1] = Object.assign(window.grab("Pot of Greed"), { faceup: true });
        const swordAtk = api.getStats(host).atk;
        await api.cast("ai", "Harpie's Feather Duster");
        const left = window.names(window.duel.player.spells);

        window.reset();
        await api.playTrap("ai", "Bad Reaction to Simochi");
        await api.cast("player", "Dian Keto the Cure Master");
        const simochi = window.duel.player.lp;

        window.reset();
        api.setTrap("player", "Nutrient Z");
        window.park("ai", "Blue-Eyes White Dragon");
        await api.battle(window.duel.ai, 0, window.duel.player, -1);
        const nutrient = window.duel.player.lp;

        window.reset();
        await api.playTrap("player", "Dragon's Rage");
        window.park("player", "Luster Dragon #2");
        window.park("ai", "Celtic Guardian", "def");
        await api.battle(window.duel.player, 0, window.duel.ai, 0);
        const rage = { lp: window.duel.ai.lp, defender: window.duel.ai.monsters[0] };

        return { water: water, tributes: tributes, wall: wallHeld, boosted: boosted, swordAtk: swordAtk, left: left, simochi: simochi, nutrient: nutrient, rage: rage };
      });
      assert.equal(result.water.atk, 1800);
      assert.equal(result.water.def, 2000);
      assert.equal(result.tributes, 0);
      assert.equal(result.wall, true);
      assert.equal(result.boosted, 1800);
      assert.equal(result.swordAtk, 2200);
      assert.deepEqual(result.left, ["Fusion Sword Murasame Blade"]);
      assert.equal(result.simochi, 3000);
      assert.equal(result.nutrient, 5000);
      assert.equal(result.rage.lp, 2800);
      assert.equal(result.rage.defender, null);
      failQuiet();
    });

    await t.test("traps that answer a summon, a draw, or a graveyard", async () => {
      const result = await page.evaluate(async () => {
        const api = window.ClassicDuel;
        window.reset();
        api.setTrap("ai", "Bottomless Trap Hole");
        const summoned = await api.summon("player", "7 Colored Fish");
        const bottomless = {
          summoned: summoned,
          zone: window.duel.player.monsters[0],
          gy: window.names(window.duel.player.gy),
          banished: window.names(window.duel.player.banished),
          trap: window.duel.ai.spells.filter(Boolean).length,
        };

        window.reset();
        api.setTrap("ai", "Drop Off");
        window.topdeck("player", "Celtic Guardian");
        window.topdeck("player", "Pot of Greed");
        api.drawStep("player");
        const drop = { hand: window.names(window.duel.player.hand), gy: window.names(window.duel.player.gy) };

        window.reset();
        window.duel.ai.gy.push(window.grab("Celtic Guardian"));
        const gone = await api.playTrap("player", "Disappear");
        const disappear = { ok: gone, gy: window.names(window.duel.ai.gy), banished: window.names(window.duel.player.banished) };

        window.reset();
        window.park("ai", "Celtic Guardian");
        const ready = await api.playTrap("player", "Ready for Intercepting");
        const intercept = window.duel.ai.monsters[0];

        window.reset();
        window.park("ai", "Luster Dragon #2");
        window.park("player", "Celtic Guardian");
        window.park("player", "Labyrinth Wall");
        const breath = await api.playTrap("ai", "Burst Breath");
        const burst = {
          ok: breath,
          player: window.names(window.duel.player.monsters),
          dragon: window.names(window.duel.ai.monsters),
        };

        window.reset();
        window.duel.player.gy.push(window.grab("Celtic Guardian"), window.grab("Pot of Greed"));
        window.topdeck("ai", "Silver Fang");
        window.topdeck("ai", "Silver Fang");
        window.duel.forceHeads = false;
        const tails = await api.playTrap("ai", "Fiend Comedian");
        const wrong = { ok: tails, gy: window.names(window.duel.ai.gy), theirs: window.duel.player.gy.length };
        window.reset();
        window.duel.player.gy.push(window.grab("Celtic Guardian"), window.grab("Pot of Greed"));
        window.duel.forceHeads = true;
        const heads = await api.playTrap("ai", "Fiend Comedian");
        const right = { ok: heads, gy: window.names(window.duel.player.gy), banished: window.duel.ai.banished.length };

        window.reset();
        const last = await api.playTrap("player", "Last Turn");
        const lastSet = window.names(window.duel.player.spells);

        return { bottomless: bottomless, drop: drop, disappear: disappear, ready: ready, intercept: { faceup: intercept.faceup, position: intercept.position }, burst: burst, wrong: wrong, right: right, last: last, lastSet: lastSet };
      });
      assert.equal(result.bottomless.summoned.name, "");
      assert.equal(result.bottomless.zone, null);
      assert.deepEqual(result.bottomless.gy, []);
      assert.deepEqual(result.bottomless.banished, ["7 Colored Fish"]);
      assert.equal(result.bottomless.trap, 0);
      assert.deepEqual(result.drop.hand, []);
      assert.deepEqual(result.drop.gy, ["Pot of Greed"]);
      assert.equal(result.disappear.ok, true);
      assert.deepEqual(result.disappear.gy, []);
      assert.deepEqual(result.disappear.banished, ["Celtic Guardian"]);
      assert.equal(result.ready, true);
      assert.equal(result.intercept.faceup, false);
      assert.equal(result.intercept.position, "def");
      assert.equal(result.burst.ok, true);
      assert.deepEqual(result.burst.player, ["Labyrinth Wall"]);
      assert.deepEqual(result.burst.dragon, []);
      assert.equal(result.wrong.ok, true);
      assert.equal(result.wrong.gy.filter((name) => name === "Silver Fang").length, 2);
      assert.ok(result.wrong.gy.indexOf("Fiend Comedian") >= 0);
      assert.equal(result.wrong.theirs, 2);
      assert.equal(result.right.ok, true);
      assert.deepEqual(result.right.gy, []);
      assert.equal(result.right.banished, 2);
      assert.equal(result.last, false);
      assert.deepEqual(result.lastSet, ["Last Turn"]);
      failQuiet();
    });

    await t.test("Ha Des, fiends, captains, spirits, and battle monsters", async () => {
      const result = await page.evaluate(async () => {
        const api = window.ClassicDuel;
        window.reset();
        window.park("player", "Dark Ruler Ha Des");
        window.park("player", "Summoned Skull");
        window.park("ai", "Troop Dragon");
        window.topdeck("ai", "Troop Dragon");
        await api.battle(window.duel.player, 1, window.duel.ai, 0);
        const hades = { field: window.names(window.duel.ai.monsters), gy: window.names(window.duel.ai.gy) };

        window.reset();
        window.park("player", "Summoned Skull");
        window.park("ai", "Troop Dragon");
        window.topdeck("ai", "Troop Dragon");
        await api.battle(window.duel.player, 0, window.duel.ai, 0);
        const troop = window.names(window.duel.ai.monsters);

        window.reset();
        window.park("player", "Lesser Fiend");
        window.park("ai", "Troop Dragon");
        window.topdeck("ai", "Troop Dragon");
        await api.battle(window.duel.player, 0, window.duel.ai, 0);
        const lesser = { field: window.names(window.duel.ai.monsters), gy: window.names(window.duel.ai.gy), banished: window.names(window.duel.ai.banished) };

        window.reset();
        window.park("ai", "Celtic Guardian");
        const exile = await api.ignite("player", "Exiled Force") || await (async () => {
          window.park("player", "Exiled Force");
          return api.ignite("player", "Exiled Force");
        })();
        const exiled = { ok: exile, player: window.names(window.duel.player.monsters), ai: window.names(window.duel.ai.monsters) };

        window.reset();
        window.duel.ai.hand = [window.grab("Celtic Guardian")];
        await api.summon("ai", "Marauding Captain");
        window.park("player", "Summoned Skull");
        const before = window.names(window.duel.ai.monsters);
        await api.battle(window.duel.player, 0, window.duel.ai, window.duel.ai.monsters.findIndex((m) => m && m.name === "Celtic Guardian"));
        const shielded = window.names(window.duel.ai.monsters);

        window.reset();
        window.park("ai", "Celtic Guardian");
        await api.summon("player", "Otohime");
        const otohime = window.duel.ai.monsters[0].position;

        window.reset();
        window.park("ai", "Celtic Guardian");
        await api.summon("player", "Ryu-Kishin Clown");
        const clown = window.duel.ai.monsters[0].position;

        window.reset();
        window.park("player", "Asura Priest");
        window.duel.player.monsters[0].spiritDue = window.duel.turnCount;
        window.park("ai", "Celtic Guardian");
        window.park("ai", "Beaver Warrior");
        await api.battle(window.duel.player, 0, window.duel.ai, 0);
        const mid = window.duel.ai.monsters.filter(Boolean).length;
        await api.battle(window.duel.player, 0, window.duel.ai, 1);
        const after = window.names(window.duel.ai.monsters);
        const lp = window.duel.ai.lp;
        await api.battle(window.duel.player, 0, window.duel.ai, -1);
        const noDirect = window.duel.ai.lp === lp;
        api.endSweep();
        const asuraHand = window.names(window.duel.player.hand);

        window.reset();
        window.park("player", "Spear Dragon");
        window.park("ai", "Celtic Guardian", "def");
        await api.battle(window.duel.player, 0, window.duel.ai, 0);
        const spear = { lp: window.duel.ai.lp, position: window.duel.player.monsters[0] && window.duel.player.monsters[0].position };

        window.reset();
        window.park("player", "Airknight Parshath");
        window.park("ai", "Celtic Guardian");
        window.topdeck("player", "Pot of Greed");
        await api.battle(window.duel.player, 0, window.duel.ai, 0);
        const air = { lp: window.duel.ai.lp, hand: window.names(window.duel.player.hand) };

        window.reset();
        window.park("ai", "Injection Fairy Lily");
        window.park("player", "Celtic Guardian");
        await api.battle(window.duel.ai, 0, window.duel.player, 0);
        const lily = { ai: window.duel.ai.lp, player: window.names(window.duel.player.monsters), lily: window.names(window.duel.ai.monsters) };

        window.reset();
        window.park("ai", "Twin-Headed Behemoth");
        window.park("player", "Blue-Eyes White Dragon");
        await api.battle(window.duel.player, 0, window.duel.ai, 0);
        api.endSweep();
        const back = window.duel.ai.monsters.find((m) => m);
        const once = { name: back && back.name, pos: back && back.position, atk: back && api.getStats(back).atk, def: back && api.getStats(back).def };
        window.duel.ai.monsters.fill(null);
        const again = window.grab("Twin-Headed Behemoth");
        again.behemothTurn = window.duel.turnCount;
        window.duel.ai.gy.push(again);
        api.endSweep();
        const twice = window.names(window.duel.ai.monsters);

        return {
          hades: hades, troop: troop, lesser: lesser, exiled: exiled, before: before, shielded: shielded,
          otohime: otohime, clown: clown, mid: mid, after: after, noDirect: noDirect, asuraHand: asuraHand,
          spear: spear, air: air, lily: lily, once: once, twice: twice,
        };
      });
      assert.deepEqual(result.hades.field, []);
      assert.deepEqual(result.hades.gy, ["Troop Dragon"]);
      assert.deepEqual(result.troop, ["Troop Dragon"]);
      assert.deepEqual(result.lesser.field, []);
      assert.deepEqual(result.lesser.gy, []);
      assert.deepEqual(result.lesser.banished, ["Troop Dragon"]);
      assert.equal(result.exiled.ok, true);
      assert.deepEqual(result.exiled.player, []);
      assert.deepEqual(result.exiled.ai, []);
      assert.ok(result.before.indexOf("Marauding Captain") >= 0);
      assert.ok(result.before.indexOf("Celtic Guardian") >= 0);
      assert.deepEqual(result.shielded, result.before);
      assert.equal(result.otohime, "def");
      assert.equal(result.clown, "def");
      assert.equal(result.mid, 1);
      assert.deepEqual(result.after, []);
      assert.equal(result.noDirect, true);
      assert.deepEqual(result.asuraHand, ["Asura Priest"]);
      assert.equal(result.spear.lp, 3300);
      assert.equal(result.spear.position, "def");
      assert.equal(result.air.lp, 3500);
      assert.deepEqual(result.air.hand, ["Pot of Greed"]);
      assert.equal(result.lily.ai, 2000);
      assert.deepEqual(result.lily.player, []);
      assert.deepEqual(result.lily.lily, ["Injection Fairy Lily"]);
      assert.equal(result.once.name, "Twin-Headed Behemoth");
      assert.equal(result.once.pos, "def");
      assert.equal(result.once.atk, 1000);
      assert.equal(result.once.def, 1000);
      assert.deepEqual(result.twice, []);
      failQuiet();
    });

    await t.test("the rest of the safe monster effects", async () => {
      const result = await page.evaluate(async () => {
        const api = window.ClassicDuel;
        window.reset();
        window.park("player", "Inaba White Rabbit");
        window.park("ai", "Celtic Guardian");
        await api.battle(window.duel.player, 0, window.duel.ai, -1);
        const inaba = { lp: window.duel.ai.lp, still: window.names(window.duel.ai.monsters) };

        window.reset();
        window.park("player", "Hino-Kagu-Tsuchi");
        window.duel.ai.hand = [window.grab("Celtic Guardian"), window.grab("Pot of Greed")];
        await api.battle(window.duel.player, 0, window.duel.ai, -1);
        const hino = window.names(window.duel.ai.hand);

        window.reset();
        window.park("player", "Yamata Dragon");
        for (let i = 0; i < 6; i++) window.topdeck("player", "Silver Fang");
        await api.battle(window.duel.player, 0, window.duel.ai, -1);
        const yamata = window.duel.player.hand.length;

        window.reset();
        window.park("player", "Yata-Garasu");
        window.duel.player.monsters[0].spiritDue = window.duel.turnCount;
        api.endSweep();
        const yata = { hand: window.names(window.duel.player.hand), skip: window.duel.ai.skipDraw };

        window.reset();
        window.park("player", "Fiber Jar", "def", false);
        window.park("player", "Celtic Guardian");
        const deck = window.duel.player.deck.length;
        await api.changePos("player", 0);
        const fiber = {
          name: window.duel.player.monsters[0] && window.duel.player.monsters[0].name,
          friend: window.duel.player.monsters[1] && window.duel.player.monsters[1].name,
          deck: window.duel.player.deck.length === deck,
        };

        window.reset();
        const cave = await api.summon("player", "Cave Dragon");
        window.park("player", "Celtic Guardian");
        const blocked = await api.summon("player", "Cave Dragon");
        const alone = api.attackLock("player", 0);
        window.park("player", "Luster Dragon #2");
        const together = api.attackLock("player", 0);

        window.reset();
        window.park("player", "Freed the Matchless General");
        window.topdeck("player", "Celtic Guardian");
        window.topdeck("player", "Pot of Greed");
        api.drawStep("player");
        const freed = { hand: window.names(window.duel.player.hand), deck: window.names(window.duel.player.deck) };

        window.reset();
        window.park("player", "Gradius");
        api.option("player");
        const host = window.duel.player.monsters[0];
        const option = window.duel.player.monsters.find((m) => m && m.name === "Gradius' Option");
        const matched = option && api.getStats(option).atk === api.getStats(host).atk;
        window.duel.player.monsters[0] = null;
        api.render();
        const gone = window.names(window.duel.player.monsters);

        window.reset();
        const sprite = window.park("player", "Woodland Sprite");
        window.duel.player.spells[0] = Object.assign(window.grab("Axe of Despair"), {
          faceup: true, equipTo: window.duel.player.monsters[sprite].uid, equipAtk: 1000,
        });
        const wood = await api.ignite("player", "Woodland Sprite");
        const woods = { ok: wood, lp: window.duel.ai.lp, spell: window.duel.player.spells[0] };

        window.reset();
        window.park("ai", "Gray Wing");
        window.duel.ai.hand = [window.grab("Pot of Greed")];
        window.duel.phase = "main1";
        const gray = await api.ignite("ai", "Gray Wing");
        const grayWing = window.duel.ai.monsters[0];

        window.reset();
        window.park("player", "Summoned Skull");
        window.park("player", "Winged Minion");
        const minion = await api.ignite("player", "Winged Minion");
        const boosted = api.getStats(window.duel.player.monsters[0]).atk;

        window.reset();
        window.park("player", "Throwstone Unit");
        window.park("ai", "Spear Dragon");
        const stone = await api.ignite("player", "Throwstone Unit");
        const thrown = { ok: stone, player: window.names(window.duel.player.monsters), ai: window.names(window.duel.ai.monsters) };

        window.reset();
        window.park("ai", "Spirit Ryu");
        window.duel.ai.hand = [window.grab("Cave Dragon")];
        window.park("player", "Celtic Guardian");
        await api.battle(window.duel.ai, 0, window.duel.player, 0);
        const ryu = { player: window.names(window.duel.player.monsters), ryu: window.names(window.duel.ai.monsters), gy: window.names(window.duel.ai.gy) };

        window.reset();
        window.park("player", "Thunder Nyan Nyan");
        window.park("player", "Summoned Skull");
        api.render();
        const nyan = window.names(window.duel.player.monsters);

        window.reset();
        window.park("player", "Yata-Garasu");
        window.duel.player.monsters[0].spiritDue = window.duel.turnCount;
        await api.playFaceup("player", "Spiritual Energy Settle Machine");
        window.duel.player.hand = [window.grab("Pot of Greed")];
        api.endSweep();
        const stayed = window.names(window.duel.player.monsters);
        const discarded = window.names(window.duel.player.gy);
        await api.cast("ai", "Harpie's Feather Duster");
        const returned = window.names(window.duel.player.hand);

        window.reset();
        window.park("ai", "Blue-Eyes White Dragon");
        await api.playFaceup("player", "Array of Revealing Light");
        await api.summon("player", "Spear Dragon");
        await api.summon("player", "Celtic Guardian");
        const sealed = {
          dragon: api.attackLock("player", window.duel.player.monsters.findIndex((m) => m && m.name === "Spear Dragon")),
          warrior: api.attackLock("player", window.duel.player.monsters.findIndex((m) => m && m.name === "Celtic Guardian")),
        };

        return {
          inaba: inaba, hino: hino, yamata: yamata, yata: yata, fiber: fiber,
          cave: cave, blocked: blocked, alone: alone, together: together,
          freed: freed, matched: matched, gone: gone, woods: woods, gray: gray,
          grayTwice: grayWing && grayWing.grayTwice, minion: minion, boosted: boosted,
          thrown: thrown, ryu: ryu, nyan: nyan, stayed: stayed, discarded: discarded,
          returned: returned, sealed: sealed,
        };
      });
      assert.equal(result.inaba.lp, 3300);
      assert.deepEqual(result.inaba.still, ["Celtic Guardian"]);
      assert.deepEqual(result.hino, []);
      assert.equal(result.yamata, 5);
      assert.deepEqual(result.yata.hand, ["Yata-Garasu"]);
      assert.equal(result.yata.skip, false);
      assert.equal(result.fiber.name, "Fiber Jar");
      assert.equal(result.fiber.friend, "Celtic Guardian");
      assert.equal(result.fiber.deck, true);
      assert.equal(result.cave.name, "Cave Dragon");
      assert.equal(result.blocked, null);
      assert.equal(result.alone, "Needs another Dragon");
      assert.equal(result.together, "");
      assert.deepEqual(result.freed.hand, ["Celtic Guardian"]);
      assert.ok(result.freed.deck.indexOf("Pot of Greed") >= 0);
      assert.equal(result.matched, true);
      assert.deepEqual(result.gone, []);
      assert.equal(result.woods.ok, true);
      assert.equal(result.woods.lp, 3500);
      assert.equal(result.woods.spell, null);
      assert.equal(result.gray, true);
      assert.equal(result.grayTwice, 4);
      assert.equal(result.minion, true);
      assert.equal(result.boosted, 3200);
      assert.equal(result.thrown.ok, true);
      assert.deepEqual(result.thrown.player, []);
      assert.deepEqual(result.thrown.ai, []);
      assert.deepEqual(result.ryu.player, []);
      assert.deepEqual(result.ryu.ryu, ["Spirit Ryu"]);
      assert.ok(result.ryu.gy.indexOf("Cave Dragon") >= 0);
      assert.deepEqual(result.nyan, ["Summoned Skull"]);
      assert.deepEqual(result.stayed, ["Yata-Garasu"]);
      assert.deepEqual(result.discarded, ["Pot of Greed"]);
      assert.ok(result.returned.indexOf("Yata-Garasu") >= 0);
      assert.equal(result.sealed.dragon, "Array of Revealing Light");
      assert.equal(result.sealed.warrior, "");
      failQuiet();
    });

    await t.test("the binder and the shop fit on a phone", async () => {
      await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
      await page.evaluate(() => {
        const toast = document.getElementById("toast");
        if (toast) {
          toast.textContent = "";
          toast.classList.remove("show");
        }
        document.getElementById("duel").hidden = true;
        document.getElementById("duel").classList.remove("active");
        document.getElementById("btnBinder").click();
      });
      await page.waitForSelector("#binderSets button");
      const binder = await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll("#binderSets button"));
        const darkness = buttons.find((btn) => btn.textContent === "Darkness");
        if (darkness) darkness.click();
        const grid = document.querySelector("#binder .binder-grid");
        const cols = grid ? getComputedStyle(grid).gridTemplateColumns.split(" ").length : 0;
        const cards = document.querySelectorAll("#binder .binder-card");
        const missing = document.querySelectorAll("#binder .binder-card.missing");
        const strip = document.getElementById("binderSets");
        const pageWide = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        return {
          chips: buttons.map((btn) => btn.textContent),
          cols: cols,
          cards: cards.length,
          missing: missing.length,
          stripScroll: strip.scrollWidth >= strip.clientWidth,
          pageWide: pageWide,
          title: document.querySelector("#binder .binder-head strong") && document.querySelector("#binder .binder-head strong").textContent,
        };
      });
      assert.ok(binder.chips.indexOf("Darkness") >= 0);
      assert.equal(binder.cols, 4);
      assert.equal(binder.cards, 101);
      assert.equal(binder.missing, 101);
      assert.equal(binder.stripScroll, true);
      assert.ok(binder.pageWide <= 1);
      assert.equal(binder.title, "Legacy of Darkness");

      await page.evaluate(() => {
        const input = document.getElementById("binderSearch");
        input.value = "Yata";
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await page.waitForFunction(() => document.querySelectorAll("#binder .binder-card").length === 1);
      await page.click("#binder .binder-card");
      await page.waitForSelector("#buildOverlay.open");
      const detail = await page.evaluate(() => ({
        name: document.getElementById("buildCardName").textContent,
        stats: document.getElementById("buildStats").textContent,
        desc: document.getElementById("buildDesc").textContent,
        count: document.getElementById("buildCount").textContent,
      }));
      assert.equal(detail.name, "Yata-Garasu");
      assert.match(detail.stats, /Secret Rare/);
      assert.match(detail.desc, /Draw Phase/);
      assert.match(detail.count, /Not in your collection/);
      await page.click("#buildClose");
      await page.waitForFunction(() => !document.getElementById("buildOverlay").classList.contains("open"));

      await page.evaluate(() => document.getElementById("btnShop").click());
      await page.waitForSelector("#shopList .shop-row");
      const shop = await page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll("#shopList .shop-row"));
        const lod = rows.find((row) => row.textContent.indexOf("Legacy of Darkness") >= 0);
        const list = document.getElementById("shopList");
        if (lod) lod.scrollIntoView({ block: "center" });
        const box = lod ? lod.getBoundingClientRect() : null;
        const listBox = list.getBoundingClientRect();
        const buttons = lod ? Array.from(lod.querySelectorAll("button")).map((btn) => ({
          text: btn.textContent, disabled: btn.disabled,
        })) : [];
        const deal = rows.find((row) => row.className.indexOf("deal") >= 0);
        return {
          found: !!lod,
          sub: lod ? lod.querySelector(".sub").textContent : "",
          buttons: buttons,
          inside: !!(box && box.left >= listBox.left - 1 && box.right <= listBox.right + 1),
          pageWide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          deal: deal ? deal.textContent : "",
          rows: rows.length,
          titleFits: document.querySelector("#shop h2").scrollWidth <= document.querySelector("#shop h2").clientWidth + 1,
          greetFits: document.getElementById("shopGreet").scrollWidth <= document.getElementById("shopGreet").clientWidth + 1,
        };
      });
      assert.equal(shop.found, true);
      assert.match(shop.sub, /Beat Pegasus to unlock/);
      assert.deepEqual(shop.buttons.map((btn) => btn.text), ["Buy 1", "Buy 5", "Buy 10"]);
      assert.ok(shop.buttons.every((btn) => btn.disabled));
      assert.equal(shop.inside, true);
      assert.ok(shop.pageWide <= 1);
      assert.match(shop.deal, /Daily deal/);
      assert.equal(shop.titleFits, true);
      assert.equal(shop.greetFits, true);
      await page.screenshot({ path: "/opt/cursor/artifacts/lod-shop-phone.png" });
      await page.evaluate(() => document.getElementById("btnBinder").click());
      await page.waitForSelector("#binder .binder-card");
      await page.screenshot({ path: "/opt/cursor/artifacts/lod-binder-phone.png" });
      failQuiet();
    });
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
