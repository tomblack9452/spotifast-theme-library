// Checks theme names, descriptions and author names for offensive words.
//
// Plain ES module, copied into supabase/functions/_shared/ by `npm run sync`
// so the upload page and the upload function give the same answer.
//
//   block   slurs and the like: the upload is refused until it's reworded
//   review  swearing, sexual words, links: the upload waits for an admin
//   null    nothing found: the upload goes live straight away
//
// Matching is on whole words after undoing the usual disguises (f.u.c.k,
// fvck, sh1t, fuuuck), so "Scunthorpe" or "cocktail" never match. Horror
// words (blood, gore, kill, demon...) are fine on purpose.

const BLOCK = [
  'nigger', 'nigga', 'nigguh', 'faggot', 'fagot', 'tranny', 'trannie', 'retard', 'retarded', 'spic', 'spick',
  'chink', 'gook', 'kike', 'wetback', 'beaner', 'raghead', 'towelhead', 'sandnigger', 'rape', 'raped', 'raping',
  'rapist', 'rapey', 'pedo', 'paedo', 'pedophile', 'paedophile', 'pedophilia', 'kys',
];

const BLOCK_PHRASES = [
  'kill yourself', 'kill urself', 'go die', 'heil hitler', 'sieg heil', 'white power', 'gas the jews',
  'white pride', 'neck yourself', 'hang yourself',
];

const REVIEW = [
  'fuck', 'fuk', 'fck', 'fvck', 'phuck', 'fuq', 'shit', 'shite', 'bitch', 'biatch', 'bastard', 'dick', 'cock',
  'pussy', 'penis', 'vagina', 'tits', 'titty', 'titties', 'boob', 'boobs', 'porn', 'porno', 'sex', 'sexy',
  'nude', 'nudes', 'naked', 'horny', 'cum', 'slut', 'whore', 'cunt', 'twat', 'wank', 'wanker', 'jizz', 'dildo',
  'anal', 'anus', 'ass', 'arse', 'asshole', 'arsehole', 'nazi', 'hitler', 'kkk', 'coon', 'paki', 'fag', 'dyke',
  'nonce', 'piss', 'bollocks', 'prick', 'milf', 'onlyfans', 'nsfw', 'xxx', 'hentai', 'fetish', 'bdsm',
];

// Stems that are never innocent inside a longer word (motherfucker, bullshit).
const ANYWHERE = ['fuck', 'fvck', 'phuck', 'shit'];
const NOT_ANYWHERE = /^s+h+i+t+a+k+e+s?$/; // shiitake

// Endings that keep a listed word the same word: bitches, dicks, wankers. Slurs
// get only plurals, so "spicy" stays a word about food.
const ENDINGS = ['', 's', 'es', 'er', 'ers', 'ing', 'ed', 'y', 'head', 'heads', 'face', 'hole', 'bag', 'wad'];
const PLURALS = ['', 's', 'es'];

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '|': 'i', '€': 'e' };

function words(text) {
  const plain = String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[0134578@$!|€]/g, (c) => LEET[c]);
  const tokens = plain.split(/[^a-z]+/).filter(Boolean);
  // Letters spaced out or dotted ("f u c k", "f.u.c.k") count as one word.
  const joined = [];
  let run = '';
  for (const t of [...tokens, '..']) {
    if (t.length === 1) run += t;
    else {
      if (run.length > 2) joined.push(run);
      run = '';
    }
  }
  return { tokens: [...tokens, ...joined], phrase: ` ${tokens.join(' ')} ` };
}

// A word as a pattern where each letter may be stretched but not shortened:
// "fuck" matches "fuuuck", "boob" doesn't match "bob".
const stretchy = (w) => w.replace(/(.)\1*/g, (run, c) => `${c}{${run.length},}`);
const wordsRe = (list, endings, anchored = true) => {
  const body = list.flatMap((w) => endings.map((e) => stretchy(w + e))).join('|');
  return new RegExp(anchored ? `^(?:${body})$` : `(?:${body})`);
};
const BLOCK_RE = wordsRe(BLOCK, PLURALS);
const REVIEW_RE = wordsRe(REVIEW, ENDINGS);
const ANYWHERE_RE = wordsRe(ANYWHERE, [''], false);

/**
 * Check one piece of text. Returns null when it's fine, otherwise
 * { level: 'block' | 'review', word } where word is the matched word as written.
 */
export function checkText(text) {
  if (!text) return null;
  const { tokens, phrase } = words(text);
  const blocked = tokens.find((t) => BLOCK_RE.test(t)) || BLOCK_PHRASES.find((p) => phrase.includes(` ${p} `));
  if (blocked) return { level: 'block', word: blocked };
  const flagged = tokens.find((t) => REVIEW_RE.test(t))
    || tokens.find((t) => ANYWHERE_RE.test(t) && !NOT_ANYWHERE.test(t));
  if (flagged) return { level: 'review', word: flagged };
  if (/https?:|www\.|\b[a-z0-9-]+\.(com|net|org|io|xyz|ru|gg|ly|me)\b/i.test(text)) return { level: 'review', word: 'a link' };
  return null;
}

/**
 * Check several labelled fields at once, e.g. { name, description, author }.
 * Returns { level, flags: [{ field, level, word }] } with the worst level, or
 * level null when every field is fine.
 */
export function checkFields(fields) {
  const flags = [];
  for (const [field, text] of Object.entries(fields)) {
    const hit = checkText(text);
    if (hit) flags.push({ field, ...hit });
  }
  const level = flags.some((f) => f.level === 'block') ? 'block' : flags.length ? 'review' : null;
  return { level, flags };
}
