// Karte mit Maus oder Finger nach links/rechts ziehen.
// Links = weiter zur nächsten Person, rechts = Like.

const THRESHOLD = 110;

export function attachSwipe(card, { canSwipe, rightLeaves = () => false, onLeft, onRight }) {
  let startX = 0;
  let dx = 0;
  let pointer = null;
  let busy = false;

  const clamp = (v) => Math.max(0, Math.min(1, v));
  const move = (x, animate) => {
    card.style.transition = animate ? 'transform .35s cubic-bezier(.2,.8,.2,1)' : 'none';
    card.style.transform = x ? `translateX(${x}px) rotate(${x / 22}deg)` : '';
    card.style.setProperty('--like', clamp(x / THRESHOLD));
    card.style.setProperty('--nope', clamp(-x / THRESHOLD));
  };

  card.addEventListener('pointerdown', (e) => {
    if (busy || e.button !== 0 || !canSwipe('any')) return;
    if (e.target.closest('button, input, #local-video')) return;
    pointer = e.pointerId;
    startX = e.clientX;
    dx = 0;
    card.setPointerCapture(pointer);
  });

  card.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointer) return;
    dx = e.clientX - startX;
    if (dx > 0 && !canSwipe('right')) dx = Math.min(dx, 30); // schon geliked
    move(dx, false);
  });

  const finish = (e) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    if (dx > THRESHOLD && canSwipe('right')) fling('right');
    else if (dx < -THRESHOLD) fling('left');
    else move(0, true);
  };
  card.addEventListener('pointerup', finish);
  card.addEventListener('pointercancel', finish);

  function fling(dir) {
    if (busy || !canSwipe(dir)) return;
    busy = true;
    if (dir === 'left' || rightLeaves()) {
      move(dir === 'left' ? -window.innerWidth : window.innerWidth, true);
      setTimeout(() => {
        busy = false;
        if (dir === 'left') onLeft();
        else onRight();
        move(0, false);
      }, 320);
    } else {
      move(150, true);
      setTimeout(() => {
        move(0, true);
        busy = false;
        onRight();
      }, 280);
    }
  }

  return { fling };
}
