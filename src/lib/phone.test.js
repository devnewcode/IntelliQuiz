import { normalizePhone, isValidPhone, isValidOptionalEmail } from './phone'

describe('phone helpers', () => {
  test('normalizes spaces, dashes, +91, and leading 0', () => {
    expect(normalizePhone('98765 43210')).toBe('9876543210')
    expect(normalizePhone('+91 98765-43210')).toBe('9876543210')
    expect(normalizePhone('09876543210')).toBe('9876543210')
  })

  test('validates 10 to 15 digit phone numbers', () => {
    expect(isValidPhone('9876543210')).toBe(true)
    expect(isValidPhone('+91 9876543210')).toBe(true)
    expect(isValidPhone('12345')).toBe(false)
    expect(isValidPhone('')).toBe(false)
  })

  test('validates optional email correctly', () => {
    expect(isValidOptionalEmail('')).toBe(true)
    expect(isValidOptionalEmail('   ')).toBe(true)
    expect(isValidOptionalEmail('user@example.com')).toBe(true)
    expect(isValidOptionalEmail('not-an-email')).toBe(false)
  })
})
