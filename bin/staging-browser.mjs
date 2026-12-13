import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const pages = {
  admin: ['/admin', '/admin/drivers', '/admin/reports', '/admin/audit', '/admin/pickup-tracking',
    '/admin/clients', '/admin/bags', '/admin/staff-access', '/admin/mrf', '/admin/daily-waste-logs', '/admin/compliance',
    '/admin/evidence', '/admin/documents', '/admin/documentary-evidence', '/admin/waste/reviews', '/admin/waste/settings'],
  client: ['/dashboard', '/client/profile', '/client/bags', '/client/daily-waste-logs', '/client/waste-disclosures', '/client/documents', '/client/evidence'],
  driver: ['/driver/pickups'],
  supervisor: ['/staff/workspace'],
  nagar_nigam: ['/staff/workspace'],
};

// Only used by the isolated staging suite. Never attach to a signed-in profile.
export async function checkPortal(origin, accounts, sampleLabels = []) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const problems = [];
  let layouts = 0;
  async function checkLayout(page, label) {
    for (const width of [360, 768, 1366]) {
      await page.setViewportSize({ width, height: 820 });
      const overflow = await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return document.documentElement.scrollWidth - document.documentElement.clientWidth;
      });
      if (overflow > 1) problems.push(label + ' overflows by ' + overflow + 'px at ' + width);
      ++layouts;
    }
  }
  try {
    for (const [role, paths] of Object.entries(pages)) {
      const { email, password } = accounts[role];
      assert.ok(email.endsWith('@example.invalid'));
      const context = await browser.newContext({ viewport: { width: 360, height: 820 }, serviceWorkers: 'block' });
      await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      const page = await context.newPage();
      page.setDefaultTimeout(45000);
      let current = '/login';
      page.on('pageerror', error => problems.push(role + ' ' + current + ' ' + error.name));
      page.on('response', response => {
        const path = new URL(response.url()).pathname;
        if (response.status() < 400) return;
        if (path === '/api/v1/auth/me' && response.status() === 401 && current === '/login') return;
        problems.push(role + ' ' + current + ' ' + path + ' ' + response.status());
      });
      if (role === 'admin') {
        await page.goto(origin + '/signup', { waitUntil: 'networkidle' });
        await checkLayout(page, '/signup');
      }
      await page.goto(origin + '/login', { waitUntil: 'networkidle' });
      if (role === 'admin') await checkLayout(page, '/login');
      await page.locator('form input[type=email]').fill(email);
      await page.locator('form input[type=password]').fill(password);
      await page.keyboard.press('Enter');
      await page.waitForURL(origin + paths[0]);
      for (const path of paths) {
        current = path;
        if (path.endsWith('/daily-waste-logs') || path.endsWith('/pickup-tracking') || role === 'supervisor') {
          console.log('Checking interactive controls on', role, path);
        }
        if (path !== paths[0]) await page.goto(origin + path);
        await page.waitForLoadState('networkidle');
        await page.locator('h1').first().waitFor();
        assert.equal(new URL(page.url()).pathname, path);
        if (path === '/admin/pickup-tracking' || role === 'supervisor') {
          await page.locator('.position-map .leaflet-overlay-pane path').first().waitFor();
          await page.getByRole('button', { name: 'Fit pickup area' }).click();
          await page.locator('.position-details').getByText(/Reported accuracy/).waitFor();
        }
        if (path.endsWith('/bags')) {
          await page.getByRole('button', {name:'View stamps'}).last().click();
          await page.getByRole('dialog').getByText(/facility checked/i).waitFor();
          await page.keyboard.press('Escape');
          await page.getByRole('button', {name:'QR label'}).first().click();
          await page.getByRole('dialog').getByRole('img').waitFor();
          await page.emulateMedia({media:'print'});
          await page.locator('.bag-print-only img').waitFor();
          await page.emulateMedia({media:'screen'});
          await page.keyboard.press('Escape');
          if (role === 'admin') {
            await page.getByRole('button',{name:'Set bag rule'}).click();
            await page.getByRole('dialog').getByText('Bag colour').waitFor();
            await page.keyboard.press('Escape');
          }
        }
        if (path === '/client/daily-waste-logs' && sampleLabels.length) {
          await page.getByLabel('Colour and maximum net weight').selectOption({index:1});
          await page.getByRole('button',{name:'Add bag',exact:true}).click();
          await page.getByLabel('Bag 1 (kg)').fill('4');
          await page.getByLabel('Bag 2 (kg)').fill('6');
          await page.getByText(/10 of .* kg packed/).waitFor();
        }
        if (role==='driver' && sampleLabels.length) {
          const entry = page.getByLabel('Printed code');
          const add = page.getByRole('button',{name:'Add code'});
          for (const code of [sampleLabels[0], ...sampleLabels]) {
            await entry.fill(code);
            await add.click();
          }
          await page.getByText('Check bag labels · 2/2').waitFor();
          await page.getByText('Report missing bags or a label issue').click();
        }
        if (path.endsWith('/daily-waste-logs')) {
          await page.getByLabel('Pickup status').selectOption('completed');
          await page.getByRole('button', { name: 'View timeline' }).click();
          await page.getByRole('dialog').getByText(/Received at MRF/).waitFor();
          await page.keyboard.press('Escape');
          await page.getByRole('button', { name: 'Clear filter' }).click();
        }
        await checkLayout(page, role + ' ' + path);
      }
      await context.close();
      console.log(role + ' browser screens checked', paths.length);
    }
    for (const problem of problems) console.error(problem);
    assert.equal(problems.length, 0, 'Browser layout, page or request failure');
    console.log(layouts + ' viewport checks passed');
  } finally {
    await browser.close();
  }
}
