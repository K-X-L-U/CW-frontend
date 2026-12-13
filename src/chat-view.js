import { chatPreview, memberCount, roleLabel, validId } from './chat-data.js';
import { subjectAvatar } from './subject-avatar.js';

const timestamp = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
const shortTime = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const dayLabel = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long' });
const initials = (name) => String(name).trim().split(/\s+/).slice(0, 2).map((part) => [...part][0]).join('').toLocaleUpperCase('ru') || '•';

export function avatar(person, { esc, avatarUrl }) {
  if (person.avatar_subject) return subjectAvatar(person.avatar_subject);
  const name = person.name || person.display_name || 'Собеседник';
  const url = avatarUrl?.(person.avatar_url);
  return `<span class="tm-dialog-avatar" aria-hidden="true">${esc(initials(name))}
    ${url ? `<img src="${esc(url)}" alt="" loading="lazy">` : ''}</span>`;
}

export function dialogRows(items, active, options) {
  const { kind, esc } = options;
  return items.map((row) => {
    const name = row.name || row.display_name || 'Собеседник';
    const date = new Date(row.last_message_at);
    const selected = row.id === active?.target.id;
    const unread = selected && active.reading() ? 0 : row.unread_count;
    const key = kind === 'group' ? 'data-group-choice' : 'data-match-id';
    return `<button class="tm-match" type="button" ${key}="${row.id}" ${selected ? 'aria-current="true"' : ''}>
      ${avatar(row, options)}
      <span class="tm-match-copy"><strong>${esc(name)}</strong><small>${esc(chatPreview(kind, row))}</small></span>
      <span class="tm-match-meta">
        ${row.last_message_at && Number.isFinite(date.getTime()) ? `<time datetime="${date.toISOString()}" title="${timestamp.format(date)}">${shortTime.format(date)}</time>` : ''}
        ${validId(unread) ? `<span class="tm-unread" aria-label="Непрочитанных сообщений: ${unread}">${unread > 99 ? '99+' : unread}</span>` : ''}
      </span>
    </button>`;
  }).join('');
}

export function threadHeading(row, { target, esc, avatarUrl }) {
  const group = target.kind === 'group';
  const subtitle = group ? memberCount(row.member_count) : roleLabel(row.role);
  return `${avatar(row, { esc, avatarUrl })}
    <span class="tm-chat-person"><strong>${esc(target.name)}</strong><small>${esc(subtitle)}</small></span>`;
}

function eventCard(event, esc) {
  const date = event.event_type === 'homework' ? event.due_date : event.scheduled_at;
  const time = Number.isFinite(Date.parse(date)) ? timestamp.format(new Date(date)) : '';
  const label = event.event_type === 'lesson' ? 'Урок' : 'Домашнее задание';
  const cancelled = event.status === 'cancelled';
  return `<button type="button" class="tm-chat-card" data-chat-event="${event.id}">
    <span>${label}${validId(event.series_id) ? ' · Серия' : ''}</span>
    <strong>${esc(event.title)}</strong>
    <span>${cancelled ? 'Событие отменено' : time || 'Открыть подробности'}</span>
  </button>`;
}

export function messageRows(rows, { target, esc, avatarUrl, fresh }) {
  let previousDay;
  return rows.map((message) => {
    if (message.system && !message.event) return '';
    const date = new Date(message.created_at);
    const day = dayLabel.format(date);
    const divider = day === previousDay ? '' : `<div class="tm-chat-date">${day}</div>`;
    previousDay = day;
    const opening = fresh?.has(message.id) ? '<li class="tm-new-message">' : '<li>';
    if (message.system) return `${opening}${divider}${eventCard(message.event, esc)}</li>`;
    const mine = message.sender_id === target.actorId;
    const group = target.kind === 'group';
    const author = group ? message.sender_name || `Участник #${message.sender_id}` : target.name;
    return `${opening}${divider}<div class="tm-chat-line">
      ${!mine && group ? avatar({ display_name: author, avatar_url: message.avatar_url }, { esc, avatarUrl }) : ''}
      <div class="tm-chat-bubble ${mine ? 'is-mine' : ''}">
        <div class="tm-chat-byline"><strong>${esc(mine ? 'Вы' : author)}</strong>
          <time datetime="${date.toISOString()}" title="${timestamp.format(date)}">${shortTime.format(date)}</time></div>
        <p>${esc(message.text)}</p>
      </div>
    </div></li>`;
  }).join('');
}
