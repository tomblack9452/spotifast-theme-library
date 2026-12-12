// POST multipart/form-data { name, file } — validate and store a theme as pending.
import { handleUpload } from '../_shared/handlers.js';
import { allowedOrigins, createStore } from '../_shared/store.js';

const store = createStore();
Deno.serve((req) => handleUpload(req, store, { allowedOrigins: allowedOrigins() }));
