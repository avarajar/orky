// this browser's own choices; a full or private storage keeps nothing and breaks nothing
export const kept = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(`orky.${key}`)
      return raw === null ? fallback : JSON.parse(raw) as T
    } catch {
      return fallback
    }
  },
  set(key: string, value: unknown): void {
    try { localStorage.setItem(`orky.${key}`, JSON.stringify(value)) } catch { /* full or private */ }
  },
}
