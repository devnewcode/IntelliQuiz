import jwt from 'jsonwebtoken'

function getSecret() {
  return process.env.JWT_SECRET
}

/**
 * Issues a signed attempt token recording when a participant started a quiz.
 * Used to honor in-progress attempts during the quiz's dynamic duration + grace buffer
 * even after the admin closes the quiz to new entries.
 */
export function signAttemptToken({ quizId, guestPhone = '', userId = '', startedAt = Date.now() }) {
  const secret = getSecret()
  if (!secret) return null

  return jwt.sign(
    {
      purpose: 'quiz_attempt',
      quizId: String(quizId),
      guestPhone: String(guestPhone || ''),
      userId: userId ? String(userId) : '',
      startedAt,
    },
    secret,
    { expiresIn: '6h' }
  )
}

/**
 * Verifies a quiz attempt token and returns its payload or null.
 */
export function verifyAttemptToken(token) {
  const secret = getSecret()
  if (!secret || !token) return null

  try {
    const decoded = jwt.verify(token, secret)
    if (decoded?.purpose !== 'quiz_attempt' || !decoded?.quizId || !decoded?.startedAt) {
      return null
    }
    return decoded
  } catch {
    return null
  }
}

/**
 * Checks whether an in-progress attempt is still within the allowed grace window
 * after a quiz has been closed to new participants.
 */
export function isWithinGraceWindow({ quiz, attemptPayload, now = Date.now() }) {
  if (!attemptPayload || !quiz) return false
  if (String(attemptPayload.quizId) !== String(quiz._id)) return false

  const closedAtMs = quiz.closedAt ? new Date(quiz.closedAt).getTime() : null
  // Allow 5s tolerance for clock skew between issuing token and closing quiz
  if (closedAtMs && attemptPayload.startedAt > closedAtMs + 5000) {
    return false
  }

  if (quiz.timerEnabled && quiz.timeLimit > 0) {
    const maxDurationMs = (quiz.timeLimit * 60 + 120) * 1000 // quiz timeLimit + 2 min network buffer
    return now - attemptPayload.startedAt <= maxDurationMs
  }

  if (closedAtMs) {
    return now - closedAtMs <= 30 * 60 * 1000 // 30 min grace after close for untimed quizzes
  }

  return now - attemptPayload.startedAt <= 60 * 60 * 1000
}
