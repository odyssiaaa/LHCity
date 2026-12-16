/**
 * LogHorizon City — Unified 60fps GPU Motion Engine (window.LHMotion)
 * Implements 8 motion techniques:
 * 1. Shared Element FLIP   (sharedElementFlip)
 * 2. Spring Physics        (springAnimate / attachSpringPress)
 * 3. Morph                 (morphIndicator)
 * 4. Stagger               (observeStagger)
 * 5. Layout FLIP           (layoutFlip)
 * 6. Rolling Number        (rollNumber)
 * 7. Exit Animation        (exitElement)
 * 8. Reduce Motion         (prefersReducedMotion)
 */
(() => {
  'use strict';

  const reduceMotionQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

  function prefersReducedMotion() {
    return Boolean(reduceMotionQuery && reduceMotionQuery.matches);
  }

  /* 1. Shared Element FLIP */
  function sharedElementFlip(fromEl, toEl, { duration = 320, easing = 'cubic-bezier(0.22, 1, 0.36, 1)' } = {}) {
    if (!fromEl || !toEl || prefersReducedMotion()) return Promise.resolve();
    const first = fromEl.getBoundingClientRect();
    const last = toEl.getBoundingClientRect();
    if (!first.width || !first.height || !last.width || !last.height) return Promise.resolve();

    const dx = first.left - last.left;
    const dy = first.top - last.top;
    const sx = first.width / last.width;
    const sy = first.height / last.height;

    if (typeof toEl.animate !== 'function') return Promise.resolve();
    const anim = toEl.animate(
      [
        { transformOrigin: 'top left', transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})` },
        { transformOrigin: 'top left', transform: 'translate3d(0, 0, 0) scale(1, 1)' },
      ],
      { duration, easing, fill: 'none' }
    );
    return anim.finished.catch(() => {});
  }

  /* 2. Spring Physics (damped harmonic oscillator on GPU transform) */
  function springAnimate(el, { fromY = 10, fromScale = 0.97, stiffness = 260, damping = 22 } = {}) {
    if (!el || prefersReducedMotion()) return Promise.resolve();
    return new Promise((resolve) => {
      let posY = fromY;
      let velY = 0;
      let scale = fromScale;
      let velS = 0;
      let lastTs = performance.now();

      const step = (now) => {
        const dt = Math.min(0.032, Math.max(0.004, (now - lastTs) / 1000));
        lastTs = now;

        const accY = -stiffness * posY - damping * velY;
        velY += accY * dt;
        posY += velY * dt;

        const accS = -stiffness * (scale - 1) - damping * velS;
        velS += accS * dt;
        scale += velS * dt;

        el.style.transform = `translate3d(0, ${posY.toFixed(2)}px, 0) scale3d(${scale.toFixed(4)}, ${scale.toFixed(4)}, 1)`;

        const settled =
          Math.abs(posY) < 0.15 &&
          Math.abs(velY) < 0.15 &&
          Math.abs(scale - 1) < 0.002 &&
          Math.abs(velS) < 0.002;
        if (settled) {
          el.style.transform = '';
          resolve();
        } else {
          requestAnimationFrame(step);
        }
      };
      requestAnimationFrame(step);
    });
  }

  function attachSpringPress(root = document) {
    if (!root || prefersReducedMotion()) return;
    root.querySelectorAll('button, .pro-card-interactive, .lh-btn-primary').forEach((el) => {
      if (!el.hasAttribute('data-lh-spring')) {
        el.setAttribute('data-lh-spring', '1');
      }
    });
  }

  /* 3. Morph Tab Indicator */
  function morphIndicator(container, activeEl) {
    if (!container || !activeEl) return;
    let pill = container.querySelector(':scope > .lh-morph-indicator');
    if (!pill) {
      if (getComputedStyle(container).position === 'static') {
        container.style.position = 'relative';
      }
      pill = document.createElement('span');
      pill.className = 'lh-morph-indicator';
      pill.setAttribute('aria-hidden', 'true');
      container.prepend(pill);
    }
    const cRect = container.getBoundingClientRect();
    const aRect = activeEl.getBoundingClientRect();
    const x = aRect.left - cRect.left + container.scrollLeft;
    const y = aRect.top - cRect.top + container.scrollTop;
    pill.style.width = `${aRect.width}px`;
    pill.style.height = `${aRect.height}px`;
    pill.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    pill.style.opacity = '1';
  }

  /* 4. Stagger Reveal via IntersectionObserver */
  function observeStagger(container, selector = '.lh-stagger-item', opts = {}) {
    if (!container) return;
    const items = Array.from(container.querySelectorAll(selector));
    if (!items.length) return;

    if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') {
      items.forEach((el) => {
        el.classList.remove('lh-stagger-pending');
        el.classList.add('lh-stagger-visible');
        el.style.transitionDelay = '';
      });
      return;
    }

    const stepMs = Number(opts.stepMs) || 32;
    const maxDelayMs = Number(opts.maxDelayMs) || 260;

    items.forEach((el, idx) => {
      el.classList.remove('lh-stagger-visible');
      el.classList.add('lh-stagger-pending');
      el.dataset.lhStaggerDelay = String(Math.min(idx * stepMs, maxDelayMs));
    });

    const reveal = (el) => {
      const delay = Number(el.dataset.lhStaggerDelay) || 0;
      el.style.transitionDelay = `${delay}ms`;
      el.classList.remove('lh-stagger-pending');
      el.classList.add('lh-stagger-visible');
      setTimeout(() => {
        el.style.transitionDelay = '';
      }, delay + 420);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          reveal(entry.target);
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.04, rootMargin: '0px 0px -16px 0px' }
    );

    items.forEach((el) => observer.observe(el));

    // Safety fallback so nothing ever stays invisible
    setTimeout(() => {
      items.forEach((el) => {
        if (el.classList.contains('lh-stagger-pending')) {
          reveal(el);
          observer.unobserve(el);
        }
      });
    }, 900);
  }

  /* 5. Layout FLIP (smooth DOM reorder/filter) */
  function layoutFlip(container, selector, mutateFn, { duration = 260, easing = 'cubic-bezier(0.22, 1, 0.36, 1)' } = {}) {
    if (typeof mutateFn !== 'function') return;
    if (!container || prefersReducedMotion()) {
      mutateFn();
      return;
    }
    const beforeMap = new Map();
    container.querySelectorAll(selector).forEach((el) => {
      const key = el.dataset.flipKey || el.id;
      if (key) beforeMap.set(key, el.getBoundingClientRect());
    });

    mutateFn();

    container.querySelectorAll(selector).forEach((el) => {
      const key = el.dataset.flipKey || el.id;
      const first = key ? beforeMap.get(key) : null;
      if (!first || typeof el.animate !== 'function') return;
      const last = el.getBoundingClientRect();
      const dx = first.left - last.left;
      const dy = first.top - last.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      el.animate(
        [
          { transform: `translate3d(${dx}px, ${dy}px, 0)` },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        { duration, easing }
      );
    });
  }

  /* 6. Rolling Number */
  function rollNumber(el, targetValue, { duration = 420, formatter } = {}) {
    if (!el) return;
    const to = Number(targetValue);
    if (!Number.isFinite(to)) {
      el.textContent = String(targetValue ?? '');
      return;
    }
    const format = typeof formatter === 'function' ? formatter : (n) => Math.round(n).toLocaleString('id-ID');
    el.classList.add('lh-roll-number');

    const prevRaw = Number(el.dataset.lhRollValue);
    const from = Number.isFinite(prevRaw) ? prevRaw : Number(String(el.textContent || '').replace(/[^\d.-]/g, ''));
    el.dataset.lhRollValue = String(to);

    if (prefersReducedMotion() || !Number.isFinite(from) || from === to) {
      el.textContent = format(to);
      return;
    }

    const startTs = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - startTs) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = format(from + (to - from) * eased);
      if (t < 1) {
        requestAnimationFrame(tick);
      } else {
        el.textContent = format(to);
      }
    };
    requestAnimationFrame(tick);
  }

  /* 7. Exit Animation */
  function exitElement(el, { duration = 170, onComplete } = {}) {
    if (!el) return Promise.resolve();
    if (prefersReducedMotion()) {
      if (typeof onComplete === 'function') onComplete(el);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      el.classList.add('lh-exiting');
      setTimeout(() => {
        el.classList.remove('lh-exiting');
        if (typeof onComplete === 'function') onComplete(el);
        resolve();
      }, duration);
    });
  }

  function hideWithExit(el, opts = {}) {
    if (!el) return Promise.resolve();
    const { duration = 180, remove = false, onComplete } = opts;
    return exitElement(el, {
      duration,
      onComplete: (target) => {
        if (remove) {
          target.remove();
        } else {
          target.classList.add('hidden');
        }
        if (typeof onComplete === 'function') onComplete(target);
      },
    });
  }

  /* 8. Cursor Radial Spotlight (single rAF-throttled pointermove, fine-pointer only) */
  let spotlightBound = false;
  function initCursorSpotlight() {
    if (spotlightBound || prefersReducedMotion()) return;
    const isFinePointer =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (!isFinePointer) return;
    spotlightBound = true;

    const SELECTOR = '.pro-card, .team-founder-card, .team-head-spotlight-card, .team-pengurus-row-card, .cms-card, .staff-card, .np-card';
    let activeCard = null;
    let rafId = 0;
    let lastX = 0;
    let lastY = 0;
    let lastTarget = null;

    const flush = () => {
      rafId = 0;
      const card = lastTarget && typeof lastTarget.closest === 'function' ? lastTarget.closest(SELECTOR) : null;
      if (activeCard && activeCard !== card) {
        activeCard.removeAttribute('data-spotlight-active');
      }
      activeCard = card;
      if (!card) return;
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--mouse-x', `${Math.round(lastX - rect.left)}px`);
      card.style.setProperty('--mouse-y', `${Math.round(lastY - rect.top)}px`);
      if (card.getAttribute('data-spotlight-active') !== '1') {
        card.setAttribute('data-spotlight-active', '1');
      }
    };

    document.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType && e.pointerType !== 'mouse') return;
        lastX = e.clientX;
        lastY = e.clientY;
        lastTarget = e.target;
        if (!rafId) rafId = requestAnimationFrame(flush);
      },
      { passive: true }
    );

    document.addEventListener(
      'pointerleave',
      () => {
        if (activeCard) {
          activeCard.removeAttribute('data-spotlight-active');
          activeCard = null;
        }
      },
      { passive: true }
    );
  }

  /* 9. 1px GPU Scroll Progress Hairline */
  let scrollProgressBound = false;
  function initScrollProgress() {
    if (scrollProgressBound) return;
    const bar = document.getElementById('lh-scroll-progress');
    if (!bar) return;
    scrollProgressBound = true;
    let rafId = 0;

    const update = () => {
      rafId = 0;
      const docEl = document.documentElement;
      const maxScroll = Math.max(1, (docEl.scrollHeight || 0) - window.innerHeight);
      const ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll));
      bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    };

    const onScroll = () => {
      if (!rafId) rafId = requestAnimationFrame(update);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    update();
  }

  const bootLuxuryMotion = () => {
    initCursorSpotlight();
    initScrollProgress();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootLuxuryMotion);
  } else {
    bootLuxuryMotion();
  }

  window.LHMotion = {
    prefersReducedMotion,
    sharedElementFlip,
    springAnimate,
    attachSpringPress,
    morphIndicator,
    observeStagger,
    layoutFlip,
    rollNumber,
    exitElement,
    hideWithExit,
    initCursorSpotlight,
    initScrollProgress,
  };
})();
