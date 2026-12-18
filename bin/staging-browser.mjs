import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { checkReader } from './reader-fixtures.mjs';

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
export async function checkPortal(origin, accounts, sampleLabels = [], dispatchFixture) {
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
        if (path==='/admin/compliance') {
          const notices=page.locator('.client-notices');
          await notices.locator('summary').first().click();
          await notices.getByLabel('Client name or email').fill(accounts.client.email);
          await notices.getByRole('button',{name:'Search',exact:true}).click();
          await notices.locator('.notice-client-list .notice-check').filter({hasText:accounts.client.email}).getByRole('checkbox').check();
          const title='Synthetic portal notice';
          await notices.getByLabel('Subject',{exact:true}).fill(title);
          await notices.getByRole('textbox',{name:'Message',exact:true}).fill('Review your dashboard.');
          await notices.getByRole('button',{name:'Preview notice'}).click();
          const send=notices.getByRole('button',{name:'Send notice'});
          await send.waitFor();
          assert.ok(await send.isDisabled());
          await notices.getByText('View recipients',{exact:true}).click();
          await notices.getByText('Staging client · Portal only',{exact:true}).waitFor();
          await checkLayout(page,'admin notice preview');
          await notices.getByLabel('I confirm the message and recipients.').check();
          await notices.getByRole('textbox',{name:'Message',exact:true}).fill('Check your dashboard.');
          assert.equal(await send.count(),0);
          await notices.getByRole('button',{name:'Preview notice'}).click();
          await notices.getByLabel('I confirm the message and recipients.').check();
          await send.click();
          await notices.getByText('1 posted in the portal',{exact:true}).waitFor();
          await notices.locator('.notice-history-button').filter({hasText:title}).click();
          await notices.getByText('Portal · posted',{exact:true}).waitFor();
          await checkLayout(page,'admin delivery history');
        }
        if (path==='/dashboard' && role==='client') {
          await page.locator('.notification-trigger').click();
          const opt=page.getByRole('checkbox',{name:/Optional email notices/});
          for (const enabled of [true,false]) {
            const saved=page.waitForResponse(response=>response.url().endsWith('/notifications/me/notice-email'));
            await opt.click();
            assert.equal((await saved).status(),200);
            await page.waitForFunction(()=>document.querySelector('.notice-preference input')?.disabled===false);
            assert.equal(await opt.isChecked(),enabled);
          }
          await page.getByText('Synthetic portal notice',{exact:true}).waitFor();
          await checkLayout(page,'client notice inbox');
          await page.locator('.notification-trigger').click();
        }
        if (path === '/admin/pickup-tracking' || role === 'supervisor') {
          await page.locator('.position-map .leaflet-overlay-pane path').first().waitFor();
          await page.getByRole('button', { name: 'Fit pickup area' }).click();
          await page.locator('.position-details').getByText(/Reported accuracy/).waitFor();
        }
        if (dispatchFixture && (path === '/admin/mrf' || role === 'supervisor')) {
          console.log('Checking dispatch register for',role);
          const {facilityId, categoryId, today, png} = dispatchFixture;
          const scope = page.locator('.dispatch-register');
          await page.locator('.mrf-facility-select select').selectOption(String(facilityId));
          const click = name => scope.getByRole('button',{name,exact:true}).click();
          await click('Dispatch history');
          const detail = scope.locator('details').first();
          await detail.locator('summary').click();
          await detail.getByText(/Lot #/).first().waitFor();
          assert.equal(await detail.locator('a[download]').count(),2);
          await checkLayout(page,role + ' dispatch sources');
          const fill = async (details) => {
            for (const [name,value] of Object.entries(details)) await scope.locator('input[name="' + name + '"]').fill(value);
            await scope.locator('input[type=file]').setInputFiles({ name:'fixture.png',mimeType:'image/png',buffer:png });
          };
          if (role==='admin') {
            await click('Add recipient');
            await scope.locator('select[name=categoryId]').selectOption(String(categoryId));
            await fill({recipientName:'UI recipient',pcbNumber:'UI-PROOF',address:'Sample test address',contact:'ui@example.invalid',validFrom:today,validUntil:today});
            await checkLayout(page,'admin add recipient');
            await click('Submit for review');
            const approval = scope.locator('details').filter({hasText:'UI recipient'});
            await approval.locator('summary').click();
            const [download] = await Promise.all([page.waitForEvent('download'),approval.getByText('Download authorization').click()]);
            assert.equal(await download.failure(),null);
            await approval.getByLabel('Review note').fill('Test document inspected');
            page.once('dialog',d=>d.accept());
            await click('Approve after review');
            await approval.getByText('approved',{exact:true}).waitFor();
          } else {
            assert.equal(await scope.locator('.vendor-review').count(),0);
            await click('New dispatch');
            await scope.locator('select').selectOption({index:1});
            await fill({quantityKg:'0.5',invoice:'UI-INV',invoiceDate:today,vehicle:'UI-01',slip:'UI-SLIP',ewayBill:'UI-BILL'});
            await checkLayout(page,'supervisor dispatch');
            page.once('dialog',d=>d.accept());
            await click('Record dispatch');
            await scope.locator('details').first().getByText('UI recipient').waitFor();
          }
        }
        if (path === '/admin/documents' || path === '/client/documents') {
          await checkReader(page,role,checkLayout);
          const calendar = page.locator('.expiry-panel');
          await calendar.locator('summary').click();
          if (role==='admin') {
            await calendar.getByRole('button',{name:'Compare date range'}).click();
            const range=calendar.locator('.renewal-comparison');
            await range.getByLabel('Expiry from').fill(dispatchFixture.today);
            await range.getByLabel('Expiry through').fill(dispatchFixture.today);
            await range.getByRole('button',{name:'Apply dates'}).click();
            await range.getByText('Approved expiry · '+dispatchFixture.today,{exact:true}).first().waitFor();
            await checkLayout(page,'admin range and submitted dates');
            await calendar.getByRole('button',{name:'Approved dates',exact:true}).click();
          }
          await calendar.getByRole('button',{name:/1 due$/}).first().click();
          await calendar.getByText('Show full month').waitFor();
          await calendar.getByText('Current certificate',{exact:true}).waitFor();
          await checkLayout(page,role+' selected expiry date');
          await calendar.getByLabel('Show approved records').selectOption('renewal');
          await calendar.getByText('Current certificate',{exact:true}).waitFor();
          const approved=calendar.locator('article').filter({hasText:'Current certificate'});
          await approved.getByRole('link',{name:'Download',exact:true}).waitFor();
          await approved.getByRole('button',{name:'View renewal proof'}).click();
          await approved.getByRole('link',{name:'Proof #2'}).waitFor();
          await checkLayout(page,role+' renewal history');
          await calendar.getByLabel('Show approved records').selectOption('undated');
          const proof=calendar.locator('article').filter({hasText:'Undated permit'});
          if (role==='admin') {
            await proof.getByRole('button',{name:'Review renewal proof'}).click();
            const [download]=await Promise.all([page.waitForEvent('download'),proof.getByRole('link',{name:'Proof #1'}).click()]);
            assert.equal(await download.failure(),null);
            await proof.getByLabel('I checked the latest proof').check();
            await proof.getByLabel('Review decision').selectOption('verified');
            assert.equal(await proof.getByLabel('Pause new expiry').isChecked(),false);
            await checkLayout(page,'admin renewal review');
            await proof.getByLabel('Review decision').selectOption('rejected');
            await proof.getByLabel('Reason shown').fill('Attach the signed receipt');
            await proof.getByRole('button',{name:'Save review'}).click();
            await proof.getByText(/Proof returned · Attach/).waitFor();
          } else {
            await proof.getByRole('button',{name:'View renewal proof'}).click();
            await proof.locator('input[type=file]').setInputFiles({name:'signed.png',mimeType:'image/png',buffer:dispatchFixture.png});
            await checkLayout(page,'client proof upload');
            await proof.getByRole('button',{name:'Submit proof'}).click();
            await proof.getByText('Renewal proof awaiting review').waitFor();
          }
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
  } catch (error) {
    if (error.name==='TimeoutError') console.error('Synthetic browser step timed out',error.message.split('\n').slice(0,4).join(' ').replace(/\b\S+@example\.invalid/g,'[synthetic]'));
    throw error;
  } finally {
    await browser.close();
  }
}
