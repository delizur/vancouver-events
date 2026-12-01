// Turning pages like Google Calendar: while you swipe, the next (or previous)
// month, week or day is drawn beside the current one and both move with your
// finger. Let go past the middle, or flick, and it turns; otherwise both
// spring back. The arrows use the same slide.

/**
 * Should letting go turn the page? dx: how far the page was dragged (px),
 * velocity: px per ms at the end (same sign as dx when still moving that way).
 */
export function shouldTurn({ dx, velocity, width }) {
  const sameWay = Math.sign(velocity) === Math.sign(dx);
  if (Math.abs(velocity) > 0.35) return sameWay && Math.abs(dx) > 24; // a flick, or a flick back
  return Math.abs(dx) > width * 0.4;
}

/** How long the rest of the slide takes: less when there's less left to go. */
export function slideTime(remaining, width) {
  return Math.round(Math.min(300, Math.max(120, 300 * (remaining / (width || 1)))));
}

/** Which way a touch is going: 'x' (turn pages), 'y' (scroll) or null (too early to tell). */
export function dragAxis(dx, dy) {
  if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return null;
  return Math.abs(dx) > Math.abs(dy) * 1.3 ? 'x' : 'y';
}

/**
 * main: the element holding the current page.
 * draw(dir): HTML of the next (1) / previous (-1) page.
 * turn(dir): make that page the current one (redraws main).
 * starting(dir): called when a turn begins (e.g. to update the heading).
 */
export function createPager({ main, draw, turn, starting = () => {}, reduced = () => false }) {
  const peeks = new Map();
  let x = 0;
  let settling = null; // { anim, dir }

  // Where midnight is on screen in a page's time grid (null in month view).
  const midnight = (page) => {
    const body = [...page.querySelectorAll('.tg-body')].find((b) => page !== main || !b.closest('.peek'));
    if (!body) return null;
    const hour = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hour')) || 52;
    const { top } = body.getBoundingClientRect();
    return { top, y: top - Number(body.dataset.start || 0) * hour };
  };

  function peek(dir) {
    const old = peeks.get(dir);
    if (old?.isConnected) return old;
    const el = document.createElement('div');
    el.className = `peek ${dir > 0 ? 'peek-next' : 'peek-prev'}`;
    el.inert = true;
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = draw(dir);
    main.append(el);
    // Scrolled down into the hours: line the hours of both pages up, however
    // tall the strips above them are.
    const a = midnight(main);
    const b = midnight(el);
    const barBottom = document.querySelector('.bar')?.getBoundingClientRect().bottom || 0;
    if (a && b && a.top < barBottom + 90) el.style.top = `${a.y - b.y}px`;
    peeks.set(dir, el);
    return el;
  }

  function clear() {
    for (const el of peeks.values()) el.remove();
    peeks.clear();
    x = 0;
    main.style.transform = '';
  }

  function complete() {
    if (!settling) return;
    const { anim, dir } = settling;
    settling = null;
    anim.onfinish = null;
    const shown = dir && peeks.get(dir)?.style.top ? midnight(peeks.get(dir)) : null;
    anim.cancel();
    clear();
    if (!dir) return;
    turn(dir);
    if (shown) {
      const now = midnight(main);
      if (now) window.scrollBy(0, now.y - shown.y);
    }
  }

  function settle(dir) {
    const width = main.offsetWidth;
    const end = dir ? -dir * width : 0;
    if (dir) {
      peek(dir);
      starting(dir);
    }
    const anim = main.animate(
      [{ transform: `translateX(${x}px)` }, { transform: `translateX(${end}px)` }],
      { duration: slideTime(Math.abs(end - x), width), easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'forwards' },
    );
    settling = { anim, dir };
    anim.onfinish = complete;
  }

  return {
    /** Move both pages to dx (a finger's position). */
    drag(dx) {
      complete();
      const width = main.offsetWidth;
      x = Math.max(-width, Math.min(width, dx));
      if (x) peek(x < 0 ? 1 : -1);
      main.style.transform = x ? `translateX(${x}px)` : '';
    },
    /** Let go: turn or spring back. */
    release(velocity) {
      if (settling) return;
      if (!x) clear();
      else settle(shouldTurn({ dx: x, velocity, width: main.offsetWidth }) ? (x < 0 ? 1 : -1) : 0);
    },
    /** Slide to the next/previous page (arrows, keyboard). */
    slide(dir) {
      complete();
      if (reduced() || !main.animate) turn(dir);
      else settle(dir);
    },
    /** Finish a turn that's still moving, right away. */
    finish: complete,
    /** The page is being redrawn: drop the neighbours. */
    clear,
  };
}

/** Wire one-finger swipes on `main` to a pager. */
export function wireSwipe(main, pager, { reduced = () => false, onTurn }) {
  main.addEventListener('touchstart', (start) => {
    if (start.touches.length !== 1) return;
    const t0 = start.touches[0];
    let axis = null;
    let last = { x: t0.clientX, t: start.timeStamp };
    let velocity = 0;
    // Listeners go on the touched element itself: it keeps getting the touch
    // even if the page is redrawn under the finger.
    const el = start.target;
    const done = () => {
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', cancel);
    };
    const move = (ev) => {
      if (ev.touches.length !== 1) { // a second finger: pinch
        cancel();
        return;
      }
      const p = ev.touches[0];
      const dx = p.clientX - t0.clientX;
      axis = axis || dragAxis(dx, p.clientY - t0.clientY);
      const dt = ev.timeStamp - last.t;
      if (dt > 0) velocity = 0.6 * ((p.clientX - last.x) / dt) + 0.4 * velocity;
      last = { x: p.clientX, t: ev.timeStamp };
      if (axis === 'y') done();
      else if (axis === 'x' && !reduced()) pager.drag(dx);
    };
    const end = (ev) => {
      done();
      if (axis !== 'x') return;
      const dx = ev.changedTouches[0].clientX - t0.clientX;
      if (reduced()) {
        if (Math.abs(dx) > 70) onTurn(dx < 0 ? 1 : -1);
        return;
      }
      // Held still before letting go: no flick.
      pager.release(ev.timeStamp - last.t > 80 ? 0 : velocity);
    };
    const cancel = () => {
      done();
      if (axis === 'x' && !reduced()) pager.release(0);
    };
    el.addEventListener('touchmove', move, { passive: true });
    el.addEventListener('touchend', end, { passive: true });
    el.addEventListener('touchcancel', cancel, { passive: true });
  }, { passive: true });
}
