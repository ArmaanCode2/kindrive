/** A part of the game that comes later, in a file of its own: when it does not come it is asked for again every `againMs`, as long as it takes. */
export async function bring<T>(load: () => Promise<T>, againMs: number): Promise<T> {
  for (;;) {
    try { return await load(); } catch { await new Promise((go) => setTimeout(go, againMs)); }
  }
}
