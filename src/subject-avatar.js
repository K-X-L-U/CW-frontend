const symbols = [
  [/математ|\bmath/i, 'π', 'clay'],
  [/алгебр|algebra/i, 'x²', 'clay'],
  [/геометр|geometry/i, '<path d="M3 20 9 4l12 16zM6 13l6 2-2 5"/>', 'clay'],
  [/хими|chem/i, '<path d="M8 3h8m-6 0v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M8 14h8"/><circle cx="12" cy="17.5" r=".7"/>', 'leaf'],
  [/биолог|эколог|biology|ecology/i, '<path d="M6 18C0 7 12 6 20 3c1 10-1 20-14 15Zm-3 3L15 9M9 15v-4m3 1h4"/>', 'leaf'],
  [/географ|geography/i, '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18M5 7h14M5 17h14"/>', 'sea'],
  [/физик|physics/i, '<ellipse cx="12" cy="12" rx="4" ry="10" transform="rotate(45 12 12)"/><ellipse cx="12" cy="12" rx="4" ry="10" transform="rotate(-45 12 12)"/><circle cx="12" cy="12" r="1"/>', 'sea'],
  [/астроном|astronom/i, '<circle cx="12" cy="12" r="7"/><ellipse cx="12" cy="12" rx="11" ry="3" transform="rotate(-30 12 12)"/>', 'iris'],
  [/информат|программ|computer|informatics|coding/i, '<path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>', 'sea'],
  [/истори|history/i, '<path d="m2 8 10-5 10 5H2Zm3 3v6m5-6v6m4-6v6m5-6v6M3 20h18"/>', 'ochre'],
  [/обществ|soci/i, '<circle cx="12" cy="8" r="3"/><path d="M6 20v-1a6 6 0 0 1 12 0v1M6 5a3 3 0 0 0 0 6m12-6a3 3 0 0 1 0 6M2 19v-2q0-3 4-4m16 6v-2q0-3-4-4"/>', 'ochre'],
  [/эконом|econom|финанс/i, '<path d="M4 20V4m0 16h16M7 15l4-5 3 2 6-7m-5 0h5v5"/>', 'leaf'],
  [/литератур|literature/i, '<path d="M12 6C9 4 6 4 3 4v15c3 0 6 0 9 2 3-2 6-2 9-2V4c-3 0-6 0-9 2Zm0 0v15"/>', 'iris'],
  [/язык.*рус|русск|russian/i, 'Я', 'clay'],
  [/англ|english/i, 'Aa', 'sea'],
  [/немец|german/i, 'Ä', 'ochre'],
  [/франц|french/i, 'Ç', 'iris'],
  [/испан|spanish/i, 'Ñ', 'clay'],
  [/китай|chinese/i, '文', 'clay'],
  [/япон|japanese/i, 'あ', 'clay'],
  [/музык|music/i, '♫', 'iris'],
  [/рисован|^изо(?:\s|$)|искусств|drawing|^art$/i, '<path d="m3 21 2-6L17 3l4 4L9 19l-6 2Zm11-15 4 4M5 15l4 4"/>', 'ochre'],
  [/право|law/i, '§', 'ochre'],
  [/психолог|psycholog/i, 'Ψ', 'iris'],
  [/физкультур|физическая культура|спорт|sport/i, '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3v18M6 5q7 7 0 14M18 5q-7 7 0 14"/>', 'clay'],
  [/черчен|технолог|engineering/i, '<path d="m3 16 13-13 5 5L8 21Zm3-3 3 3m0-6 2 2m1-5 3 3"/>', 'sea'],
  [/обж|обзр|безопасност/i, '<path d="M12 3 4 6v5q0 7 8 10 8-3 8-10V6ZM8 12l3 3 5-6"/>', 'leaf'],
];

export function checkedSubject(value) {
  if (value == null) return null;
  if (![value.slug, value.name].every(part => typeof part === 'string' && part.trim() && part.length <= 160 && !part.includes('\0'))) {
    throw new Error('Не удалось проверить предмет.');
  }
  return { slug: value.slug, name: value.name.trim() };
}

export function subjectCatalog(rows) {
  if (!Array.isArray(rows)) throw new Error('Не удалось прочитать список предметов.');
  const subjects = new Map();
  for (const value of rows) {
    const subject = checkedSubject(value);
    if (!subject) throw new Error('В списке отсутствует предмет.');
    subjects.set(subject.slug, subject);
  }
  return [...subjects.values()];
}

export function subjectAvatar(subject) {
  const { name, slug } = checkedSubject(subject);
  const match = symbols.find(([pattern]) => pattern.test(name)) ?? symbols.find(([pattern]) => pattern.test(slug));
  // Only letters and digits from an unknown subject can enter the markup.
  const initials = [...name.replace(/[^\p{L}\p{N}]/gu, '')].slice(0, 2).join('') || '✦';
  const [, symbol, tone] = match ?? [null, initials, 'leaf'];
  const glyph = symbol.startsWith('<')
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${symbol}</svg>`
    : `<span class="${symbol.length === 1 ? 'single' : ''}">${symbol}</span>`;
  return `<span class="tm-dialog-avatar subject-avatar tone-${tone}" aria-hidden="true">${glyph}</span>`;
}
