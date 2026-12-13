import { checkAttachments } from './attachments.js';
import { httpUrl, localDateToIso } from './study-data.js';

const labels = new Map([
  ['pending', 'Не сдано'], ['submitted', 'На проверке'], ['returned', 'На доработке'],
  ['accepted', 'Принято'], ['missed', 'Не сдано'], ['unreviewed', 'Сдано, не проверено'],
  ['revision_expired', 'Не завершено после возврата'],
]);
const finalStates = new Set(['accepted', 'missed', 'unreviewed', 'revision_expired']);
const day = 86_400_000;

export function assignmentLabel(status) {
  return labels.get(status) || '';
}

function timestamp(value) {
  const ms = typeof value === 'string' && /(?:Z|[+-]\d\d:\d\d)$/i.test(value) ? Date.parse(value) : NaN;
  if (!Number.isFinite(ms)) throw new Error('В задании указана некорректная дата.');
  return ms;
}

function assignmentState(row, item, now) {
  if (!Number.isSafeInteger(row?.id) || row.id < 1 || !Number.isSafeInteger(row.student_id)
    || row.student_id < 1 || !labels.has(row.status)
    || (row.version != null && (!Number.isSafeInteger(row.version) || row.version < 0))) {
    throw new Error('Некорректные данные о работе.');
  }
  const due = timestamp(row.effective_due_date ?? item.due_date);
  // Explicit instants from the server take precedence across offset changes.
  const closesAt = row.closes_at == null ? due + 4 * day : timestamp(row.closes_at);
  const reviewUntil = row.review_until == null ? closesAt + 7 * day : timestamp(row.review_until);
  if (closesAt < due || reviewUntil < closesAt) throw new Error('Неверные границы сдачи и проверки.');
  const submittedAt = row.submitted_at == null ? null : timestamp(row.submitted_at);
  const reviewedAt = row.reviewed_at == null ? null : timestamp(row.reviewed_at);
  let status = row.status;
  if (status === 'pending' && now >= closesAt) status = 'missed';
  if (status === 'returned' && now >= closesAt) status = 'revision_expired';
  if (status === 'submitted' && now >= reviewUntil) status = 'unreviewed';
  const finished = finalStates.has(status) || Boolean(item.cleaned_at || row.cleaned_at)
    || ['completed', 'cancelled'].includes(item.status);
  const comment = typeof row.comment === 'string' ? row.comment.trim() : '';
  return {
    id: row.id, studentId: row.student_id, version: row.version,
    name: typeof row.display_name === 'string' && row.display_name.trim() ? row.display_name.trim() : `Ученик #${row.student_id}`,
    status, finished, due, closesAt, reviewUntil, submittedAt, reviewedAt,
    extended: row.extended === true || (item.due_date != null && due > timestamp(item.due_date)),
    late: (submittedAt ?? now) > due,
    submission: finished ? null : row.submission ?? null,
    comment: finished ? comment.replace(/https?:\/\/\S+/gi, '').trim() : comment,
    canSubmit: !finished && ['pending', 'returned'].includes(status) && now < closesAt,
    canReview: !finished && status === 'submitted' && now < reviewUntil,
    canReturn: !finished && status === 'submitted' && now < closesAt,
  };
}

export function canReadHomework(item, user) {
  if (!Number.isSafeInteger(user.user_id) || user.user_id < 1 || !Number.isSafeInteger(item.id) || item.id < 1) return false;
  return user.role === 'student' || (user.role === 'tutor'
    && (item.can_manage === true || (!Object.hasOwn(item, 'can_manage') && item.created_by === user.user_id)));
}

export function homeworkRows(data, item, user, now = Date.now()) {
  const student = user.role === 'student';
  if (!Array.isArray(data?.assignments) || !canReadHomework(item, user)) {
    throw new Error('Доступ к работам ограничен.');
  }
  const byStudent = new Map();
  const ids = new Set();
  for (const record of data.assignments) {
    if (student && record?.student_id !== user.user_id) continue;
    const final = student && finalStates.has(item.assignment_status);
    const row = assignmentState(final ? { ...record, status: item.assignment_status } : record, item, now);
    const previous = byStudent.get(row.studentId);
    if (previous?.id === row.id) {
      // Keep the latest version across overlapping sources. With no ordering, prefer closed access.
      const difference = (row.version ?? -1) - (previous.version ?? -1);
      if (difference > 0 || (!difference && row.finished)) byStudent.set(row.studentId, row);
      continue;
    }
    if (previous || ids.has(row.id)) throw new Error('Сервер вернул противоречивые назначения.');
    byStudent.set(row.studentId, row);
    ids.add(row.id);
  }
  if (student && !byStudent.size) throw new Error('Вам не назначена эта работа.');
  return [...byStudent.values()];
}

export function homeworkProgress(rows) {
  const sections = new Map([
    ['На проверке', []], ['Индивидуальный срок', []], ['На доработке', []],
    ['Не сдано', []], ['Завершили', []],
  ]);
  let submitted = 0;
  let accepted = 0;
  for (const row of rows) {
    if (row.submittedAt != null || !['pending', 'missed'].includes(row.status)) submitted++;
    if (row.status === 'accepted') accepted++;
    const name = row.finished ? 'Завершили'
      : row.canReview ? 'На проверке'
        : row.extended ? 'Индивидуальный срок' : labels.get(row.status);
    sections.get(name).push(row);
  }
  return { sections, submitted, accepted, total: rows.length };
}

export function submissionPayload(row, text, links, files, now = Date.now()) {
  if (!row.canSubmit || now >= row.closesAt) throw new Error('Сейчас сдача этой работы недоступна.');
  const answer = text.trim();
  if (answer.includes('\0')) throw new Error('Удалите нулевой символ из ответа.');
  const urls = links.split(/\r?\n/).map((value) => value.trim()).filter(Boolean).map(httpUrl);
  if (urls.some((url) => !url)) throw new Error('Укажите по одной ссылке HTTP(S) без логина и пароля на строку.');
  checkAttachments(files);
  if (!answer && !urls.length && !files.length) throw new Error('Добавьте ответ, ссылку или файл.');
  return { version: row.version, text: answer, links: [...new Set(urls)] };
}

export function reviewPayload(row, decision, comment, now = Date.now()) {
  if (!row.canReview || now >= row.reviewUntil || !['accept', 'return'].includes(decision)) {
    throw new Error('Сейчас проверка этой работы недоступна.');
  }
  if (decision === 'return' && (!row.canReturn || now >= row.closesAt)) {
    throw new Error('Для возврата на доработку сначала продлите срок сдачи.');
  }
  const value = comment.trim();
  if (value.includes('\0')) throw new Error('Удалите нулевой символ из комментария.');
  if (decision === 'return' && !/[\p{L}\p{N}]/u.test(value)) throw new Error('Напишите, что нужно доработать.');
  return { version: row.version, decision, comment: value };
}

export function extensionPayload(rows, value, selectedIds, now = Date.now()) {
  const dueDate = localDateToIso(value);
  if (!dueDate || Date.parse(dueDate) <= now) throw new Error('Укажите новый срок в будущем.');
  const selected = selectedIds == null ? null : new Set(selectedIds);
  if (selected?.size === 0) throw new Error('Выберите учеников для продления.');
  const affected = rows.filter((row) => !row.finished && (row.canReview ? row.reviewUntil : row.closesAt) > now
    && (!selected || selected.has(row.id)) && row.due < Date.parse(dueDate));
  if (!affected.length) throw new Error('Новый срок должен быть позже текущего срока выбранных учеников.');
  return {
    affected,
    payload: {
      scope: selected ? 'selected' : 'all', assignment_ids: affected.map((row) => row.id), due_date: dueDate,
    },
  };
}

// A failed action can be retried with the same key. Changes to a file or field start a new action.
export function homeworkWriter(request, signal) {
  let previous;
  return async (path, fields, files = []) => {
    signal.throwIfAborted();
    const json = JSON.stringify(fields);
    if (!previous || path !== previous.path || json !== previous.json || files.length !== previous.files.length
      || files.some((file, index) => file !== previous.files[index])) {
      previous = { path, json, files: [...files], key: crypto.randomUUID() };
    }
    const payload = JSON.stringify({ ...fields, request_id: previous.key });
    let body = payload;
    if (files.length) {
      body = new FormData();
      body.append('payload', payload);
      for (const file of files) body.append('files', file);
    }
    await request(path, { method: 'POST', body, signal });
    previous = undefined;
    signal.throwIfAborted();
  };
}
