// Building elements without a framework.
type Child = Node | string | null | undefined | false;

/** Tiny element builder: h('button', { class: 'x', onclick }, 'Label'). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> | null = null, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value as EventListener);
    else if (key === 'class') el.className = String(value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  for (const child of children.flat()) if (child) el.append(child);
  return el;
}

/**
 * Shows a button's keyboard shortcut when the mouse is over it: its `data-tip`
 * and the key in `aria-keyshortcuts`. The browser's own tooltip comes too late
 * to be noticed, and a tap on a phone has no hover, so this is for computers.
 */
export function showShortcutTips(): void {
  const tip = h('div', { id: 'tip', role: 'tooltip', hidden: true });
  document.body.append(tip);
  const hide = () => (tip.hidden = true);
  document.addEventListener('pointerover', (event) => {
    const button = (event.target as Element).closest<HTMLElement>('[data-tip][aria-keyshortcuts]');
    if (!button || event.pointerType !== 'mouse') return hide();
    const key = button.getAttribute('aria-keyshortcuts')!;
    tip.replaceChildren(button.dataset.tip!, h('kbd', null, key === 'Escape' ? 'Esc' : key));
    tip.hidden = false;
    const box = button.getBoundingClientRect();
    const left = Math.min(Math.max(8, box.left + box.width / 2 - tip.offsetWidth / 2), innerWidth - tip.offsetWidth - 8);
    tip.style.left = `${left}px`;
    // Above the button, or below it where there is no room, as at the top of the screen.
    const above = box.top - tip.offsetHeight - 8;
    tip.style.top = `${above >= 8 ? above : box.bottom + 8}px`;
  });
  document.addEventListener('pointerdown', hide);
  document.addEventListener('keydown', hide);
}
