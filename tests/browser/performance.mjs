import assert from 'node:assert/strict';
import { calendarIndex } from '../../src/schedule-data.js';
import { asDirectory, initialSelection, summarizeTargets } from '../../src/editor-targets.js';
import { homeworkProgress, homeworkRows } from '../../src/homework-data.js';

function measure(label, budget, execute) {
  const values = [];
  for (let n = 0; n < 45; n++) {
    const start = performance.now();
    execute();
    if (n >= 5) values.push(performance.now() - start);
  }
  values.sort((a, b) => a - b);
  const p95 = values[Math.ceil(values.length * 0.95) - 1];
  console.log(`${label} · p95 ${p95.toFixed(2)} мс · ориентир ${budget} мс`);
}

const events = Array.from({ length: 10000 }, (_, i) => ({
  id: i + 1, event_type: 'lesson', scheduled_at: new Date(1800000000000 + ((i * 197) % 10000) * 60000).toISOString(),
}));
const members = Array.from({ length: 1000 }, (_, i) => ({ user_id: 100 + i, display_name: 'Ученик ' + i }));
const groups = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, members }));
const directory = asDirectory({ groups, matches: [] }, 1, true);
const selected = initialSelection(directory, groups.map(group => ({ group_id: group.id })));
const assignments = members.map(({ user_id }, i) => ({ id: i + 1, student_id: user_id, status: 'pending' }));

measure('Календарь', 100, () => assert.ok(calendarIndex(events).size >= 7));
measure('Получатели', 30, () => assert.equal(summarizeTargets(directory, selected).count, members.length));
measure('Работы', 30, () => {
  const rows = homeworkRows({ assignments }, { id: 8, due_date: '2027-01-03T00:00:00Z', can_manage: true },
    { user_id: 1, role: 'tutor' }, Date.parse('2026-12-13T00:00:00Z'));
  assert.equal(homeworkProgress(rows).total, members.length);
});
