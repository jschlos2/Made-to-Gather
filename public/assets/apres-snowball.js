/* Snowball RSVP transition. No dependencies. Impact sound via Web Audio.
   Timeline (t = 0 at pointerdown):
     0–60    button press, ball spawns at the button
     60–400  throw on an arc, accelerating into the poster (max speed at impact)
     400     impact: ball squashes, poster jolts, flash, splat bursts, chunks fly
     560–810 splat sags (heavy, wet)
     810+    splat slides off; RSVP opens 100ms in, so the modal arrives while snow is still moving
   Only transform + opacity are animated. No filters, so nothing re-rasterizes mid-throw. */
(() => {
  const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const EASE = {
    throw: 'cubic-bezier(.4,0,1,1)',         // accelerates into impact
    outQuart: 'cubic-bezier(.25,1,.5,1)',
    outBack: 'cubic-bezier(.34,1.56,.64,1)',
    inCubic: 'cubic-bezier(.32,0,.67,0)',
    inOutSine: 'cubic-bezier(.37,0,.63,1)',
  };
  const T = { windup: 60, throw: 340, squash: 60, splatIn: 170, sag: 250, exit: 480, revealAfterExitStart: 100 };
  let playing = false;

  // Impact sound. The file's transient lands 80ms in, so it's scheduled 80ms early
  // to make the thud hit on the exact impact frame.
  const SOUND_URL = '/assets/apres-snowball-hit.mp3';
  const SOUND_PEAK = 0.08;
  const SOUND_GAIN = 0.85;
  let audioCtx = null;
  let hitBuffer = null;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      audioCtx = new AC();   // starts suspended; resumed on the RSVP press
      fetch(SOUND_URL).then((r) => r.arrayBuffer())
        .then((b) => new Promise((ok, fail) => audioCtx.decodeAudioData(b, ok, fail)))
        .then((buf) => { hitBuffer = buf; }).catch(() => {});
    }
  } catch { audioCtx = null; }

  // Plays the hit so its peak lands `inSeconds` from now. Returns false if not ready yet.
  function scheduleHit(inSeconds) {
    if (!audioCtx || !hitBuffer) return false;
    try {
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const src = audioCtx.createBufferSource();
      const gain = audioCtx.createGain();
      src.buffer = hitBuffer;
      gain.gain.value = SOUND_GAIN;
      src.connect(gain).connect(audioCtx.destination);
      const now = audioCtx.currentTime;
      const when = now + inSeconds - SOUND_PEAK;
      if (when >= now) src.start(when);
      else src.start(now, Math.min(SOUND_PEAK, now - when));   // late: skip the lead-in, hit now
      return true;
    } catch { return false; }
  }

  // One splat silhouette, reused for the baked shadow (no CSS filter = no per-frame repaint).
  const SPLAT_D = 'M251 77 C277 117 297 103 321 99 C346 95 350 124 360 141 C370 164 399 146 415 156 C439 170 416 191 395 204 C374 218 411 228 431 252 C453 277 414 293 382 290 C354 289 360 311 376 335 C397 370 374 385 346 360 C326 342 316 364 309 391 C300 428 278 448 258 407 C244 381 224 402 206 423 C183 452 161 429 172 392 C183 354 151 371 123 376 C82 384 78 355 103 335 C123 320 101 304 77 292 C37 271 56 241 92 240 C123 240 102 208 81 190 C60 171 85 140 111 155 C135 171 148 151 142 120 C135 80 164 76 182 109 C197 136 224 106 233 83 C239 67 246 70 251 77Z';
  const CHUNKS = 9;

  function overlayMarkup() {
    // All artwork is original SVG.
    const chunks = Array.from({ length: CHUNKS }, () => '<i class="apres-chunk"></i>').join('');
    return `
      <div class="apres-flash"></div>
      <svg class="apres-splat" viewBox="0 0 500 500" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">
        <path fill="#102d43" opacity=".14" transform="translate(3 12)" d="${SPLAT_D}"/>
        <path fill="#C9D6E8" transform="translate(4 5)" d="${SPLAT_D}"/>
        <path fill="#F6F9FD" d="${SPLAT_D}"/>
        <path fill="#C9D6E8" d="M118 232 C102 251 103 278 122 293 C150 316 164 305 188 324 C210 343 257 347 286 336 C306 328 334 320 345 307 C312 317 278 319 258 308 C221 293 211 314 184 297 C156 277 143 265 153 237Z"/>
        <path fill="#fff" opacity=".85" d="M129 204 C119 160 157 147 187 162 C209 130 254 129 276 155 C234 151 221 188 190 182 C158 175 147 194 129 204Z"/>
      </svg>
      ${chunks}
      <div class="apres-ball"><div class="apres-ball-scale"><div class="apres-ball-snow"></div></div></div>`;
  }

  // Same-page RSVP (#rsvp): scroll it to the middle of the screen and flash it softly, so the tap
  // always lands somewhere visible, even when the section was already on screen.
  function arrive(dest, hash) {
    const reduce = prefersReducedMotion();
    // The RSVP section starts hidden on Après Three; the RSVP tap is what reveals it.
    const revealing = dest.hidden && dest.hasAttribute('data-reveal-on-rsvp');
    if (revealing) dest.hidden = false;
    try { history.pushState(null, '', hash); } catch {}
    // Mouse/trackpad: put the cursor straight in the first field so guests can start typing.
    // Touch: focus the section quietly instead, so the keyboard doesn't jump up unasked.
    const firstField = dest.querySelector('form:not([hidden]) input:not([type="hidden"]):not([type="radio"]), form:not([hidden]) textarea');
    if (firstField && matchMedia('(pointer: fine)').matches) {
      firstField.focus({ preventScroll: true });
    } else {
      if (!dest.hasAttribute('tabindex')) dest.setAttribute('tabindex', '-1');
      dest.focus({ preventScroll: true });
    }
    // Let the splat clear the glass before the page moves under it.
    setTimeout(() => {
      // Land with the heading near the top (not centered), so the empty end of the
      // full-height invitation section isn't left showing above the form.
      dest.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      if (revealing) {
        dest.animate(reduce
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [{ opacity: 0, transform: 'translateY(28px)' }, { opacity: 1, transform: 'none' }],
          { duration: reduce ? 150 : 520, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' });
      }
      dest.animate?.([
        { backgroundColor: 'rgba(255,255,255,.9)' },
        { backgroundColor: 'rgba(255,255,255,0)' }
      ], { duration: reduce ? 600 : 1100, delay: reduce ? 0 : 250, easing: 'cubic-bezier(.61,1,.88,1)', fill: 'backwards' });
    }, reduce ? 0 : 340);
  }

  function resolveRsvp(trigger) {
    const target = trigger.getAttribute('data-rsvp-target');
    const href = trigger.getAttribute('data-rsvp-href') || (trigger.tagName === 'A' ? trigger.getAttribute('href') : null);
    if (!target && href && href.length > 1 && href.startsWith('#')) {
      const dest = document.getElementById(href.slice(1));
      if (dest) { arrive(dest, href); return; }
    }
    if (href && href !== '#' && !href.startsWith('javascript:')) {
      window.location.assign(href);
      return;
    }
    if (target) {
      const element = document.querySelector(target);
      if (element) {
        if (typeof element.showModal === 'function' && element.tagName === 'DIALOG') {
          if (!element.open) element.showModal();
        }
        else element.hidden = false;
        const focusable = element.querySelector('input, select, textarea, button, a[href], [tabindex]:not([tabindex="-1"])');
        (focusable || element).focus({ preventScroll: true });
        return;
      }
    }
    // Let the integration connect this event to the EXISTING Made to Gather RSVP form.
    document.dispatchEvent(new CustomEvent('apres-three:open-rsvp', {
      bubbles: true, detail: { trigger }
    }));
  }

  // Quadratic-bezier arc from the button to the impact point, sampled into keyframes.
  // The whole effect gets one accelerating easing, so speed peaks at impact.
  function animateThrow(ball, trigger, x, y) {
    const b = trigger.getBoundingClientRect();
    const sx = b.left + b.width / 2 - x;
    const sy = b.top + b.height / 2 - y;
    const cx = sx * 0.35 - 60;           // control point: lifts the path into a gentle arc
    const cy = sy * 0.15 - 90;
    const frames = [];
    const N = 12;
    for (let i = 0; i <= N; i++) {
      const t = i / N, u = 1 - t;
      const px = u * u * sx + 2 * u * t * cx;
      const py = u * u * sy + 2 * u * t * cy;
      frames.push({ transform: `translate(calc(-50% + ${px.toFixed(1)}px), calc(-50% + ${py.toFixed(1)}px))` });
    }
    const timing = { duration: T.throw, delay: T.windup, fill: 'both', easing: EASE.throw };
    const scaler = ball.firstElementChild;
    scaler.animate([{ transform: 'scale(.35)' }, { transform: 'scale(1)' }], timing);
    scaler.firstElementChild.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(240deg)' }], timing);
    ball.animate([{ opacity: 0 }, { opacity: 1, offset: .08 }, { opacity: 1 }], timing);
    return ball.animate(frames, timing);
  }

  function burstChunks(overlay) {
    const chunks = overlay.querySelectorAll('.apres-chunk');
    chunks.forEach((c, i) => {
      const angle = (-160 + (i / (chunks.length - 1)) * 140 + (Math.random() * 16 - 8)) * Math.PI / 180;
      const dist = 150 + Math.random() * 120;
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist;
      const size = 0.6 + Math.random() * 0.9;
      const dur = 650 + Math.random() * 250;
      // x: decelerates outward. y: up-and-out, then gravity pulls it down past the start.
      c.animate([
        { transform: `translate(-50%,-50%) translate(0,0) scale(${size})`, opacity: 1 },
        { transform: `translate(-50%,-50%) translate(${dx * .75}px, ${dy * .9}px) scale(${size})`, opacity: 1, offset: .35, easing: EASE.inCubic },
        { transform: `translate(-50%,-50%) translate(${dx}px, ${dy + 380}px) scale(${size * .8})`, opacity: 0 }
      ], { duration: dur, easing: EASE.outQuart, fill: 'forwards' });
    });
  }

  async function play(trigger) {
    if (playing) return;
    playing = true;
    trigger.setAttribute('aria-busy', 'true');
    let overlay;
    let opened = false;
    try {
      if (typeof trigger.animate === 'function') {
        overlay = document.createElement('div');
        overlay.className = 'apres-snow-overlay';
        overlay.setAttribute('aria-hidden', 'true');
        overlay.innerHTML = overlayMarkup();
        document.body.appendChild(overlay);
        const ball = overlay.querySelector('.apres-ball');
        const splat = overlay.querySelector('.apres-splat');
        const flash = overlay.querySelector('.apres-flash');
        const poster = trigger.closest('.apres-page')?.querySelector('.apres-art img');
        const art = poster?.getBoundingClientRect();
        const x = art ? Math.max(45, Math.min(innerWidth - 45, art.left + art.width / 2)) : innerWidth / 2;
        // Aim for the part of the poster that's actually on screen (on phones the RSVP button sits
        // below the poster, so it's mostly scrolled away) and keep most of the splat in view.
        const splatR = Math.min(innerWidth * .78, 600) / 2 * .85;
        let y = innerHeight * .42;
        if (art) {
          const visTop = Math.max(art.top, 0), visBot = Math.min(art.bottom, innerHeight);
          if (visBot - visTop > 160) {
            const lo = Math.max(visTop, splatR), hi = Math.min(visBot, innerHeight - splatR);
            y = Math.max(lo, Math.min(hi, art.top + art.height * .52));
          }
        }
        overlay.style.setProperty('--snow-x', `${x}px`);
        overlay.style.setProperty('--snow-y', `${y}px`);
        const reveal = () => { if (!opened) { opened = true; resolveRsvp(trigger); } };

        if (prefersReducedMotion()) {
          scheduleHit(SOUND_PEAK);
          splat.style.transform = 'translate(-50%,-50%)';
          await splat.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, fill: 'forwards' }).finished;
          reveal();
          await splat.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }).finished;
          return;
        }

        // Schedule now (inside the press, so the browser allows audio) to land on the impact frame.
        let hitQueued = scheduleHit((T.windup + T.throw) / 1000);
        await animateThrow(ball, trigger, x, y).finished;
        if (!hitQueued) hitQueued = scheduleHit(0);   // sound finished loading mid-throw

        // IMPACT — everything below starts on the same frame. Nothing waits on the squash.
        ball.firstElementChild.animate(
          [{ transform: 'scale(1)' }, { transform: 'scale(1.35,.65)' }],
          { duration: T.squash, easing: EASE.outQuart, fill: 'forwards' });
        ball.animate([{ opacity: 1 }, { opacity: 0 }],
          { duration: T.squash, delay: 20, easing: EASE.inCubic, fill: 'forwards' });
        poster?.animate([
          { transform: 'translate(0,0)' },
          { transform: 'translate(-5px,3px)', offset: .25 },
          { transform: 'translate(3px,-2px)', offset: .55 },
          { transform: 'translate(-1px,1px)', offset: .8 },
          { transform: 'translate(0,0)' }
        ], { duration: 180, easing: EASE.outQuart });
        flash.animate([{ opacity: .9, transform: 'translate(-50%,-50%) scale(.4)' }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1.4)' }],
          { duration: 220, easing: EASE.outQuart, fill: 'forwards' });
        burstChunks(overlay);

        const splatFrame = (scale, dy = 0, opacity = 1) => ({
          transform: `translate(-50%,calc(-50% + ${dy}px)) scale(${scale})`, opacity
        });
        await splat.animate([splatFrame(.45), { ...splatFrame(1.07), offset: .6 }, splatFrame(1)],
          { duration: T.splatIn, delay: 15, easing: EASE.outBack, fill: 'forwards' }).finished;
        await splat.animate([splatFrame(1), splatFrame(1.01, 8)],
          { duration: T.sag, easing: EASE.inOutSine, fill: 'forwards' }).finished;

        // Slide-off. The RSVP opens 100ms in; the snow keeps sliding underneath the modal's backdrop.
        const exit = splat.animate([splatFrame(1.01, 8), splatFrame(.98, 90, 0)],
          { duration: T.exit, easing: EASE.inCubic, fill: 'forwards' });
        setTimeout(reveal, T.revealAfterExitStart);
        await exit.finished;
      }
    } catch {
      // An interrupted effect still leads to RSVP.
    } finally {
      overlay?.remove();
      if (!opened) resolveRsvp(trigger);
      trigger.removeAttribute('aria-busy');
      playing = false;
    }
  }

  // Capture prevents existing click handlers from navigating before the animation.
  // For integrations: wire the existing RSVP to 'apres-three:open-rsvp' or provide href.
  document.addEventListener('pointerdown', (event) => {
    const trigger = event.target.closest?.('[data-snowball-rsvp]');
    if (!trigger || !event.isPrimary || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    void play(trigger);
  }, true);
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest?.('[data-snowball-rsvp]');
    if (!trigger) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.detail === 0) void play(trigger);
  }, true);
})();
