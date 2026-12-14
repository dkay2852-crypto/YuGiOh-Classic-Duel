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

async function openPage(browser, url, before) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err && err.stack || err)));
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  if (before) await before(page);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.ClassicDuel && window.ClassicDuel.card("Dark Magician"));
  return { page, errors, context };
}

function scaled(ms) {
  return Math.max(1, Math.round(ms * 0.45));
}

test("duel speed setting", { timeout: 180000 }, async (t) => {
  const server = await serve();
  const url = "http://127.0.0.1:" + server.address().port + "/index.html";
  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  });

  try {
    await t.test("the choice is saved with the other settings and comes back", async () => {
      const { page, errors, context } = await openPage(browser, url);
      await page.click("#btnSettings");
      await page.waitForSelector("#settings.active #setSpeed");
      const fresh = await page.evaluate(() => {
        const row = document.getElementById("setSpeed");
        row.scrollIntoView({ block: "center" });
        const buttons = Array.from(row.querySelectorAll("button")).map((b) => {
          const r = b.getBoundingClientRect();
          return {
            label: b.textContent.trim(),
            on: b.classList.contains("on"),
            width: r.width,
            height: r.height,
            top: r.top,
            bottom: r.bottom,
            left: r.left,
            right: r.right,
          };
        });
        return {
          buttons,
          speed: window.ClassicDuel.duelSpeed(),
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
        };
      });
      assert.deepEqual(fresh.buttons.map((b) => b.label), ["Normal", "Fast", "Instant"]);
      assert.equal(fresh.buttons[0].on, true);
      assert.equal(fresh.speed, "normal");
      fresh.buttons.forEach((b) => {
        assert.ok(b.height >= 34, b.label + " height " + b.height);
        assert.ok(b.width >= 44, b.label + " width " + b.width);
        assert.ok(b.top >= 0 && b.bottom <= fresh.innerHeight + 1, b.label + " off screen");
        assert.ok(b.left >= 0 && b.right <= fresh.innerWidth + 1, b.label + " cut off");
      });

      await page.click("#setSpeed button[data-speed='fast']");
      const savedFast = await page.evaluate(() => JSON.parse(localStorage.getItem("classicDuel_settings_v1")));
      assert.equal(savedFast.speed, "fast");
      assert.equal(savedFast.rules, "classic");
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.ClassicDuel && window.ClassicDuel.duelSpeed);
      await page.click("#btnSettings");
      await page.waitForSelector("#settings.active #setSpeed button[data-speed='fast'].on");
      const reloaded = await page.evaluate(() => window.ClassicDuel.settings());
      assert.equal(reloaded.speed, "fast");
      assert.equal(reloaded.rules, "classic");

      await page.click("#setSpeed button[data-speed='instant']");
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.ClassicDuel && window.ClassicDuel.duelSpeed() === "instant");
      const instant = await page.evaluate(() => JSON.parse(localStorage.getItem("classicDuel_settings_v1")).speed);
      assert.equal(instant, "instant");
      assert.deepEqual(errors, []);
      await context.close();
    });

    await t.test("an older save with no speed loads as Normal and keeps its other choices", async () => {
      const { page, errors, context } = await openPage(browser, url, async (p) => {
        await p.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
        await p.evaluateOnNewDocument(() => {
          localStorage.setItem("classicDuel_settings_v1", JSON.stringify({
            rules: "dk",
            anim: "fast",
            sound: false,
            volume: 0.3,
            difficulty: "normal",
            rank: { hard: false, expert: false, settled: true },
          }));
        });
      });
      const info = await page.evaluate(() => {
        const saved = JSON.parse(localStorage.getItem("classicDuel_settings_v1"));
        const live = window.ClassicDuel.settings();
        return { saved, live, speed: window.ClassicDuel.duelSpeed() };
      });
      assert.equal(info.speed, "normal");
      assert.equal(info.live.rules, "dk");
      assert.equal(info.live.anim, "fast");
      assert.equal(info.live.volume, 0.3);
      assert.equal(info.live.muted, true);
      assert.equal(info.saved.rules, "dk");
      assert.equal(info.saved.anim, "fast");
      assert.equal(info.saved.volume, 0.3);
      assert.equal(info.saved.speed, "normal");
      await page.click("#btnSettings");
      await page.waitForSelector("#settings.active #setSpeed button[data-speed='normal'].on");
      assert.deepEqual(errors, []);
      await context.close();
    });

    await t.test("reduced motion starts on Fast until the player picks a speed", async () => {
      const { page, errors, context } = await openPage(browser, url, async (p) => {
        await p.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      });
      const first = await page.evaluate(() => ({
        speed: window.ClassicDuel.duelSpeed(),
        anim: window.ClassicDuel.settings().anim,
      }));
      assert.equal(first.speed, "fast");
      assert.equal(first.anim, "off");
      await page.click("#btnSettings");
      await page.waitForSelector("#settings.active #setSpeed button[data-speed='fast'].on");
      await page.click("#setSpeed button[data-speed='normal']");
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.ClassicDuel && window.ClassicDuel.duelSpeed);
      const chosen = await page.evaluate(() => window.ClassicDuel.duelSpeed());
      assert.equal(chosen, "normal");
      assert.deepEqual(errors, []);
      await context.close();
    });

    await t.test("the same attack and a computer turn only change how long they take", async () => {
      const { page, errors, context } = await openPage(browser, url, async (p) => {
        await p.evaluateOnNewDocument(() => {
          localStorage.setItem("classicDuel_settings_v1", JSON.stringify({
            anim: "on",
            cinematics: false,
            speed: "normal",
            rules: "classic",
          }));
        });
      });

      const delays = await page.evaluate(() => {
        const api = window.ClassicDuel;
        const read = (speed) => {
          api.setDuelSpeed(speed);
          return {
            playerLunge: api.duelDelay(180),
            playerSettle: api.duelDelay(80),
            aiDraw: api.duelDelay(320),
            aiBattle: api.duelDelay(240),
            aiGlance: api.duelDelay(460),
          };
        };
        const out = { normal: read("normal"), fast: read("fast"), instant: read("instant") };
        api.setDuelSpeed("normal");
        return out;
      });
      assert.deepEqual(delays.normal, { playerLunge: 180, playerSettle: 80, aiDraw: 320, aiBattle: 240, aiGlance: 460 });
      assert.deepEqual(delays.fast, {
        playerLunge: scaled(180),
        playerSettle: scaled(80),
        aiDraw: scaled(320),
        aiBattle: scaled(240),
        aiGlance: scaled(460),
      });
      assert.deepEqual(delays.instant, { playerLunge: 0, playerSettle: 0, aiDraw: 0, aiBattle: 0, aiGlance: 0 });

      const played = await page.evaluate(async () => {
        const api = window.ClassicDuel;
        api.begin(api.decks.yugi, "kaiba", { rules: "classic", mode: "free" });
        const st = api.getState();
        const pull = (name) => {
          const piles = [st.player.hand, st.player.deck, st.player.gy, st.ai.hand, st.ai.deck, st.ai.gy];
          for (let p = 0; p < piles.length; p++) {
            const i = piles[p].findIndex((c) => c && c.name === name);
            if (i >= 0) return piles[p].splice(i, 1)[0];
          }
          return null;
        };
        const dm = pull("Dark Magician");
        if (!dm) throw new Error("Dark Magician was not in the duel");
        st.player.monsters.fill(null);
        st.ai.monsters.fill(null);
        st.player.spells.fill(null);
        st.ai.spells.fill(null);
        st.ai.hand = [];
        st.player.monsters[0] = {
          uid: dm.uid, name: dm.name, ref: dm.ref,
          position: "atk", faceup: true, tempControl: null,
        };
        st.firstTurn = false;
        st.turnCount = 4;
        st.battleOver = false;
        st.winner = null;
        st.prompt = null;

        const swing = async (speed) => {
          api.setDuelSpeed(speed);
          st.turn = "player";
          st.phase = "battle";
          st.busy = false;
          st.ending = false;
          st.winner = null;
          st.player.lp = 8000;
          st.ai.lp = 8000;
          st.player.attackedThisTurn = new Set();
          st.ai.hand = [];
          st.ai.monsters.fill(null);
          st.ai.spells.fill(null);
          const t0 = performance.now();
          await api.battle(st.player, 0, st.ai, -1);
          return {
            ms: performance.now() - t0,
            lp: st.ai.lp,
            attacker: st.player.monsters[0] && st.player.monsters[0].name,
            turn: st.turn,
            line: st.log.find((entry) => entry.indexOf("battle damage") >= 0) || "",
          };
        };

        const aiBeat = async (speed) => {
          api.setDuelSpeed(speed);
          st.winner = null;
          st.busy = false;
          st.prompt = null;
          st.ending = false;
          st.firstTurn = true;
          st.turnCount = 1;
          st.turn = "ai";
          st.phase = "draw";
          st.ai.hand = [];
          st.ai.monsters.fill(null);
          st.ai.spells.fill(null);
          st.player.lp = 8000;
          st.ai.lp = 5500;
          const t0 = performance.now();
          await api.runAI();
          return { ms: performance.now() - t0, playerLp: st.player.lp, aiLp: st.ai.lp, turn: st.turn };
        };

        const attacks = {
          normal: await swing("normal"),
          fast: await swing("fast"),
          instant: await swing("instant"),
        };
        const ai = {
          normal: await aiBeat("normal"),
          fast: await aiBeat("fast"),
          instant: await aiBeat("instant"),
        };

        api.setDuelSpeed("instant");
        st.turn = "player";
        st.phase = "battle";
        st.busy = false;
        st.ending = false;
        st.winner = null;
        st.player.lp = 8000;
        st.ai.lp = 8000;
        st.player.attackedThisTurn = new Set();
        st.ai.hand = [];
        st.ai.monsters.fill(null);
        st.ai.spells.fill(null);
        st.firstTurn = false;
        st.turnCount = 4;
        const racing = api.battle(st.player, 0, st.ai, -1);
        setTimeout(() => {
          const next = document.getElementById("btnNext");
          next.click();
          next.click();
        }, 0);
        await racing;
        const mid = { lp: st.ai.lp, turn: st.turn, winner: st.winner };
        await new Promise((resolve) => setTimeout(resolve, 250));
        return {
          attacks,
          ai,
          race: {
            mid,
            after: { lp: st.ai.lp, turn: st.turn, playerLp: st.player.lp, winner: st.winner },
            log: st.log.slice(0, 12),
          },
        };
      });

      ["normal", "fast", "instant"].forEach((speed) => {
        assert.equal(played.attacks[speed].lp, 5500, speed + " life");
        assert.equal(played.attacks[speed].attacker, "Dark Magician");
        assert.equal(played.attacks[speed].turn, "player");
        assert.match(played.attacks[speed].line, /2500/);
      });
      assert.ok(played.attacks.normal.ms >= 200, "normal attack " + played.attacks.normal.ms);
      assert.ok(played.attacks.fast.ms >= 70 && played.attacks.fast.ms < played.attacks.normal.ms, "fast attack " + played.attacks.fast.ms);
      assert.ok(played.attacks.instant.ms < 80, "instant attack " + played.attacks.instant.ms);

      ["normal", "fast", "instant"].forEach((speed) => {
        assert.equal(played.ai[speed].playerLp, 8000, speed + " player life after computer turn");
        assert.equal(played.ai[speed].aiLp, 5500, speed + " computer life");
        assert.equal(played.ai[speed].turn, "player");
      });
      assert.ok(played.ai.normal.ms >= 450, "normal computer turn " + played.ai.normal.ms);
      assert.ok(played.ai.fast.ms >= 140 && played.ai.fast.ms < played.ai.normal.ms, "fast computer turn " + played.ai.fast.ms);
      assert.ok(played.ai.instant.ms < 80, "instant computer turn " + played.ai.instant.ms);

      assert.equal(played.race.mid.lp, 5500);
      assert.equal(played.race.mid.turn, "player");
      assert.equal(played.race.mid.winner, null);
      assert.equal(played.race.after.lp, 5500);
      assert.equal(played.race.after.playerLp, 8000);
      assert.equal(played.race.after.turn, "player");
      assert.equal(played.race.after.winner, null);
      const story = played.race.log.join("\n");
      assert.match(story, /2500/);
      assert.match(story, /Your turn/);
      assert.deepEqual(errors, []);
      await context.close();
    });
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
