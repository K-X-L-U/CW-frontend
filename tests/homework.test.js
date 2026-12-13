import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignmentLabel, extensionPayload, homeworkProgress, homeworkRows, homeworkWriter,
  reviewPayload, submissionPayload,
} from '../src/homework-data.js';

const student = { user_id: 7, role: 'student' };
const tutor = { user_id: 9, role: 'tutor' };
const due = '2026-12-18T23:59:00+07:00';
const item = { id: 33, due_date: due, created_by: 9 };
const first = { id: 1, student_id: 7, status: 'pending', version: 3 };
const second = { id: 2, student_id: 8, status: 'pending', effective_due_date: '2026-12-25T23:59:00+07:00' };
const before = Date.parse(due) - 1;
const close = Date.parse('2026-12-22T23:59:00+07:00');
const reviewEnd = Date.parse('2026-12-29T23:59:00+07:00');
const rowAt = (overrides = {}, now = before) =>
  homeworkRows({ assignments: [{ ...first, ...overrides }] }, item, student, now)[0];
const submitted = {
  status: 'submitted', submitted_at: '2026-12-19T10:00:00+07:00', submission: { text: 'Решение' },
};

test('персональный срок сдвигает только собственные 4 дня приёма и 7 дней проверки', () => {
  const [base, extended] = homeworkRows({ assignments: [first, second] }, item, tutor, close);
  assert.equal(base.closesAt, close);
  assert.equal(base.reviewUntil, reviewEnd);
  assert.equal(base.status, 'missed');
  assert.equal(extended.closesAt, reviewEnd);
  assert.equal(extended.reviewUntil, Date.parse('2027-01-05T23:59:00+07:00'));
  assert.ok(extended.extended && extended.canSubmit && !extended.late);
  assert.equal(rowAt({}, Date.parse(due)).late, false);
  assert.ok(rowAt({}, close - 1).canSubmit && rowAt({}, close - 1).late);
  assert.equal(rowAt({}, close).canSubmit, false);
  const fromServer = rowAt({ closes_at: '2026-12-22T22:59:00+07:00', review_until: '2026-12-29T22:59:00+07:00' });
  assert.equal(fromServer.closesAt, close - 3600000);
  assert.equal(fromServer.reviewUntil, reviewEnd - 3600000);
});

test('просрочка не подменяет итог проверки, доработка не приравнивается к отсутствию ответа', () => {
  const active = rowAt(submitted, reviewEnd - 1);
  assert.ok(active.canReview && active.late && !active.canReturn);
  assert.equal(active.submission.text, 'Решение');
  const final = rowAt(submitted, reviewEnd);
  assert.equal(assignmentLabel(final.status), 'Сдано, не проверено');
  assert.ok(final.finished && !final.canReview);
  assert.equal(final.submission, null);
  const revision = { ...submitted, status: 'returned' };
  assert.ok(rowAt(revision, close - 1).canSubmit);
  assert.equal(rowAt(revision, close).status, 'revision_expired');
  assert.equal(assignmentLabel('constructor'), '');
});

test('закрытие скрывает временное содержимое, оставляет итог, дату и комментарий', () => {
  const record = { ...first, ...submitted, status: 'accepted', comment: 'Верно! https://example.com' };
  const accepted = rowAt(record, close);
  assert.equal(accepted.submission, null);
  assert.equal(accepted.comment, 'Верно!');
  assert.equal(accepted.submittedAt, Date.parse(submitted.submitted_at));
  assert.ok(accepted.finished && !accepted.canReview && !accepted.canSubmit);
  for (const closed of [{ status: 'completed' }, { assignment_status: 'accepted' }, { cleaned_at: due }]) {
    const [row] = homeworkRows({ assignments: [{ ...first, ...submitted }] }, { ...item, ...closed }, student, close);
    assert.equal(row.submission, null);
    assert.ok(row.finished);
  }
});

test('ученик видит только своё назначение, чужой преподаватель и конфликтующие назначения отклонены', () => {
  const data = { assignments: [second, first, first] };
  assert.deepEqual(homeworkRows(data, item, student, before).map((row) => row.id), [first.id]);
  assert.throws(() => homeworkRows({ assignments: [second] }, item, student, before), /не назначена/);
  assert.throws(() => homeworkRows(data, { ...item, can_manage: false }, tutor, before), /Доступ/);
  assert.throws(() => homeworkRows(data, { ...item, created_by: 99 }, tutor, before), /Доступ/);
  assert.throws(() => homeworkRows({ assignments: [first, { ...first, id: 3 }] }, item, tutor), /противоречивые/);
  assert.throws(() => rowAt({ effective_due_date: 'вчера' }), /некорректная дата/);
  assert.throws(() => rowAt({ status: 'unknown' }), /Некорректные данные/);
});

test('счётчики и секции для преподавателя учитывают каждого ученика один раз', () => {
  const sent = { ...first, ...submitted };
  const accepted = { ...sent, id: 4, student_id: 10, status: 'accepted' };
  const rows = homeworkRows({ assignments: [second, sent, accepted, sent] }, item, tutor, close);
  const progress = homeworkProgress(rows);
  assert.deepEqual([progress.total, progress.submitted, progress.accepted], [3, 2, 1]);
  assert.equal(progress.sections.get('На проверке')[0].id, sent.id);
  assert.equal(progress.sections.get('Индивидуальный срок')[0].id, second.id);
  assert.equal(progress.sections.get('Завершили')[0].id, accepted.id);
});

test('первая и повторная сдача допускают любой непустой набор ответа, файлов и корректных ссылок', () => {
  const pending = rowAt();
  assert.throws(() => submissionPayload(pending, '  ', '\n', [], before), /Добавьте/);
  assert.throws(() => submissionPayload(pending, 'Текст', 'javascript:alert(1)', [], before), /HTTP/);
  assert.throws(() => submissionPayload(pending, 'Текст', '', [], close), /недоступна/);
  assert.throws(() => submissionPayload(rowAt(submitted), 'Текст', '', [], before), /недоступна/);
  assert.equal(submissionPayload(pending, ' Ответ ', '', [], before).text, 'Ответ');
  assert.equal(submissionPayload(pending, '', '', [{ name: 'Файл.png', size: 33 }], before).text, '');
  const returned = rowAt({ ...submitted, status: 'returned' });
  const reply = submissionPayload(returned, '', 'https://example.com\nhttps://example.com/', [], close - 1);
  assert.deepEqual(reply, { text: '', links: ['https://example.com/'], version: 3 });
});

test('проверка требует содержательный комментарий только для возврата, после приёма нужно продление', () => {
  const work = rowAt(submitted, close - 1);
  assert.equal(reviewPayload(work, 'accept', '', close).comment, '');
  assert.equal(reviewPayload(work, 'return', ' Исправь знак ', close - 1).comment, 'Исправь знак');
  for (const comment of ['  ', '...', '\u200b']) assert.throws(() => reviewPayload(work, 'return', comment, close - 1), /Напишите/);
  assert.throws(() => reviewPayload(work, 'return', 'Исправь', close), /продлите/);
  assert.throws(() => reviewPayload(work, 'accept', '', reviewEnd), /недоступна/);
  assert.throws(() => reviewPayload(rowAt(), 'accept', '', before), /недоступна/);
});

test('массовое продление не сокращает индивидуальный срок, закрытые назначения остаются закрытыми', () => {
  const accepted = { ...first, id: 3, student_id: 10, status: 'accepted' };
  const rows = homeworkRows({ assignments: [first, second, accepted] }, item, tutor, before);
  const all = extensionPayload(rows, '2026-12-21T23:59', null, before);
  assert.deepEqual(all.payload.assignment_ids, [1]);
  assert.equal(all.payload.scope, 'all');
  const some = extensionPayload(rows, '2027-01-01T10:00', [2, 3], before);
  assert.deepEqual(some.affected.map(({ studentId }) => studentId), [8]);
  assert.equal(some.payload.scope, 'selected');
  assert.throws(() => extensionPayload(rows, '2027-01-01T10:00', [1], close), /позже/);
  assert.throws(() => extensionPayload(rows, '2027-01-01T10:00', [], before), /Выберите/);
  assert.throws(() => extensionPayload(rows, '2027-02-29T10:00', null, before), /будущем/);
});

test('повтор после обрыва использует тот же request_id до смены данных, файлы уходят одной multipart-записью', async () => {
  const signal = new AbortController().signal;
  const requests = [];
  const path = '/api/v2/assignments/1/submissions';
  const write = homeworkWriter(async (url, opts) => {
    assert.equal(url, path);
    assert.equal(opts.signal, signal);
    assert.equal(opts.method, 'POST');
    requests.push(opts.body);
    if (requests.length % 2) throw new Error('Обрыв');
  }, signal);
  const fields = { text: 'Ответ', links: [] };
  const file = new File(['abc'], 'one.txt');
  await assert.rejects(write(path, fields), /Обрыв/);
  assert.equal(requests.length, 1);
  await write(path, fields);
  assert.equal(requests[0], requests[1]);
  await assert.rejects(write(path, fields, [file]), /Обрыв/);
  await write(path, fields, [new File(['def'], 'one.txt')]);
  const ids = requests.slice(2).map((body) => JSON.parse(body.get('payload')).request_id);
  assert.ok(ids[0] && ids[1] && ids[0] !== ids[1]);
  assert.deepEqual(requests[2].getAll('files'), [file]);
  assert.equal(await requests[3].get('files').text(), 'def');
});

test('неизвестный формат права редактирования не разрешает доступ к работам учеников', () => {
  const unknown = { ...item, can_manage: 'false' };
  assert.throws(() => homeworkRows({ assignments: [first] }, unknown, tutor, before), /Доступ/);
});

test('повтор с противоречивым состоянием одного ученика не показывает уже закрытый ответ', () => {
  const active = { ...first, ...submitted };
  const closed = { ...first, status: 'accepted', version: first.version + 1 };
  const [work] = homeworkRows({ assignments: [active, closed] }, item, tutor, before);
  assert.equal(work.status, 'accepted');
  assert.equal(work.submission, null);
  const [reversed] = homeworkRows({ assignments: [closed, active] }, item, tutor, before);
  assert.equal(reversed.status, 'accepted');
  assert.equal(reversed.submission, null);
});
