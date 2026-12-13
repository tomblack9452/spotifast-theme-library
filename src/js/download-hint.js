// After a download: a small notice with the next step and a link to the
// install guide. One at a time; it closes itself, or with × or Escape.

let current = null;

/** Show the hint for a downloaded file such as "katsu.json". */
export function showInstallHint(fileName) {
  current?.remove();
  const guide = document.querySelector('.footer-links a[href$="install.html"]');
  const box = document.createElement('div');
  box.className = 'dl-hint';
  box.setAttribute('role', 'status');

  const text = document.createElement('p');
  const file = document.createElement('b');
  file.textContent = fileName;
  text.append(file, ' is downloading. Next, put it in Spotifast’s themes folder and pick it in Settings → Appearance.');
  box.append(text);

  if (guide) {
    const link = document.createElement('a');
    link.href = guide.href;
    link.className = 'dl-hint-link';
    link.textContent = 'Install guide';
    box.append(link);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'dl-hint-close';
  close.setAttribute('aria-label', 'Close');
  close.textContent = '×';
  box.append(close);

  const hide = () => {
    clearTimeout(timer);
    document.removeEventListener('keydown', onKey);
    box.classList.add('is-leaving');
    setTimeout(() => box.remove(), 200);
    if (current === box) current = null;
  };
  const onKey = (e) => { if (e.key === 'Escape') hide(); };
  close.addEventListener('click', hide);
  document.addEventListener('keydown', onKey);
  // Stay while the pointer or focus is on it.
  let timer = setTimeout(hide, 10000);
  const hold = () => clearTimeout(timer);
  const release = () => { clearTimeout(timer); timer = setTimeout(hide, 4000); };
  box.addEventListener('pointerenter', hold);
  box.addEventListener('pointerleave', release);
  box.addEventListener('focusin', hold);
  box.addEventListener('focusout', release);

  document.body.append(box);
  current = box;
}
