import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
page.on('pageerror', (error) => console.error('PAGE', error.message));
page.on('console', (msg) => {
  if (msg.type() === 'error') console.error('CONSOLE', msg.text().slice(0, 250));
});
await page.goto('http://127.0.0.1:5174');
const tokenId = process.argv[2] || '1674';
if (tokenId !== '1674') {
  await page.getByRole('button', { name: /Choose Terraform/ }).click();
  await page.getByRole('textbox', { name: 'Token ID or OpenSea link' }).fill(tokenId);
  await page.getByRole('button', { name: 'Open Terraform', exact: true }).click();
}
await page.getByTitle(`Live artwork for Terraform ${tokenId}`).waitFor({ timeout: 90000 });
await page.getByRole('button', { name: 'Capture this frame' }).waitFor({ timeout: 90000 });
await page.getByRole('button', { name: 'Capture this frame' }).click({ timeout: 30000 });
await page.getByRole('button', { name: 'Select captured frame 1' }).waitFor({ timeout: 30000 });
await page.screenshot({ path: '/tmp/terraform-studio-desktop.png', fullPage: true });
await page.getByText('More options', { exact: true }).click();
const download = page.waitForEvent('download');
await page.getByRole('button', { name: 'Download artwork' }).click();
await (await download).saveAs('/tmp/terraform-capture.png');
const frame = page.frames().find((frame) => frame.parentFrame());
await page.locator('iframe').evaluate((el) => {
  Object.assign(el.style, {
    position: 'fixed',
    left: '0px',
    top: '0px',
    transform: 'none',
    zIndex: '999',
  });
});
await frame.locator('.r').screenshot({ path: '/tmp/terraform-native.png' });
await page.locator('iframe').evaluate((el) => {
  Object.assign(el.style, { position: '', left: '', top: '', zIndex: '' });
});
await page.setViewportSize({ width: 390, height: 844 });
await page.screenshot({ path: '/tmp/terraform-studio-mobile.png', fullPage: true });
console.log(
  JSON.stringify({
    overflow: await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    frame: await frame.locator('.r p').count(),
    export: '/tmp/terraform-capture.png',
  }),
);
await browser.close();
