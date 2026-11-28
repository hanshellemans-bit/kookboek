// Full-screen photo viewer: click a photo to see it large. Zoom with the mouse wheel, pinch, double-click/double-tap or the +/- keys;
// drag to move when zoomed; ← → (or the buttons / a swipe when not zoomed) go to the other photos; Esc or a click outside closes.
import { h } from './util.js';

const MAX_ZOOM = 6;
let box = null;
let onKey = null;

export function closeLightbox() {
  if (!box) return;
  removeEventListener('keydown', onKey, true);
  box.remove();
  box = null;
}

/** `getUrls()` returns the current image urls (they load asynchronously); `start` = index to show first. */
export function openLightbox(getUrls, start = 0, alt = '') {
  closeLightbox();
  let urls = getUrls().filter(Boolean);
  if (!urls.length) return;
  let i = Math.min(start, urls.length - 1);
  let scale = 1, x = 0, y = 0;                       // zoom and pan (px, relative to the centre)

  const img = h('img', { alt, draggable: false });
  const counter = h('span', { class: 'lb-count' });
  const stage = h('div', { class: 'lb-stage' }, img);
  const apply = () => {
    img.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    stage.classList.toggle('zoomed', scale > 1);
  };
  const clampPan = () => {
    const r = stage.getBoundingClientRect();
    const mx = Math.max(0, (img.offsetWidth * scale - r.width) / 2), my = Math.max(0, (img.offsetHeight * scale - r.height) / 2);
    x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y));
  };
  const zoomAt = (factor, cx, cy) => {               // keep the point under (cx, cy) fixed
    const r = stage.getBoundingClientRect();
    const px = cx - (r.left + r.width / 2), py = cy - (r.top + r.height / 2);
    const next = Math.max(1, Math.min(MAX_ZOOM, scale * factor));
    const k = next / scale;
    x = px - (px - x) * k; y = py - (py - y) * k;
    scale = next;
    if (scale === 1) { x = 0; y = 0; }
    clampPan(); apply();
  };
  const show = n => {
    i = (n + urls.length) % urls.length;
    scale = 1; x = 0; y = 0;
    img.src = urls[i];
    counter.textContent = urls.length > 1 ? `${i + 1} / ${urls.length}` : '';
    prev.hidden = next.hidden = urls.length < 2;
    apply();
  };

  // pointers: one = pan (or swipe), two = pinch
  const pts = new Map();
  let pinch = null, swipe = null, lastTap = 0;
  stage.addEventListener('pointerdown', e => {
    stage.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); swipe = null; }
    else swipe = { x0: e.clientX, y0: e.clientY, moved: false };
  });
  stage.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 2 && pinch) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt(d / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch = d;
    } else if (scale > 1) { x += dx; y += dy; clampPan(); apply(); if (swipe) swipe.moved = true; }
    else if (swipe && Math.abs(e.clientX - swipe.x0) + Math.abs(e.clientY - swipe.y0) > 8) swipe.moved = true;
  });
  const end = e => {
    const p = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (!p || !swipe || e.type === 'pointercancel') { swipe = null; return; }
    const dx = e.clientX - swipe.x0;
    if (scale === 1 && Math.abs(dx) > 60 && Math.abs(e.clientY - swipe.y0) < 80) show(i + (dx < 0 ? 1 : -1));       // swipe to the next photo
    else if (!swipe.moved) {                          // a tap: double-tap toggles zoom, a single tap outside the photo closes
      const now = Date.now();
      if (now - lastTap < 300) { lastTap = 0; scale > 1 ? zoomAt(1 / scale, e.clientX, e.clientY) : zoomAt(2.5, e.clientX, e.clientY); }
      else {
        lastTap = now;
        const r = img.getBoundingClientRect();
        const onPhoto = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        if (!onPhoto) closeLightbox();                // a tap beside the photo closes
      }
    }
    swipe = null;
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  stage.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX, e.clientY); }, { passive: false });

  const prev = h('button', { type: 'button', class: 'lb-btn lb-prev', title: 'Vorige foto (←)', 'aria-label': 'Vorige foto', onclick: () => show(i - 1) }, '‹');
  const next = h('button', { type: 'button', class: 'lb-btn lb-next', title: 'Volgende foto (→)', 'aria-label': 'Volgende foto', onclick: () => show(i + 1) }, '›');
  const center = () => { const r = stage.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const tools = h('div', { class: 'lb-tools' }, counter,
    h('button', { type: 'button', class: 'lb-btn', title: 'Uitzoomen (−)', 'aria-label': 'Uitzoomen', onclick: () => zoomAt(1 / 1.5, ...center()) }, '−'),
    h('button', { type: 'button', class: 'lb-btn', title: 'Inzoomen (+)', 'aria-label': 'Inzoomen', onclick: () => zoomAt(1.5, ...center()) }, '+'),
    h('button', { type: 'button', class: 'lb-btn', title: 'Sluiten (Esc)', 'aria-label': 'Sluiten', onclick: closeLightbox }, '✕'));

  box = h('div', { class: 'lightbox', role: 'dialog', 'aria-label': 'Foto vergroot' }, stage, prev, next, tools);
  onKey = e => {
    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowLeft' && urls.length > 1) show(i - 1);
    else if (e.key === 'ArrowRight' && urls.length > 1) show(i + 1);
    else if (e.key === '+' || e.key === '=') zoomAt(1.5, ...center());
    else if (e.key === '-') zoomAt(1 / 1.5, ...center());
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  addEventListener('keydown', onKey, true);          // capture: the recipe-to-recipe arrow keys must not fire underneath
  document.body.append(box);
  show(i);
}
