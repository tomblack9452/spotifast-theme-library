// POST JSON { id, action: "approve" | "reject" | "delete", note? }.
import { handleManage } from '../_shared/handlers.js';
import { allowedOrigins, createStore } from '../_shared/store.js';

const store = createStore();
Deno.serve((req) => handleManage(req, store, { allowedOrigins: allowedOrigins() }));
