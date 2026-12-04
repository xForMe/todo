// REQ-F-024 / PRO-024: Calendar Ledger homepage, metrics, filters, drawer, and read-only behavior.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

const origin = 'http://127.0.0.1:18894';
const staticDir = path.resolve(__dirname, '../public');
const bundle = '/dist/workbench-react.js';

function makeDays() {
  const days = [];
  for (let d = 26; d <= 31; d++) days.push({ day: `2026-10-${String(d).padStart(2, '0')}`, in_month: false });
  for (let d = 1; d <= 30; d++) days.push({ day: `2026-11-${String(d).padStart(2, '0')}`, in_month: true });
  for (let d = 1; d <= 6; d++) days.push({ day: `2026-12-${String(d).padStart(2, '0')}`, in_month: false });
  return days;
}

const items = [
  { id: 'g1', type: 'goal', parent: null, name: '年度目标', description: '', owner: '', planStart: '', planEnd: '', status: 'working', version: 1 },
  { id: 'm1', type: 'module', parent: 'g1', name: '交付模块', description: '', owner: '', planStart: '', planEnd: '', status: 'working', version: 1 },
  { id: 't1', type: 'thing', parent: 'm1', name: '双十二发布准备', description: '', owner: '张三', planStart: '2026-11-03', planEnd: '2026-12-10', status: 'working', version: 1 },
  { id: 't2', type: 'thing', parent: 'm1', name: '供应商系统接入', description: '', owner: '李四', planStart: '2026-10-20', planEnd: '2026-11-20', status: 'working', version: 3 },
  { id: 'e2', type: 'event', parent: 't2', name: '接口联调', description: '', owner: '', planStart: '2026-11-01', planEnd: '2026-11-20', status: 'working', version: 1 },
];

const ledgerNov = {
  today: '2026-11-25',
  month: '2026-11',
  prev_month: '2026-10',
  next_month: '2026-12',
  days: makeDays(),
  things: [
    {
      id: 't1',
      name: '双十二发布准备',
      owner: '张三',
      status: 'working',
      planStart: '2026-11-03',
      planEnd: '2026-12-10',
      baseline_end: '2026-12-10',
      focus: true,
      path: '年度目标 / 交付模块 / 双十二发布准备',
      metrics: { delay_days: 0, change_count: 0, overdue_days: 0, has_delay: false },
      month_followup_count: 1,
      last_followup_day: '2026-11-18',
      changes: [],
      events: [
        {
          id: 'e1',
          name: '发布清单核对',
          owner: '张三',
          status: 'working',
          planStart: '2026-11-03',
          planEnd: '2026-11-27',
          baseline_end: '2026-11-27',
          metrics: { delay_days: 0, change_count: 0, overdue_days: 0, has_delay: false },
          followups: [{ id: 'f1', day: '2026-11-18', time: '09:30', created_at: '2026-11-18T09:30:00+08:00', content: '回归通过 80%' }],
          changes: [],
        },
      ],
    },
    {
      id: 't2',
      name: '供应商系统接入',
      owner: '李四',
      status: 'working',
      planStart: '2026-10-20',
      planEnd: '2026-11-20',
      baseline_end: '2026-11-10',
      focus: false,
      path: '年度目标 / 交付模块 / 供应商系统接入',
      metrics: { delay_days: 10, change_count: 2, overdue_days: 5, has_delay: true },
      month_followup_count: 1,
      last_followup_day: '2026-11-18',
      changes: [
        { id: 'c1', day: '2026-11-18', time: '14:00', old_start: '2026-10-20', old_end: '2026-11-15', new_start: '2026-10-20', new_end: '2026-11-20', reason: '联调环境不可用', changed_at: '2026-11-18T06:00:00+00:00' },
      ],
      events: [
        {
          id: 'e2',
          name: '接口联调',
          owner: '',
          status: 'working',
          planStart: '2026-11-01',
          planEnd: '2026-11-20',
          baseline_end: '2026-11-10',
          metrics: { delay_days: 10, change_count: 2, overdue_days: 5, has_delay: true },
          followups: [{ id: 'f2', day: '2026-11-18', time: '18:10', created_at: '2026-11-18T18:10:00+08:00', content: '鉴权通过，等待修复' }],
          changes: [],
        },
      ],
    },
  ],
};

const priorities = { week: '2026-11-23', items: [] };
const snapshot = {
  today: '2026-11-25',
  items,
  priorities,
  branches: [],
  links: [],
  attention: [{ item_id: 't1', enabled: true }],
  dependencies: [],
  daily_reviews: [],
};

const apiData = {
  '/api/session': {},
  '/api/workbench': snapshot,
  '/api/calendar-ledger': ledgerNov,
  '/api/items': items,
  '/api/priorities': priorities,
  '/api/plan-history-counts': {},
  '/api/sources': [],
  '/api/sources/suggestions': [],
  '/api/sources/unmatched': [],
  '/api/sources/follow': [],
  '/api/events/e2/structure': {
    events: [items[4]],
    branches: [],
    links: [],
    dependencies: [],
    snapshot: '0'.repeat(64),
  },
};

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    const writes = [];
    const ledgerQueries = [];
    page.on('pageerror', err => errors.push(err.message));

    await context.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== origin) return route.abort();
      if (req.method() !== 'GET') {
        writes.push(`${req.method()} ${url.pathname}`);
        return route.abort();
      }
      if (url.pathname === '/api/calendar-ledger') {
        ledgerQueries.push(url.searchParams.get('month') || '');
        return route.fulfill({ json: ledgerNov });
      }
      if (Object.hasOwn(apiData, url.pathname)) {
        return route.fulfill({ json: apiData[url.pathname] });
      }
      const rel = url.pathname === bundle ? bundle.slice(1) : url.pathname === '/' ? 'index.html' : path.basename(url.pathname);
      const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
      return route.fulfill({ body: await fs.readFile(path.join(staticDir, rel)), contentType: mime[path.extname(rel)] });
    });

    await page.goto(`${origin}/`);
    // Default homepage is full-screen Calendar Ledger (no workspace sidebar or topbar).
    await page.locator('#calendarLedger[data-ledger-ui="react"]').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.topbar').isVisible(), false);
    assert.equal(await page.locator('.workspaceBar').isVisible(), false);
    assert.equal(await page.locator('#globalWorkbench').isVisible(), false);
    assert.equal(await page.locator('#ledgerMonthTitle').textContent(), '2026年11月');

    // Day 2026-11-18 has both things; focused thing t1 is pinned first; t2 appears once even with followup+change.
    const day18Rows = page.locator('.clDay[data-day="2026-11-18"] .clRow');
    assert.equal(await day18Rows.count(), 2);
    assert.match(await day18Rows.nth(0).textContent(), /★.*双十二发布准备.*张三/);
    assert.match(await day18Rows.nth(1).textContent(), /供应商系统接入.*李四/);

    // Delay ranking shows t2 with 10 / 2 / 5.
    const delayPanel = page.locator('section[aria-label="延期榜"]');
    await delayPanel.getByText('供应商系统接入').waitFor();
    assert.match(await delayPanel.textContent(), /累计推迟 10 天 · 改期 2 次 · 超期 5 天/);

    // Full-screen dashboard fits viewport with zero outer scrollbars.
    await page.setViewportSize({ width: 1440, height: 900 });
    const fit = await page.evaluate(() => ({
      scrollH: document.documentElement.scrollHeight,
      clientH: document.documentElement.clientHeight,
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
    }));
    assert.ok(fit.scrollH <= fit.clientH + 1, `Expected no vertical scroll, got ${JSON.stringify(fit)}`);
    assert.ok(fit.scrollW <= fit.clientW + 1, `Expected no horizontal scroll, got ${JSON.stringify(fit)}`);

    // Header controls (left & right) must share the exact same height and vertical alignment.
    const boxes = await Promise.all([
      page.locator('.clMonthGroup').boundingBox(),
      page.locator('.clLegend').boundingBox(),
      page.locator('.clOwners summary').boundingBox(),
      page.locator('.clFilterChip').nth(0).boundingBox(),
      page.locator('.clFilterChip').nth(1).boundingBox(),
      page.locator('#ledgerEnterWorkspace').boundingBox(),
    ]);
    for (const b of boxes) {
      assert.ok(b && Math.abs(b.height - 32) <= 1.5, `Expected 32px height, got ${JSON.stringify(b)}`);
      assert.ok(Math.abs(b.y - boxes[0].y) <= 1.5, `Header controls misaligned vertically: ${JSON.stringify(boxes)}`);
    }

    // Sidebar cards (延期榜 & 重点关注) must expand to fit all text and progress bar with no clipping.
    const itemFits = await page.locator('#calendarLedger .clItem').evaluateAll(nodes =>
      nodes.map(n => ({ h: n.clientHeight, sh: n.scrollHeight }))
    );
    assert.ok(itemFits.length >= 2);
    for (const m of itemFits) {
      assert.ok(m.h >= 44 && m.sh <= m.h + 1, `Sidebar card clipped: ${JSON.stringify(m)}`);
    }

    // Click t2 in day 18 -> detail drawer slides in on the RIGHT edge (fixed top:0 right:0).
    await day18Rows.nth(1).click();
    const drawer = page.locator('#calendarLedgerDrawer');
    await drawer.waitFor({ state: 'visible' });
    const box = await drawer.boundingBox();
    assert.ok(box && box.y <= 1 && box.x + box.width >= 1438, `Drawer must be fixed on right edge, got ${JSON.stringify(box)}`);
    assert.match(await drawer.textContent(), /供应商系统接入/);
    assert.match(await drawer.textContent(), /接口联调（未填写）/);
    assert.match(await drawer.textContent(), /鉴权通过，等待修复/);
    assert.match(await drawer.textContent(), /联调环境不可用/);

    // Directly open event detail dialog over the dashboard.
    await drawer.getByRole('button', { name: '事件详情', exact: true }).click();
    await page.locator('#eventDrawer[open]').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.locator('#eventDrawer').waitFor({ state: 'hidden' });

    // "编辑事情" opens existing editor right over the dashboard without issuing writes.
    await drawer.getByRole('button', { name: '编辑事情', exact: true }).click();
    await page.locator('#editor[open] #name').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#editor[open] #name').inputValue(), '供应商系统接入');
    await page.keyboard.press('Escape');
    await page.locator('#editor').waitFor({ state: 'hidden' });
    await drawer.getByRole('button', { name: '关闭详情', exact: true }).click();
    assert.equal(await page.locator('.topbar').isVisible(), false);

    // Filter: owner dropdown renders above the calendar and filters cleanly.
    await page.locator('.clOwners summary').click();
    const ownerPop = page.locator('.clOwnersPop');
    await ownerPop.waitFor({ state: 'visible' });
    await ownerPop.getByLabel('张三').check();
    assert.equal(await day18Rows.count(), 1);
    assert.match(await day18Rows.nth(0).textContent(), /双十二发布准备/);
    await ownerPop.getByRole('button', { name: '清空筛选', exact: true }).click();
    assert.equal(await day18Rows.count(), 2);
    await page.locator('.clOwners summary').click();

    // Filter: onlyFocus leaves only t1 on day 18.
    await page.locator('#ledgerOnlyFocus').check();
    assert.equal(await day18Rows.count(), 1);
    assert.match(await day18Rows.nth(0).textContent(), /双十二发布准备/);
    await page.locator('#ledgerOnlyFocus').uncheck();

    // Enter workspace via full-screen CTA and return to full-screen ledger.
    await page.getByRole('button', { name: '进入工作台', exact: true }).click();
    await page.locator('#globalWorkbench').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.topbar').isVisible(), true);
    await page.getByRole('button', { name: '日历台账', exact: true }).click();
    await page.locator('#calendarLedger').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.topbar').isVisible(), false);

    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    assert.ok(ledgerQueries.length >= 1);
    await context.close();
    console.log('Calendar ledger homepage, metrics, filters, detail drawer, and read-only checks passed.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
