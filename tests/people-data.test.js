import assert from 'node:assert/strict';
import test from 'node:test';
import { cardSubjects, profilePayload, safePhoto } from '../src/people-data.js';

test('пересечение не подменяется всеми предметами, фильтр не меняет порядок в анкете', () => {
  const subjects = Array.from({ length: 9 }, (_, i) => String(i));
  for (const role of ['student', 'tutor']) {
    for (const n of [0, 1, 2, 9]) {
      const profile = { role, subjects, matched_subjects: subjects.slice(0, n) };
      assert.deepEqual(cardSubjects(profile, false, '1'), subjects);
      assert.deepEqual(cardSubjects(profile, true, '1'), n > 1 ? ['1', '0', ...subjects.slice(2, n)] : subjects.slice(0, n));
      assert.deepEqual(cardSubjects(profile, true), subjects.slice(0, n));
    }
    assert.deepEqual(cardSubjects({ role, subjects }, true), []);
  }
});

test('анкета передаёт предметы, цену ноль и правит поля без замены аватара', () => {
  const form = new FormData();
  form.set('display_name', '  Мария ');
  form.set('bio', ' Подготовка к экзамену ');
  form.set('education_level', 'ege');
  form.set('hours_per_week', '7');
  form.set('price_per_hour', '0');
  form.append('subjects', 'chemistry');
  form.append('subjects', 'biology');
  const expected = {
    display_name: 'Мария', bio: 'Подготовка к экзамену', education_level: 'ege',
    hours_per_week: 7, subjects: ['chemistry', 'biology'],
  };
  assert.deepEqual(profilePayload(form, 'tutor'), { ...expected, price_per_hour: 0 });
  assert.deepEqual(profilePayload(form, 'student'), expected);
});

test('изображение принимает только HTTP(S) и относительные пути своего API', () => {
  const api = 'http://127.0.0.1:3000';
  assert.equal(safePhoto('/uploads/avatars/managed/2', api), `${api}/uploads/avatars/managed/2`);
  assert.equal(safePhoto('https://example.test/a.jpg', api), 'https://example.test/a.jpg');
  for (const invalid of ['//example.test/a.jpg', '/\\example.test/a.jpg', 'javascript:alert(1)', 'https://user:pass@example.test']) {
    assert.equal(safePhoto(invalid, api), '');
  }
});
