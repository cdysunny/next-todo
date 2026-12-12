import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

export const androidApp = Capacitor.getPlatform() === 'android';
export const maxAndroidNotices = 450;
const startId = 10000, testId = 9999;
const reminderLeadMs = 20 * 60 * 1000;
const formatTime = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function courseNotifications(rows, now = Date.now()) {
  const distinct = new Map();
  for (const { title, place, starts_at } of rows) {
    const time = Date.parse(starts_at);
    if (!Number.isFinite(time) || time - reminderLeadMs <= now || !title || /智慧树/u.test(title + (place ?? ''))) continue;
    const key = JSON.stringify([time, title, place]);
    distinct.set(key, { time, title, place });
  }
  const used = new Set();
  return [...distinct.values()].sort((a, b) => a.time - b.time || a.title.localeCompare(b.title) || (a.place ?? '').localeCompare(b.place ?? ''))
    .slice(0, maxAndroidNotices)
    .map(({ time, title, place }) => {
      let id = startId + Math.floor(time / 60000);
      while (used.has(id)) id++;
      used.add(id);
      return { id, title, body: `${formatTime.format(time)}（北京时间） · ${place || '地点待定'}`,
      channelId: 'courses', schedule: { at: new Date(time - reminderLeadMs), allowWhileIdle: true },
      };
    });
}

export async function reconcile(api, notices) {
  const pending = (await api.getPending()).notifications;
  const existing = new Map(pending.filter(n => n.id >= startId).map(n => [n.id,n]));
  const missing = notices.filter(n => {
    const old = existing.get(n.id);
    existing.delete(n.id);
    return !old || old.title !== n.title || old.body !== n.body ||
      new Date(old.schedule?.at).getTime() !== n.schedule.at.getTime();
  });
  if (missing.length) {
    await api.schedule({ notifications: missing });
    const saved = new Set((await api.getPending()).notifications.map(n => n.id));
    if (missing.some(n => !saved.has(n.id))) throw new Error('部分提醒未排入，请重新同步。');
  }
  if (existing.size) await api.cancel({notifications: [...existing.keys()].map(id => ({id}))});
}

export function createAndroidReminders() {
  const api = LocalNotifications;
  const storageKey = 'next-todo.android.reminder-account';

  let queue = Promise.resolve();
  const serialized = action => {
    const next = queue.then(action);
    queue = next.catch(() => {});
    return next;
  };
  const status = async account => {
    const enabled = !!account && localStorage.getItem(storageKey) === account;
    const { display } = await api.checkPermissions();
    const { exact_alarm } = await api.checkExactNotificationSetting();
    return { enabled, display, exact: exact_alarm === 'granted' };
  };
  const cancel = async (includeTest = true) => {
    const { notifications } = await api.getPending();
    const ids = notifications.filter(({ id }) => (id >= startId) || (includeTest && id === testId)).map(({ id }) => ({ id }));
    if (ids.length) await api.cancel({ notifications: ids });

  };
  return {
    status,
    checkAccount: account => serialized(async () => {
      const saved = localStorage.getItem(storageKey);
      if (saved && saved !== account) { await cancel(); localStorage.removeItem(storageKey); }
    }),
    enable: account => serialized(async () => {
      if ((await api.requestPermissions()).display !== 'granted') throw new Error('请在安卓系统设置中允许本应用发送通知。');
      await api.createChannel({ id: 'courses', name: '上课提醒', importance: 4, visibility: 0 });
      localStorage.setItem(storageKey, account);
    }),
    openExactSettings: () => api.changeExactNotificationSetting(),
    disable: account => serialized(async () => {
      if (localStorage.getItem(storageKey) !== account) return;
      await cancel();
      localStorage.removeItem(storageKey);
    }),
    sync: (account, rows) => serialized(async () => {
      const { enabled, display, exact } = await status(account);
      if (!enabled || display !== 'granted' || !exact) return 0;
      const notices = courseNotifications(rows);
      await reconcile(api, notices);
      return notices.length;
    }),
    test: account => serialized(async () => {
      const { enabled, display } = await status(account);
      if (!enabled || display !== 'granted') throw new Error('请先开启本机提醒。');
      await api.schedule({ notifications: [{ id: testId, title: '上课提醒测试', body: '本机通知已开启', channelId: 'courses' }] });
    }),
  };
}

export function widgetData(classes, tasks) {
  return {
    courses: classes.filter(c=>! /智慧树/u.test(c.title+(c.place||'')))
      .map(c=>({title:c.title,place:c.place || '地点待定',at:Date.parse(c.starts_at)})),
    important:tasks.filter(t=>!t.completed_at && t.is_important).slice(0,4).map(t=>t.title),
    done:tasks.filter(t=>t.completed_at).length,total:tasks.length
  };
}
