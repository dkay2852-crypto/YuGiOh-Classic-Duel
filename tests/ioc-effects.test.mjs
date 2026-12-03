import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { mkdir } from "node:fs/promises";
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
  await page.waitForFunction(() => window.ClassicDuel && window.ClassicDuel.card("Black Luster Soldier - Envoy of the Beginning"));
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
      st.player.attackedThisTurn = new Set();
      st.ai.attackedThisTurn = new Set();
      st.player.summonedThisTurn = new Set();
      st.ai.summonedThisTurn = new Set();
      st.player.lp = 4000;
      st.ai.lp = 4000;
      st.player.normalSummoned = false;
      st.ai.normalSummoned = false;
      st.player.lambLock = 0;
      st.ai.lambLock = 0;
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
      st.firstTurn = false;
    };
    window.park = function (side, name, pos, faceup) {
      const p = side === "ai" ? window.duel.ai : window.duel.player;
      const i = p.monsters.findIndex((m) => !m);
      p.monsters[i] = window.asMon(window.grab(name), pos, faceup);
      return i;
    };
    window.names = function (list) {
      return (list || []).filter(Boolean).map((c) => c.name || "");
    };
    window.banishedNames = function (side) {
      const p = side === "ai" ? window.duel.ai : window.duel.player;
      return (p.banished || []).map((e) => (e && e.card && e.card.name) || "").filter(Boolean);
    };
  });
  return { page: page, errors: errors };
}

test("Invasion of Chaos cards and effects", { timeout: 180000 }, async (t) => {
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
      assert.match(html, /set: "Invasion of Chaos", short: "Invasion of Chaos", price: 420/);
      const info = await page.evaluate(() => {
        const api = window.ClassicDuel;
        const set = window.PACK_SETS["Invasion of Chaos"];
        const buckets = ["Common", "Rare", "Super Rare", "Ultra Rare", "Secret Rare"];
        const names = [];
        buckets.forEach((rarity) => (set[rarity] || []).forEach((name) => names.push(name)));
        const missing = names.filter((name) => !api.card(name));
        const oldRandom = Math.random;
        Math.random = () => 0;
        const pulled = api.pullPack("Invasion of Chaos", [], false, false);
        Math.random = oldRandom;
        const binder = api.binderStats().find((g) => g.title === "Invasion of Chaos");
        const keys = Object.keys(localStorage).filter((key) => key.indexOf("classicDuel") === 0);
        return {
          count: names.length,
          unique: new Set(names).size,
          missing: missing,
          secrets: (set["Secret Rare"] || []).slice().sort(),
          secretPull: pulled[pulled.length - 1],
          owned: api.owned("Black Luster Soldier - Envoy of the Beginning") + api.owned("Chaos Emperor Dragon - Envoy of the End") + api.owned("Smashing Ground"),
          binder: binder && binder.id,
          wallet: api.wallet().sets,
          keys: keys,
          deal: !!(api.dailyDeal() && api.dailyDeal().name),
          limits: {
            fusion: api.card("Dimension Fusion").limit,
            button: api.card("Self-Destruct Button").limit,
            ced: api.card("Chaos Emperor Dragon - Envoy of the End").limit,
          },
        };
      });
      assert.equal(info.count, 112);
      assert.equal(info.unique, 112);
      assert.deepEqual(info.missing, []);
      assert.deepEqual(info.secrets, ["Chaos Emperor Dragon - Envoy of the End", "Invader of Darkness"]);
      assert.equal(info.secretPull.rarity, "Secret Rare");
      assert.ok(info.secrets.indexOf(info.secretPull.name) >= 0);
      assert.equal(info.owned, 0);
      assert.equal(info.binder, "ioc");
      assert.equal(info.wallet.indexOf("Invasion of Chaos"), -1);
      assert.ok(info.keys.indexOf("classicDuel_collection_v1") >= 0);
      assert.ok(info.keys.every((key) => key.indexOf("ioc") < 0 && key.indexOf("chaos") < 0));
      assert.equal(info.deal, true);
      assert.equal(info.limits.fusion, 0);
      assert.equal(info.limits.button, 0);
      assert.equal(info.limits.ced, 3);
      failQuiet();
    });

    await t.test("chaos summons, staples, and the safe dragon", async () => {
      const result = await page.evaluate(async () => {
        const api = window.ClassicDuel;
        const out = {};

        window.reset();
        window.duel.player.gy = [window.grab("Petit Angel"), window.grab("Summoned Skull")];
        window.duel.player.hand = [window.grab("Black Luster Soldier - Envoy of the Beginning")];
        const summoned = await api.summon("player", "Black Luster Soldier - Envoy of the Beginning", "atk", true);
        const chaos = await api.chaos("player", "Black Luster Soldier - Envoy of the Beginning");
        out.bls = {
          normal: !summoned,
          chaos: chaos,
          field: window.names(window.duel.player.monsters).indexOf("Black Luster Soldier - Envoy of the Beginning") >= 0,
          gy: window.names(window.duel.player.gy),
          banished: window.banishedNames("player").slice().sort(),
        };

        window.reset();
        window.park("ai", "Black Luster Soldier - Envoy of the Beginning");
        window.park("player", "D.D. Scout Plane");
        const banished = await api.ignite("ai", "Black Luster Soldier - Envoy of the Beginning");
        const blocked = api.attackLock("ai", 0);
        await api.endSweep();
        out.scout = {
          banished: banished,
          blocked: blocked,
          back: window.names(window.duel.player.monsters).indexOf("D.D. Scout Plane") >= 0,
          stillGone: window.banishedNames("player").indexOf("D.D. Scout Plane") < 0,
        };

        window.reset();
        window.park("player", "Black Luster Soldier - Envoy of the Beginning");
        window.park("ai", "Celtic Guardian");
        await api.battle(window.duel.player, 0, window.duel.ai, 0);
        const again = window.duel.player.attackedThisTurn.has(window.duel.player.monsters[0].uid);
        const before = window.duel.ai.lp;
        await api.battle(window.duel.player, 0, window.duel.ai, -1);
        out.second = { locked: again, lp: window.duel.ai.lp, before: before };

        window.reset();
        window.park("ai", "Chaos Sorcerer");
        window.park("player", "Celtic Guardian");
        window.park("player", "Kuriboh", "def", false);
        await api.ignite("ai", "Chaos Sorcerer");
        out.sorcerer = {
          faceup: window.names(window.duel.player.monsters).indexOf("Celtic Guardian") < 0,
          facedown: window.duel.player.monsters.some((m) => m && m.name === "Kuriboh" && m.faceup === false),
          banished: window.banishedNames("player").indexOf("Celtic Guardian") >= 0,
          noAttack: api.attackLock("ai", 0),
        };

        window.reset();
        window.duel.player.gy = [window.grab("Petit Angel"), window.grab("Summoned Skull")];
        window.duel.player.hand = [window.grab("Chaos Emperor Dragon - Envoy of the End"), window.grab("Pot of Greed")];
        window.duel.ai.hand = [window.grab("Monster Reborn")];
        window.park("player", "Kuriboh");
        window.park("ai", "Celtic Guardian");
        const ced = await api.chaos("player", "Chaos Emperor Dragon - Envoy of the End");
        out.ced = {
          summoned: ced,
          field: window.names(window.duel.player.monsters).indexOf("Chaos Emperor Dragon - Envoy of the End") >= 0,
          kuriboh: window.names(window.duel.player.monsters).indexOf("Kuriboh") >= 0,
          celtic: window.names(window.duel.ai.monsters).indexOf("Celtic Guardian") >= 0,
          playerHand: window.names(window.duel.player.hand).indexOf("Pot of Greed") >= 0,
          aiHand: window.names(window.duel.ai.hand).indexOf("Monster Reborn") >= 0,
          playerLp: window.duel.player.lp,
          aiLp: window.duel.ai.lp,
        };

        window.reset();
        window.park("ai", "Giant Soldier of Stone", "def", true);
        window.park("ai", "Celtic Guardian", "def", true);
        await api.cast("player", "Smashing Ground");
        out.smash = {
          stone: window.names(window.duel.ai.monsters).indexOf("Giant Soldier of Stone") < 0,
          celtic: window.names(window.duel.ai.monsters).indexOf("Celtic Guardian") >= 0,
          gy: window.names(window.duel.ai.gy).indexOf("Giant Soldier of Stone") >= 0,
        };

        window.reset();
        window.park("player", "Basic Insect");
        await api.cast("player", "Multiplication of Ants");
        out.ants = {
          insect: window.names(window.duel.player.gy).indexOf("Basic Insect") >= 0,
          tokens: window.duel.player.monsters.filter((m) => m && m.name === "Army Ant Token").length,
          noTribute: window.duel.player.monsters.filter((m) => m && m.noTribute).length,
        };

        window.reset();
        window.park("player", "Pinch Hopper");
        window.duel.player.hand = [window.grab("Basic Insect")];
        window.park("ai", "Summoned Skull");
        await api.battle(window.duel.ai, 0, window.duel.player, 0);
        out.hopper = {
          gone: window.names(window.duel.player.gy).indexOf("Pinch Hopper") >= 0,
          insect: window.names(window.duel.player.monsters).indexOf("Basic Insect") >= 0,
        };

        window.reset();
        window.park("ai", "Invader of Darkness");
        const reload = await api.cast("player", "Reload");
        out.invader = {
          blocked: reload === false,
          hand: window.names(window.duel.player.hand).indexOf("Reload") >= 0,
        };

        window.reset();
        window.park("player", "Celtic Guardian");
        const lined = await api.playFaceup("player", "D.D. Borderline");
        const blockedAttack = api.attackLock("player", 0);
        window.duel.player.gy.push(window.grab("Pot of Greed"));
        const open = api.attackLock("player", 0);
        out.border = { lined: lined, blocked: blockedAttack, open: open };

        window.reset();
        window.park("ai", "Summoned Skull");
        await api.playTrap("player", "Compulsory Evacuation Device");
        out.evac = {
          field: window.names(window.duel.ai.monsters).indexOf("Summoned Skull") < 0,
          hand: window.names(window.duel.ai.hand).indexOf("Summoned Skull") >= 0,
        };

        window.reset();
        window.park("player", "Skull-Mark Ladybug");
        await api.cast("player", "Thunder Crash");
        out.ladybug = { lp: window.duel.player.lp, foe: window.duel.ai.lp };

        window.reset();
        window.duel.player.gy = [window.grab("Celtic Guardian"), window.grab("Kuriboh")];
        window.park("player", "Chaos Necromancer");
        await api.battle(window.duel.player, 0, window.duel.ai, -1);
        out.necro = window.duel.ai.lp;

        window.reset();
        window.park("player", "Gren Maju Da Eiza");
        window.duel.player.banished = [
          { card: window.grab("Celtic Guardian"), due: 9999, foe: "" },
          { card: window.grab("Kuriboh"), due: 9999, foe: "" },
        ];
        await api.battle(window.duel.player, 0, window.duel.ai, -1);
        out.maju = window.duel.ai.lp;

        return out;
      });

      assert.equal(result.bls.normal, true);
      assert.equal(result.bls.chaos, true);
      assert.equal(result.bls.field, true);
      assert.deepEqual(result.bls.gy, []);
      assert.deepEqual(result.bls.banished, ["Petit Angel", "Summoned Skull"]);
      assert.equal(result.scout.banished, true);
      assert.match(result.scout.blocked, /cannot attack/);
      assert.equal(result.scout.back, true);
      assert.equal(result.scout.stillGone, true);
      assert.equal(result.second.locked, false);
      assert.equal(result.second.before, 2400);
      assert.equal(result.second.lp, 0);
      assert.equal(result.sorcerer.faceup, true);
      assert.equal(result.sorcerer.facedown, true);
      assert.equal(result.sorcerer.banished, true);
      assert.match(result.sorcerer.noAttack, /cannot attack/);
      assert.equal(result.ced.summoned, true);
      assert.equal(result.ced.field, true);
      assert.equal(result.ced.kuriboh, true);
      assert.equal(result.ced.celtic, true);
      assert.equal(result.ced.playerHand, true);
      assert.equal(result.ced.aiHand, true);
      assert.equal(result.ced.playerLp, 4000);
      assert.equal(result.ced.aiLp, 4000);
      assert.equal(result.smash.stone, true);
      assert.equal(result.smash.celtic, true);
      assert.equal(result.smash.gy, true);
      assert.equal(result.ants.insect, true);
      assert.equal(result.ants.tokens, 2);
      assert.equal(result.ants.noTribute, 2);
      assert.equal(result.hopper.gone, true);
      assert.equal(result.hopper.insect, true);
      assert.equal(result.invader.blocked, true);
      assert.equal(result.invader.hand, true);
      assert.equal(result.border.lined, true);
      assert.equal(result.border.blocked, "D.D. Borderline");
      assert.equal(result.border.open, "");
      assert.equal(result.evac.field, true);
      assert.equal(result.evac.hand, true);
      assert.equal(result.ladybug.lp, 5000);
      assert.equal(result.ladybug.foe, 3700);
      assert.equal(result.necro, 3400);
      assert.equal(result.maju, 3200);
      const html = await readFile(path.join(root, "index.html"), "utf8");
      const weevilStart = html.indexOf('id: "weevil"');
      const weevilMain = html.slice(html.indexOf("main: [", weevilStart), html.indexOf("extra:", weevilStart));
      const weevilNames = weevilMain.match(/"([^"]+)"/g).map((s) => s.slice(1, -1));
      assert.equal(weevilNames.length, 40);
      assert.equal(weevilNames.filter((name) => name === "Pinch Hopper").length, 1);
      assert.equal(weevilNames.filter((name) => name === "Multiplication of Ants").length, 1);
      assert.equal(weevilNames.filter((name) => name === "Black Luster Soldier - Envoy of the Beginning").length, 0);
      failQuiet();
    });

    await t.test("the shop and the binder fit a phone", async () => {
      await mkdir("/opt/cursor/artifacts", { recursive: true });
      await page.evaluate(() => document.getElementById("btnBinder").click());
      await page.waitForSelector("#binder.active #binderSets button");
      const binder = await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll("#binderSets button"));
        const chaos = buttons.find((btn) => btn.textContent === "Chaos");
        if (chaos) chaos.click();
        const grid = document.querySelector("#binder .binder-grid");
        const tracks = grid ? getComputedStyle(grid).gridTemplateColumns : "";
        const cols = tracks.split(" ").filter((part) => /px$/.test(part)).length;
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
      const crisisAt = binder.chips.indexOf("Crisis");
      const chaosAt = binder.chips.indexOf("Chaos");
      assert.ok(crisisAt >= 0 && chaosAt === crisisAt + 1);
      assert.equal(binder.cols, 4);
      assert.equal(binder.cards, 112);
      assert.equal(binder.missing, 112);
      assert.equal(binder.stripScroll, true);
      assert.ok(binder.pageWide <= 1);
      assert.equal(binder.title, "Invasion of Chaos");

      await page.evaluate(() => document.getElementById("btnShop").click());
      await page.waitForSelector("#shopList .shop-row");
      const shop = await page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll("#shopList .shop-row"));
        const labels = rows.map((row) => {
          const name = row.querySelector(".nm");
          return name ? name.textContent : "";
        });
        const pack = rows.find((row) => row.textContent.indexOf("Invasion of Chaos") >= 0);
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
          text: pack ? pack.textContent : "",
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
      const dcrAt = shop.labels.indexOf("Dark Crisis");
      const iocAt = shop.labels.indexOf("Invasion of Chaos");
      assert.ok(dcrAt >= 0 && iocAt === dcrAt + 1);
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
      await page.evaluate(() => {
        const toast = document.getElementById("toast");
        if (toast) {
          toast.style.transition = "none";
          toast.classList.remove("show");
          toast.textContent = "";
        }
      });
      await page.screenshot({ path: "/opt/cursor/artifacts/ioc-shop-phone.png" });
      await page.evaluate(() => document.getElementById("btnBinder").click());
      await page.waitForSelector("#binder .binder-card");
      await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll("#binderSets button"));
        const chaos = buttons.find((btn) => btn.textContent === "Chaos");
        if (chaos) chaos.click();
      });
      await page.waitForFunction(() => document.querySelectorAll("#binder .binder-card").length === 112);
      await page.evaluate(() => {
        const toast = document.getElementById("toast");
        if (toast) {
          toast.style.transition = "none";
          toast.classList.remove("show");
          toast.textContent = "";
        }
      });
      await page.screenshot({ path: "/opt/cursor/artifacts/ioc-binder-phone.png" });
      failQuiet();
    });
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
