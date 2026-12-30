export type Inference =
  | { kind: 'pr'; type: 'review' }
  | { kind: 'linear' | 'notion'; type: 'dev' }
  | { kind: 'name'; type: 'dev'; slug: string }

export const slugOf = (value: string): string => value.trim().replace(/\s+/g, '-').toLowerCase()

export function inferTask(value: string): Inference | null {
  const s = value.trim()
  if (!s) return null
  if (/github\.com\/.+\/pull\/\d+/.test(s) || /^#?\d{1,6}$/.test(s)) return { kind: 'pr', type: 'review' }
  if (/linear\.app/.test(s)) return { kind: 'linear', type: 'dev' }
  if (/notion\.(so|site)/.test(s)) return { kind: 'notion', type: 'dev' }
  return { kind: 'name', type: 'dev', slug: slugOf(s) }
}
