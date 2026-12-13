// A list of check results: errors (✕), warnings (!) and passes (✓), each with
// a screen-reader prefix. Text is set with textContent.

/** One list item. `kind` is 'ok', 'warn' or 'error'. */
export function checkItem(kind, text) {
  const li = document.createElement('li');
  li.className = `check check-${kind}`;
  const mark = document.createElement('span');
  mark.className = 'check-mark';
  mark.setAttribute('aria-hidden', 'true');
  mark.textContent = kind === 'ok' ? '✓' : kind === 'warn' ? '!' : '✕';
  const sr = document.createElement('span');
  sr.className = 'sr-only';
  sr.textContent = kind === 'ok' ? 'Passed: ' : kind === 'warn' ? 'Warning: ' : 'Error: ';
  const body = document.createElement('span');
  body.textContent = text;
  li.append(mark, sr, body);
  return li;
}

const where = (p) => (p.path ? `${p.path}: ` : '');

/**
 * Show a validation result ({ errors, warnings }) in `list`: errors, then
 * `okText` when there are none (if given), then warnings.
 */
export function renderChecks(list, { errors = [], warnings = [] }, { okText = '' } = {}) {
  const items = errors.map((e) => checkItem('error', where(e) + e.message));
  if (!errors.length && okText) items.push(checkItem('ok', okText));
  for (const w of warnings) items.push(checkItem('warn', where(w) + w.message));
  list.replaceChildren(...items);
  return items.length;
}
