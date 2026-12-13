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

const isContrast = (w) => /^Low contrast:/.test(w.message);

/**
 * Warnings for a list shown next to the contrast panel: the low-contrast
 * ones become a single line pointing at the panel.
 */
export function foldContrast(warnings) {
  const low = warnings.filter(isContrast).length;
  const rest = warnings.filter((w) => !isContrast(w));
  if (!low) return rest;
  return [{ path: '', message: `${low} colour ${low === 1 ? 'pair is' : 'pairs are'} below the contrast target. See Contrast below.` }, ...rest];
}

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
