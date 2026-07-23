/**
 * Small, dependency-free serializers shared by the trusted compiler.
 *
 * AppSpec text is data, never markup or executable source. These helpers make
 * that boundary explicit at each HTML/JSON interpolation point.
 */

const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

const SCRIPT_JSON_ESCAPES: Record<string, string> = {
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
}

/** Escapes an arbitrary value for use as text or an HTML attribute value. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => HTML_ENTITIES[character])
}

/**
 * Serializes data inside a non-executable `application/json` script block.
 * Escaping `<` is essential: it prevents a text value from closing the block.
 */
export function safeJsonForHtml(value: unknown): string {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (character) => SCRIPT_JSON_ESCAPES[character])
}

/** Deterministic JSON for content hashes; object keys are sorted recursively. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(normalizeForStableJson(value))
}

function normalizeForStableJson(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }

  if (Array.isArray(value)) {
    return value.map(normalizeForStableJson)
  }

  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    const sorted: Record<string, unknown> = {}

    for (const key of Object.keys(record).sort()) {
      sorted[key] = normalizeForStableJson(record[key])
    }

    return sorted
  }

  return String(value)
}

/** A synchronous, stable fingerprint intended for provenance rather than cryptography. */
export function stableHash(value: unknown): string {
  const input = stableStringify(value)
  const forwardHash = fnv1a(input)
  const reverseHash = fnv1a([...input].reverse().join(''))
  return `fnv1a-${forwardHash}-${reverseHash}`
}

function fnv1a(input: string): string {
  let hash = 0x811c9dc5

  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }

  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** Byte size used by the artifact budget. */
export function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength
}
