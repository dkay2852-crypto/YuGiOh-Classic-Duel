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
  await page.waitForFunction(() => window.ClassicDuel && window.ClassicDuel.card("Dark Magician Girl"));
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
      st.player.extra = [];
      st.ai.extra = [];
      st.player.waveLock = 0;
      st.ai.waveLock = 0;
      st.player.noBattle = 0;
      st.ai.noBattle = 0;
      st.player.meteorain = 0;
      st.ai.meteorain = 0;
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

test("Magician's Force cards and effects", { timeout: 180000 }, async (t) => {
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
      const html = await readFile(path.join(root, "index.html"), "utf8");
      assert.match(html, /set: "Magician's Force", short: "Magician's Force", price: 340/);
      const info = await page.evaluate(() => {
        const api = window.ClassicDuel;
        const set = window.PACK_SETS["Magician's Force"];
        const buckets = ["Common", "Rare", "Super Rare", "Ultra Rare", "Secret Rare"];
        const names = [];
        buckets.forEach((rarity) => (set[rarity] || []).forEach((name) => names.push(name)));
        const missing = names.filter((name) => !api.card(name));
        const oldRandom = Math.random;
        Math.random = () => 0;
        const pulled = api.pullPack("Magician's Force", [], false, false);
        Math.random = oldRandom;
        const binder = api.binderStats().find((g) => g.title === "Magician's Force");
        const keys = Object.keys(localStorage).filter((key) => key.indexOf("classicDuel") === 0);
        const xyz = api.card("XYZ-Dragon Cannon");
        const head = api.card("X-Head Cannon");
        return {
          count: names.length,
          unique: new Set(names).size,
          missing: missing,
          secrets: (set["Secret Rare"] || []).slice().sort(),
          limits: {
            scientist: api.card("Magical Scientist").limit,
            canceller: api.card("Spell Canceller").limit,
            kaiser: api.card("Kaiser Colosseum").limit,
            driver: api.card("Mass Driver").limit,
            rivalry: api.card("Rivalry of Warlords").limit,
          },
          secretPull: pulled[pulled.length - 1],
          owned: api.owned("Dark Magician Girl") + api.owned("Breaker the Magical Warrior") + api.owned("Amazoness Swords Woman") + api.owned("Dark Paladin"),
          binder: binder && binder.id,
          wallet: api.wallet().sets,
          keys: keys,
          deal: !!(api.dailyDeal() && api.dailyDeal().name),
          xyz: xyz && { type: xyz.type, fusion: !!xyz.isFusion },
          head: head && head.type,
          yugi: api.decks.yugi.main,
          mai: api.tourneyDeck("mai").main,
        };
      });
      assert.equal(info.count, 108);
      assert.equal(info.unique, 108);
      assert.deepEqual(info.missing, []);
      assert.deepEqual(info.secrets, ["Dark Magician Girl", "Diffusion Wave-Motion"]);
      assert.equal(info.limits.scientist, 0);
      assert.equal(info.limits.canceller, 0);
      assert.equal(info.limits.kaiser, 0);
      assert.equal(info.limits.driver, 0);
      assert.equal(info.limits.rivalry, 0);
      assert.equal(info.secretPull.rarity, "Secret Rare");
      assert.ok(info.secrets.indexOf(info.secretPull.name) >= 0);
      assert.equal(info.owned, 0);
      assert.equal(info.binder, "mfc");
      assert.equal(info.wallet.indexOf("Magician's Force"), -1);
      assert.ok(info.keys.indexOf("classicDuel_collection_v1") >= 0);
      assert.ok(info.keys.every((key) => key.indexOf("mfc") < 0));
      assert.equal(info.deal, true);
      assert.equal(info.xyz.type, "Normal Monster");
      assert.equal(info.xyz.fusion, false);
      assert.equal(info.head, "Normal Monster");
      assert.equal(info.yugi.length, 40);
      assert.equal(info.yugi.filter((name) => name === "Dark Magician Girl").length, 1);
      assert.equal(info.mai.length, 40);
      assert.ok(info.mai.indexOf("Amazoness Swords Woman") >= 0);
      assert.ok(info.mai.indexOf("Amazoness Fighter") >= 0);
      failQuiet();
    });

    await t.test("girl, paladin, breaker, and the ritual", async () => {
      const result = await page.evaluate(async () => {
        const api = window.ClassicDuel;
        window.reset();
        window.park("ai", "Dark Magician Girl");
        window.duel.player.gy.push(window.make("Dark Magician"));
        window.duel.ai.gy.push(window.make("Dark Magician"));
        const girl = api.getStats(window.duel.ai.monsters[0]).atk;

        window.reset();
        window.duel.ai.extra.push(window.make("Dark Paladin"));
        window.duel.ai.hand.push(window.make("Dark Magician"), window.make("Buster Blader"), window.make("Polymerization"));
        const options = api.possibleFusions("ai");
        const paladinOpt = options.find((o) => o.fusion.result === "Dark Paladin");
        const fused = paladinOpt ? api.performFusion(window.duel.ai, window.duel.ai.hand.find((c) => c.name === "Polymerization").uid, paladinOpt) : false;
        const pal = window.duel.ai.monsters.find((m) => m && m.name === "Dark Paladin");
        const base = pal ? api.getStats(pal).atk : 0;
        window.duel.player.gy.push(window.make("Baby Dragon"));
        const boosted = pal ? api.getStats(pal).atk : 0;
        window.duel.ai.hand.push(window.make("Pot of Greed"));
        const before = window.duel.ai.lp;
        const hinotama = await api.cast("player", "Hinotama");
        const negated = { lp: window.duel.ai.lp, hand: window.duel.ai.hand.length, before: before, cast: hinotama };

        window.reset();
        const summoned = await api.summon("ai", "Breaker the Magical Warrior");
        const breaker = window.duel.ai.monsters.find((m) => m && m.name === "Breaker the Magical Warrior");
        const withCounter = breaker ? api.getStats(breaker).atk : 0;
        await api.setTrap("player", "Trap Hole");
        const popped = await api.ignite("ai", "Breaker the Magical Warrior");
        const afterPop = breaker ? api.getStats(breaker).atk : 0;
        const trapGone = window.names(window.duel.player.spells);

        window.reset();
        window.park("ai", "Celtic Guardian");
        window.duel.ai.hand.push(window.make("Paladin of White Dragon"));
        window.topdeck("ai", "Blue-Eyes White Dragon");
        const ritual = await api.cast("ai", "White Dragon Ritual");
        const field = window.names(window.duel.ai.monsters);
        const gy = window.names(window.duel.ai.gy);
        const bewd = window.duel.ai.monsters.find((m) => m && m.name === "Blue-Eyes White Dragon");
        window.duel.phase = "battle";
        const lock = bewd ? api.attackLock("ai", window.duel.ai.monsters.indexOf(bewd)) : "";

        return {
          girl: girl,
          fused: fused,
          base: base,
          boosted: boosted,
          negated: negated,
          summoned: summoned && summoned.name,
          withCounter: withCounter,
          popped: popped,
          afterPop: afterPop,
          trapGone: trapGone,
          ritual: ritual,
          field: field,
          gy: gy,
          lock: lock,
        };
      });
      assert.equal(result.girl, 2600);
      assert.equal(result.fused, true);
      assert.equal(result.base, 2900);
      assert.equal(result.boosted, 3400);
      assert.equal(result.negated.cast, true);
      assert.equal(result.negated.lp, result.negated.before);
      assert.equal(result.negated.hand, 0);
      assert.equal(result.summoned, "Breaker the Magical Warrior");
      assert.equal(result.withCounter, 1900);
      assert.equal(result.popped, true);
      assert.equal(result.afterPop, 1600);
      assert.deepEqual(result.trapGone, []);
      assert.equal(result.ritual, true);
      assert.deepEqual(result.field, ["Blue-Eyes White Dragon"]);
      assert.ok(result.gy.indexOf("Paladin of White Dragon") >= 0);
      assert.ok(result.gy.indexOf("Celtic Guardian") >= 0);
      assert.match(result.lock, /cannot attack/);
      failQuiet();
    });

    await t.test("amazoness, mage power, diffusion, and the power stone", async () => {
      const result = await page.evaluate(async () => {
        const api = window.ClassicDuel;
        window.reset();
        window.duel.phase = "battle";
        window.park("player", "Amazoness Swords Woman");
        window.park("ai", "Summoned Skull");
        await api.battle(window.duel.ai, 0, window.duel.player, 0);
        const swords = { player: window.duel.player.lp, ai: window.duel.ai.lp, field: window.names(window.duel.player.monsters) };

        window.reset();
        window.duel.phase = "battle";
        window.park("ai", "Amazoness Fighter");
        window.park("player", "Summoned Skull");
        await api.battle(window.duel.ai, 0, window.duel.player, 0);
        const fighter = {
          player: window.duel.player.lp,
          ai: window.duel.ai.lp,
          aiField: window.names(window.duel.ai.monsters),
          playerField: window.names(window.duel.player.monsters),
        };

        window.reset();
        window.park("ai", "Celtic Guardian");
        const mon = window.duel.ai.monsters[0];
        const equip = window.make("Mage Power");
        equip.faceup = true;
        equip.equipTo = mon.uid;
        window.duel.ai.spells[0] = equip;
        const one = api.getStats(mon);
        const extra = window.make("Mountain");
        extra.faceup = true;
        window.duel.ai.spells[1] = extra;
        const two = api.getStats(mon);

        window.reset();
        window.park("ai", "Dark Magician");
        window.park("ai", "Celtic Guardian");
        window.park("player", "Celtic Guardian");
        window.park("player", "Silver Fang");
        const wave = await api.cast("ai", "Diffusion Wave-Motion");
        const paid = window.duel.ai.lp;
        window.duel.phase = "battle";
        const otherLock = api.attackLock("ai", 1);
        await api.battle(window.duel.ai, 0, window.duel.player, 0);
        const mid = window.names(window.duel.player.monsters);
        const again = api.attackLock("ai", 0);
        await api.battle(window.duel.ai, 0, window.duel.player, 1);
        const cleared = window.names(window.duel.player.monsters);

        window.reset();
        await api.summon("ai", "Skilled Dark Magician");
        const stone = await api.playTrap("ai", "Pitch-Black Power Stone");
        const moved = await api.ignite("ai", "Pitch-Black Power Stone");
        const skilled = window.duel.ai.monsters.find((m) => m && m.name === "Skilled Dark Magician");
        const rock = window.duel.ai.spells.find((s) => s && s.name === "Pitch-Black Power Stone");

        return {
          swords: swords,
          fighter: fighter,
          one: one,
          two: two,
          wave: wave,
          paid: paid,
          otherLock: otherLock,
          mid: mid,
          again: again,
          cleared: cleared,
          stone: stone,
          moved: moved,
          skilled: skilled ? skilled.spellCounters : -1,
          rock: rock ? rock.spellCounters : -1,
        };
      });
      assert.equal(result.swords.player, 4000);
      assert.equal(result.swords.ai, 3000);
      assert.deepEqual(result.swords.field, []);
      assert.equal(result.fighter.player, 4000);
      assert.equal(result.fighter.ai, 4000);
      assert.deepEqual(result.fighter.aiField, []);
      assert.deepEqual(result.fighter.playerField, ["Summoned Skull"]);
      assert.equal(result.one.atk, 1900);
      assert.equal(result.one.def, 1700);
      assert.equal(result.two.atk, 2400);
      assert.equal(result.two.def, 2200);
      assert.equal(result.wave, true);
      assert.equal(result.paid, 3000);
      assert.equal(result.otherLock, "Diffusion Wave-Motion");
      assert.deepEqual(result.mid, ["Silver Fang"]);
      assert.equal(result.again, "");
      assert.deepEqual(result.cleared, []);
      assert.equal(result.stone, true);
      assert.equal(result.moved, true);
      assert.equal(result.skilled, 1);
      assert.equal(result.rock, 2);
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
        const force = buttons.find((btn) => btn.textContent === "Force");
        if (force) force.click();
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
      assert.ok(binder.chips.indexOf("Force") > binder.chips.indexOf("Guardian"));
      assert.equal(binder.cols, 4);
      assert.equal(binder.cards, 108);
      assert.equal(binder.missing, 108);
      assert.equal(binder.stripScroll, true);
      assert.ok(binder.pageWide <= 1);
      assert.equal(binder.title, "Magician's Force");

      await page.evaluate(() => document.getElementById("btnShop").click());
      await page.waitForSelector("#shopList .shop-row");
      const shop = await page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll("#shopList .shop-row"));
        const labels = rows.map((row) => {
          const name = row.querySelector(".nm");
          return name ? name.textContent : "";
        });
        const pack = rows.find((row) => row.textContent.indexOf("Magician's Force") >= 0);
        const list = document.getElementById("shopList");
        if (pack) pack.scrollIntoView({ block: "center" });
        const box = pack ? pack.getBoundingClientRect() : null;
        const listBox = list.getBoundingClientRect();
        const buttons = pack ? Array.from(pack.querySelectorAll("button")).map((btn) => ({
          text: btn.textContent, disabled: btn.disabled,
        })) : [];
        const deal = rows.find((row) => row.className.indexOf("deal") >= 0);
        const name = pack && pack.querySelector(".nm");
        return {
          labels: labels,
          found: !!pack,
          sub: pack ? pack.querySelector(".sub").textContent : "",
          buttons: buttons,
          inside: !!(box && box.left >= listBox.left - 1 && box.right <= listBox.right + 1),
          nameFits: !!(name && name.scrollWidth <= name.clientWidth + 1),
          pageWide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          deal: deal ? deal.textContent : "",
          titleFits: document.querySelector("#shop h2").scrollWidth <= document.querySelector("#shop h2").clientWidth + 1,
          greetFits: document.getElementById("shopGreet").scrollWidth <= document.getElementById("shopGreet").clientWidth + 1,
        };
      });
      const pgdAt = shop.labels.indexOf("Pharaonic Guardian");
      const mfcAt = shop.labels.indexOf("Magician's Force");
      assert.ok(pgdAt >= 0 && mfcAt === pgdAt + 1);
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
      await page.screenshot({ path: "/opt/cursor/artifacts/mfc-shop-phone.png" });
      await page.evaluate(() => document.getElementById("btnBinder").click());
      await page.waitForSelector("#binder .binder-card");
      await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll("#binderSets button"));
        const force = buttons.find((btn) => btn.textContent === "Force");
        if (force) force.click();
      });
      await page.waitForFunction(() => document.querySelectorAll("#binder .binder-card").length === 108);
      await page.screenshot({ path: "/opt/cursor/artifacts/mfc-binder-phone.png" });
      failQuiet();
    });
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
