import { openSheet } from './sheet.js';

export function mountFeedDetails(card, signal) {
  const row = card.querySelector('.card-subjects');
  const chips = [...row.querySelectorAll('dd')];
  const bio = card.querySelector('.people-bio');
  const more = card.querySelector('.feed-more');
  const counter = document.createElement('dd');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.setAttribute('aria-haspopup', 'dialog');
  counter.className = 'feed-count';
  counter.append(toggle);
  row.append(counter);
  more.addEventListener('click', () => {
    const { body } = openSheet({ title: 'О себе', trigger: more, signal });
    body.classList.add('feed-full-bio');
    body.textContent = bio.textContent;
  }, { signal });
  toggle.addEventListener('click', () => {
    const panel = openSheet({ title: 'Общие предметы · ' + chips.length, trigger: toggle, signal });
    const list = document.createElement('ul');
    list.className = 'feed-all-subjects';
    for (const chip of chips) {
      const item = document.createElement('li');
      item.textContent = chip.textContent;
      list.append(item);
    }
    panel.body.append(list);
    panel.dialog.classList.add('feed-subject-panel');
    const place = () => {
      const box = toggle.getBoundingClientRect();
      panel.dialog.style.setProperty('--anchor-left', Math.min(window.innerWidth - panel.dialog.offsetWidth - 12, Math.max(12, box.right - panel.dialog.offsetWidth)) + 'px');
      panel.dialog.style.setProperty('--anchor-bottom', Math.max(12, window.innerHeight - Math.max(box.top - 8, 152)) + 'px');
    };
    place();
    window.addEventListener('resize', place, { signal: panel.signal });
  }, { signal });

  // At most five natural chip widths and five measurements of the actual +N button.
  function measure() {
    if (signal.aborted || !row.clientWidth) return;
    more.hidden = bio.scrollHeight <= bio.clientHeight + 1;
    const max = window.innerWidth <= 600 ? 3 : window.innerWidth < 1000 ? 4 : 5;
    let visible = Math.min(chips.length, max);
    chips.forEach((chip, i) => { chip.hidden = i >= visible; });
    row.classList.add('is-measuring');
    const gap = parseFloat(getComputedStyle(row).columnGap);
    const widths = chips.slice(0, visible).map(chip => chip.getBoundingClientRect().width);
    let used = widths.reduce((total, width) => total + width, 0) + gap * (visible - 1);
    while (visible > 0) {
      const hidden = chips.length - visible;
      counter.hidden = !hidden;
      toggle.textContent = '+' + hidden;
      if (visible === 1 || used + (hidden ? counter.getBoundingClientRect().width + gap : 0) <= row.clientWidth) break;
      chips[--visible].hidden = true;
      used -= widths[visible] + gap;
    }
    toggle.setAttribute('aria-label', 'Ещё предметов: ' + (chips.length - visible));
    row.classList.remove('is-measuring');
  }
  const observer = new ResizeObserver(measure);
  observer.observe(row);
  observer.observe(bio);
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  window.addEventListener('resize', measure, { signal });
  document.fonts.ready.then(measure);
  measure();
}
