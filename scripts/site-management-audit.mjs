import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { translate } from '../public/i18n.js';
import { featurePermissionCodes, pricingPermissions } from '../public/site-messages.js';

const screens = [
  [1920, 1080],
  [1366, 768],
  [768, 1024],
  [390, 844],
];
const languages = ['zh', 'en', 'th'];

async function checkResponsive(page, check, fullscreen = false) {
  for (const [width, height] of screens) {
    await page.setViewportSize({ width, height });
    if (fullscreen) await page.locator('#enter-fullscreen').click();
    for (const language of languages) {
      await page.locator('#language-select').selectOption(language);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        `Page overflow at ${width}×${height} (${language})`,
      );
      await check(width, language);
    }
    if (fullscreen) await page.locator('#exit-fullscreen').click();
  }
}

export async function auditSiteManagement({ browser, baseURL, productionDate }) {
  const admin = await browser.newContext();
  const user = await browser.newContext();
  const recipient = await browser.newContext();
  const errors = [];
  const read = async (context, resource) => {
    const response = await context.request.get(baseURL + resource);
    assert.equal(response.status(), 200, await response.text());
    return response.json();
  };
  const signIn = async (page, username, password) => {
    await page.locator('#login-username').fill(username);
    await page.locator('#login-password').fill(password);
    await page.locator('#login-submit').click();
  };
  try {
    const settings = await admin.newPage();
    settings.on('pageerror', (error) => errors.push(error.message));
    await settings.goto(baseURL + '/administration/sites');
    await signIn(settings, 'manager', 'manager');
    const form = settings.locator('[data-access-form="site"]');
    await form.locator('[name="site_code"]').fill('CLEANUP-QA');
    await form.locator('[name="site_name"]').fill('Cleanup browser test');
    await form.locator('button[type="submit"]').click();
    await settings.locator('.access-table tr').filter({ hasText: 'CLEANUP-QA' }).waitFor();
    const { sites } = await read(admin, '/api/admin/sites');
    const site = sites.find((item) => item.site_code === 'CLEANUP-QA');
    assert.ok(site);
    const manager = (await read(admin, '/api/auth/me')).user;
    await settings.goto(baseURL + '/administration/users');
    await settings.locator('[data-access-scope]').selectOption('site');
    await settings.locator(`[data-access-action="edit-user"][data-id="${manager.id}"]`).click();
    const managerMembership = settings.locator('[data-access-form="membership"]');
    await managerMembership.locator('[name="site_id"]').selectOption('1');
    for (const code of pricingPermissions) {
      const box = managerMembership.locator(`[data-grant="${code}"]`);
      assert.equal(await box.isDisabled(), false);
      if (!(await box.isChecked())) await box.check();
    }
    const managerSave = settings.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' &&
        response.url().endsWith(`/api/admin/users/${manager.id}/sites/1`),
    );
    await managerMembership.locator('button[type="submit"]').click();
    assert.equal((await managerSave).status(), 200);
    const elevatedManager = (await read(admin, '/api/auth/me')).user;
    assert.ok(pricingPermissions.every((code) => elevatedManager.permissions.includes(code)));
    await settings.goto(baseURL + '/settings/special/amounts');
    await settings.locator('[data-price-model]').first().waitFor();
    assert.equal(await settings.locator('#pricing-content').isVisible(), true);
    await settings.goto(baseURL + '/administration/sites');
    await settings
      .locator('[data-access-action="site-users"][data-id="' + site.id + '"]')
      .click();
    const create = settings.locator('[data-access-form="create-user"]');
    await create.waitFor();
    assert.deepEqual(
      await create
        .locator('[name="system_role"] option')
        .evaluateAll((options) => options.map((option) => option.value)),
      ['user', 'system_admin'],
    );
    assert.deepEqual(
      await create
        .locator('[name="site_role"] option')
        .evaluateAll((options) => options.map((option) => option.value)),
      ['user', 'site_user', 'site_admin'],
    );
    await create.locator('[name="username"]').fill('cleanup-browser-user');
    await create.locator('[name="password"]').fill('test-password-123');
    assert.deepEqual(
      await create
        .locator('[data-grant]:visible')
        .evaluateAll((boxes) => boxes.map((box) => box.dataset.grant)),
      featurePermissionCodes,
    );
    assert.equal(await create.locator('[data-grant="production.read"]').isChecked(), true);
    assert.equal(await create.locator('[data-grant="production.read"]').isDisabled(), true);
    for (const code of featurePermissionCodes.filter((code) => code !== 'production.read'))
      assert.equal(await create.locator(`[data-grant="${code}"]`).isDisabled(), false, code);
    await create.locator('[data-grant="issues.write"]').check();
    await create.locator('button[type="submit"]').click();
    await settings
      .locator('.access-table tr')
      .filter({ hasText: 'cleanup-browser-user' })
      .waitFor();

    const all = await read(admin, '/api/admin/users');
    const account = all.users.find((item) => item.username === 'cleanup-browser-user');
    await settings
      .locator('[data-access-action="edit-user"][data-id="' + account.id + '"]')
      .click();
    const membership = settings.locator('[data-access-form="membership"]');
    await membership.locator('[name="site_id"]').selectOption('1');
    for (const role of ['user', 'site_user', 'site_admin']) {
      await membership.locator('[name="role"]').selectOption(role);
      assert.deepEqual(
        await membership
          .locator('[data-grant]:visible')
          .evaluateAll((boxes) => boxes.map((box) => box.dataset.grant)),
        featurePermissionCodes,
      );
    }
    await membership.locator('[name="role"]').selectOption('site_admin');
    await membership.locator('[data-grant="users.manage"]').check();
    await membership.locator('[data-grant="pricing.manage"]').check();
    const saved = settings.waitForResponse(
      (response) =>
        response.url().endsWith('/sites/1') && response.request().method() === 'PUT',
    );
    await membership.locator('button[type="submit"]').click();
    assert.equal((await saved).status(), 200);

    const overview = await user.newPage();
    overview.on('pageerror', (error) => errors.push(error.message));
    await overview.goto(baseURL + '/overview');
    await signIn(overview, 'cleanup-browser-user', 'test-password-123');
    await overview.locator('#login-site').selectOption(String(site.id));
    await overview.locator('#login-submit').click();
    await overview.locator('body.authenticated').waitFor();
    let session = (await read(user, '/api/auth/me')).user;
    assert.equal(session.siteRole, 'user');
    assert.deepEqual(session.permissions, ['production.read', 'issues.write']);
    assert.equal(await overview.locator('[href="/entry"]').count(), 0);
    assert.equal(await overview.locator('#export').isVisible(), false);
    const navigated = overview.waitForNavigation({ waitUntil: 'domcontentloaded' });
    await overview.locator('#site-select').selectOption('1');
    await navigated;
    await overview.locator('body.authenticated').waitFor();
    session = (await read(user, '/api/auth/me')).user;
    assert.equal(session.siteRole, 'site_admin');
    assert.deepEqual(session.permissions, [
      'production.read',
      'users.manage',
      'pricing.manage',
    ]);
    assert.equal(await overview.locator('[data-view="settings"]').isVisible(), false);
    await overview.goto(baseURL + '/administration/users');
    const localCreate = overview.locator('[data-access-form="create-user"]');
    await localCreate.waitFor();
    await overview.locator(`[data-access-action="edit-user"][data-id="${account.id}"]`).click();
    const ownMembership = overview.locator('[data-access-form="membership"]');
    for (const code of pricingPermissions) {
      assert.equal(await ownMembership.locator(`[data-grant="${code}"]`).isChecked(), true);
      assert.equal(await ownMembership.locator(`[data-grant="${code}"]`).isDisabled(), true);
    }
    await overview.locator('[data-access-action="cancel"]').click();
    await checkResponsive(overview, async (_width, language) => {
      await localCreate.locator('[data-grant="production.read"]').waitFor();
      const rows = await localCreate.locator('[data-grant]:visible').evaluateAll((boxes) =>
        boxes.map((box) => ({
          key: box.dataset.grant,
          name: box.parentElement.querySelector('span').firstChild.textContent,
          reason: box.parentElement.querySelector('small').textContent,
          disabled: box.disabled,
          fits: box.parentElement.scrollWidth <= box.parentElement.clientWidth + 1,
        })),
      );
      assert.deepEqual(
        rows.map(({ key }) => key),
        featurePermissionCodes,
      );
      for (const row of rows) {
        assert.equal(row.name, translate(language, 'permission_' + row.key.replace('.', '_')));
        if (row.disabled) assert.ok(row.reason);
        assert.ok(row.fits, JSON.stringify(row));
      }
    });
    for (const language of ['zh', 'en', 'th']) {
      await overview.locator('#language-select').selectOption(language);
      await localCreate.locator('option[value="site_admin"]').waitFor({ state: 'attached' });
      assert.equal(
        await localCreate
          .locator('option[value="site_admin"]')
          .evaluate((option) => option.disabled),
        true,
      );
      assert.equal(
        await localCreate.locator('option[value="site_user"]').textContent(),
        translate(language, 'role_site_user'),
      );
      assert.equal(
        await localCreate.locator('[data-access-role-hint]').textContent(),
        translate(language, 'accessSiteAdminLocked'),
      );
    }
    await localCreate.locator('[name="site_role"]').selectOption('site_user');
    await localCreate.locator('[name="username"]').fill('local-browser-pricing');
    await localCreate.locator('[name="password"]').fill('test-password-123');
    await localCreate.locator('[data-grant="pricing.manage"]').check();
    await localCreate.locator('button[type="submit"]').click();
    const localRow = overview
      .locator('.access-table tr')
      .filter({ hasText: 'local-browser-pricing' });
    await localRow.locator('[data-access-action="edit-user"]').click();
    const localMember = overview.locator('[data-access-form="membership"]');
    assert.equal(await localMember.locator('[name="role"]').inputValue(), 'site_user');
    assert.equal(await localMember.locator('[data-grant="pricing.manage"]').isChecked(), true);
    await localMember.locator('[name="role"]').selectOption('user');
    const localSaved = overview.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' && response.url().includes('/api/admin/users/'),
    );
    await localMember.locator('button[type="submit"]').click();
    assert.equal((await localSaved).status(), 200);
    const { users: localUsers } = await read(user, '/api/admin/users?scope=site');
    assert.deepEqual(
      localUsers.find(({ username }) => username === 'local-browser-pricing').memberships[0]
        .permissions,
      ['production.read', 'pricing.manage'],
    );
    await overview.reload();
    await localRow.locator('[data-access-action="edit-user"]').click();
    assert.equal(await localMember.locator('[name="role"]').inputValue(), 'user');
    assert.equal(await localMember.locator('[data-grant="pricing.manage"]').isChecked(), true);
    assert.equal(
      await localMember.locator('[data-grant="settings.manage"]').isChecked(),
      false,
    );
    const localAccount = localUsers.find(
      ({ username }) => username === 'local-browser-pricing',
    );
    const membershipURL = '/api/admin/users/' + localAccount.id + '/sites/1?scope=site';
    const requestGrant = (context, url, role, permissions) =>
      context.request.put(baseURL + url, { data: { role, permissions } });
    assert.equal(
      (
        await requestGrant(user, membershipURL, 'site_user', [
          'production.read',
          'settings.manage',
        ])
      ).status(),
      403,
    );
    assert.equal(
      (
        await requestGrant(admin, '/api/admin/users/' + localAccount.id + '/sites/1', 'user', [
          'production.read',
          'settings.manage',
        ])
      ).status(),
      200,
    );
    assert.equal(
      (
        await requestGrant(admin, '/api/admin/users/' + account.id + '/sites/1', 'site_admin', [
          'production.read',
          'users.manage',
          'settings.manage',
          'data.export',
          'issues.write',
          'pricing.manage',
        ])
      ).status(),
      200,
    );
    await overview.reload();
    await localRow.locator('[data-access-action="edit-user"]').click();
    assert.equal(await localMember.locator('[name="role"]').inputValue(), 'user');
    assert.equal(await localMember.locator('[data-grant="settings.manage"]').isChecked(), true);
    for (const permission of ['pricing.manage']) {
      const checkbox = localMember.locator('[data-grant="' + permission + '"]');
      if (await checkbox.isChecked()) await checkbox.uncheck();
    }
    const saveLocal = async () => {
      const response = overview.waitForResponse(
        (reply) => reply.request().method() === 'PUT' && reply.url().endsWith(membershipURL),
      );
      await localMember.locator('button[type="submit"]').click();
      assert.equal((await response).status(), 200);
      await localMember.waitFor();
    };
    await saveLocal();
    const recipientPage = await recipient.newPage();
    recipientPage.on('pageerror', (error) => errors.push(error.message));
    await recipientPage.goto(baseURL + '/settings/appearance');
    await signIn(recipientPage, 'local-browser-pricing', 'test-password-123');
    const field = recipientPage.locator('#default-language');
    await field.waitFor();
    let delegated = (await read(recipient, '/api/auth/me')).user;
    assert.deepEqual(delegated.permissions, ['production.read', 'settings.manage']);
    const config = await read(recipient, '/api/config');
    const newLanguage = config.language === 'en' ? 'th' : 'en';
    await field.selectOption(newLanguage);
    const configSaved = recipientPage.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' && response.url().endsWith('/api/config'),
    );
    await recipientPage.locator('#save-settings').click();
    assert.equal((await configSaved).status(), 200);
    await recipientPage.reload();
    assert.equal(await field.inputValue(), newLanguage);
    assert.equal(
      (await recipient.request.get(baseURL + '/api/settings/model-prices')).status(),
      403,
    );
    assert.equal(
      (await recipient.request.get(baseURL + '/api/production/price-rates')).status(),
      403,
    );
    assert.equal(
      (
        await recipient.request.put(baseURL + '/api/config', {
          data: config,
          headers: { 'X-Site-ID': String(site.id) },
        })
      ).status(),
      409,
    );
    await localMember.locator('[data-grant="settings.manage"]').uncheck();
    await localMember.locator('[data-grant="pricing.manage"]').check();
    await saveLocal();
    await recipientPage.goto(baseURL + '/settings/appearance');
    await recipientPage.waitForURL('**/overview');
    delegated = (await read(recipient, '/api/auth/me')).user;
    assert.deepEqual(delegated.permissions, ['production.read', 'pricing.manage']);
    assert.equal(
      (await recipient.request.put(baseURL + '/api/config', { data: config })).status(),
      403,
    );
    await recipientPage.goto(baseURL + '/settings/special/amounts');
    const price = recipientPage.locator('[data-price-model]').first();
    await price.locator('input').fill('1.25');
    const priceSaved = recipientPage.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' &&
        response.url().endsWith('/api/settings/model-prices'),
    );
    await price.locator('button[type="submit"]').click();
    assert.equal((await priceSaved).status(), 200);
    await recipientPage.reload();
    assert.equal(await price.locator('input').inputValue(), '1.25');
    await checkResponsive(recipientPage, async () => {
      assert.ok(
        await recipientPage
          .locator('[data-price-model]')
          .evaluateAll((forms) =>
            forms.every(
              (form) =>
                form.scrollWidth <= form.clientWidth + 1 &&
                form.querySelector('input').getBoundingClientRect().right <=
                  form.getBoundingClientRect().right + 1,
            ),
          ),
      );
    });
    const model = await price.getAttribute('data-price-model');
    const clearPrice = await recipient.request.put(baseURL + '/api/settings/model-prices', {
      data: { model, usd: null },
    });
    assert.equal(clearPrice.status(), 200);
    assert.equal(
      (await recipient.request.get(baseURL + '/api/production/price-rates')).status(),
      200,
    );
    // One grant edits amounts and shows them on the overview.
    await recipientPage.goto(baseURL + '/overview');
    await recipientPage.locator('[data-overview-measure="price"]').click();
    await recipientPage.locator('.overview-price-status').filter({ hasText: 'USD' }).waitFor();
    const checkOverview = async (_width, language) => {
      const status = recipientPage.locator('.overview-price-status');
      await status.filter({ hasText: translate(language, 'priceMissing') }).waitFor();
      assert.ok(
        await recipientPage
          .locator('.overview-tools')
          .evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
      );
      assert.ok(
        await recipientPage
          .locator('.line-card-values small, .line-unit')
          .evaluateAll((nodes) =>
            nodes.every(
              (node) => node.clientWidth === 0 || node.scrollWidth <= node.clientWidth + 1,
            ),
          ),
      );
    };
    await checkResponsive(recipientPage, checkOverview);
    await checkResponsive(recipientPage, checkOverview, true);
    assert.equal(
      (await recipient.request.get(baseURL + '/api/settings/model-prices')).status(),
      200,
    );
    await localMember.locator('[data-grant="pricing.manage"]').uncheck();
    await localMember.locator('[data-grant="data.export"]').check();
    await localMember.locator('[data-grant="issues.write"]').check();
    await saveLocal();
    await recipientPage.reload();
    await recipientPage.locator('.line-card').first().waitFor();
    assert.equal(await recipientPage.locator('#overview-measure').isVisible(), false);
    const reportQuery = '?date=' + (productionDate || '2026-12-01') + '&shift=day';
    const reportURL = baseURL + '/api/records' + reportQuery;
    const exportURL = baseURL + '/api/export' + reportQuery;
    assert.ok(Array.isArray((await read(recipient, '/api/records' + reportQuery)).records));
    const csv = await recipient.request.get(exportURL);
    assert.equal(csv.status(), 200);
    assert.match(csv.headers()['content-type'], /csv/);
    assert.ok((await csv.text()).length > 0);
    let issue;
    if (productionDate) {
      const mesLine = config.mes.lines.find(
        (line) => line.enabled !== false && line.hasOutput !== false,
      );
      const analysis = await read(
        recipient,
        '/api/production/analysis?' +
          new URLSearchParams({
            date: productionDate,
            line: mesLine.name,
            presentation: 'production',
          }),
      );
      const hour = analysis.stationSeries
        .flatMap((station) => station.hours)
        .find((item) => item.startAt <= Date.now());
      issue = {
        date: productionDate,
        lineId: mesLine.id,
        startAt: hour.startAt,
        requestId: randomUUID(),
        issues: [
          {
            issueId: config.issuePresets.find((preset) => preset.active).id,
            description: 'Delegated issue permission check',
          },
        ],
      };
      const posted = await recipient.request.post(baseURL + '/api/production/issues', {
        data: issue,
      });
      assert.equal(posted.status(), 200, await posted.text());
      assert.ok((await posted.json()).ids.length);
    }
    await localMember.locator('[data-grant="data.export"]').uncheck();
    await localMember.locator('[data-grant="issues.write"]').uncheck();
    await saveLocal();
    assert.equal((await recipient.request.get(exportURL)).status(), 403);
    assert.equal(
      (
        await recipient.request.post(baseURL + '/api/production/issues', { data: issue || {} })
      ).status(),
      403,
    );
    assert.equal(
      (await recipient.request.get(baseURL + '/api/production/price-rates')).status(),
      403,
    );
    await localMember.locator('[data-access-action="revoke"]').click();
    await overview.locator('#confirm-yes').click();
    await localRow.waitFor({ state: 'detached' });
    assert.equal((await recipient.request.get(reportURL)).status(), 403);
    assert.equal(
      (
        await requestGrant(admin, '/api/admin/users/' + account.id + '/sites/1', 'site_admin', [
          'production.read',
        ])
      ).status(),
      200,
    );
    assert.equal(
      (await user.request.get(baseURL + '/api/admin/users?scope=site')).status(),
      403,
    );

    const accountForm = settings.locator('[data-access-form="user"]');
    for (const role of ['system_admin', 'user']) {
      await accountForm.locator('[name="system_role"]').selectOption(role);
      const changed = settings.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          response.url().endsWith('/api/admin/users/' + account.id),
      );
      await accountForm.locator('button[type="submit"]').click();
      assert.equal((await changed).status(), 200);
      await settings.reload();
      await settings
        .locator('[data-access-action="edit-user"][data-id="' + account.id + '"]')
        .click();
      assert.equal(await accountForm.locator('[name="system_role"]').inputValue(), role);
      assert.equal(
        await membership.locator('[name="role"]').isDisabled(),
        role === 'system_admin',
      );
    }
    const activeAccount = (await read(admin, '/api/admin/users')).users.find(
      ({ id }) => id === account.id,
    );
    const deactivateButton = settings.locator(
      `[data-access-action="deactivate-user"][data-id="${account.id}"]`,
    );
    assert.equal(
      await deactivateButton.evaluate((button) => getComputedStyle(button.parentElement).gap),
      '10px',
    );
    await deactivateButton.click();
    await settings.locator('#confirm-yes').click();
    const inactiveAccount = (await read(admin, '/api/admin/users')).users.find(
      ({ id }) => id === account.id,
    );
    assert.equal(Boolean(inactiveAccount.is_active), false);
    assert.deepEqual(inactiveAccount.memberships, activeAccount.memberships);
    assert.equal((await overview.request.get(baseURL + '/api/auth/me')).status(), 401);
    assert.deepEqual(errors, []);
    console.log(
      'Browser: role-independent grants, pricing access, account deactivation and responsive pages passed.',
    );
  } finally {
    await recipient.close();
    await user.close();
    await admin.close();
  }
}
