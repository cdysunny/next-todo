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

test('前一场课过期后其余提醒编号保持不变', () => {
  const rows = [1,2].map(day=>({title:'数学',starts_at:'2027-01-0'+day+'T00:00:00Z'}));
  assert.equal(courseNotifications(rows,0)[1].id,courseNotifications(rows,Date.parse(rows[0].starts_at))[0].id);
});

test('桌面仅传递课程时间地点和重要待办，不传备注或教师', async()=>{
  const { widgetData } = await import('../src/android-reminders.js');
  const result = widgetData?.([{title:'数学',teacher:'老师',starts_at:'2027-01-01T00:00:00Z',place:'教室'}],
    [{title:'作业',notes:'秘密',is_important:true},{title:'完成',completed_at:'昨天'}]);
  assert.deepEqual(result,{courses:[{title:'数学',place:'教室',at:1798761600000}],important:['作业'],done:1,total:2});
});
