import test from 'node:test';
import assert from 'node:assert/strict';
import { releases, checkFeed } from '../src/releases.js';

function release(tag, body = '') {
  return { tag_name: tag, body, assets: [{ name: 'next-todo-android-' + tag + '.apk',
    size: 3452959, digest: 'sha256:' + 'a'.repeat(64) }] };
}
test('版本数字排序、排除预发布和草稿，保留跨版本强制升级要求', () => {
  const rows = [release('v1.9', '[required]\n必要修复'), release('v1.10'), release('v1.5'),
    { ...release('v2.0'), draft: true }, { ...release('v3.0'), prerelease: true }];
  const feed = releases(rows, '1.6');
  assert.equal(feed.update.tag, 'v1.10');
  assert.equal(feed.required, true);
  assert.equal(feed.history.length, 3);
  assert.equal(releases(rows, '1.9').required, false);
  assert.equal(releases(rows, '1.10.0').update, null);
  assert.equal(releases([], '1.6').history.length, 0);
});
test('不接受错误包名、路径或缺少摘要的升级包', () => {
  for (const patch of [{ digest: null }, { name: '../app.apk' }, { size: 0 }]) {
    const row = release('v2.0');
    Object.assign(row.assets[0], patch);
    assert.throws(() => releases([row], '1.6'));
  }
});
test('主站失败时使用备用清单，两者失败不能误报为已是最新', async () => {
  const fallback = async url => {
    if (url.includes('api.github.com')) throw new Error();
    return Response.json([release('v1.7')]);
  };
  assert.equal((await checkFeed('1.6', fallback)).update.tag, 'v1.7');
  await assert.rejects(checkFeed('1.6', async () => new Response('', { status: 503 })));
});
test('测试版可升级到同号正式版，不回退至旧版',()=>{
  assert.equal(releases([release('v2.0')],'2.0-beta.1').update?.tag,'v2.0');
  assert.equal(releases([release('v1.7')],'2.0-beta.1').update,null);
});
