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
  await page.waitForFunction(() => window.ClassicDuel && window.ClassicDuel.card("Lava Golem"));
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
      st.player.skipDraw = false;
      st.ai.skipDraw = false;
      st.player.skipDraws = 0;
      st.ai.skipDraws = 0;
      st.player.lavaLock = 0;
      st.ai.lavaLock = 0;
      st.battleVictor = null;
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
      return (list || []).filter(Boolean).map((c) => c.name || "");
    };
  });
  return { page: page, errors: errors };
}

test("Pharaonic Guardian cards and effects", { timeout: 180000 }, async (t) => {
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
        const set = window.PACK_SETS["Pharaonic Guardian"];
        const buckets = ["Common", "Rare", "Super Rare", "Ultra Rare", "Secret Rare"];
        const names = [];
        buckets.forEach((rarity) => (set[rarity] || []).forEach((name) => names.push(name)));
        const missing = names.filter((name) => !api.card(name));
        const oldRandom = Math.random;
        Math.random = () => 0;
        const pulled = api.pullPack("Pharaonic Guardian", [], false, false);
        Math.random = oldRandom;
        const binder = api.binderStats().find((g) => g.title === "Pharaonic Guardian");
        const keys = Object.keys(localStorage).filter((key) => key.indexOf("classicDuel") === 0);
        return {
          count: names.length,
          unique: new Set(names).size,
          missing: missing,
          secrets: (set["Secret Rare"] || []).slice().sort(),
          limits: {
            terra: api.card("Terraforming").limit,
            reason: api.card("Reasoning").limit,
            dust: api.card("Trap Dustshoot").limit,
          },
          secretPull: pulled[pulled.length - 1],
          owned: api.owned("Lava Golem") + api.owned("Book of Moon") + api.owned("Necrovalley"),
          binder: binder && binder.id,
          wallet: api.wallet().sets,
          keys: keys,
          deal: !!(api.dailyDeal() && api.dailyDeal().name),
        };
      });
      assert.equal(info.count, 108);
      assert.equal(info.unique, 108);
      assert.deepEqual(info.missing, []);
      assert.deepEqual(info.secrets, ["Lava Golem", "Ring of Destruction"]);
      assert.equal(info.limits.terra, 1);
      assert.equal(info.limits.reason, 1);
      assert.equal(info.limits.dust, 0);
      assert.equal(info.secretPull.rarity, "Secret Rare");
      assert.ok(info.secrets.indexOf(info.secretPull.name) >= 0);
      assert.equal(info.owned, 0);
      assert.equal(info.binder, "pgd");
      assert.equal(info.wallet.indexOf("Pharaonic Guardian"), -1);
      assert.ok(info.keys.indexOf("classicDuel_collection_v1") >= 0);
      assert.ok(info.keys.every((key) => key.indexOf("pgd") < 0));
      assert.equal(info.deal, true);
      failQuiet();
    });

    await t.test("lava golem, nightmare wheel, book of moon, and the graveyard", async () => {
      const result = await page.evaluate(async () => {
        const api = window.ClassicDuel;
        window.reset();
        window.park("player", "Celtic Guardian");
        window.park("player", "Silver Fang");
        const lava = await api.summon("ai", "Lava Golem");
        const afterLava = window.names(window.duel.player.monsters);
        const locked = await api.summon("ai", "Celtic Guardian");
        await api.standby("player");
        const lavaLp = window.duel.player.lp;

        window.reset();
        window.park("player", "Celtic Guardian");
        const wheel = await api.playTrap("ai", "Nightmare Wheel");
        window.duel.phase = "battle";
        const lock = api.attackLock("player", 0);
        const beforeBurn = window.duel.player.lp;
        await api.standby("ai");
        const burned = window.duel.player.lp;
        window.duel.player.monsters[0] = null;
        await api.standby("ai");
        const wheelGone = window.names(window.duel.ai.spells);
        const burnedTwice = window.duel.player.lp;

        window.reset();
        window.park("player", "Summoned Skull");
        const moon = await api.cast("ai", "Book of Moon");
        const booked = window.duel.player.monsters[0];

        window.reset();
        window.duel.ai.gy.push(window.make("Celtic Guardian"));
        const reborn = await api.cast("ai", "Monster Reborn");
        const rebornName = window.names(window.duel.ai.monsters);

        window.reset();
        await api.playFaceup("player", "Necrovalley");
        window.park("player", "Gravekeeper's Spear Soldier");
        const boosted = api.getStats(window.duel.player.monsters[0]).atk;
        window.duel.ai.gy.push(window.make("Celtic Guardian"));
        await api.cast("ai", "Monster Reborn");
        const sealed = window.names(window.duel.ai.monsters);
        window.park("ai", "Gravekeeper's Chief");
        window.duel.ai.gy.push(window.make("Celtic Guardian"));
        await api.cast("ai", "Monster Reborn");
        const chief = window.names(window.duel.ai.monsters);

        window.reset();
        await api.playFaceup("ai", "Necrovalley");
        window.duel.player.hand = [window.make("Celtic Guardian"), window.make("Pot of Greed")];
        window.duel.ai.hand = [window.make("Silver Fang"), window.make("Sparks")];
        const tribute = await api.cast("ai", "Royal Tribute");
        const hands = {
          player: window.names(window.duel.player.hand),
          ai: window.names(window.duel.ai.hand),
        };

        return {
          lava: lava && lava.name,
          afterLava: afterLava,
          locked: locked,
          lavaLp: lavaLp,
          wheel: wheel,
          lock: lock,
          burned: beforeBurn - burned,
          wheelGone: wheelGone,
          burnedTwice: beforeBurn - burnedTwice,
          moon: moon,
          booked: booked && { name: booked.name, faceup: booked.faceup, position: booked.position },
          reborn: reborn,
          rebornName: rebornName,
          boosted: boosted,
          sealed: sealed,
          chief: chief,
          tribute: tribute,
          hands: hands,
        };
      });
      assert.equal(result.lava, "Lava Golem");
      assert.deepEqual(result.afterLava, ["Lava Golem"]);
      assert.equal(result.locked, null);
      assert.equal(result.lavaLp, 3000);
      assert.equal(result.wheel, true);
      assert.equal(result.lock, "Nightmare Wheel");
      assert.equal(result.burned, 500);
      assert.deepEqual(result.wheelGone, []);
      assert.equal(result.burnedTwice, 500);
      assert.equal(result.moon, true);
      assert.deepEqual(result.booked, { name: "Summoned Skull", faceup: false, position: "def" });
      assert.equal(result.reborn, true);
      assert.deepEqual(result.rebornName, ["Celtic Guardian"]);
      assert.equal(result.boosted, 2000);
      assert.deepEqual(result.sealed, []);
      assert.ok(result.chief.indexOf("Celtic Guardian") >= 0);
      assert.ok(result.chief.indexOf("Gravekeeper's Chief") >= 0);
      assert.equal(result.tribute, true);
      assert.deepEqual(result.hands.player, ["Pot of Greed"]);
      assert.deepEqual(result.hands.ai, ["Sparks"]);
      failQuiet();
    });

    await t.test("battle tricks, draws, and burns", async () => {
      const result = await page.evaluate(async () => {
        const api = window.ClassicDuel;
        window.reset();
        window.duel.phase = "battle";
        window.park("player", "Sasuke Samurai");
        window.park("ai", "Man-Eater Bug", "def", false);
        await api.battle(window.duel.player, 0, window.duel.ai, 0);
        const sasuke = {
          player: window.names(window.duel.player.monsters),
          ai: window.names(window.duel.ai.monsters),
          gy: window.names(window.duel.ai.gy),
          lp: window.duel.player.lp,
        };

        window.reset();
        window.duel.phase = "battle";
        window.park("player", "Celtic Guardian");
        window.park("ai", "Spirit Reaper");
        await api.battle(window.duel.player, 0, window.duel.ai, 0);
        const reaper = window.names(window.duel.ai.monsters);
        window.reset();
        window.duel.phase = "battle";
        window.park("player", "Spirit Reaper");
        window.duel.ai.hand.push(window.make("Pot of Greed"));
        await api.battle(window.duel.player, 0, window.duel.ai, -1);
        const direct = { hand: window.names(window.duel.ai.hand), lp: window.duel.ai.lp };

        window.reset();
        window.duel.phase = "battle";
        window.park("ai", "Don Zaloog");
        window.duel.player.hand.push(window.make("Pot of Greed"));
        window.topdeck("player", "Silver Fang");
        window.topdeck("player", "Beaver Warrior");
        await api.battle(window.duel.ai, 0, window.duel.player, -1);
        const zaloog = {
          hand: window.names(window.duel.player.hand),
          deck: window.duel.player.deck.length,
          lp: window.duel.player.lp,
        };

        window.reset();
        window.duel.phase = "battle";
        window.park("player", "Celtic Guardian");
        window.park("ai", "Yomi Ship");
        await api.battle(window.duel.player, 0, window.duel.ai, 0);
        const yomi = {
          player: window.names(window.duel.player.monsters),
          ai: window.names(window.duel.ai.monsters),
        };

        window.reset();
        window.duel.phase = "battle";
        window.park("player", "Celtic Guardian");
        window.park("ai", "Pyramid Turtle");
        window.topdeck("ai", "Skull Servant");
        await api.battle(window.duel.player, 0, window.duel.ai, 0);
        const turtle = window.names(window.duel.ai.monsters);

        window.reset();
        window.park("ai", "King Tiger Wanghu");
        const small = await api.summon("player", "Celtic Guardian");
        const smallField = window.names(window.duel.player.monsters);
        window.duel.player.normalSummoned = false;
        const big = await api.summon("player", "Gemini Elf");
        const bigMon = window.duel.player.monsters.find((m) => m && m.name === "Gemini Elf");
        const bigAtk = bigMon ? api.getStats(bigMon).atk : 0;

        window.reset();
        window.park("player", "Celtic Guardian");
        await api.summon("ai", "Dark Jeroid");
        const jeroid = api.getStats(window.duel.player.monsters[0]).atk;

        window.reset();
        await api.summon("ai", "Gravekeeper's Curse");
        const curseLp = window.duel.player.lp;

        window.reset();
        for (let i = 0; i < 4; i++) window.topdeck("ai", "Silver Fang");
        const greed = await api.playTrap("ai", "Reckless Greed");
        const drew = window.duel.ai.hand.length;
        const skipped = await api.drawStep("ai");
        const afterSkip = window.duel.ai.hand.length;

        window.reset();
        window.park("player", "Celtic Guardian");
        const ring = await api.playTrap("ai", "Ring of Destruction");
        const ringResult = {
          lp: [window.duel.player.lp, window.duel.ai.lp],
          field: window.names(window.duel.player.monsters),
        };

        window.reset();
        await api.playFaceup("player", "Dark Room of Nightmare");
        await api.cast("player", "Sparks");
        const room = window.duel.ai.lp;

        window.reset();
        window.duel.ai.gy.push(window.make("Skull Servant"));
        window.duel.player.gy.push(window.make("Celtic Guardian"));
        const life = await api.cast("ai", "Book of Life");
        const lifeField = window.names(window.duel.ai.monsters);
        const lifeBan = window.duel.player.banished.map((c) => (c && (c.name || (c.card && c.card.name))) || "");
        window.reset();
        await api.playFaceup("player", "Necrovalley");
        window.duel.ai.gy.push(window.make("Skull Servant"));
        window.duel.player.gy.push(window.make("Celtic Guardian"));
        await api.cast("ai", "Book of Life");
        const lifeSealed = window.names(window.duel.ai.monsters);

        window.reset();
        window.topdeck("ai", "Necrovalley");
        const terra = await api.cast("ai", "Terraforming");
        const terraHand = window.names(window.duel.ai.hand);

        window.reset();
        window.duel.ai.gy.push(window.make("Summoned Skull"));
        const treasure = await api.playTrap("ai", "Pharaoh's Treasure");
        const buried = window.duel.ai.deck.find((c) => c && c.treasure);
        if (buried) {
          window.duel.ai.deck = window.duel.ai.deck.filter((c) => c !== buried);
          window.duel.ai.deck.push(buried);
        }
        await api.drawStep("ai");
        const treasureHand = window.names(window.duel.ai.hand);
        const treasureGy = window.names(window.duel.ai.gy);

        window.reset();
        window.park("ai", "Gravekeeper's Spy", "def", false);
        window.topdeck("ai", "Gravekeeper's Curse");
        window.duel.phase = "battle";
        window.park("player", "Celtic Guardian");
        await api.battle(window.duel.player, 0, window.duel.ai, 0);
        const spy = window.names(window.duel.ai.monsters);

        window.reset();
        window.duel.phase = "battle";
        window.park("player", "Gravekeeper's Vassal");
        window.duel.ai.hand.push(window.make("Kuriboh"));
        await api.battle(window.duel.player, 0, window.duel.ai, -1);
        const vassal = { lp: window.duel.ai.lp, kuriboh: window.names(window.duel.ai.hand) };

        return {
          sasuke: sasuke, reaper: reaper, direct: direct, zaloog: zaloog, yomi: yomi,
          turtle: turtle, small: small && small.name, smallField: smallField, big: big && big.name,
          bigAtk: bigAtk, jeroid: jeroid, curseLp: curseLp, greed: greed, drew: drew,
          skipped: skipped, afterSkip: afterSkip, ring: ring, ringResult: ringResult, room: room,
          life: life, lifeField: lifeField, lifeBan: lifeBan, lifeSealed: lifeSealed,
          terra: terra, terraHand: terraHand, treasure: treasure, treasureHand: treasureHand,
          treasureGy: treasureGy, spy: spy, vassal: vassal,
        };
      });
      assert.deepEqual(result.sasuke.player, ["Sasuke Samurai"]);
      assert.deepEqual(result.sasuke.ai, []);
      assert.deepEqual(result.sasuke.gy, ["Man-Eater Bug"]);
      assert.equal(result.sasuke.lp, 4000);
      assert.deepEqual(result.reaper, ["Spirit Reaper"]);
      assert.deepEqual(result.direct.hand, []);
      assert.equal(result.direct.lp, 3700);
      assert.deepEqual(result.zaloog.hand, []);
      assert.equal(result.zaloog.deck, 2);
      assert.equal(result.zaloog.lp, 2600);
      assert.deepEqual(result.yomi.player, []);
      assert.deepEqual(result.yomi.ai, []);
      assert.deepEqual(result.turtle, ["Skull Servant"]);
      assert.equal(result.small, "");
      assert.deepEqual(result.smallField, []);
      assert.equal(result.big, "Gemini Elf");
      assert.equal(result.bigAtk, 1900);
      assert.equal(result.jeroid, 600);
      assert.equal(result.curseLp, 3500);
      assert.equal(result.greed, true);
      assert.equal(result.drew, 2);
      assert.equal(result.skipped, true);
      assert.equal(result.afterSkip, 2);
      assert.equal(result.ring, true);
      assert.deepEqual(result.ringResult.lp, [2600, 2600]);
      assert.deepEqual(result.ringResult.field, []);
      assert.equal(result.room, 3500);
      assert.equal(result.life, true);
      assert.deepEqual(result.lifeField, ["Skull Servant"]);
      assert.deepEqual(result.lifeBan, ["Celtic Guardian"]);
      assert.deepEqual(result.lifeSealed, []);
      assert.equal(result.terra, true);
      assert.deepEqual(result.terraHand, ["Necrovalley"]);
      assert.equal(result.treasure, true);
      assert.deepEqual(result.treasureHand, ["Summoned Skull"]);
      assert.ok(result.treasureGy.indexOf("Pharaoh's Treasure") >= 0);
      assert.ok(result.spy.indexOf("Gravekeeper's Spy") >= 0);
      assert.ok(result.spy.indexOf("Gravekeeper's Curse") >= 0);
      assert.equal(result.vassal.lp, 3300);
      assert.deepEqual(result.vassal.kuriboh, ["Kuriboh"]);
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
        const guardian = buttons.find((btn) => btn.textContent === "Guardian");
        if (guardian) guardian.click();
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
          stripScroll: strip.scrollWidth > strip.clientWidth,
          pageWide: pageWide,
          title: document.querySelector("#binder .binder-head strong") && document.querySelector("#binder .binder-head strong").textContent,
        };
      });
      assert.ok(binder.chips.indexOf("Guardian") > binder.chips.indexOf("Darkness"));
      assert.equal(binder.cols, 4);
      assert.equal(binder.cards, 108);
      assert.equal(binder.missing, 108);
      assert.equal(binder.stripScroll, true);
      assert.ok(binder.pageWide <= 1);
      assert.equal(binder.title, "Pharaonic Guardian");

      await page.evaluate(() => {
        const input = document.getElementById("binderSearch");
        input.value = "Lava Golem";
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
      assert.equal(detail.name, "Lava Golem");
      assert.match(detail.stats, /Secret Rare/);
      assert.match(detail.desc, /Standby Phase/);
      assert.match(detail.count, /Not in your collection/);
      await page.click("#buildClose");
      await page.waitForFunction(() => !document.getElementById("buildOverlay").classList.contains("open"));

      await page.evaluate(() => document.getElementById("btnShop").click());
      await page.waitForSelector("#shopList .shop-row");
      const shop = await page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll("#shopList .shop-row"));
        const labels = rows.map((row) => {
          const name = row.querySelector(".nm");
          return name ? name.textContent : "";
        });
        const pgd = rows.find((row) => row.textContent.indexOf("Pharaonic Guardian") >= 0);
        const list = document.getElementById("shopList");
        if (pgd) pgd.scrollIntoView({ block: "center" });
        const box = pgd ? pgd.getBoundingClientRect() : null;
        const listBox = list.getBoundingClientRect();
        const buttons = pgd ? Array.from(pgd.querySelectorAll("button")).map((btn) => ({
          text: btn.textContent, disabled: btn.disabled,
        })) : [];
        const deal = rows.find((row) => row.className.indexOf("deal") >= 0);
        const name = pgd && pgd.querySelector(".nm");
        return {
          labels: labels,
          found: !!pgd,
          sub: pgd ? pgd.querySelector(".sub").textContent : "",
          buttons: buttons,
          inside: !!(box && box.left >= listBox.left - 1 && box.right <= listBox.right + 1),
          nameFits: !!(name && name.scrollWidth <= name.clientWidth + 1),
          pageWide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          deal: deal ? deal.textContent : "",
          titleFits: document.querySelector("#shop h2").scrollWidth <= document.querySelector("#shop h2").clientWidth + 1,
          greetFits: document.getElementById("shopGreet").scrollWidth <= document.getElementById("shopGreet").clientWidth + 1,
        };
      });
      const lodAt = shop.labels.indexOf("Legacy of Darkness");
      const pgdAt = shop.labels.indexOf("Pharaonic Guardian");
      assert.ok(lodAt >= 0 && pgdAt === lodAt + 1);
      assert.equal(shop.found, true);
      assert.match(shop.sub, /Beat Pegasus to unlock/);
      assert.deepEqual(shop.buttons.map((btn) => btn.text), ["Buy 1", "Buy 5", "Buy 10"]);
      assert.ok(shop.buttons.every((btn) => btn.disabled));
      assert.equal(shop.inside, true);
      assert.equal(shop.nameFits, true);
      assert.ok(shop.pageWide <= 1);
      assert.match(shop.deal, /Daily deal/);
      assert.equal(shop.titleFits, true);
      assert.equal(shop.greetFits, true);
      await page.screenshot({ path: "/opt/cursor/artifacts/pgd-shop-phone.png" });
      await page.evaluate(() => document.getElementById("btnBinder").click());
      await page.waitForSelector("#binder .binder-card");
      await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll("#binderSets button"));
        const guardian = buttons.find((btn) => btn.textContent === "Guardian");
        if (guardian) guardian.click();
        const input = document.getElementById("binderSearch");
        if (input) {
          input.value = "";
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }
      });
      await page.waitForFunction(() => document.querySelectorAll("#binder .binder-card").length === 108);
      await page.screenshot({ path: "/opt/cursor/artifacts/pgd-binder-phone.png" });
      failQuiet();
    });
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
