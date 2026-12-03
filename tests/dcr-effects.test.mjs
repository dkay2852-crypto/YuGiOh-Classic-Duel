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
  await page.waitForFunction(() => window.ClassicDuel && window.ClassicDuel.card("Vampire Lord"));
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
      st.player.matterBack = [];
      st.ai.matterBack = [];
      st.player.bigGone = 0;
      st.ai.bigGone = 0;
      st.finalCount = null;
      st.clash = null;
      st.battleVictor = null;
      st.busy = false;
      st.winner = null;
      st.phase = "main1";
      st.turn = "player";
      st.prompt = false;
      st.battleOver = false;
      st.turnCount = 4;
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
    window.names = function (list) {
      return (list || []).filter(Boolean).map((c) => c.name || "");
    };
  });
  return { page: page, errors: errors };
}

test("Dark Crisis cards and effects", { timeout: 180000 }, async (t) => {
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
      assert.match(html, /set: "Dark Crisis", short: "Dark Crisis", price: 380/);
      const info = await page.evaluate(() => {
        const api = window.ClassicDuel;
        const set = window.PACK_SETS["Dark Crisis"];
        const buckets = ["Common", "Rare", "Super Rare", "Ultra Rare", "Secret Rare"];
        const names = [];
        buckets.forEach((rarity) => (set[rarity] || []).forEach((name) => names.push(name)));
        const missing = names.filter((name) => !api.card(name));
        const oldRandom = Math.random;
        Math.random = () => 0;
        const pulled = api.pullPack("Dark Crisis", [], false, false);
        Math.random = oldRandom;
        const binder = api.binderStats().find((g) => g.title === "Dark Crisis");
        const keys = Object.keys(localStorage).filter((key) => key.indexOf("classicDuel") === 0);
        const packs = [];
        const shop = document.getElementById("shop");
        return {
          count: names.length,
          unique: new Set(names).size,
          missing: missing,
          secrets: (set["Secret Rare"] || []).slice().sort(),
          secretPull: pulled[pulled.length - 1],
          owned: api.owned("Vampire Lord") + api.owned("Skill Drain") + api.owned("Sakuretsu Armor") + api.owned("Tsukuyomi"),
          binder: binder && binder.id,
          wallet: api.wallet().sets,
          keys: keys,
          deal: !!(api.dailyDeal() && api.dailyDeal().name),
          shopHidden: !shop || shop.hidden || !shop.classList.contains("active"),
        };
      });
      assert.equal(info.count, 106);
      assert.equal(info.unique, 106);
      assert.deepEqual(info.missing, []);
      assert.deepEqual(info.secrets, ["Judgment of Anubis", "Vampire Lord"]);
      assert.equal(info.secretPull.rarity, "Secret Rare");
      assert.ok(info.secrets.indexOf(info.secretPull.name) >= 0);
      assert.equal(info.owned, 0);
      assert.equal(info.binder, "dcr");
      assert.equal(info.wallet.indexOf("Dark Crisis"), -1);
      assert.ok(info.keys.indexOf("classicDuel_collection_v1") >= 0);
      assert.ok(info.keys.every((key) => key.indexOf("dcr") < 0));
      assert.equal(info.deal, true);
      assert.equal(info.shopHidden, true);
      failQuiet();
    });

    await t.test("show cards and the simple staples", async () => {
      const result = await page.evaluate(async () => {
        const api = window.ClassicDuel;
        const out = {};

        window.reset();
        window.park("ai", "Celtic Guardian");
        api.setTrap("player", "Sakuretsu Armor");
        const beforeArmor = window.duel.player.lp;
        await api.battle(window.duel.ai, 0, window.duel.player, -1);
        out.armor = {
          lp: window.duel.player.lp === beforeArmor,
          attacker: window.names(window.duel.ai.monsters).indexOf("Celtic Guardian") < 0,
          gy: window.names(window.duel.ai.gy).indexOf("Celtic Guardian") >= 0,
        };

        window.reset();
        window.park("ai", "D.D. Warrior Lady");
        window.park("player", "Celtic Guardian");
        await api.battle(window.duel.ai, 0, window.duel.player, 0);
        out.lady = {
          field: window.names(window.duel.ai.monsters).concat(window.names(window.duel.player.monsters)),
          gy: window.names(window.duel.ai.gy).concat(window.names(window.duel.player.gy)),
          banished: window.duel.ai.banished.concat(window.duel.player.banished).map((c) => (c && c.card && c.card.name) || "").filter(Boolean).sort(),
        };

        window.reset();
        window.park("ai", "Vampire Lord");
        window.park("player", "Celtic Guardian");
        window.duel.player.deck = [window.make("Blue-Eyes White Dragon"), window.make("Pot of Greed"), window.make("Trap Hole")];
        await api.battle(window.duel.ai, 0, window.duel.player, 0);
        out.mill = window.names(window.duel.player.gy);

        window.reset();
        window.park("ai", "Vampire Lord");
        api.setTrap("player", "Sakuretsu Armor");
        await api.battle(window.duel.ai, 0, window.duel.player, -1);
        const marked = window.duel.ai.gy.some((c) => c && c.name === "Vampire Lord" && c.vampireBack);
        await api.standby("ai");
        out.revive = {
          marked: marked,
          back: window.names(window.duel.ai.monsters).indexOf("Vampire Lord") >= 0,
        };

        window.reset();
        window.park("ai", "Vampire Lord");
        window.park("player", "Summoned Skull");
        await api.battle(window.duel.player, 0, window.duel.ai, 0);
        const battled = window.duel.ai.gy.some((c) => c && c.name === "Vampire Lord" && c.vampireBack);
        await api.standby("ai");
        out.noBattleRevive = {
          battled: battled,
          stayed: window.names(window.duel.ai.gy).indexOf("Vampire Lord") >= 0,
        };

        window.reset();
        const paid = await api.playTrap("player", "Skill Drain");
        window.park("player", "Man-Eater Bug", "def", false);
        window.park("ai", "Kuriboh");
        await api.battle(window.duel.ai, 0, window.duel.player, 0);
        out.drain = {
          paid: paid,
          lp: window.duel.player.lp,
          bug: window.names(window.duel.player.monsters).indexOf("Man-Eater Bug") >= 0,
          kuriboh: window.names(window.duel.ai.gy).indexOf("Kuriboh") >= 0,
          faceup: window.duel.player.spells.some((st) => st && st.faceup && st.name === "Skill Drain"),
        };

        window.reset();
        window.park("player", "Celtic Guardian");
        await api.summon("ai", "Tsukuyomi", "atk", true);
        const flipped = window.duel.player.monsters[0] && window.duel.player.monsters[0].faceup === false;
        await api.endSweep();
        out.tsukuyomi = {
          flipped: flipped,
          hand: window.names(window.duel.ai.hand).indexOf("Tsukuyomi") >= 0,
          field: window.names(window.duel.ai.monsters).indexOf("Tsukuyomi") < 0,
        };

        window.reset();
        window.park("player", "Reflect Bounder");
        window.park("ai", "Celtic Guardian");
        await api.battle(window.duel.ai, 0, window.duel.player, 0);
        out.bounder = {
          aiLp: window.duel.ai.lp,
          playerLp: window.duel.player.lp,
          gone: window.names(window.duel.player.monsters).indexOf("Reflect Bounder") < 0 && window.names(window.duel.ai.monsters).indexOf("Celtic Guardian") < 0,
        };

        window.reset();
        window.park("player", "Thousand Needles", "def", true);
        window.park("ai", "Celtic Guardian");
        await api.battle(window.duel.ai, 0, window.duel.player, 0);
        out.needles = {
          stays: window.names(window.duel.player.monsters).indexOf("Thousand Needles") >= 0,
          attacker: window.names(window.duel.ai.gy).indexOf("Celtic Guardian") >= 0,
        };

        window.reset();
        window.park("player", "Kaiser Glider");
        window.park("ai", "Kaiser Glider");
        await api.battle(window.duel.player, 0, window.duel.ai, 0);
        out.kaiser = window.names(window.duel.player.monsters).indexOf("Kaiser Glider") >= 0 && window.names(window.duel.ai.monsters).indexOf("Kaiser Glider") >= 0;

        window.reset();
        window.park("ai", "Dark Flare Knight");
        window.park("player", "Summoned Skull");
        window.duel.ai.deck.push(window.make("Mirage Knight"));
        const flareLp = window.duel.ai.lp;
        await api.battle(window.duel.player, 0, window.duel.ai, 0);
        out.flare = {
          lp: window.duel.ai.lp === flareLp,
          knight: window.names(window.duel.ai.monsters).indexOf("Mirage Knight") >= 0,
          gone: window.names(window.duel.ai.gy).indexOf("Dark Flare Knight") >= 0,
        };

        window.reset();
        window.park("player", "Exodia Necross");
        window.park("ai", "Summoned Skull");
        await api.battle(window.duel.ai, 0, window.duel.player, 0);
        out.necros = window.names(window.duel.player.monsters).indexOf("Exodia Necross") >= 0;

        window.reset();
        window.park("player", "Mudora");
        window.duel.player.gy.push(window.make("Shining Angel"), window.make("Shining Angel"));
        out.mudora = api.getStats(window.duel.player.monsters[0]).atk;

        window.reset();
        window.duel.player.hand = [window.make("Cost Down"), window.make("Kuriboh"), window.make("Summoned Skull")];
        const oldRandom = Math.random;
        Math.random = () => 0;
        const cut = await api.cast("player", "Cost Down");
        Math.random = oldRandom;
        const skull = window.duel.player.hand.findIndex((c) => c.name === "Summoned Skull");
        const placed = skull >= 0 ? api.placeMonster("player", skull, "atk", true, []) : null;
        out.cost = { cut: cut, placed: !!(placed && placed.monster && placed.monster.name === "Summoned Skull"), hand: window.names(window.duel.player.hand) };

        window.reset();
        window.duel.player.hand = [window.make("Guardian Elma")];
        const blocked = api.placeMonster("player", 0, "atk", true, []);
        window.duel.player.spells[0] = Object.assign(window.make("Butterfly Dagger - Elma"), { faceup: true, equipTo: null });
        const allowed = api.placeMonster("player", 0, "atk", true, []);
        out.elma = { blocked: blocked == null, allowed: !!(allowed && allowed.monster) };

        window.reset();
        window.park("player", "Zolga");
        window.duel.player.hand = [window.make("Vampire Lord")];
        const zolga = api.placeMonster("player", 0, "atk", true, [0]);
        out.zolga = { summoned: !!(zolga && zolga.monster), lp: window.duel.player.lp };

        window.reset();
        window.park("player", "Celtic Guardian");
        window.park("player", "Celtic Guardian");
        window.duel.player.hand = [window.make("Maju Garzett")];
        const maju = api.placeMonster("player", 0, "atk", true, [1, 0]);
        out.maju = maju && maju.monster ? api.getStats(window.duel.player.monsters[maju.slot]).atk : 0;

        window.reset();
        window.duel.player.gy.push(window.make("Archfiend Soldier"));
        const roar = await api.playTrap("player", "Archfiend's Roar");
        const roared = window.names(window.duel.player.monsters).indexOf("Archfiend Soldier") >= 0;
        const roarLp = window.duel.player.lp;
        await api.endSweep();
        out.roar = {
          roar: roar,
          roared: roared,
          lp: roarLp,
          gone: window.names(window.duel.player.monsters).indexOf("Archfiend Soldier") < 0,
        };

        return out;
      });

      assert.equal(result.armor.lp, true);
      assert.equal(result.armor.attacker, true);
      assert.equal(result.armor.gy, true);
      assert.deepEqual(result.lady.field.filter(Boolean), []);
      assert.equal(result.lady.gy.indexOf("D.D. Warrior Lady"), -1);
      assert.equal(result.lady.gy.indexOf("Celtic Guardian"), -1);
      assert.deepEqual(result.lady.banished, ["Celtic Guardian", "D.D. Warrior Lady"]);
      assert.ok(result.mill.indexOf("Blue-Eyes White Dragon") >= 0);
      assert.equal(result.revive.marked, true);
      assert.equal(result.revive.back, true);
      assert.equal(result.noBattleRevive.battled, false);
      assert.equal(result.noBattleRevive.stayed, true);
      assert.equal(result.drain.paid, true);
      assert.equal(result.drain.lp, 3000);
      assert.equal(result.drain.bug, true);
      assert.equal(result.drain.kuriboh, true);
      assert.equal(result.drain.faceup, true);
      assert.equal(result.tsukuyomi.flipped, true);
      assert.equal(result.tsukuyomi.hand, true);
      assert.equal(result.tsukuyomi.field, true);
      assert.equal(result.bounder.aiLp, 2300);
      assert.equal(result.bounder.playerLp, 4000);
      assert.equal(result.bounder.gone, true);
      assert.equal(result.needles.stays, true);
      assert.equal(result.needles.attacker, true);
      assert.equal(result.kaiser, true);
      assert.equal(result.flare.lp, true);
      assert.equal(result.flare.knight, true);
      assert.equal(result.flare.gone, true);
      assert.equal(result.necros, true);
      assert.equal(result.mudora, 1900);
      assert.equal(result.cost.cut, true);
      assert.equal(result.cost.placed, true);
      assert.equal(result.elma.blocked, true);
      assert.equal(result.elma.allowed, true);
      assert.equal(result.zolga.summoned, true);
      assert.equal(result.zolga.lp, 6000);
      assert.equal(result.maju, 2800);
      assert.equal(result.roar.roar, true);
      assert.equal(result.roar.roared, true);
      assert.equal(result.roar.lp, 3500);
      assert.equal(result.roar.gone, true);
      failQuiet();
    });

    await t.test("the shop and the binder fit a phone", async () => {
      await page.evaluate(() => document.getElementById("btnBinder").click());
      await page.waitForSelector("#binderSets button");
      const binder = await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll("#binderSets button"));
        const crisis = buttons.find((btn) => btn.textContent === "Crisis");
        if (crisis) crisis.click();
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
      const forceAt = binder.chips.indexOf("Force");
      const crisisAt = binder.chips.indexOf("Crisis");
      assert.ok(forceAt >= 0 && crisisAt === forceAt + 1);
      assert.equal(binder.cols, 4);
      assert.equal(binder.cards, 106);
      assert.equal(binder.missing, 106);
      assert.equal(binder.stripScroll, true);
      assert.ok(binder.pageWide <= 1);
      assert.equal(binder.title, "Dark Crisis");

      await page.evaluate(() => document.getElementById("btnShop").click());
      await page.waitForSelector("#shopList .shop-row");
      const shop = await page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll("#shopList .shop-row"));
        const labels = rows.map((row) => {
          const name = row.querySelector(".nm");
          return name ? name.textContent : "";
        });
        const pack = rows.find((row) => row.textContent.indexOf("Dark Crisis") >= 0);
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
      const mfcAt = shop.labels.indexOf("Magician's Force");
      const dcrAt = shop.labels.indexOf("Dark Crisis");
      assert.ok(mfcAt >= 0 && dcrAt === mfcAt + 1);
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
      await page.screenshot({ path: "/opt/cursor/artifacts/dcr-shop-phone.png" });
      await page.evaluate(() => document.getElementById("btnBinder").click());
      await page.waitForSelector("#binder .binder-card");
      await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll("#binderSets button"));
        const crisis = buttons.find((btn) => btn.textContent === "Crisis");
        if (crisis) crisis.click();
      });
      await page.waitForFunction(() => document.querySelectorAll("#binder .binder-card").length === 106);
      await page.screenshot({ path: "/opt/cursor/artifacts/dcr-binder-phone.png" });
      failQuiet();
    });
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
