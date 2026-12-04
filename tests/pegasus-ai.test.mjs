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

async function boot(browser, url, aiId) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err && err.stack || err)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.ClassicDuel && window.ClassicDuel.card("Toon World"));
  await page.evaluate((who) => {
    window.__FAST = true;
    const filler = [];
    for (let i = 0; i < 35; i++) filler.push("Silver Fang");
    window.ClassicDuel.begin(
      { id: "t", name: "You", main: ["Dark Magician", "Summoned Skull", "Beaver Warrior", "Pot of Greed", "Mirror Force"].concat(filler), extra: [] },
      who,
      { rules: "classic", mode: "tourney", tourneyKey: who }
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
    st.turn = "ai";
    st.busy = false;
    window.duel = st;
    window.grab = function (name) {
      const sides = [window.duel.player, window.duel.ai];
      for (let s = 0; s < sides.length; s++) {
        const p = sides[s];
        const piles = [p.hand, p.deck, p.gy];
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
        position: pos || "atk", faceup: faceup !== false,
      };
    };
    window.clearField = function () {
      const st = window.duel;
      st.player.monsters.fill(null);
      st.ai.monsters.fill(null);
      st.player.spells.fill(null);
      st.ai.spells.fill(null);
      st.player.hand = [];
      st.ai.hand = [];
      st.player.lp = 8000;
      st.ai.lp = 8000;
      st.winner = null;
      st.intel = null;
    };
    window.ClassicDuel.render();
  }, aiId);
  return { page, errors };
}

test("Pegasus deck and decisions", async (t) => {
  const server = await serve();
  const url = "http://127.0.0.1:" + server.address().port + "/index.html";
  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  });
  const { page, errors } = await boot(browser, url, "pegasus");
  const failQuiet = () => assert.deepEqual(errors, []);

  try {
    await t.test("the deck is 40 Toon and Relinquished cards, with the filler gone", async () => {
      const info = await page.evaluate(() => {
        const api = window.ClassicDuel;
        const deck = api.tourneyDeck("pegasus");
        const tally = {};
        deck.main.concat(deck.extra).forEach((name) => { tally[name] = (tally[name] || 0) + 1; });
        const missing = deck.main.concat(deck.extra).filter((name) => !api.card(name));
        const others = ["weevil", "rex", "mai", "keith", "panik"].map((id) => api.tourneyDeck(id).main.length);
        return { main: deck.main, extra: deck.extra, tally: tally, missing: missing, others: others };
      });
      assert.equal(info.main.length, 40);
      assert.equal(info.missing.length, 0);
      assert.deepEqual(info.others, [40, 40, 40, 40, 40]);
      assert.equal(info.tally["Illusionist Faceless Mage"] || 0, 0);
      assert.equal(info.tally["Dragon Piper"] || 0, 0);
      assert.ok((info.tally["Thousand-Eyes Idol"] || 0) <= 1);
      assert.equal(info.tally["Toon World"], 3);
      assert.equal(info.tally["Relinquished"], 3);
      assert.ok(info.tally["Toon Alligator"] >= 1);
      assert.ok(info.tally["Sakuretsu Armor"] >= 1);
      assert.ok(info.tally["Book of Moon"] >= 1);
      assert.ok(info.tally["Magic Cylinder"] >= 1);
      assert.ok((info.tally["Magic Jammer"] || 0) + (info.tally["Gryphon Wing"] || 0) >= 1);
      assert.ok(info.extra.indexOf("Thousand-Eyes Restrict") >= 0);
      ["Raigeki", "Dark Hole", "Pot of Greed", "Graceful Charity", "Monster Reborn", "Change of Heart", "Mirror Force"].forEach((name) => {
        assert.ok((info.tally[name] || 0) <= 1, name);
      });
      Object.keys(info.tally).forEach((name) => assert.ok(info.tally[name] <= 3, name));
      failQuiet();
    });

    await t.test("he holds Mirror Force, a board wipe, and a Toon attack that would leave him dead", async () => {
      const plan = await page.evaluate(() => {
        window.clearField();
        const st = window.duel;
        st.ai.monsters[0] = window.asMon(window.grab("Toon Mermaid"));
        st.ai.monsters[1] = window.asMon(window.grab("Manga Ryu-Ran"));
        st.ai.spells[0] = Object.assign(window.grab("Toon World"), { faceup: true });
        st.player.spells[0] = Object.assign(window.grab("Mirror Force"), { faceup: false, setTurn: 1 });
        st.player.monsters[0] = window.asMon(window.grab("Summoned Skull"));
        st.ai.lp = 2600;
        const setMirror = window.ClassicDuel.pegasusPlan();
        st.player.spells[0] = null;
        st.player.hand = [window.grab("Mirror Force")];
        const handMirror = window.ClassicDuel.pegasusPlan();
        st.player.hand = [window.grab("Dark Hole")];
        st.ai.hand = [window.grab("Toon Mermaid"), window.grab("Toon Alligator")];
        const wipe = window.ClassicDuel.pegasusPlan();
        st.player.hand = [];
        st.ai.hand = [window.grab("Raigeki"), window.grab("Dark Hole"), window.grab("Fissure")];
        st.player.monsters[0] = window.asMon(window.grab("Beaver Warrior"));
        const weak = window.ClassicDuel.pegasusPlan();
        st.player.monsters[0] = window.asMon(window.grab("Summoned Skull"));
        const threat = window.ClassicDuel.pegasusPlan();
        st.ai.monsters[2] = window.asMon(window.grab("Gemini Elf"));
        const crowded = window.ClassicDuel.pegasusPlan();
        return {
          level: setMirror.level,
          setCap: setMirror.attackCap,
          handCap: handMirror.attackCap,
          flood: wipe.floodCap,
          wipe: wipe.wipe,
          weak: { raigeki: weak.raigeki, hole: weak.darkHole, fissure: weak.fissure },
          threat: { raigeki: threat.raigeki, fissure: threat.fissure },
          crowdedHole: crowded.darkHole,
          fatal: setMirror.toonFatal,
        };
      });
      assert.equal(plan.level, 1);
      assert.equal(plan.setCap, 1);
      assert.equal(plan.handCap, 99);
      assert.equal(plan.flood, 1);
      assert.equal(plan.wipe, "Dark Hole");
      assert.equal(plan.weak.raigeki, false);
      assert.equal(plan.weak.hole, false);
      assert.equal(plan.weak.fissure, false);
      assert.equal(plan.threat.raigeki, true);
      assert.equal(plan.threat.fissure, true);
      assert.equal(plan.crowdedHole, false);
      assert.equal(plan.fatal[0], true);
      failQuiet();
    });

    await t.test("he still removes a real threat, summons one monster into a wipe, and protects Toon World", async () => {
      const result = await page.evaluate(async () => {
        window.clearField();
        const st = window.duel;
        st.player.monsters[0] = window.asMon(window.grab("Summoned Skull"));
        st.ai.hand = [window.grab("Raigeki")];
        const removed = await window.ClassicDuel.pegasusAct("removal");
        window.clearField();
        st.player.monsters[0] = window.asMon(window.grab("Beaver Warrior"));
        st.ai.hand = [window.grab("Fissure"), window.grab("Raigeki")];
        const saved = await window.ClassicDuel.pegasusAct("removal");
        window.clearField();
        st.ai.spells[0] = Object.assign(window.grab("Toon World"), { faceup: true });
        st.ai.hand = [window.grab("Toon Mermaid"), window.grab("Toon Alligator")];
        st.player.hand = [window.grab("Dark Hole")];
        const summoned = await window.ClassicDuel.pegasusAct("toons");
        window.clearField();
        st.ai.spells[0] = Object.assign(window.grab("Toon World"), { faceup: true });
        st.ai.hand = [window.grab("Magic Jammer"), window.grab("Mirror Force")];
        const shield = window.ClassicDuel.pegasusPlan().shield;
        const sets = await window.ClassicDuel.pegasusAct("backrow");
        return { removed: removed, saved: saved, summoned: summoned, shield: shield, sets: sets };
      });
      assert.ok(result.removed.gy.indexOf("Raigeki") >= 0);
      assert.equal(result.removed.foe[0], "");
      assert.ok(result.saved.hand.indexOf("Fissure") >= 0);
      assert.ok(result.saved.hand.indexOf("Raigeki") >= 0);
      assert.equal(result.summoned, 1);
      assert.equal(result.shield, "Magic Jammer");
      assert.ok(result.sets.indexOf("Magic Jammer") >= 0);
      failQuiet();
    });

    await t.test("Relinquished absorbs a strong monster and skips a bad trade", async () => {
      const result = await page.evaluate(async () => {
        window.clearField();
        const st = window.duel;
        st.ai.monsters[0] = window.asMon(window.grab("Relinquished"));
        st.player.monsters[0] = window.asMon(window.grab("Summoned Skull"));
        st.player.monsters[1] = window.asMon(window.grab("Beaver Warrior"));
        const good = window.ClassicDuel.pegasusPlan().absorb;
        const took = await window.ClassicDuel.pegasusAct("absorb");
        window.clearField();
        st.ai.monsters[0] = window.asMon(window.grab("Relinquished"));
        st.player.monsters[0] = window.asMon(window.grab("Beaver Warrior"));
        const bad = window.ClassicDuel.pegasusPlan().absorb;
        const skipped = await window.ClassicDuel.pegasusAct("absorb");
        window.clearField();
        st.ai.hand = [window.grab("Black Illusion Ritual"), window.grab("Relinquished"), window.grab("Gemini Elf")];
        st.player.monsters[0] = window.asMon(window.grab("Summoned Skull"));
        const yes = window.ClassicDuel.pegasusPlan().ritual;
        const summoned = await window.ClassicDuel.pegasusAct("ritual");
        window.clearField();
        st.ai.hand = [window.grab("Black Illusion Ritual"), window.grab("Relinquished"), window.grab("Ryu-Ran")];
        st.player.monsters[0] = window.asMon(window.grab("Gemini Elf"));
        const no = window.ClassicDuel.pegasusPlan().ritual;
        return { good: good, took: took, bad: bad, skipped: skipped, yes: yes, summoned: summoned, no: no };
      });
      assert.equal(result.good, 0);
      assert.ok(result.took.indexOf("Summoned Skull") >= 0);
      assert.equal(result.bad, -1);
      assert.equal(result.skipped.length, 0);
      assert.equal(result.yes, true);
      assert.ok(result.summoned.indexOf("Relinquished") >= 0);
      assert.equal(result.no, false);
      failQuiet();
    });

    await t.test("an early duelist still uses the old checklist", async () => {
      await page.evaluate(() => {
        window.__FAST = true;
        const filler = [];
        for (let i = 0; i < 35; i++) filler.push("Silver Fang");
        window.ClassicDuel.begin(
          { id: "t", name: "You", main: ["Dark Magician"].concat(filler).concat(["Beaver Warrior", "Summoned Skull", "Pot of Greed", "Mirror Force"]), extra: [] },
          "weevil",
          { rules: "classic", mode: "tourney", tourneyKey: "weevil" }
        );
        const st = window.ClassicDuel.getState();
        st.firstTurn = false;
        st.turnCount = 4;
        window.duel = st;
        st.player.monsters.fill(null);
        st.ai.monsters.fill(null);
        st.player.spells.fill(null);
        st.ai.spells.fill(null);
        st.player.hand = [];
        st.ai.hand = [];
        st.player.spells[0] = Object.assign(window.grab("Mirror Force"), { faceup: false, setTurn: 1 });
        st.player.monsters[0] = window.asMon(window.grab("Beaver Warrior"));
        st.ai.hand = [window.grab("Raigeki")];
      });
      const plan = await page.evaluate(() => window.ClassicDuel.pegasusPlan());
      assert.equal(plan.level, 0);
      assert.equal(plan.eye, false);
      assert.notEqual(plan.attackCap, 0);
      assert.equal(plan.raigeki, null);
      assert.equal(plan.shield, "");
      failQuiet();
    });

    await t.test("an older tournament save still loads", async () => {
      const saved = await page.evaluate(() => {
        const main = [];
        for (let i = 0; i < 40; i++) main.push("Silver Fang");
        localStorage.setItem("classicDuel_tournament_v1", JSON.stringify({
          version: 1,
          rules: "dk",
          chips: 7,
          beaten: ["weevil", "rex"],
          castleOpen: false,
          rival: "kaiba",
          player: { id: "yugi", name: "Yugi", ace: "Dark Magician", main: main, extra: [] },
        }));
        const tourney = window.ClassicDuel.reloadTourney();
        return {
          chips: tourney && tourney.chips,
          beaten: tourney && tourney.beaten,
          rules: tourney && tourney.rules,
          name: tourney && tourney.player && tourney.player.name,
          cards: tourney && tourney.player && tourney.player.main.length,
        };
      });
      assert.equal(saved.chips, 7);
      assert.deepEqual(saved.beaten, ["weevil", "rex"]);
      assert.equal(saved.rules, "dk");
      assert.equal(saved.name, "Yugi");
      assert.equal(saved.cards, 40);
      failQuiet();
    });

    await t.test("the duel fits a phone screen", async () => {
      const layout = await page.evaluate(() => {
        document.documentElement.setAttribute("data-anim", "off");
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
        const bar = duel.querySelector(".bar");
        const hand = document.getElementById("handWrap");
        const next = document.getElementById("btnNext");
        const field = duel.querySelector(".field");
        const box = (el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
        };
        const vv = window.visualViewport;
        const frameBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
        return {
          vw: window.innerWidth,
          frameBottom: frameBottom,
          bar: box(bar),
          hand: box(hand),
          next: box(next),
          field: box(field),
          duelRight: box(duel).right,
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
