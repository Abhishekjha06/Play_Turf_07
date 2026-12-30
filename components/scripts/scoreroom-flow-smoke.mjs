import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
await page.goto('http://127.0.0.1:4177/score-room');
await page.getByRole('heading', { name: /squad up/i }).waitFor();
const home = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth, oldRoute: location.pathname }));
await page.screenshot({ path: 'audit-results/score-room-home.png', fullPage: true });
await page.getByRole('link', { name: 'Create room' }).click();
await page.getByRole('button', { name: 'Configure match' }).click();
await page.getByRole('heading', { name: 'Match setup' }).waitFor();
const wizard = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth, route: location.pathname }));
await page.screenshot({ path: 'audit-results/score-room-wizard.png', fullPage: true });
console.log({ home, wizard });
await browser.close();
