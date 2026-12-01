import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const chrome = process.env.CHROME_PATH || "/usr/bin/google-chrome";

const ADDED = [
  "Ancient Telescope", "Ansatsu", "Baron of the Fiend Sword", "Card Destruction", "Castle Walls",
  "Claw Reacher", "D. Human", "Dark Assailant", "De-Spell", "Dian Keto the Cure Master",
  "Dragon Zombie", "Graceful Charity", "Great White", "Gryphon Wing", "Gyakutenno Megami",
  "Invigoration", "Just Desserts", "Last Will", "Lord of D.", "Magical Ghost", "Master & Expert",
  "Mysterious Puppeteer", "Mystic Clown", "Ogre of the Black Shadow", "Penguin Soldier",
  "Reinforcements", "Reverse Trap", "Rogue Doll", "Ryu-Kishin", "Scapegoat", "Sorcerer of the Doomed",
  "Soul Exchange", "Sword of Dark Destruction", "The Flute of Summoning Dragon", "The Inexperienced Spy",
  "The Stern Mystic", "The Wicked Worm Beast", "Toon Alligator", "Trap Master", "Ultimate Offering",
  "Unknown Warrior of Fiend", "Waboku", "Wall of Illusion",
];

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
  await page.setViewport({ width: 420, height: 900, deviceScaleFactor: 1 });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.ClassicDuel && window.ClassicDuel.card("Scapegoat"));
  await page.evaluate(() => {
    window.__FAST = true;
    const filler = [];
    for (let i = 0; i < 30; i++) filler.push("Silver Fang");
    const names = [
      "Celtic Guardian", "Dark Magician", "Blue-Eyes White Dragon", "Blue-Eyes White Dragon",
      "Lord of D.", "Summoned Skull", "Mystical Elf", "Beaver Warrior", "Kuriboh",
      "Pot of Greed", "Raigeki", "Fissure", "Harpie's Feather Duster", "Swords of Revealing Light",
      "The Wicked Worm Beast", "Penguin Soldier", "Trap Master", "The Stern Mystic", "Wall of Illusion",
      "Mysterious Puppeteer", "Silver Fang",
    ];
    window.ClassicDuel.begin(
      { id: "t", name: "You", main: names.concat(filler), extra: [] },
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
        position: pos || "atk", faceup: faceup !== false, tempControl: null,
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
      st.player.gy = [];
      st.ai.gy = [];
      st.phase = "main1";
      st.turn = "player";
      st.busy = false;
      st.winner = null;
      st.battleOver = false;
      st.pending = null;
      st.soulExchange = null;
      st.reverseTrap = 0;
      st.player.goatLock = 0;
      st.player.waboku = 0;
      st.ai.waboku = 0;
      st.player.skipBattle = 0;
      st.player.normalSummoned = false;
      st.player.lostToGY = 0;
      st.ai.lostToGY = 0;
    };
  });
  return { page: page, errors: errors };
}

test("starter deck cards and effects", { timeout: 180000 }, async (t) => {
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
    await t.test("the missing starter cards are in the game and the shops", async () => {
      const info = await page.evaluate((names) => {
        const api = window.ClassicDuel;
        const rows = names.map((name) => {
          const card = api.card(name);
          return card ? {
            name: name, id: card.id, atk: card.atk, def: card.def, limit: card.limit,
            monster: card.isMonster, spell: card.isSpell, trap: card.isTrap,
          } : null;
        });
        const extras = window.PACK_EXTRAS || [];
        return {
          rows: rows,
          extras: names.filter((name) => extras.indexOf(name) < 0),
          yugi: api.decks.yugi.main,
          kaiba: api.decks.kaiba.main,
          joey: api.decks.joey.main,
          pegasus: api.tourneyDeck("pegasus").main,
          deal: api.dailyDeal(),
        };
      }, ADDED);
      assert.equal(info.rows.filter(Boolean).length, ADDED.length);
      assert.equal(info.extras.length, 0);
      assert.equal(info.rows.find((r) => r.name === "Graceful Charity").limit, 0);
      assert.equal(info.rows.find((r) => r.name === "Card Destruction").limit, 1);
      assert.equal(info.rows.find((r) => r.name === "Last Will").limit, 0);
      assert.equal(info.rows.find((r) => r.name === "Ultimate Offering").limit, 0);
      assert.equal(info.rows.find((r) => r.name === "Scapegoat").spell, true);
      assert.equal(info.rows.find((r) => r.name === "Lord of D.").atk, 1200);
      assert.ok(info.yugi.indexOf("Card Destruction") >= 0);
      assert.ok(info.yugi.indexOf("Waboku") >= 0);
      assert.ok(info.kaiba.indexOf("Lord of D.") >= 0);
      assert.ok(info.kaiba.indexOf("The Flute of Summoning Dragon") >= 0);
      assert.ok(info.joey.indexOf("Scapegoat") >= 0);
      assert.ok(info.joey.indexOf("Penguin Soldier") >= 0);
      assert.ok(info.pegasus.indexOf("Graceful Charity") >= 0);
      assert.ok(info.pegasus.indexOf("Toon Alligator") >= 0);
      assert.equal(info.yugi.length, 40);
      assert.equal(info.kaiba.length, 40);
      assert.equal(info.joey.length, 40);
      assert.equal(info.pegasus.length, 40);
      assert.ok(info.deal && info.deal.name);
      failQuiet();
    });

    await t.test("Dian Keto heals, and Card Destruction redraws both hands", async () => {
      const result = await page.evaluate(async () => {
        window.clearField();
        const st = window.duel;
        const fang = window.grab("Silver Fang");
        const beaver = window.grab("Beaver Warrior");
        const kuriboh = window.grab("Kuriboh");
        const celtic = window.grab("Celtic Guardian");
        const elf = window.grab("Mystical Elf");
        const top = window.grab("Rogue Doll");
        st.player.lp = 3000;
        st.player.hand = [fang, beaver];
        st.ai.hand = [kuriboh];
        st.player.deck.push(celtic, elf);
        st.ai.deck.push(top);
        const healed = await window.ClassicDuel.cast("player", "Dian Keto the Cure Master");
        const lp = st.player.lp;
        const redraw = await window.ClassicDuel.cast("player", "Card Destruction");
        return {
          healed: healed, lp: lp, redraw: redraw,
          player: st.player.hand.map((c) => c.name),
          ai: st.ai.hand.map((c) => c.name),
          playerGy: st.player.gy.map((c) => c.name),
        };
      });
      assert.equal(result.healed, true);
      assert.equal(result.lp, 4000);
      assert.equal(result.redraw, true);
      assert.equal(result.player.length, 2);
      assert.equal(result.ai.length, 1);
      assert.ok(result.playerGy.indexOf("Card Destruction") >= 0);
      failQuiet();
    });

    await t.test("Graceful Charity draws 3 and discards 2", async () => {
      const result = await page.evaluate(async () => {
        window.clearField();
        const st = window.duel;
        st.ai.hand = [window.grab("Dark Magician"), window.grab("Silver Fang")];
        st.ai.deck.push(window.grab("Celtic Guardian"), window.grab("Beaver Warrior"), window.grab("Kuriboh"));
        const ok = await window.ClassicDuel.cast("ai", "Graceful Charity");
        return {
          ok: ok,
          hand: st.ai.hand.map((c) => c.name),
          gy: st.ai.gy.map((c) => c.name),
        };
      });
      assert.equal(result.ok, true);
      assert.equal(result.hand.length, 3);
      assert.equal(result.gy.filter((n) => n !== "Graceful Charity").length, 2);
      failQuiet();
    });

    await t.test("Scapegoat fills the field with Sheep Tokens that cannot be tributed", async () => {
      const result = await page.evaluate(async () => {
        window.clearField();
        const st = window.duel;
        const ok = await window.ClassicDuel.cast("player", "Scapegoat");
        const tokens = st.player.monsters.filter((m) => m && m.name === "Sheep Token");
        st.player.hand = [window.grab("Summoned Skull"), window.grab("Celtic Guardian")];
        const tribute = window.ClassicDuel.placeMonster("player", 0, "atk", true, [0]);
        const summoned = window.ClassicDuel.placeMonster("player", 1, "atk", true, []);
        const set = window.ClassicDuel.placeMonster("player", st.player.hand.findIndex((c) => c.name === "Celtic Guardian"), "def", false, []);
        return {
          ok: ok,
          count: tokens.length,
          def: tokens.every((m) => m.position === "def" && m.faceup && m.noTribute),
          tribute: tribute,
          summoned: summoned,
          set: !!(set && set.monster && !set.monster.faceup),
        };
      });
      assert.equal(result.ok, true);
      assert.equal(result.count, 4);
      assert.equal(result.def, true);
      assert.equal(result.tribute, null);
      assert.equal(result.summoned, null);
      assert.equal(result.set, true);
      failQuiet();
    });

    await t.test("Lord of D. stops Fissure, and the Flute summons Dragons", async () => {
      const fissure = await page.evaluate(async () => {
        window.clearField();
        const st = window.duel;
        st.player.monsters[0] = window.asMon(window.grab("Lord of D."));
        st.ai.monsters[0] = window.asMon(window.grab("Blue-Eyes White Dragon"));
        st.ai.monsters[1] = window.asMon(window.grab("Celtic Guardian"));
        const ok = await window.ClassicDuel.cast("player", "Fissure");
        return {
          ok: ok,
          left: st.ai.monsters.filter(Boolean).map((m) => m.name),
        };
      });
      assert.equal(fissure.ok, true);
      assert.deepEqual(fissure.left, ["Blue-Eyes White Dragon"]);

      const flute = await page.evaluate(async () => {
        window.clearField();
        const st = window.duel;
        st.ai.monsters[0] = window.asMon(window.grab("Lord of D."));
        st.ai.hand = [window.grab("Blue-Eyes White Dragon"), window.grab("Blue-Eyes White Dragon")];
        const ok = await window.ClassicDuel.cast("ai", "The Flute of Summoning Dragon");
        return {
          ok: ok,
          field: st.ai.monsters.filter(Boolean).map((m) => m.name),
          hand: st.ai.hand.map((c) => c.name),
        };
      });
      assert.equal(flute.ok, true);
      assert.equal(flute.field.filter((n) => n === "Blue-Eyes White Dragon").length, 2);
      assert.equal(flute.hand.length, 0);
      failQuiet();
    });

    await t.test("Waboku saves a monster and battle damage", async () => {
      const result = await page.evaluate(async () => {
        window.clearField();
        const st = window.duel;
        st.phase = "battle";
        st.player.lp = 5000;
        st.ai.lp = 5000;
        st.player.monsters[0] = window.asMon(window.grab("Celtic Guardian"), "atk", true);
        st.ai.monsters[0] = window.asMon(window.grab("Silver Fang"), "atk", true);
        st.ai.spells[0] = Object.assign(window.grab("Waboku"), { faceup: false, setTurn: 0 });
        await window.ClassicDuel.battle(st.player, 0, st.ai, 0);
        return {
          aiLp: st.ai.lp,
          player: st.player.monsters.filter(Boolean).map((m) => m.name),
          ai: st.ai.monsters.filter(Boolean).map((m) => m.name),
          gy: st.ai.gy.map((c) => c.name),
        };
      });
      assert.equal(result.aiLp, 5000);
      assert.deepEqual(result.player, ["Celtic Guardian"]);
      assert.deepEqual(result.ai, ["Silver Fang"]);
      assert.ok(result.gy.indexOf("Waboku") >= 0);
      failQuiet();
    });

    await t.test("Penguin Soldier, Wall of Illusion, and The Wicked Worm Beast", async () => {
      const penguin = await page.evaluate(async () => {
        window.clearField();
        const st = window.duel;
        st.phase = "battle";
        st.player.monsters[0] = window.asMon(window.grab("Celtic Guardian"), "atk", true);
        st.ai.monsters[0] = window.asMon(window.grab("Penguin Soldier"), "def", false);
        await window.ClassicDuel.battle(st.player, 0, st.ai, 0);
        return {
          playerField: st.player.monsters.filter(Boolean).map((m) => m.name),
          playerHand: st.player.hand.map((c) => c.name),
          aiField: st.ai.monsters.filter(Boolean).map((m) => m.name),
        };
      });
      assert.deepEqual(penguin.playerField, []);
      assert.ok(penguin.playerHand.indexOf("Celtic Guardian") >= 0);
      assert.ok(penguin.aiField.indexOf("Penguin Soldier") >= 0);

      const wall = await page.evaluate(async () => {
        window.clearField();
        const st = window.duel;
        st.phase = "battle";
        st.player.monsters[0] = window.asMon(window.grab("Summoned Skull"), "atk", true);
        st.ai.monsters[0] = window.asMon(window.grab("Wall of Illusion"), "atk", true);
        await window.ClassicDuel.battle(st.player, 0, st.ai, 0);
        return {
          playerField: st.player.monsters.filter(Boolean).map((m) => m.name),
          playerHand: st.player.hand.map((c) => c.name),
          aiField: st.ai.monsters.filter(Boolean).map((m) => m.name),
        };
      });
      assert.deepEqual(wall.playerField, []);
      assert.ok(wall.playerHand.indexOf("Summoned Skull") >= 0);
      assert.deepEqual(wall.aiField, []);

      const worm = await page.evaluate(() => {
        window.clearField();
        const st = window.duel;
        st.phase = "main2";
        st.player.monsters[0] = window.asMon(window.grab("The Wicked Worm Beast"), "atk", true);
        document.getElementById("btnNext").click();
        const field = st.player.monsters.filter(Boolean).map((m) => m.name);
        const hand = st.player.hand.map((c) => c.name);
        st.winner = "player";
        return { field: field, hand: hand };
      });
      assert.deepEqual(worm.field, []);
      assert.ok(worm.hand.indexOf("The Wicked Worm Beast") >= 0);
      failQuiet();
    });

    await t.test("boost traps, Reverse Trap, and the new equips", async () => {
      const boosts = await page.evaluate(async () => {
        window.clearField();
        const st = window.duel;
        const celtic = window.asMon(window.grab("Celtic Guardian"), "atk", true);
        st.player.monsters[0] = celtic;
        await window.ClassicDuel.playTrap("player", "Reinforcements");
        const rushed = window.ClassicDuel.getStats(st.player.monsters[0]).atk;
        st.player.monsters[0].position = "def";
        await window.ClassicDuel.playTrap("player", "Castle Walls");
        const walled = window.ClassicDuel.getStats(st.player.monsters[0]).def;
        await window.ClassicDuel.playTrap("player", "Reverse Trap");
        const reversed = window.ClassicDuel.getStats(st.player.monsters[0]);
        st.reverseTrap = 0;
        const mage = window.asMon(window.grab("Dark Magician"), "atk", true);
        st.player.monsters[1] = mage;
        st.player.spells[0] = Object.assign(window.grab("Sword of Dark Destruction"), {
          faceup: true, equipTo: mage.uid, equipAtk: 400, equipDef: -200,
        });
        const sword = window.ClassicDuel.getStats(mage);
        return { rushed: rushed, walled: walled, reversed: reversed, sword: sword };
      });
      assert.equal(boosts.rushed, 1900);
      assert.equal(boosts.walled, 1700);
      assert.equal(boosts.reversed.atk, 900);
      assert.equal(boosts.reversed.def, 700);
      assert.equal(boosts.sword.atk, 2900);
      assert.equal(boosts.sword.def, 1900);
      failQuiet();
    });

    await t.test("De-Spell, Gryphon Wing, Last Will, and Mysterious Puppeteer", async () => {
      const spell = await page.evaluate(async () => {
        window.clearField();
        const st = window.duel;
        st.ai.spells[0] = Object.assign(window.grab("Swords of Revealing Light"), { faceup: true, swordsLeft: 3 });
        const ok = await window.ClassicDuel.cast("player", "De-Spell");
        return { ok: ok, left: st.ai.spells.filter(Boolean).length, gy: st.ai.gy.map((c) => c.name) };
      });
      assert.equal(spell.ok, true);
      assert.equal(spell.left, 0);
      assert.ok(spell.gy.indexOf("Swords of Revealing Light") >= 0);

      const wing = await page.evaluate(async () => {
        window.clearField();
        const st = window.duel;
        st.player.spells[0] = Object.assign(window.grab("Pot of Greed"), { faceup: true });
        st.ai.spells[0] = Object.assign(window.grab("Gryphon Wing"), { faceup: false, setTurn: 0 });
        st.ai.spells[1] = Object.assign(window.grab("Swords of Revealing Light"), { faceup: true, swordsLeft: 3 });
        const ok = await window.ClassicDuel.cast("player", "Harpie's Feather Duster");
        return {
          ok: ok,
          player: st.player.spells.filter(Boolean).length,
          ai: st.ai.spells.filter(Boolean).map((c) => c.name),
          aiGy: st.ai.gy.map((c) => c.name),
        };
      });
      assert.equal(wing.ok, true);
      assert.equal(wing.player, 0);
      assert.deepEqual(wing.ai, ["Swords of Revealing Light"]);
      assert.ok(wing.aiGy.indexOf("Gryphon Wing") >= 0);

      const will = await page.evaluate(async () => {
        window.clearField();
        const st = window.duel;
        st.ai.lostToGY = st.turnCount;
        st.ai.deck = [window.grab("Silver Fang")];
        const ok = await window.ClassicDuel.cast("ai", "Last Will");
        return {
          ok: ok,
          field: st.ai.monsters.filter(Boolean).map((m) => m.name),
        };
      });
      assert.equal(will.ok, true);
      assert.deepEqual(will.field, ["Silver Fang"]);

      const puppet = await page.evaluate(async () => {
        window.clearField();
        const st = window.duel;
        st.player.lp = 4000;
        st.player.monsters[0] = window.asMon(window.grab("Mysterious Puppeteer"), "atk", true);
        const hidden = window.asMon(window.grab("Celtic Guardian"), "def", false);
        hidden.uid = "flip-me";
        st.player.monsters[1] = hidden;
        st.player.summonedThisTurn = new Set();
        st.player.positionChanged = new Set();
        await window.ClassicDuel.changePos("player", 1);
        return { lp: st.player.lp, faceup: st.player.monsters[1] && st.player.monsters[1].faceup };
      });
      assert.equal(puppet.faceup, true);
      assert.equal(puppet.lp, 4500);
      failQuiet();
    });
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
