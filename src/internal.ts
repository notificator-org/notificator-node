// Внутреннее: не входит в публичный API (в package.json exports открыт только index). Тесты берут из dist/internal.js.

export const internals = {
  /** Пауза перед повтором при waitOnTestRateLimit — подменяется в тестах. */
  sleep: (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Секунды до повтора: поле retryAfter тела, иначе заголовок Retry-After (секунды или HTTP-дата). Нет — undefined.
 */
export function parseRetryAfter(fromBody: unknown, header: string | null, now: number = Date.now()): number | undefined {
  if (typeof fromBody === "number" && Number.isFinite(fromBody) && fromBody >= 0) {
    return Math.ceil(fromBody);
  }
  const h = header?.trim();
  if (!h) return undefined;
  if (/^\d+$/.test(h)) return Number(h);
  const at = Date.parse(h);
  return Number.isNaN(at) ? undefined : Math.max(Math.ceil((at - now) / 1000), 0);
}
