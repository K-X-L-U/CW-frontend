import test from 'node:test';
import assert from 'node:assert/strict';
import { asDirectory, eventSources, initialSelection, summarizeTargets } from '../src/editor-targets.js';
import { describeRepeat, repeatRule } from '../src/editor-repeat.js';

const ann = { user_id: 21, display_name: 'Анна' };
const boris = { user_id: 22, display_name: 'Борис' };
const fixtures = {
  groups: [
    { id: 1, name: 'Физика', members: [ann, boris] },
    { id: 2, name: 'Химия', members: [ann] },
    { id: 3, name: 'Другая группа', tutor_id: 18, members: [] },
  ],
  matches: [{ ...ann, role: 'student', id: 1 }, { id: 2, role: 'tutor', user_id: 18 }],
};

test('пересекающиеся группы и личный диалог дают один счётчик учеников, сохраняют источники', () => {
  const sources = [{ group_id: 1 }, { group_id: 2 }, { match_id: 1 }];
  const directory = asDirectory(fixtures, 10, true);
  assert.equal(directory.matches.size, 1);
  assert.equal(directory.groups.size, 2);
  const selected = initialSelection(directory, sources);
  assert.deepEqual(summarizeTargets(directory, selected), {
    targets: sources, count: 2, names: ['Физика', 'Химия', 'Анна'],
  });
  selected.groups.get(1).delete(22);
  const partial = summarizeTargets(directory, selected);
  assert.equal(partial.count, 1);
  assert.deepEqual(partial.targets[0], { group_id: 1, student_ids: [21] });
  selected.groups.get(1).clear();
  assert.deepEqual(summarizeTargets(directory, selected).targets, sources.slice(1));
});

test('выдача из урока сохраняет точную часть группы и прочие источники', () => {
  const lesson = { targets: [{ group_id: 1, student_ids: [21] }, { match_id: 1 }] };
  assert.deepEqual(eventSources(lesson, { kind: 'group', id: 1 }), lesson.targets);
  assert.deepEqual(eventSources({ match_id: 5 }), [{ match_id: 5 }]);
  assert.deepEqual(eventSources(undefined, { kind: 'group', id: 1 }), [{ group_id: 1 }]);
  const directory = asDirectory(fixtures, 10, true);
  assert.throws(() => initialSelection(directory, [{ group_id: 3 }]));
  assert.throws(() => initialSelection(directory, [{ match_id: 2 }]));
  const stale = initialSelection(directory, [{ group_id: 1, student_ids: [98] }]);
  assert.throws(() => summarizeTargets(directory, stale));
  assert.throws(() => asDirectory({ groups: [{ id: 1 }], matches: [] }, 10, true));
});

test('все варианты повтора используют часовой пояс, день начала недели и предел серии', () => {
  const rule = (preset, options = {}) => repeatRule({ preset, timezone: 'Asia/Krasnoyarsk', ...options }, '2027-01-31');
  assert.equal(rule('none'), null);
  assert.equal(rule('day').unit, 'day');
  assert.equal(rule('month').unit, 'month');
  assert.deepEqual(rule('week').weekdays, [7]);
  assert.deepEqual(rule('workdays').weekdays, [1, 2, 3, 4, 5]);
  assert.deepEqual(rule('fortnight', { ending: 'count', count: '9' }), {
    unit: 'week', weekdays: [7], interval: 2, count: 9, timezone: 'Asia/Krasnoyarsk',
  });
  const custom = { unit: 'week', interval: 1, weekdays: [4, 2, 4], ending: 'until', until: '2027-05-31' };
  const series = rule('custom', custom);
  assert.deepEqual(series.weekdays, [2, 4]);
  assert.match(describeRepeat(series), /^Вт, Чт · до 31 мая/);
  for (const bad of [{ weekdays: [] }, { weekdays: [8] }, { until: '2027-01-30' }, { interval: 0 },
    { ending: 'count', count: 2.5 }]) assert.throws(() => rule('custom', { ...custom, ...bad }));
});

test('неполный ответ о получателях урока не раскрывает условие ДЗ всей группе по умолчанию', () => {
  const target = { kind: 'group', id: 1 };
  assert.deepEqual(eventSources({ id: 2, title: 'Без источника' }, target), []);
  assert.deepEqual(eventSources({ id: 2, group_id: 1, match_id: 2 }, target), []);
  assert.deepEqual(eventSources({ id: 2, group_id: 1, targets: [] }, target), []);
  assert.deepEqual(eventSources({ id: 2, targets: [{ group_id: 1, match_id: 2 }] }, target), []);
  assert.deepEqual(eventSources({ id: 2, targets: [null] }, target), []);
});

test('редактирование частичного назначения без точного состава не выбирает всю группу', () => {
  const target = { kind: 'group', id: 1 };
  const directory = asDirectory(fixtures, 10, true);
  for (const item of [
    { id: 2, group_id: 1, partial_group: true },
    { id: 2, targets: [{ group_id: 1 }], partial_group: true },
    { id: 2, targets: [{ group_id: 1, student_ids: null }], partial_group: true },
    { id: 2, targets: [{ group_id: 1, partial_group: true }] },
  ]) {
    const sources = eventSources(item, target);
    assert.deepEqual(sources, []);
    const selected = initialSelection(directory, sources);
    assert.deepEqual(summarizeTargets(directory, selected), { targets: [], names: [], count: 0 });
  }
});

test('явная часть группы сохраняется при совпадении списка учеников с текущим составом', () => {
  const target = { kind: 'group', id: 2 };
  const directory = asDirectory(fixtures, 10, true);
  const exact = { group_id: 2, student_ids: [21] };
  const item = { id: 2, partial_group: true, targets: [exact, { match_id: 1 }] };
  const sources = eventSources(item, target);
  assert.deepEqual(sources, item.targets);
  assert.deepEqual(summarizeTargets(directory, initialSelection(directory, sources)).targets, item.targets);
  assert.deepEqual(eventSources({ id: 2, partial_group: true, ...exact }, target), [exact]);
});
