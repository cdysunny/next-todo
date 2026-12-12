import assert from 'node:assert/strict';
import { test } from 'node:test';
import { courseNotifications } from '../src/android-reminders.js';

test('安卓提醒只保留未来的不同场次，展示北京时间与地点', () => {
  const lesson = { title: '物理实验', place: '实验楼', starts_at: '2026-11-23T00:30:00Z' };
  const rows = [
    { ...lesson, title: '智慧树选修' },
    lesson, { ...lesson, periods: '1-4' },
    { ...lesson, starts_at: '2026-11-22T00:30:00Z' },
  ];
  const notices = courseNotifications(rows, Date.parse('2026-11-23T00:00:00Z'));
  assert.equal(notices.length, 1);
  assert.equal(notices[0].title, '物理实验');
  assert.equal(notices[0].body, '08:30（北京时间） · 实验楼');
  assert.equal(notices[0].schedule.at.toISOString(), '2026-11-23T00:10:00.000Z');
});

test('安卓同步时不补发已到提醒时间的课程，也不改为开课时提醒', () => {
  const lesson = { title: '物理实验', place: '实验楼', starts_at: '2026-11-23T00:30:00Z' };
  assert.deepEqual(courseNotifications([lesson], Date.parse('2026-11-23T00:10:00Z')), []);
});
