// Run with Playwright installed or PLAYWRIGHT_MODULE pointing to its entry point.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch({ channel: 'chrome' });
const urlKey = 'VITE_SUPABASE_URL';
const pubKey = 'VITE_SUPABASE_PUBLISHABLE_KEY';
const servers = [];
async function serve(url = '', key = '') {
  Object.assign(process.env, { [urlKey]: url, [pubKey]: key });
  const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, clearScreen: false });
  servers.push(server);
  await server.listen();
  return `http://127.0.0.1:${server.httpServer.address().port}/`;
}

async function androidUpdates() {
  const page = await browser.newPage({ viewport: { width: 360, height: 640 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(4000);
  const base = await serve('https://example.invalid', 'sb_publishable_smoketest');
  await page.route('https://api.github.com/**', route => route.fulfill({ json: [{
    tag_name: 'v1.7', body: '改进提醒', assets: [{ name: 'next-todo-android-v1.7.apk', size: 100, digest: 'sha256:' + 'a'.repeat(64) }]
  }] }));
  await page.goto(base);
  await page.evaluate(async () => {
    const { setupAndroidUpdates } = await import('/src/android-updates.js');
    const bridge = {
      info: async () => ({ version: '1.6', active: false }),
      download: async () => {}, cancel: async () => {},
      status: async () => ({ state: window.finished ? 'ready' : 'downloading', bytes: 42, size: 100, version: '1.7' }),
      install: async () => ({ permission: true })
    };
    await setupAndroidUpdates(bridge);
  });
  const click = name => page.getByRole('button', { name, exact: true }).click();
  await click('立即更新');
  await page.getByText(/42%/).first().waitFor({ state: 'attached' });
  assert.equal(await page.getByRole('progressbar').getAttribute('aria-valuenow'), '42');
  await click('取消下载');
  await click('立即更新');
  await click('后台下载');
  await page.evaluate(() => { window.finished = true; });
  await page.getByText(/允许.*安装/).first().waitFor();
  await click('立即安装');
  await page.close();
}

async function updates() {
  const page = await browser.newPage({ viewport: { width: 360, height: 640 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(3500);
  const base = await serve();
  await page.goto(base + '?updates');
  await page.locator('#demo-note').waitFor();
  const button = name => page.getByRole('button', { name, exact: true });
  assert.ok(await button('立即更新').isVisible(), 'first daily launch offers update');
  await button('稍后再说').click();
  await page.reload();
  await page.locator('#demo-note').waitFor();
  assert.ok(!await button('立即更新').isVisible());
  await button('个人主页').click();
  await button('检查更新').click();
  await page.getByText('版本记录', { exact: true }).click();
  await page.getByText(/v1.4/).first().waitFor();
  await button('立即更新').click();
  await page.getByRole('progressbar',{name:'下载进度'}).waitFor();
  await button('后台下载').click();
  await button('返回').click();
  await button('课表').click();
  await button('模拟安装').waitFor({ timeout: 12000 });
  await button('模拟安装').click();
  assert.ok(await page.locator('#course-view').isVisible());
  await button('个人主页').click();
  await button('检查更新').click();
  await page.getByText('已是最新版本', { exact: true }).waitFor();
  await page.goto(base + '?updates=required');
  await button('立即更新').waitFor();
  await page.keyboard.press('Escape');
  assert.ok(await button('立即更新').isVisible());
  assert.equal(await button('稍后再说').count(), 0);
  await page.close();
}

async function profile() {
  const page = await browser.newPage({ viewport: { width: 360, height: 640 } });
  page.setDefaultTimeout(3000);
  await page.goto(await serve());
  await page.locator('#demo-note').waitFor();
  const avatar = page.getByRole('button', { name: '个人主页' });
  assert.equal(await avatar.count(), 1, 'profile is available from tasks');
  await page.locator('#course-tab').click();
  assert.equal(await page.getByText('导入课表', { exact: true }).isVisible(), false);
  await avatar.click();
  const panel = page.getByRole('dialog', { name: '个人主页' });
  await panel.getByText('导入课表', { exact: true }).click();
  assert.ok(await panel.getByLabel(/学校导出的个人课表/).isVisible());
  await panel.getByText('手机上课提醒', { exact: true }).click();
  assert.ok(await panel.getByText('发送测试通知').isDisabled());
  await panel.getByRole('button', { name: '编辑资料' }).click();
  await panel.getByLabel('昵称').fill('小松');
  await panel.getByRole('button', { name: '保存资料' }).click();
  await panel.getByText('小松', { exact: true }).waitFor();
  await panel.getByText('退出登录', { exact: true }).click();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await panel.getByRole('button', { name: '返回' }).click();
  assert.ok(await page.locator('#course-view').isVisible());
  await avatar.click();
  await panel.getByText('小松', { exact: true }).waitFor();
  assert.ok(await panel.evaluate(n => n.scrollWidth <= n.clientWidth));
  await page.close();
}

async function deletion() {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
  await page.goto(await serve());
  await page.locator('#todo-tab').click();
  const completed = page.getByRole('button', { name: /^已完成/ });
  await page.getByRole('button', { name: '完成：提交方案初稿', exact: true }).click();
  await page.getByText('已完成：提交方案初稿', { exact: true }).waitFor();
  await completed.click();
  const target = page.getByRole('button', { name: '删除：确认会议时间' });
  assert.equal(await target.count(), 1, 'each completed row needs a direct delete button');
  await target.click();
  const confirm = page.getByRole('dialog');
  assert.match(await confirm.innerText(), /确认会议时间/);
  await confirm.getByRole('button', { name: '取消' }).click();
  await target.click();
  await confirm.getByRole('button', { name: '删除', exact: true }).click();
  await page.locator('#notice-text').getByText('已删除：确认会议时间', { exact: true }).waitFor();
  assert.equal(await target.count(), 0);
  assert.equal(await page.getByRole('button', { name: '删除：提交方案初稿' }).count(), 1);
  assert.match(await completed.innerText(), /1/);
  await page.getByRole('button', { name: /^待办\s*\d/ }).click();
  assert.equal(await page.locator('#pending-list').getByRole('button', { name: /^删除/ }).count(), 0);
}

async function registration() {
  const page = await browser.newPage();
  let requests = 0;
  await page.route('https://example.invalid/**', route => { requests++; return route.abort(); });
  const base = await serve('https://example.invalid', 'sb_publishable_smoketest');
  await page.goto(base + '?view=register');
  const email = page.getByRole('textbox', { name: '邮箱' });
  const password = page.locator('#auth-password');
  const submit = page.getByRole('button', { name: '注册', exact: true });
  await email.fill('bad-email');
  await password.fill('123');
  await submit.hover();
  await page.mouse.down();
  try {
    await page.waitForFunction(() => {
      const button = document.querySelector('.auth-form button[type=submit]');
      const transform = getComputedStyle(button.firstElementChild || button).transform;
      return transform !== 'none' && new DOMMatrix(transform).a < 0.98 && getComputedStyle(button).transform === 'none';
    }, null, { timeout: 900 });
  } finally { await page.mouse.up(); }
  await page.getByRole('alert').waitFor({ timeout: 1000 });
  assert.equal(await email.getAttribute('aria-invalid'), 'true');
  assert.match(await page.getByRole('alert').innerText(), /邮箱/);
  assert.ok(await email.evaluate(input => input.getAnimations().length > 0), 'invalid email shakes');
  await email.fill('test@example.com');
  await page.getByRole('button', { name: '显示密码', exact: true }).click();
  assert.equal(await password.getAttribute('type'), 'text');
  await submit.click();
  assert.equal(await password.getAttribute('aria-invalid'), 'true');
  assert.match(await page.getByRole('alert').innerText(), /8/);
  assert.ok(await password.evaluate(input => input.getAnimations().length > 0), 'invalid password shakes');
  assert.equal(await page.getByRole('button', { name: '隐藏密码', exact: true }).evaluate(button => button.getAnimations().length), 0);
  assert.equal(requests, 0, 'invalid input must not reach the server');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await submit.click();
  assert.equal(await password.evaluate(input => input.getAnimations().length), 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await password.fill('12345678');
  await submit.click();
  await page.waitForFunction(() => document.querySelector('.auth-form [role=alert]:not([hidden])')?.textContent.includes('暂时无法注册'));
  assert.equal(await password.getAttribute('aria-invalid'), null, 'network errors do not mark an input invalid');
  assert.equal(await password.evaluate(input => input.getAnimations().length), 0);
  assert.ok(requests > 0);
}

async function taskMotion() {
  const page = await browser.newPage({ reducedMotion: 'no-preference' });
  await page.goto(await serve());
  await page.locator('#todo-tab').click();
  const check = page.getByRole('button', { name: '完成：提交方案初稿', exact: true });
  await check.hover();
  await page.mouse.down();
  try {
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.task-check:hover span')).scale !== 'none', null, { timeout: 1000 });
  } finally { await page.mouse.up(); }
  assert.ok(await check.evaluate(button => button.closest('article').getAnimations({ subtree: true }).length > 0), 'completed task should settle before leaving the list');
  await page.waitForFunction(() => document.querySelector('#done-count').textContent === '2');
  assert.ok(await page.locator('#done-count').evaluate(node => node.getAnimations().length > 0), 'changed count rolls in');
  await page.waitForFunction(() => !document.querySelector('#notice').hidden && performance.now() > 0);
  await new Promise(resolve => setTimeout(resolve, 2200));
  await page.getByRole('button', { name: '撤销', exact: true }).click({ timeout: 800 });
  await check.waitFor();
}

async function offlineTasks() {
  const page = await browser.newPage();
  await page.goto(await serve());
  await page.evaluate(async ()=>{
    const mod = await import('/src/store.js');
    const store = mod.offlineStore('a', {send:async()=>{throw Error('offline')}});
    const row = await store.add({title:'本地草稿'});
    await store.edit(row.id,{notes:'补充'});
    await store.sync().catch(()=>{});
  });
  await page.reload();
  const result = await page.evaluate(async ()=>{
    const {offlineStore} = await import('/src/store.js');
    const stale = offlineStore('c',{list:async()=>[{id:'x',title:'云端改动'}]});
    await stale.sync();
    await stale.edit('x',{title:'本地改动'},{id:'x',title:'打开编辑时的标题'});
    if ((await stale.state()).queue[0].base.title!=='打开编辑时的标题') return 'stale edit';
    const seen = [];
    const store = offlineStore('a',{send:async op=>{seen.push(op.operation);return false},list:async()=>[]});
    const rows = await store.list();
    await store.sync();
    const state = await store.state();
    await store.resolve(state.queue[0].task,true);
    return [rows[0].notes,(await offlineStore('b').list()).length,state.queue[0].conflict,
      seen.length,(await store.state()).queue.length,(await store.list())[0].title];
  });
  assert.deepEqual(result,['补充',0,true,1,1,'本地草稿']);
  await page.close();
}

async function cachedCourse() {
  const page = await browser.newPage();
  await page.goto(await serve());
  await page.locator('#demo-note').waitFor();
  const read = account => page.evaluate(async account => {
    const { createScheduleUI } = await import('/src/schedule-ui.js');
    const ui = createScheduleUI({from(table) {
      if (window.failLoad) throw Error('offline');
      const data = table === 'schedule_terms' ? [{term:'秋',monday:'2026-11-23',blocks:[[1,2,'08:00','09:40'],[3,4,'10:20','11:55']]}]
        : [{title:'机械设计',place:'一楼',periods:'1-2',week:1,day:1,starts_at:'2026-11-23T00:00:00Z'}];
      const q = {select:()=>q,order:()=>q,eq:()=>q,limit:()=>q,then:r=>r({data})};
      return q;
    }});
    ui.reset(account);
    document.querySelector('#course-tab').click();
    while (ui.snapshot().loading) await new Promise(r=>setTimeout(r,10));
    document.querySelector('#course-week').click();
    return document.querySelector('#course-grid').innerText;
  },account);
  assert.match(await read('a'),/机械设计/);
  await page.reload();
  await page.locator('#demo-note').waitFor();
  await page.evaluate(()=>window.failLoad=true);
  assert.match(await read('a'),/11:55/);
  assert.doesNotMatch(await read('b'),/机械设计/);
  await page.close();
}

async function todayCourse() {
  const page = await browser.newPage({ viewport: { width: 360, height: 640 }, hasTouch: true, reducedMotion: 'no-preference' });
  await page.clock.setFixedTime(new Date('2026-11-24T09:00:00+08:00'));
  await page.goto(await serve());
  await page.locator('#home-view').waitFor({timeout:2500});
  await page.locator('#home-view').getByRole('button', {name:'完成：提交方案初稿'}).click();
  await page.locator('#home-view').getByText('提交方案初稿',{exact:true}).waitFor({state:'hidden'});
  await page.locator('#todo-tab').click();
  await page.getByRole('button',{name:/^已完成/}).click();
  await page.locator('#done-list').getByText('提交方案初稿',{exact:true}).waitFor();
  await page.locator('#home-tab').click();
  await page.locator('#demo-note').waitFor();
  await page.evaluate(async () => {
    const { createScheduleUI } = await import('/src/schedule-ui.js');
    const make = (title, place, time, periods) => ({ title, place, periods, teacher: '', day: 2, week: 1, starts_at: `2026-11-24T${time}:00+08:00` });
    const rows = [make('早课', '一号楼', '08:00', '1-2'), make('机械设计', '二号楼 201', '10:20', '3-4-5-6'), make('实践课', '三号楼', '14:00', '7-8')];
    for (const week of [2, 3]) {
      rows.push(...['上午', '下午', '晚上'].map((name, index) => ({
        ...make(`第${week}周${name}`, '教学楼', ['08:00', '14:00', '18:00'][index], ['1-2','7-8','9-10'][index]),
        week, starts_at: `2026-12-${week === 2 ? '01' : '08'}T${['08', '14', '18'][index]}:00:00+08:00`
      })));
    }
    const ui = createScheduleUI({ from(table) {
      const blocks = [[1,2,'08:00','09:40'],[3,4,'10:20','11:55'],[5,6,'12:00','13:30'],[7,8,'14:00','15:30'],[9,10,'18:00','19:40'],[11,12,'20:00','21:40']];
      const data = table === 'schedule_terms' ? [{ term: '2026-2027-1', monday: '2026-11-23', blocks }] : rows;
      const query = { select: () => query, order: () => query, eq: () => query, limit: () => query, then: resolve => {
        if (table === 'schedule_terms') window.finishCourseLoad = () => resolve({ data });
        else resolve({ data });
      } };
      return query;
    } });
    ui.reset('fake-account');
    document.querySelector('#course-tab').click();
  });
  const skeleton = page.locator('#course-skeleton');
  await skeleton.waitFor();
  assert.equal(await skeleton.locator('.week-placeholder-card').count(), 10);
  assert.equal(await skeleton.evaluate(node => getComputedStyle(node, '::after').animationName), 'course-shimmer');
  assert.equal(await page.locator('#course-view').getAttribute('aria-busy'), 'true');
  await page.evaluate(() => {
    const skeleton = document.querySelector('#course-skeleton');
    const observer = new MutationObserver(()=>{
      if (!skeleton.hidden) return;
      window.courseEntered = document.querySelector('#course-list').getAnimations().some(a=>a.effect.getTiming().delay>0);
      observer.disconnect();
    });
    observer.observe(skeleton,{attributes:true});
    window.finishCourseLoad();
  });
  await skeleton.waitFor({ state: 'hidden' });
  const next = page.getByRole('region', { name: '下一场课' });
  assert.equal(await next.count(), 1, 'today should highlight the next class');
  assert.match(await next.innerText(), /机械设计/);
  assert.match(await next.innerText(), /10:20/);
  assert.match(await next.innerText(), /二号楼 201/);
  assert.match(await next.innerText(), /3–6节/);
  assert.ok(await page.evaluate(()=>window.courseEntered), 'today list enters after the featured course');
  await page.getByRole('button', { name: '按周查看' }).click();
  assert.equal(await next.count(), 0);
  const grid = page.locator('#course-grid');
  await grid.waitFor({ timeout: 1000 });
  assert.equal(await grid.locator('.week-day').count(), 7);
  assert.ok(await grid.evaluate(node => node.getBoundingClientRect().bottom <= document.querySelector('#app-nav').getBoundingClientRect().top));
  assert.equal(await grid.locator('.week-time').count(), 6);
  assert.match(await grid.innerText(), /08:00/);
  assert.match(await grid.innerText(), /21:40/);
  assert.ok(await grid.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  assert.ok(await grid.evaluate(node => node.getBoundingClientRect().bottom <= window.innerHeight && node.scrollHeight <= node.clientHeight + 1), 'all six blocks fit on a short phone screen');
  assert.equal(await grid.getByRole('button', { name: /机械设计/ }).evaluate(card => card.style.gridRow), '3 / 5', 'one card spans both blocks');
  await grid.getByRole('button', { name: /机械设计/ }).click();
  await page.getByRole('dialog', { name: '课程详情' }).waitFor();
  await page.getByRole('dialog', { name: '课程详情' }).getByRole('button', { name: '关闭' }).click();
  await page.getByRole('button', { name: '今天', exact: true }).click();
  assert.equal(await page.locator('#course-list').evaluate(node => node.getAnimations().length), 0, 'view switches do not replay entry');
  await page.clock.setFixedTime(new Date('2026-11-24T15:00:00+08:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.getByText('今天没有还未开始的课。', { exact: true }).waitFor();
  assert.equal(await next.count(), 0);
  await page.getByRole('button', { name: '按周查看' }).click();
  const wave = await page.evaluate(() => {
    document.querySelector('#course-next').click();
    const list = document.querySelector('#course-grid');
    const firstWave = list.getAnimations({ subtree: true });
    const delays = [...list.querySelectorAll('.week-course')].map(row => row.getAnimations()[0]?.effect.getTiming().delay);
    document.querySelector('#course-next').click();
    document.querySelector('#course-prev').click();
    return { delays, finalTitles: [...list.querySelectorAll('strong')].map(row => row.textContent),
      oldWaveStopped: firstWave.every(animation => animation.playState === 'idle'),
      finalWaveCount: list.getAnimations({ subtree: true }).length };
  });
  assert.ok(wave.delays[0] === 0 && wave.delays[1] > wave.delays[0] && wave.delays[2] > wave.delays[1], 'sequential rows should enter from top to bottom');
  assert.deepEqual(wave.finalTitles, ['第2周上午', '第2周下午', '第2周晚上']);
  assert.ok(wave.oldWaveStopped);
  assert.equal(wave.finalWaveCount, 3);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: '下一周' }).click();
  assert.equal(await grid.evaluate(list => list.getAnimations({ subtree: true }).length), 0);
}

async function phoneGrid() {
  const page = await browser.newPage({ viewport:{width:390,height:800},hasTouch:true });
  await page.goto(await serve());
  await page.locator('#course-tab').tap();
  const measure = () => page.evaluate(async()=>{
    const {renderWeekGrid}=await import('/src/week-grid.js');
    const grid=document.querySelector('#course-grid');
    grid.hidden=false;
    document.querySelector('#course-week-nav').hidden=false;
    document.querySelector('#course-week-settings').hidden=false;
    const rows=['概率论与数理统计','机械工程材料及热处理','电工电子技术B','公差配合与技术测量'].map((title,i)=>({
      title,day:i+1,periods:String(i*2+1)+'-'+(i*2+2),place:i===2?'零号教室021':i===1?'甲工楼A座6205':'允明楼1226'
    }));
    if (innerHeight>=800) rows.push({...rows[1],periods:'9-10'},{...rows[0],periods:'11-12'});
    renderWeekGrid(grid,rows,'2026-09-07',14,()=>{},Array.from({length:6},(_,i)=>[i*2+1,i*2+2,'08:30','09:40']));
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return {clipped:[...grid.querySelectorAll('.week-course,.week-course *')].filter(n=>n.scrollHeight>n.clientHeight+1 || n.scrollWidth>n.clientWidth+1).map(n=>n.textContent),
      covered:grid.getBoundingClientRect().bottom>document.querySelector('#app-nav').getBoundingClientRect().top,
      highlight:getComputedStyle(document.querySelector('#course-tab svg')).webkitTapHighlightColor};
  });
  for (const [width,height] of [[390,800],[360,640],[412,880]]) {
    await page.setViewportSize({width,height});
    assert.deepEqual(await measure(),{clipped:[],covered:false,highlight:'rgba(0, 0, 0, 0)'});
  }
  await page.close();
}

async function stackedTasks() {
  const page = await browser.newPage({ viewport: { width: 390, height: 780 }, hasTouch: true });
  await page.goto(await serve());
  await page.locator('#todo-tab').click();
  const first = page.locator('#pending-list .task-title').first();
  await first.waitFor();
  const order = await page.locator('#pending-list .task-title strong').allTextContents();
  const counts = await page.locator('.tab-count').allTextContents();
  await first.click();
  const dialog = page.getByRole('dialog', { name: '任务卡片' });
  await dialog.waitFor({ timeout: 1200 });
  const title = dialog.getByRole('heading', { level: 2 });
  assert.equal(await title.textContent(), order[0]);
  const face = dialog.locator('.stack-face');
  async function drag(dx) {
    const { x, y, width } = await face.boundingBox();
    await page.mouse.move(x + width / 2, y + 24);
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + dx, y + 24, { steps: 8 });
    if (Math.abs(dx) > 90) assert.notEqual(await face.evaluate(node => getComputedStyle(node).transform), 'none');
    await page.mouse.up();
    await face.evaluate(node => Promise.allSettled(node.getAnimations().map(animation => animation.finished)));
  }
  await drag(-25);
  assert.equal(await title.textContent(), order[0], 'a short drag springs back');
  await drag(-115);
  assert.equal(await title.textContent(), order[1], 'left drag goes forward');
  await drag(115);
  assert.equal(await title.textContent(), order[0], 'right drag goes back');
  const cdp = await page.context().newCDPSession(page);
  const { x, y, width } = await face.boundingBox();
  const start = Math.round(x + width / 2), top = Math.round(y + 24);
  const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x == null ? [] : [{ x, y: top }] });
  await touch('touchStart', start);
  await touch('touchMove', start - 50);
  await touch('touchMove', start - 120);
  await touch('touchEnd');
  await page.waitForFunction(name => document.querySelector('#stack-title').textContent === name, order[1]);
  await dialog.getByRole('button', { name: '上一张' }).click();
  await page.waitForFunction(name => document.querySelector('#stack-title').textContent === name, order[0]);
  await dialog.getByRole('button', { name: /(?:添加|修改)备注/ }).click();
  await dialog.getByRole('textbox', { name: '备注' }).fill('卡片内保存的备注');
  await dialog.getByRole('button', { name: '保存备注' }).click();
  await dialog.getByText('卡片内保存的备注', { exact: true }).waitFor();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('ArrowRight');
  assert.equal(await title.textContent(), order[1]);
  await dialog.getByRole('button', { name: '上一张' }).click();
  assert.equal(await title.textContent(), order[0]);
  await dialog.getByRole('button', { name: '修改备注' }).click();
  await dialog.getByRole('textbox', { name: '备注' }).fill('未保存的草稿');
  await page.keyboard.press('Escape');
  const discard = page.getByRole('dialog', { name: '放弃未保存的备注？' });
  await discard.getByRole('button', { name: '取消' }).click();
  assert.equal(await dialog.getByRole('textbox', { name: '备注' }).inputValue(), '未保存的草稿');
  await dialog.getByRole('button', { name: '取消' }).click();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.ok(await first.evaluate(node => node === document.activeElement));
  assert.deepEqual(await page.locator('.tab-count').allTextContents(), counts, 'browsing does not complete or delete tasks');
}

try {
  for (const check of [phoneGrid, offlineTasks, cachedCourse, androidUpdates, updates, profile, deletion, registration, taskMotion, todayCourse, stackedTasks]) {
    if (process.env.SMOKE_ONLY && check.name !== process.env.SMOKE_ONLY) continue;
    try { await check(); console.log(`PASS ${check.name}`); }
    catch (error) { process.exitCode = 1; console.error(`FAIL ${check.name}:`, error); }
  }
} finally {
  await browser.close();
  await Promise.all(servers.map(server => server.close()));
}
