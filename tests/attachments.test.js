import test from 'node:test';
import assert from 'node:assert/strict';
import { checkAttachments, downloadAttachment } from '../src/attachments.js';

const limit = 10 * 1024 ** 2;
const file = { id: 12, name: 'Решение.PDF', size: 3, type: 'application/pdf' };

test('вложения условия и ответа учитываются независимо, лимиты включают граничное значение', () => {
  const materials = [{ ...file, size: limit }];
  const answers = [file, file, file, file, { ...file, size: limit - 12 }];
  assert.equal(checkAttachments([]), 0);
  assert.equal(checkAttachments(materials), limit);
  assert.equal(checkAttachments(answers), limit);
  assert.throws(() => checkAttachments([...answers, file]), /6, объём/);
  assert.throws(() => checkAttachments(Array(6).fill(file)), /до 5 файлов/);
  assert.throws(() => checkAttachments([{ ...file, size: limit + 1 }]), (error) =>
    error.message.replace(/\s/g, '').includes('10485761Б') && error.message.includes('внешнюю ссылку'));
  assert.throws(() => checkAttachments([...materials, file]), /внешнюю ссылку/);
});

test('безопасные расширения без MIME допустимы, пустой, неподдерживаемый и подменённый файлы отклоняются', () => {
  const extensions = ['jpg', 'jpeg', 'png', 'webp', 'pdf', 'docx', 'xlsx', 'pptx', 'txt'];
  for (const ext of extensions) {
    assert.equal(checkAttachments([{ name: 'фото.' + ext, size: 51 }]), 51);
  }
  for (const invalid of [
    { size: 0 }, { size: -1 }, { size: 2.5 }, { name: 'file.exe' }, { name: 'x.HEIC' },
    { name: 'unsafe\u202E.pdf' }, { name: '../out.pdf' }, { name: 'file.png' }, { type: 'text/html' },
  ]) assert.throws(() => checkAttachments([{ ...file, ...invalid }]));
});

test('скачивание использует защищённый маршрут по id, проверяет размер и отмену', async () => {
  const user = { capabilities: ['attachments'] };
  const controller = new AbortController();
  const options = { user, signal: controller.signal };
  const data = new Blob(['abc']);
  const request = async (path, params) => {
    assert.equal(path, '/api/v2/attachments/12');
    assert.equal(params.signal, controller.signal);
    assert.equal(params.responseType, 'blob');
    assert.equal(params.cache, 'no-store');
    return data;
  };
  assert.equal(await downloadAttachment({ ...file, url: 'https://example.com' }, { ...options, request }), data);
  await assert.rejects(downloadAttachment(file, { ...options, request: async () => new Blob(['x']) }), /не полностью/);
  await assert.rejects(downloadAttachment(file, { ...options, request: async () => {
    controller.abort();
    return data;
  } }), { name: 'AbortError' });
});

test('при отсутствии прав или после закрытия доступа нет скачивания по прямой ссылке', async () => {
  const user = { capabilities: ['attachments'] };
  let requests = 0;
  const options = {
    user, signal: new AbortController().signal,
    request: async () => { requests++; throw Object.assign(new Error('Доступ закрыт.'), { status: 403 }); },
  };
  await assert.rejects(downloadAttachment(file, { ...options, user: {} }), /недоступно/);
  await assert.rejects(downloadAttachment({ ...file, id: '../1' }, options), /недоступно/);
  assert.equal(requests, 0);
  await assert.rejects(downloadAttachment(file, options), { status: 403 });
  assert.equal(requests, 1);
});

test('ошибочное строковое поле возможностей не разрешает доступ к файлам', async () => {
  const options = { user: { capabilities: 'attachments' }, signal: new AbortController().signal,
    request: async () => new Blob(['abc']) };
  await assert.rejects(downloadAttachment(file, options), /недоступно/);
});
