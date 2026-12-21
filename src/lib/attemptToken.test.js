import { signAttemptToken, verifyAttemptToken, isWithinGraceWindow } from './attemptToken'

describe('attemptToken & grace window', () => {
  const quizTimed = {
    _id: 'quiz123',
    timerEnabled: true,
    timeLimit: 20, // 20 mins
    closedAt: new Date('2026-12-21T16:30:00Z'),
  }

  test('signs and verifies an attempt token', () => {
    const startedAt = new Date('2026-12-21T16:20:00Z').getTime()
    const token = signAttemptToken({ quizId: 'quiz123', guestPhone: '9876543210', startedAt })
    const decoded = verifyAttemptToken(token)

    expect(decoded).not.toBeNull()
    expect(decoded.quizId).toBe('quiz123')
    expect(decoded.guestPhone).toBe('9876543210')
    expect(decoded.startedAt).toBe(startedAt)
  })

  test('signs and verifies an attempt token for a registered userId', () => {
    const startedAt = new Date('2026-12-21T16:20:00Z').getTime()
    const token = signAttemptToken({ quizId: 'quiz123', userId: 'user456', startedAt })
    const decoded = verifyAttemptToken(token)

    expect(decoded).not.toBeNull()
    expect(decoded.quizId).toBe('quiz123')
    expect(decoded.userId).toBe('user456')
    expect(decoded.startedAt).toBe(startedAt)
  })

  test('allows submission after quiz closed if started before close and within timeLimit + 2m buffer', () => {
    const startedAt = new Date('2026-12-21T16:20:00Z').getTime() // 9:50 PM
    const submitAt = new Date('2026-12-21T16:41:00Z').getTime() // 10:11 PM (21m elapsed, within 20m + 2m)
    expect(
      isWithinGraceWindow({
        quiz: quizTimed,
        attemptPayload: { quizId: 'quiz123', startedAt },
        now: submitAt,
      })
    ).toBe(true)
  })

  test('rejects submission after timeLimit + 2m buffer expires', () => {
    const startedAt = new Date('2026-12-21T16:20:00Z').getTime()
    const submitLate = new Date('2026-12-21T16:45:00Z').getTime() // 25m elapsed (> 22m)
    expect(
      isWithinGraceWindow({
        quiz: quizTimed,
        attemptPayload: { quizId: 'quiz123', startedAt },
        now: submitLate,
      })
    ).toBe(false)
  })

  test('rejects token started after quiz closedAt', () => {
    const startedAfterClose = new Date('2026-12-21T16:31:00Z').getTime()
    const submitAt = new Date('2026-12-21T16:35:00Z').getTime()
    expect(
      isWithinGraceWindow({
        quiz: quizTimed,
        attemptPayload: { quizId: 'quiz123', startedAt: startedAfterClose },
        now: submitAt,
      })
    ).toBe(false)
  })
})
