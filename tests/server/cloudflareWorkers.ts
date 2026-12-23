// Stands in for Cloudflare's own module in the tests of server/worker.ts (vite.config.ts, test.alias).
export class DurableObject { constructor(readonly ctx: unknown, readonly env: unknown) {} }
