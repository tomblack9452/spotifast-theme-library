// The Palette section: one swatch per theme key, click to copy the hex.
// Used by the theme page, the upload page and the admin page.

import { THEME_KEYS } from './theme-format.js';

/**
 * @param {HTMLElement} container  receives the swatch buttons (.d-palette)
 * @param {object} palette          resolved palette, all 17 keys
 * @param {HTMLElement} [status]    visually hidden live region for "Copied"
 */
export function renderPalette(container, palette, status) {
  container.replaceChildren(...THEME_KEYS.map((k) => {
    const hex = palette[k].toUpperCase();
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'd-sw';
    b.setAttribute('aria-label', `Copy ${k} colour ${hex}`);
    const chip = document.createElement('div');
    chip.className = 'chip';
    const fill = document.createElement('b');
    fill.style.background = palette[k];
    chip.appendChild(fill);
    const box = document.createElement('div');
    const nm = document.createElement('strong');
    nm.textContent = k;
    const code = document.createElement('code');
    code.textContent = hex;
    box.append(nm, code);
    b.append(chip, box);
    let timer;
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(hex);
        nm.textContent = 'Copied';
        if (status) status.textContent = `Copied ${k} ${hex}`;
      } catch {
        nm.textContent = 'Copy failed';
        if (status) status.textContent = `Could not copy ${hex}`;
      }
      clearTimeout(timer);
      timer = setTimeout(() => { nm.textContent = k; }, 900);
    });
    return b;
  }));
}
