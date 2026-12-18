// A fetch that VS Code doesn't wrap: undici, the HTTP client behind Node's own `fetch`, from the
// Node.js project (MIT, no dependencies). Used only when VS Code's fetch stalls, or when the
// learner sets `ponder.network.directConnection` to `always` (see transport.ts).
//
// Its own Agent: Node's built-in fetch and this package share undici's global dispatcher, which
// VS Code may replace. With an Agent of its own, a direct call is exactly what plain Node does.

import { Agent, fetch as undiciFetch } from 'undici';
import type { FetchFn } from './transport';

const agent = new Agent({ connect: { timeout: 10_000 } });

export const directFetch: FetchFn = (input, init) =>
  // undici's Request and Response types are its own; at run time they are the same web API.
  undiciFetch(input as Parameters<typeof undiciFetch>[0], { ...(init as object), dispatcher: agent } as Parameters<typeof undiciFetch>[1]) as unknown as Promise<Response>;
