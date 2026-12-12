# Shared edge function code

- `theme-format.js` is a **copy** of `src/js/theme-format.js`, made by
  `npm run build` (or `npm run sync`). Edit the original, never this copy.
  `npm test` fails if the two differ.
- `handlers.js` holds the request logic for both functions, tested in Node by
  `test/functions.test.js`.
- `store.js` is the supabase-js data access used on Supabase.
