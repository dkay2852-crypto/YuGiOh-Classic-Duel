import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const chrome = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const shots = "/opt/cursor/artifacts";
const WEEK = 8 * 24 * 60 * 60 * 1000;
const KEYS = [
  "classicDuel_collection_v1",
  "classicDuel_customDecks_v1",
  "classicDuel_wallet_v1",
  "classicDuel_battlecity_v1",
  "classicDuel_profile_v1",
  "classicDuel_settings_v1",
  "classicDuel_tournament_v1",
  "classicDuel_puzzle_v1",
  "classicDuel_challenges_v1",
  "classicDuel_trade_v1",
];
const TIP = "Add Classic Duel to your Home Screen (Share, then Add to Home Screen) so Safari doesn't erase your saves after 7 days.";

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

function progressScript() {
  const keys = [
    "classicDuel_collection_v1",
    "classicDuel_customDecks_v1",
    "classicDuel_wallet_v1",
    "classicDuel_battlecity_v1",
    "classicDuel_profile_v1",
    "classicDuel_settings_v1",
    "classicDuel_tournament_v1",
    "classicDuel_puzzle_v1",
    "classicDuel_challenges_v1",
    "classicDuel_trade_v1",
  ];
  const out = {};
  keys.forEach((key) => { out[key] = localStorage.getItem(key); });
  out.cache = localStorage.getItem("classicDuel_cardCache_v2");
  return out;
}

test("backup export and restore", { timeout: 120000 }, async () => {
  await mkdir(shots, { recursive: true });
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
  try {
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1");
  const old = Date.now() - WEEK;
  await page.evaluateOnNewDocument((meta) => {
    if (!localStorage.getItem("classicDuel_backupMeta_v1")) {
      localStorage.setItem("classicDuel_backupMeta_v1", JSON.stringify(meta));
    }
    if (!localStorage.getItem("classicDuel_cardCache_v2")) {
      localStorage.setItem("classicDuel_cardCache_v2", "{\"pictures\":true}");
    }
  }, { firstSeen: old, lastBackup: old, tipDismissed: false, remindDismissed: 0 });
  await page.goto(url, { waitUntil: "load" });
  await page.waitForSelector("#btnSettings");

  const notices = await page.evaluate((tip) => ({
    tip: document.getElementById("homeTip").hidden,
    tipText: document.getElementById("homeTip").innerText,
    remind: document.getElementById("backupRemind").hidden,
  }), TIP);
  assert.equal(notices.tip, false);
  assert.ok(notices.tipText.indexOf(TIP) >= 0);
  assert.equal(notices.remind, false);
  await page.screenshot({ path: path.join(shots, "backup_iphone_notices.png") });

  await page.click("#homeTipDismiss");
  await page.click("#backupRemindDismiss");
  const hidden = await page.evaluate(() => ({
    tip: document.getElementById("homeTip").hidden,
    remind: document.getElementById("backupRemind").hidden,
  }));
  assert.equal(hidden.tip, true);
  assert.equal(hidden.remind, true);

  await page.click("#btnSettings");
  await page.waitForSelector("#backupBlock");
  const settingsText = await page.$eval("#homeTipSettings", (node) => node.textContent);
  assert.equal(settingsText, TIP);
  assert.equal(await page.$eval("#backupBlock strong", (node) => node.textContent), "Backup / Restore");
  await page.evaluate(() => document.getElementById("backupBlock").scrollIntoView({ block: "center" }));
  await page.screenshot({ path: path.join(shots, "backup_settings.png") });

  const spaced = '{ "coins": 777, "sets": [], "cleared": [], "rivalId": "" }';
  await page.evaluate((value) => localStorage.setItem("classicDuel_wallet_v1", value), spaced);
  const before = await page.evaluate(progressScript);
  assert.equal(before.classicDuel_wallet_v1, spaced);
  const exported = await page.evaluate(() => window.ClassicDuel.exportBackup());
  assert.equal(typeof exported, "string");
  assert.ok(exported.length > 20);
  const parsed = JSON.parse(exported);
  assert.equal(parsed.app, "Classic Duel");
  assert.equal(parsed.version, 1);
  assert.ok(!Number.isNaN(Date.parse(parsed.exportedAt)));
  KEYS.forEach((key) => assert.equal(parsed.saves[key], before[key]));
  assert.equal(Object.prototype.hasOwnProperty.call(parsed.saves, "classicDuel_cardCache_v2"), false);

  await page.evaluate(() => {
    localStorage.setItem("classicDuel_wallet_v1", '{"coins":1,"sets":[],"cleared":[],"rivalId":""}');
  });
  const badApp = exported.replace("Classic Duel", "Other Game");
  const rejected = await page.evaluate((text) => window.ClassicDuel.restoreBackup(text), badApp);
  assert.match(rejected, /left alone/);
  const broken = JSON.parse(exported);
  broken.saves.classicDuel_collection_v1 = "{\"counts\":";
  const rejectedShape = await page.evaluate((text) => window.ClassicDuel.restoreBackup(text), JSON.stringify(broken));
  assert.match(rejectedShape, /left alone/);
  const afterBad = await page.evaluate(progressScript);
  assert.equal(afterBad.classicDuel_wallet_v1, '{"coins":1,"sets":[],"cleared":[],"rivalId":""}');
  assert.equal(afterBad.cache, before.cache);

  await page.evaluate(() => {
    navigator.share = (data) => {
      window.__shared = data.files && data.files[0] ? data.files[0].name : "";
      return Promise.resolve();
    };
    navigator.canShare = () => true;
  });
  await page.click("#btnExport");
  await page.waitForFunction(() => window.__shared === "classic-duel-backup.json");
  const toast = await page.$eval("#toast", (node) => node.textContent);
  assert.match(toast, /Backup shared/);

  const file = path.join(shots, "classic-duel-backup.json");
  await writeFile(file, exported);
  await page.click("#btnReset");
  const resetLabels = await page.evaluate(() => ({
    title: document.getElementById("confirmTitle").textContent,
    yes: document.getElementById("confirmYes").textContent,
    no: document.getElementById("confirmNo").textContent,
  }));
  assert.equal(resetLabels.title, "Reset progress?");
  assert.equal(resetLabels.yes, "Reset");
  assert.equal(resetLabels.no, "Cancel");
  await page.click("#confirmNo");

  const [chooser] = await Promise.all([
    page.waitForFileChooser(),
    page.click("#btnRestore"),
  ]);
  await chooser.accept([file]);
  await page.waitForFunction(() => document.getElementById("confirmOverlay").classList.contains("open"));
  const dialog = await page.evaluate(() => ({
    title: document.getElementById("confirmTitle").textContent,
    body: document.getElementById("confirmBody").textContent,
    yes: document.getElementById("confirmYes").textContent,
    no: document.getElementById("confirmNo").textContent,
    focus: document.activeElement && document.activeElement.id,
    keepDefault: document.getElementById("confirmOverlay").classList.contains("keep-default"),
  }));
  assert.equal(dialog.title, "Restore this backup?");
  assert.match(dialog.body, /^Saved /);
  assert.match(dialog.body, /Keep current leaves them as they are/);
  assert.equal(dialog.yes, "Use backup");
  assert.equal(dialog.no, "Keep current");
  assert.equal(dialog.focus, "confirmNo");
  assert.equal(dialog.keepDefault, true);
  await page.screenshot({ path: path.join(shots, "backup_restore_choice.png") });
  await page.click("#confirmNo");
  const kept = await page.evaluate(progressScript);
  assert.equal(kept.classicDuel_wallet_v1, '{"coins":1,"sets":[],"cleared":[],"rivalId":""}');

  const [chooserAgain] = await Promise.all([
    page.waitForFileChooser(),
    page.click("#btnRestore"),
  ]);
  await chooserAgain.accept([file]);
  await page.waitForSelector("#confirmYes", { visible: true });
  await Promise.all([
    page.waitForNavigation({ waitUntil: "load" }),
    page.click("#confirmYes"),
  ]);
  const restored = await page.evaluate(progressScript);
  KEYS.forEach((key) => assert.equal(restored[key], before[key], key));
  assert.equal(restored.cache, "{\"pictures\":true}");
  const restoredToast = await page.$eval("#toast", (node) => node.textContent);
  assert.match(restoredToast, /Backup restored/);

  await page.reload({ waitUntil: "load" });
  const tipAfter = await page.evaluate((tip) => ({
    tip: document.getElementById("homeTip").hidden,
    settings: document.getElementById("homeTipSettings").textContent,
    remind: document.getElementById("backupRemind").hidden,
  }), TIP);
  assert.equal(tipAfter.tip, true);
  assert.equal(tipAfter.settings, TIP);
  assert.equal(tipAfter.remind, true);

  assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("unreadable collection is not exported or overwritten", { timeout: 60000 }, async () => {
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
  const broken = "{\"counts\":{\"Blue-Eyes White Dragon\":3";
  await page.evaluateOnNewDocument((value) => {
    localStorage.setItem("classicDuel_collection_v1", value);
  }, broken);
  await page.goto(url, { waitUntil: "load" });
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  const state = await page.evaluate(() => {
    const copies = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key.indexOf("classicDuel_collection_v1.corrupt-") === 0) copies.push(key);
    }
    return {
      raw: localStorage.getItem("classicDuel_collection_v1"),
      copies: copies.length,
      exported: window.ClassicDuel.exportBackup(),
      toast: document.getElementById("toast").textContent,
    };
  });
  assert.equal(state.raw, broken);
  assert.ok(state.copies >= 1);
  assert.equal(state.exported, "");
  assert.match(state.toast, /kept safe/);
  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
});
