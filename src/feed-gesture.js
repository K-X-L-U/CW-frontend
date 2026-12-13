const threshold = 65;

export function mountFeedGesture(card, signal, swipe) {
  let start;
  const reset = () => {
    start = undefined;
    delete card.dataset.drag;
    card.style.removeProperty('--drag');
    card.style.removeProperty('--tilt');
    card.style.removeProperty('--strength');
  };
  card.addEventListener('pointerdown', event => {
    if (start || card.dataset.pending || !event.isPrimary || event.button !== 0 || event.target.closest('button')) return;
    if (event.pointerType === 'mouse' && event.target.closest('.people-card-body')) return;
    start = { id: event.pointerId, x: event.clientX, y: event.clientY };
    card.setPointerCapture(event.pointerId);
  }, { signal });
  card.addEventListener('pointermove', event => {
    if (event.pointerId !== start?.id) return;
    const dx = event.clientX - start.x;
    const distance = Math.abs(dx);
    if (distance < 6 || distance <= Math.abs(event.clientY - start.y) * 1.15) {
      delete card.dataset.drag;
      return;
    }
    // Pointer movement writes styles only. No layout reads on the drag path.
    card.dataset.drag = dx > 0 ? 'like' : 'dislike';
    card.style.setProperty('--drag', dx + 'px');
    card.style.setProperty('--tilt', Math.min(4, Math.max(-4, dx / 30)) + 'deg');
    card.style.setProperty('--strength', String(Math.min(1, distance / threshold)));
  }, { signal });
  card.addEventListener('lostpointercapture', event => {
    if (event.pointerId === start?.id) reset();
  }, { signal });
  card.addEventListener('pointercancel', reset, { signal });
  card.addEventListener('pointerup', event => {
    if (event.pointerId !== start?.id) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    reset();
    if (Math.abs(dx) > threshold && Math.abs(dx) > Math.abs(dy) * 1.15) swipe(dx > 0 ? 'like' : 'dislike');
  }, { signal });
}

export async function finishSwipe(card, action) {
  if (!card.isConnected || !matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
  const direction = action === 'like' ? 1 : -1;
  const exit = card.animate([
    { transform: getComputedStyle(card).transform, opacity: 1 },
    { transform: `translateX(${direction * 70}%) rotate(${direction * 6}deg)`, opacity: 0 },
  ], { duration: 260, easing: 'cubic-bezier(.4,0,.7,.5)', fill: 'forwards' });
  // Removal during navigation can cancel the effect after the server already accepted the decision.
  try {
    await exit.finished;
  } catch (error) {
    if (error.name !== 'AbortError') throw error;
  }
}
