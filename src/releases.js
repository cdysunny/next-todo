const github = 'https://api.github.com/repos/cdysunny/next-todo/releases?per_page=50';
const mirror = 'https://ijbrdkgfhqiodktqcqxo.supabase.co/storage/v1/object/public/android-updates/releases.json';
function compare(a, b) {
  const parts = a.split('.'), other = b.split('-')[0].split('.');
  return parts[0] - other[0] || parts[1] - other[1] || (parts[2] || 0) - (other[2] || 0) || Number(b.includes('-'));
}

export function releases(rows, current) {
  if (!Array.isArray(rows)) throw new Error('版本清单无效');
  const history = [];
  for (const row of rows) {
    const tag = row.tag_name;
    if (row.draft || row.prerelease || !/^v\d{1,5}\.\d{1,5}(?:\.\d{1,5})?$/.test(tag)) continue;
    const assets = row.assets.filter(a => a.name.endsWith('.apk'));
    if (!assets.length) continue;
    const asset = assets.find(a => a.name === 'next-todo-android-' + tag + '.apk');
    const version = tag.slice(1);
    if (!asset || !Number.isSafeInteger(asset.size) || asset.size < 1 || asset.size > 104857600 ||
        !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) {
      if (compare(version, current) > 0) throw new Error('安装包信息不完整');
      continue;
    }
    const body = (row.body || '').trim();
    history.push({ tag, version, size: asset.size, sha: asset.digest.slice(7),
      required: body.startsWith('[required]'), notes: body.replace(/^\[required\]\s*/, '').slice(0, 2000) });
  }
  history.sort((a,b) => compare(b.version, a.version));
  const newer = history.filter(item => compare(item.version, current) > 0);
  return { history, update: newer[0] || null, required: newer.some(item => item.required) };
}

export async function checkFeed(current, request = fetch) {
  for (const url of [github, mirror]) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await request(url, { signal: controller.signal, cache: 'no-store', credentials: 'omit' });
      if (!response.ok) throw new Error();
      return releases(await response.json(), current);
    } catch {
      if (url === mirror) throw new Error('无法获取有效的版本信息，请稍后重试。');
    } finally { clearTimeout(timeout); }
  }
}
