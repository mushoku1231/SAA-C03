#!/usr/bin/env node
// Minimal chromium-cli-style REPL driver for SAA-C03, for containers where
// the `chromium-cli` tool isn't installed. Reads line commands from stdin,
// drives one persistent headless Chromium page via Playwright.
//
// Usage:
//   node .claude/skills/run-saa-c03/driver.mjs <<'EOF'
//   nav http://localhost:3000
//   wait-for text=今日の学習
//   screenshot study-home
//   click text=カリキュラムを見る
//   wait-for text=B1: SAA-C03 250セッション完全マスタエクスプローラー
//   screenshot curriculum-open
//   console --errors
//   quit
//   EOF
//
// Commands:
//   nav <url>                    goto url
//   wait-for text=<substring>    wait until text visible (15s timeout)
//   wait-for <css selector>      wait until selector visible (15s timeout)
//   click text=<substring>       click first element containing text
//   click <css selector>         click first match of a css/playwright selector
//   fill <selector> <value...>   fill an input (rest of line is the value)
//   press <key>                  press a keyboard key (e.g. Enter)
//   screenshot [name]            save PNG to SCREENSHOT_DIR, default name "screenshot"
//   console --errors             print collected page console errors + pageerrors so far
//   eval <js>                    page.evaluate the given JS expression, print result
//   quit                         close the browser and exit

import { chromium } from "playwright";
import readline from "node:readline";
import fs from "node:fs";
import path from "node:path";

const SCREENSHOT_DIR = process.env.SAA_C03_SCREENSHOT_DIR || "/tmp/saa-c03-screenshots";
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

const consoleLog = [];

function resolveLocator(page, arg) {
  if (arg.startsWith("text=")) {
    return page.getByText(arg.slice(5), { exact: false }).first();
  }
  return page.locator(arg).first();
}

async function main() {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  page.on("console", (msg) => {
    consoleLog.push({ type: msg.type(), text: msg.text() });
  });
  page.on("pageerror", (err) => {
    consoleLog.push({ type: "pageerror", text: String(err) });
  });

  const rl = readline.createInterface({ input: process.stdin, terminal: false });

  for await (const raw of rl) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [cmd, ...rest] = line.split(" ");
    const argLine = rest.join(" ");
    try {
      if (cmd === "nav") {
        await page.goto(argLine, { waitUntil: "domcontentloaded", timeout: 30000 });
        console.log(`[nav] ${argLine} -> ${page.url()}`);
      } else if (cmd === "wait-for") {
        if (argLine.startsWith("text=")) {
          await page.getByText(argLine.slice(5), { exact: false }).first().waitFor({ state: "visible", timeout: 15000 });
        } else {
          await page.waitForSelector(argLine, { state: "visible", timeout: 15000 });
        }
        console.log(`[wait-for] ok: ${argLine}`);
      } else if (cmd === "click") {
        await resolveLocator(page, argLine).click({ timeout: 15000 });
        console.log(`[click] ok: ${argLine}`);
      } else if (cmd === "fill") {
        const [selector, ...valueParts] = rest;
        await page.locator(selector).first().fill(valueParts.join(" "), { timeout: 15000 });
        console.log(`[fill] ok: ${selector}`);
      } else if (cmd === "press") {
        await page.keyboard.press(argLine);
        console.log(`[press] ok: ${argLine}`);
      } else if (cmd === "screenshot") {
        const name = argLine || "screenshot";
        const outPath = path.join(SCREENSHOT_DIR, `${name}.png`);
        await page.screenshot({ path: outPath, fullPage: true });
        const latest = path.join(SCREENSHOT_DIR, "screenshot.png");
        fs.copyFileSync(outPath, latest);
        console.log(`[screenshot] saved: ${outPath}`);
      } else if (cmd === "console") {
        if (argLine === "--errors") {
          const errors = consoleLog.filter((e) => e.type === "error" || e.type === "pageerror");
          console.log(`[console] ${errors.length} error(s)`);
          errors.forEach((e) => console.log(`  ${e.type}: ${e.text}`));
        } else {
          consoleLog.forEach((e) => console.log(`  ${e.type}: ${e.text}`));
        }
      } else if (cmd === "eval") {
        const result = await page.evaluate(argLine);
        console.log(`[eval] ${JSON.stringify(result)}`);
      } else if (cmd === "quit") {
        await browser.close();
        console.log("[quit] browser closed");
        process.exit(0);
      } else {
        console.log(`[error] unknown command: ${cmd}`);
      }
    } catch (err) {
      console.log(`[error] ${cmd} ${argLine}: ${err.message}`);
    }
  }

  await browser.close();
}

main();
