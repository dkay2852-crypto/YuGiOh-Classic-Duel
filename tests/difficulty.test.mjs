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
const STAPLES = ["Raigeki", "Dark Hole", "Monster Reborn", "Pot of Greed", "Change of Heart", "Graceful Charity"];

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

function boxScript() {
  const row = document.querySelector("#settings .diff-row");
  const buttons = Array.from(row.querySelectorAll("button")).map((b) => {
    const r = b.getBoundingClientRect();
    return {
      label: b.textContent.trim(),
      width: r.width,
      height: r.height,
      top: r.top,
      left: r.left,
      right: r.right,
      bottom: r.bottom,
      locked: b.classList.contains("locked"),
      on: b.classList.contains("on"),
      disabled: b.getAttribute("aria-disabled"),
    };
  });
  const hint = document.querySelector("#settings .diff-hint");
  const hr = hint.getBoundingClientRect();
  return {
    buttons: buttons,
    hint: hint.textContent,
    hintTop: hr.top,
    hintBottom: hr.bottom,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    rowRight: row.getBoundingClientRect().right,
    rowLeft: row.getBoundingClientRect().left,
  };
}

test("difficulty meter and unlocks", { timeout: 180000 }, async (t) => {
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
  await page.waitForFunction(() => window.ClassicDuel && window.ClassicDuel.card("Dark Magician"));
  await page.evaluate(() => { window.__FAST = true; });

  try {
    await t.test("a fresh save only has Normal unlocked", async () => {
      const info = await page.evaluate(() => {
        const saved = JSON.parse(localStorage.getItem("classicDuel_settings_v1"));
        return {
          api: window.ClassicDuel.difficulty(),
          difficulty: saved.difficulty,
          rank: saved.rank,
          key: localStorage.getItem("classicDuel_settings_v1") != null,
        };
      });
      assert.deepEqual(info.api, { level: "normal", hard: false, expert: false });
      assert.equal(info.difficulty, "normal");
      assert.equal(info.rank.hard, false);
      assert.equal(info.rank.expert, false);
      assert.equal(info.rank.settled, true);
      assert.equal(info.key, true);
    });

    await t.test("the settings control fits a phone and locked levels stay locked", async () => {
      await page.click("#btnSettings");
      await page.waitForSelector("#settings.active .diff-row");
      const ui = await page.evaluate(boxScript);
      assert.deepEqual(ui.buttons.map((b) => b.label), ["Normal", "Hard", "Expert"]);
      assert.equal(ui.buttons[0].on, true);
      assert.equal(ui.buttons[1].locked, true);
      assert.equal(ui.buttons[2].locked, true);
      assert.equal(ui.buttons[1].disabled, "true");
      assert.equal(ui.buttons[2].disabled, "true");
      assert.match(ui.hint, /Pegasus/);
      assert.match(ui.hint, /Normal/);
      assert.match(ui.hint, /Hard/);
      ui.buttons.forEach((b) => {
        assert.ok(Math.round(b.height) >= 44, "tap height " + b.label + " " + b.height);
        assert.ok(b.width >= 44, "tap width " + b.label + " " + b.width);
        assert.ok(b.top >= 0 && b.bottom <= ui.innerHeight + 1, "off screen " + b.label);
        assert.ok(b.left >= 0 && b.right <= ui.innerWidth + 1, "cut off " + b.label);
      });
      assert.ok(ui.hintTop >= 0 && ui.hintBottom <= ui.innerHeight + 1);
      assert.ok(ui.rowLeft >= 0 && ui.rowRight <= ui.innerWidth + 1);
      await mkdir(shots, { recursive: true });
      await page.screenshot({ path: path.join(shots, "difficulty-settings-phone.png") });
      await page.click("#settings .diff-row button[data-diff='hard']");
      const after = await page.evaluate(() => ({
        level: window.ClassicDuel.difficulty().level,
        toast: document.getElementById("toast").textContent,
        hardOn: document.querySelector("#settings .diff-row button[data-diff='hard']").classList.contains("on"),
      }));
      assert.equal(after.level, "normal");
      assert.equal(after.hardOn, false);
      assert.match(after.toast, /Normal/);
      await page.click("#btnSettingsBack");
    });

    await t.test("the deck screen control also fits the phone", async () => {
      await page.click("#btnStart");
      await page.waitForSelector("#decks.active .diff-row");
      await page.evaluate(() => document.getElementById("toast").classList.remove("show"));
      const ui = await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll("#decks .diff-row button")).map((b) => {
          const r = b.getBoundingClientRect();
          return { label: b.textContent.trim(), width: r.width, height: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right };
        });
        const card = document.querySelector("#decks .deck-opt").getBoundingClientRect();
        return { buttons: buttons, cardH: card.height, innerWidth: window.innerWidth, innerHeight: window.innerHeight };
      });
      assert.deepEqual(ui.buttons.map((b) => b.label), ["Normal", "Hard", "Expert"]);
      ui.buttons.forEach((b) => {
        assert.ok(Math.round(b.height) >= 44, b.label + " " + b.height);
        assert.ok(b.width >= 44, b.label + " " + b.width);
        assert.ok(b.top >= 0 && b.bottom <= ui.innerHeight + 1);
        assert.ok(b.left >= 0 && b.right <= ui.innerWidth + 1);
      });
      assert.ok(ui.cardH >= 72, "deck cards still usable " + ui.cardH);
      await page.screenshot({ path: path.join(shots, "difficulty-deck-phone.png") });
      await page.click("#btnDeckBack");
    });

    await t.test("a free duel against Pegasus does not unlock Hard", async () => {
      const info = await page.evaluate(() => {
        const api = window.ClassicDuel;
        api.begin(api.decks.yugi, "pegasus", { rules: "classic", mode: "free" });
        api.endMatch("player", "Free duel test.");
        return api.difficulty();
      });
      assert.deepEqual(info, { level: "normal", hard: false, expert: false });
    });

    await t.test("beating Pegasus on Normal unlocks Hard and leaves Expert locked", async () => {
      const info = await page.evaluate(() => {
        const api = window.ClassicDuel;
        api.beginTourneyRun(api.decks.yugi, "classic");
        api.begin(api.decks.yugi, "pegasus", { rules: "classic", mode: "tourney", tourneyKey: "pegasus" });
        api.endMatch("player", "Tournament win.");
        const saved = JSON.parse(localStorage.getItem("classicDuel_settings_v1"));
        return { api: api.difficulty(), rank: saved.rank, chips: document.getElementById("endChips").textContent };
      });
      assert.equal(info.api.hard, true);
      assert.equal(info.api.expert, false);
      assert.equal(info.api.level, "normal");
      assert.equal(info.rank.expert, false);
      assert.match(info.chips, /Hard unlocked/);
    });

    await t.test("Battle City and a Pegasus rematch do not unlock Expert", async () => {
      const info = await page.evaluate(() => {
        const api = window.ClassicDuel;
        api.setDifficulty("hard");
        api.begin(api.decks.yugi, "city-joey", { rules: "city", mode: "city", tourneyKey: "city-joey" });
        api.endMatch("player", "City win.");
        const afterCity = api.difficulty();
        api.begin(api.decks.yugi, "pegasus", { rules: "classic", mode: "tourney", tourneyKey: "pegasus", rematch: true });
        api.endMatch("player", "Rematch win.");
        return { afterCity: afterCity, afterRematch: api.difficulty() };
      });
      assert.equal(info.afterCity.expert, false);
      assert.equal(info.afterCity.level, "hard");
      assert.equal(info.afterRematch.expert, false);
      assert.equal(info.afterRematch.hard, true);
    });

    await t.test("the selected level is saved", async () => {
      for (let i = 0; i < 4; i++) {
        const screen = await page.evaluate(() => {
          const active = document.querySelector(".screen.active");
          return active ? active.id : "";
        });
        if (screen === "menu") break;
        if (screen === "story") await page.click("#btnStorySkip");
        else if (screen === "end") await page.click("#btnEndMenu");
        else break;
      }
      await page.click("#btnSettings");
      await page.waitForSelector("#settings.active .diff-row button[data-diff='hard']");
      await page.click("#settings .diff-row button[data-diff='hard']");
      const before = await page.evaluate(() => {
        const saved = JSON.parse(localStorage.getItem("classicDuel_settings_v1"));
        const hard = document.querySelector("#settings .diff-row button[data-diff='hard']");
        return { difficulty: saved.difficulty, on: hard.classList.contains("on"), locked: hard.classList.contains("locked") };
      });
      assert.equal(before.difficulty, "hard");
      assert.equal(before.on, true);
      assert.equal(before.locked, false);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.ClassicDuel && window.ClassicDuel.difficulty);
      await page.evaluate(() => { window.__FAST = true; });
      await page.click("#btnSettings");
      await page.waitForSelector("#settings.active .diff-row");
      const after = await page.evaluate(() => {
        const saved = JSON.parse(localStorage.getItem("classicDuel_settings_v1"));
        const hard = document.querySelector("#settings .diff-row button[data-diff='hard']");
        const expert = document.querySelector("#settings .diff-row button[data-diff='expert']");
        return {
          api: window.ClassicDuel.difficulty(),
          difficulty: saved.difficulty,
          hardOn: hard.classList.contains("on"),
          expertLocked: expert.classList.contains("locked"),
          hint: document.querySelector("#settings .diff-hint").textContent,
        };
      });
      assert.deepEqual(after.api, { level: "hard", hard: true, expert: false });
      assert.equal(after.difficulty, "hard");
      assert.equal(after.hardOn, true);
      assert.equal(after.expertLocked, true);
      assert.match(after.hint, /Hard/);
      assert.match(after.hint, /Expert/);
      await page.screenshot({ path: path.join(shots, "difficulty-hard-phone.png") });
      await page.click("#btnSettingsBack");
    });

    await t.test("beating Pegasus on Hard unlocks Expert", async () => {
      const info = await page.evaluate(() => {
        const api = window.ClassicDuel;
        api.setDifficulty("hard");
        api.beginTourneyRun(api.decks.yugi, "classic");
        api.begin(api.decks.yugi, "pegasus", { rules: "classic", mode: "tourney", tourneyKey: "pegasus" });
        const started = api.getState().difficulty;
        api.endMatch("player", "Hard tournament win.");
        const saved = JSON.parse(localStorage.getItem("classicDuel_settings_v1"));
        return { started: started, api: api.difficulty(), expert: saved.rank.expert, chips: document.getElementById("endChips").textContent };
      });
      assert.equal(info.started, "hard");
      assert.equal(info.api.expert, true);
      assert.equal(info.api.hard, true);
      assert.equal(info.expert, true);
      assert.match(info.chips, /Expert unlocked/);
    });

    await t.test("Hard and Expert change play without reading the hand", async () => {
      const info = await page.evaluate((staples) => {
        const api = window.ClassicDuel;
        const tally = (names) => {
          const out = {};
          names.forEach((name) => { out[name] = (out[name] || 0) + 1; });
          return out;
        };
        const open = (level, who) => {
          api.setDifficulty(level);
          api.begin(api.decks.yugi, who, { rules: "classic", mode: "tourney", tourneyKey: who });
          const st = api.getState();
          return {
            level: st.difficulty,
            play: api.playLevel(),
            diff: api.aiProfile().diff,
            main: st.aiDeck.main.slice(),
          };
        };
        const normalWeevil = open("normal", "weevil");
        const hardWeevil = open("hard", "weevil");
        const expertWeevil = open("expert", "weevil");
        const normalKeith = open("normal", "keith");
        const counts = (main) => {
          const all = tally(main);
          const power = {};
          staples.forEach((name) => { power[name] = all[name] || 0; });
          return { power: power, over: main.filter((name) => all[name] > 3) };
        };
        api.setDifficulty("expert");
        api.begin(api.decks.yugi, "kaiba", { rules: "classic", mode: "free" });
        const hole = api.card("Dark Hole");
        const mirror = api.card("Mirror Force");
        api.getState().player.hand.push({ uid: "hole", name: hole.name, ref: hole });
        api.getState().player.hand.push({ uid: "mirror", name: mirror.name, ref: mirror });
        const kaiba = api.pegasusPlan();
        api.begin(api.decks.yugi, "pegasus", { rules: "classic", mode: "tourney", tourneyKey: "pegasus" });
        api.getState().player.hand.push({ uid: "hole2", name: hole.name, ref: hole });
        api.getState().player.hand.push({ uid: "mirror2", name: mirror.name, ref: mirror });
        const pegasus = api.pegasusPlan();
        api.setDifficulty("normal");
        api.begin(api.decks.yugi, "rex", { rules: "classic", mode: "tourney", tourneyKey: "rex" });
        api.setTrap("player", "Waboku");
        const normalRex = api.pegasusPlan().attackCap;
        api.setDifficulty("expert");
        api.begin(api.decks.yugi, "rex", { rules: "classic", mode: "tourney", tourneyKey: "rex" });
        api.setTrap("player", "Waboku");
        const expertRex = api.pegasusPlan().attackCap;
        return {
          normalWeevil: { play: normalWeevil.play, diff: normalWeevil.diff },
          hardWeevil: { play: hardWeevil.play, diff: hardWeevil.diff, same: normalWeevil.main.join("|") === hardWeevil.main.join("|") },
          expertWeevil: {
            play: expertWeevil.play,
            diff: expertWeevil.diff,
            same: normalWeevil.main.join("|") === expertWeevil.main.join("|"),
            length: expertWeevil.main.length,
            normalPower: counts(normalWeevil.main).power,
            expertPower: counts(expertWeevil.main).power,
            over: counts(expertWeevil.main).over,
          },
          keith: normalKeith.play,
          kaiba: { play: kaiba.play, wipe: kaiba.wipe, attackCap: kaiba.attackCap },
          pegasus: { play: pegasus.play, wipe: pegasus.wipe, attackCap: pegasus.attackCap, eye: pegasus.eye },
          normalRex: normalRex,
          expertRex: expertRex,
        };
      }, STAPLES);
      assert.equal(info.normalWeevil.play, 0);
      assert.equal(info.normalWeevil.diff, 1);
      assert.equal(info.keith, 1);
      assert.ok(info.hardWeevil.play >= 1);
      assert.ok(info.hardWeevil.diff > info.normalWeevil.diff);
      assert.equal(info.hardWeevil.same, true);
      assert.ok(info.expertWeevil.play >= 2);
      assert.equal(info.expertWeevil.same, false);
      assert.equal(info.expertWeevil.length, 40);
      assert.deepEqual(info.expertWeevil.over, []);
      STAPLES.forEach((name) => {
        assert.ok(info.expertWeevil.expertPower[name] <= Math.max(1, info.expertWeevil.normalPower[name]), name);
        assert.equal(info.expertWeevil.expertPower[name], info.expertWeevil.normalPower[name]);
      });
      assert.equal(info.kaiba.wipe, "");
      assert.equal(info.kaiba.attackCap, 99);
      assert.equal(info.pegasus.eye, true);
      assert.equal(info.pegasus.wipe, "Dark Hole");
      assert.equal(info.pegasus.attackCap, 99);
      assert.equal(info.normalRex, 99);
      assert.equal(info.expertRex, 99);
    });

    await t.test("a hidden Mirror Force is not a reason to skip battle", async () => {
      const info = await page.evaluate(async () => {
        const api = window.ClassicDuel;
        const filler = [];
        for (let i = 0; i < 35; i++) filler.push("Silver Fang");
        const deck = {
          id: "t", name: "You",
          main: ["Dark Magician", "Summoned Skull", "Mirror Force", "Sakuretsu Armor", "Pot of Greed"].concat(filler),
          extra: [],
        };
        const open = (level) => {
          api.setDifficulty(level);
          api.begin(deck, "kaiba", { rules: "classic", mode: "tourney", tourneyKey: "kaiba" });
          const st = api.getState();
          st.firstTurn = false;
          st.turnCount = 4;
          st.phase = "battle";
          st.turn = "ai";
          st.busy = false;
          st.winner = null;
          st.battleOver = false;
          st.player.monsters.fill(null);
          st.ai.monsters.fill(null);
          st.player.spells.fill(null);
          st.ai.spells.fill(null);
          st.player.hand = [];
          st.ai.hand = [];
          st.player.lp = 8000;
          st.ai.lp = 8000;
          st.log = [];
          return st;
        };
        const put = (st, side, name) => {
          const card = api.card(name);
          const p = side === "ai" ? st.ai : st.player;
          const i = p.monsters.findIndex((m) => !m);
          p.monsters[i] = {
            uid: name + "-" + side + "-" + i + "-" + Math.random(),
            name: card.name, ref: card, position: "atk", faceup: true,
          };
        };
        const count = (lines, text) => lines.filter((line) => line.indexOf(text) >= 0).length;

        open("normal");
        let st = api.getState();
        put(st, "ai", "Dark Magician");
        put(st, "ai", "Summoned Skull");
        api.setTrap("player", "Mirror Force");
        const mirrorCap = api.pegasusPlan().attackCap;
        await api.aiAttack();
        const mirrorLog = st.log.slice();

        open("normal");
        st = api.getState();
        put(st, "ai", "Dark Magician");
        st.player.lp = 500;
        api.setTrap("player", "Pot of Greed");
        api.setTrap("player", "Pot of Greed");
        const lethalCap = api.pegasusPlan().attackCap;
        const stayed = st.ai.monsters[0].position;
        await api.aiAttack();
        const lethal = {
          cap: lethalCap,
          stayed: stayed,
          position: st.ai.monsters.filter(Boolean).map((m) => m.position),
          lp: st.player.lp,
          winner: st.winner,
          direct: count(st.log, "attacks directly"),
        };

        open("normal");
        st = api.getState();
        put(st, "ai", "Dark Magician");
        put(st, "ai", "Summoned Skull");
        api.setTrap("player", "Pot of Greed");
        const safeCap = api.pegasusPlan().attackCap;
        await api.aiAttack();
        const safe = { cap: safeCap, direct: count(st.log, "attacks directly"), lp: st.player.lp };

        open("expert");
        st = api.getState();
        put(st, "ai", "Dark Magician");
        put(st, "ai", "Summoned Skull");
        api.setTrap("player", "Pot of Greed");
        api.setTrap("player", "Pot of Greed");
        const expertCap = api.pegasusPlan().attackCap;
        await api.aiAttack();
        const expert = { cap: expertCap, direct: count(st.log, "attacks directly"), lp: st.player.lp };

        open("hard");
        st = api.getState();
        put(st, "ai", "Celtic Guardian");
        put(st, "ai", "Beaver Warrior");
        api.setTrap("player", "Sakuretsu Armor");
        const hardCap = api.pegasusPlan().attackCap;
        await api.aiAttack();
        const hard = {
          cap: hardCap,
          armor: count(st.log, "Sakuretsu Armor"),
          direct: count(st.log, "attacks directly"),
          lp: st.player.lp,
        };

        return {
          mirrorCap: mirrorCap,
          mirror: count(mirrorLog, "Mirror Force"),
          lethal: lethal,
          safe: safe,
          expert: expert,
          hard: hard,
        };
      });
      assert.notEqual(info.mirrorCap, 0);
      assert.ok(info.mirror >= 1, "face-down Mirror Force still gets attacked");
      assert.notEqual(info.lethal.cap, 0);
      assert.equal(info.lethal.stayed, "atk");
      assert.ok(info.lethal.direct >= 1);
      assert.ok(info.lethal.lp <= 0);
      assert.equal(info.safe.cap, 1);
      assert.equal(info.safe.direct, 2);
      assert.ok(info.safe.lp < 8000);
      assert.equal(info.expert.cap, 99);
      assert.equal(info.expert.direct, 2);
      assert.ok(info.expert.lp < 8000);
      assert.equal(info.hard.cap, 99);
      assert.ok(info.hard.direct >= 1);
      assert.ok(info.hard.lp < 8000);
    });

    await t.test("an old Pegasus save unlocks Hard only, until a Hard win", async () => {
      await page.evaluate(() => {
        localStorage.setItem("classicDuel_settings_v1", JSON.stringify({
          rules: "classic", anim: "off", sound: false, muted: true,
        }));
        localStorage.setItem("classicDuel_wallet_v1", JSON.stringify({
          coins: 40, sets: [], cleared: ["pegasus"], rivalId: "kaiba",
        }));
        localStorage.setItem("classicDuel_collection_v1", JSON.stringify({
          counts: { "Beaver Warrior": 2 }, unlocked: false, starter: true, seen: { "Beaver Warrior": true }, foilBonus: true,
        }));
        const keep = new Set(["classicDuel_settings_v1", "classicDuel_wallet_v1", "classicDuel_collection_v1"]);
        const raw = localStorage.setItem.bind(localStorage);
        localStorage.setItem = (key, value) => {
          if (keep.has(key)) return;
          raw(key, value);
        };
      });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.ClassicDuel && window.ClassicDuel.difficulty);
      const migrated = await page.evaluate(() => {
        const saved = JSON.parse(localStorage.getItem("classicDuel_settings_v1"));
        const wallet = JSON.parse(localStorage.getItem("classicDuel_wallet_v1"));
        return {
          api: window.ClassicDuel.difficulty(),
          rank: saved.rank,
          difficulty: saved.difficulty,
          cleared: wallet.cleared,
          settingsKey: "classicDuel_settings_v1",
        };
      });
      assert.deepEqual(migrated.api, { level: "normal", hard: true, expert: false });
      assert.equal(migrated.rank.hard, true);
      assert.equal(migrated.rank.expert, false);
      assert.equal(migrated.difficulty, "normal");
      assert.deepEqual(migrated.cleared, ["pegasus"]);

      const stillNormal = await page.evaluate(() => {
        const api = window.ClassicDuel;
        api.setDifficulty("normal");
        api.beginTourneyRun(api.decks.yugi, "classic");
        api.begin(api.decks.yugi, "pegasus", { rules: "classic", mode: "tourney", tourneyKey: "pegasus" });
        api.endMatch("player", "Old save, Normal again.");
        return api.difficulty();
      });
      assert.equal(stillNormal.hard, true);
      assert.equal(stillNormal.expert, false);

      await page.evaluate(() => {
        localStorage.clear();
        localStorage.setItem("classicDuel_settings_v1", JSON.stringify({ anim: "on", rules: "dk" }));
        localStorage.setItem("classicDuel_collection_v1", JSON.stringify({
          counts: {}, unlocked: true, starter: true, seen: {}, foilBonus: true,
        }));
        localStorage.setItem("classicDuel_wallet_v1", JSON.stringify({
          coins: 0, sets: [], cleared: [], rivalId: "",
        }));
        const keep = new Set(["classicDuel_settings_v1", "classicDuel_wallet_v1", "classicDuel_collection_v1"]);
        const raw = localStorage.setItem.bind(localStorage);
        localStorage.setItem = (key, value) => {
          if (keep.has(key)) return;
          raw(key, value);
        };
      });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.ClassicDuel && window.ClassicDuel.difficulty);
      const fromCollection = await page.evaluate(() => {
        const saved = JSON.parse(localStorage.getItem("classicDuel_settings_v1"));
        return { api: window.ClassicDuel.difficulty(), rules: saved.rules, expert: saved.rank.expert };
      });
      assert.deepEqual(fromCollection.api, { level: "normal", hard: true, expert: false });
      assert.equal(fromCollection.rules, "dk");
      assert.equal(fromCollection.expert, false);
    });

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
