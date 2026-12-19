/**
 * Normalizes a phone number string by stripping non-digit characters
 * and removing common country/trunk prefixes (+91 / leading 0) for 10-digit local numbers.
 * @param {string} raw
 * @returns {string}
 */
export function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2)
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1)
  }
  return digits
}

/**
 * Checks if a phone number has a valid digit length (10 to 15 digits after normalization).
 * @param {string} raw
 * @returns {boolean}
 */
export function isValidPhone(raw) {
  const digits = normalizePhone(raw)
  return digits.length >= 10 && digits.length <= 15
}

/**
 * Checks optional email input: valid when blank or matching standard email format.
 * @param {string} raw
 * @returns {boolean}
 */
export function isValidOptionalEmail(raw) {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return true
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)
}
