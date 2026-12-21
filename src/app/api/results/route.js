import { NextResponse } from 'next/server'
import dbConnect from '../../../lib/mongodb'
import Result from '../../../lib/models/Result'
import Quiz from '@/lib/models/Quiz'
import { verifyActiveUser } from '../../../lib/auth'
import { gradeQuiz } from '../../../lib/scoring'
import { normalizePhone, isValidPhone, isValidOptionalEmail } from '../../../lib/phone'
import { verifyAttemptToken, isWithinGraceWindow } from '../../../lib/attemptToken'

export async function GET(request) {
  try {
    const decoded = await verifyActiveUser(request)

    if (!decoded) {
      return NextResponse.json(
        { message: 'Authentication required or account inactive' },
        { status: 401 }
      )
    }

    await dbConnect()

    let results
    let adminQuizzes = []

    if (decoded.role === 'superadmin') {
      results = await Result.find({})
        .populate('quiz', 'title quizCode category difficulty isPublic questions')
        .populate('user', 'name username email')
        .sort({ completedAt: -1 })

      adminQuizzes = await Quiz.find({ isActive: true })
        .select('title quizCode category difficulty createdAt isPublic acceptingResponses questions')
        .sort({ createdAt: -1 })

    } else if (decoded.role === 'admin') {
      const adminQuizDocs = await Quiz.find({ createdBy: decoded.id, isActive: true })
        .select('title quizCode category difficulty createdAt isPublic acceptingResponses questions')
        .sort({ createdAt: -1 })

      adminQuizzes = adminQuizDocs
      const adminQuizIds = adminQuizDocs.map(q => q._id)

      results = await Result.find({ quiz: { $in: adminQuizIds } })
        .populate('quiz', 'title quizCode category difficulty isPublic questions')
        .populate('user', 'name username email')
        .sort({ completedAt: -1 })

    } else {
      const studentResults = await Result.find({ user: decoded.id })
        .populate('quiz', 'title quizCode category difficulty isPublic')
        .sort({ completedAt: -1 })

      results = studentResults.map((doc) => {
        const obj = doc.toObject()
        if (obj.quiz?.isPublic === false) {
          return {
            ...obj,
            hideAnswers: true,
            answers: []
          }
        }
        return obj
      })
    }

    return NextResponse.json({
      results,
      quizzes: adminQuizzes
    })
  } catch (error) {
    console.error('Get results error:', error)
    return NextResponse.json(
      { message: 'Failed to fetch results' },
      { status: 500 }
    )
  }
}

export async function POST(request) {
  try {
    const decoded = await verifyActiveUser(request)

    const body = await request.json()
    const { quizId, answers, timeTaken, guestName, guestPhone, guestEmail, attemptToken } = body

    const cleanName = (guestName || '').trim()
    const cleanEmail = (guestEmail || '').trim().toLowerCase()
    const normalizedPhone = guestPhone ? normalizePhone(guestPhone) : ''

    if (!decoded) {
      if (!cleanName) {
        return NextResponse.json({ message: 'Please enter your full name to submit.' }, { status: 400 })
      }
      if (!isValidPhone(guestPhone)) {
        return NextResponse.json({ message: 'Please enter a valid 10-digit phone number to submit.' }, { status: 400 })
      }
      if (!isValidOptionalEmail(cleanEmail)) {
        return NextResponse.json({ message: 'Please enter a valid email address or leave it blank.' }, { status: 400 })
      }
    }

    if (!quizId || !Array.isArray(answers)) {
      return NextResponse.json({ message: 'Missing quiz or answers data' }, { status: 400 })
    }

    await dbConnect()

    // Fetch the REAL quiz (with correctAnswer) — this never leaves the server.
    const quiz = await Quiz.findOne({ _id: quizId, isActive: true })
    if (!quiz) {
      return NextResponse.json({ message: 'Quiz not found' }, { status: 404 })
    }

    const attemptPayload = attemptToken ? verifyAttemptToken(attemptToken) : null
    const matchesUserToken = Boolean(
      attemptPayload &&
      decoded?.id &&
      attemptPayload.userId &&
      String(attemptPayload.userId) === String(decoded.id)
    )
    const matchesGuestToken = Boolean(
      attemptPayload &&
      attemptPayload.guestPhone &&
      (!normalizedPhone || attemptPayload.guestPhone === normalizedPhone)
    )
    const isMatchingAttemptToken = Boolean(
      attemptPayload &&
      String(attemptPayload.quizId) === String(quizId) &&
      (matchesUserToken || matchesGuestToken)
    )

    if (quiz.acceptingResponses === false) {
      const allowedViaGrace = isMatchingAttemptToken && isWithinGraceWindow({ quiz, attemptPayload })
      if (!allowedViaGrace) {
        return NextResponse.json(
          { closed: true, message: 'This quiz is currently closed and no longer accepting responses.' },
          { status: 403 }
        )
      }
    }

    if (!decoded && quiz.passcode && quiz.passcode.trim() !== '' && !isMatchingAttemptToken) {
      return NextResponse.json(
        { message: 'Valid passcode verification is required to submit this quiz.' },
        { status: 403 }
      )
    }

    if (normalizedPhone) {
      const existingByPhone = await Result.findOne({ quiz: quizId, guestPhone: normalizedPhone }).select('_id')
      if (existingByPhone) {
        return NextResponse.json(
          {
            alreadyAttempted: true,
            message: 'You have already submitted this quiz with this phone number.'
          },
          { status: 409 }
        )
      }
    }

    if (decoded?.id && decoded.role === 'student' && quiz.isPublic === false) {
      const existingByUser = await Result.findOne({ quiz: quizId, user: decoded.id }).select('_id')
      if (existingByUser) {
        return NextResponse.json(
          {
            alreadyAttempted: true,
            message: 'You have already submitted this quiz.'
          },
          { status: 409 }
        )
      }
    }

    // All grading logic lives in scoring.js
    const { score, correctCount, totalQuestions, review } = gradeQuiz(quiz.questions, answers)

    const serverTimeTaken = isMatchingAttemptToken
      ? Math.max(1, Math.floor((Date.now() - attemptPayload.startedAt) / 1000))
      : (timeTaken || 0)

    const resultDoc = await Result.create({
      quiz: quizId,
      user: decoded?.id || null,
      answers: review.map((r) => ({
        questionId: r.questionId,
        selectedOption: r.selectedOptionIndex,
        isCorrect: r.isCorrect,
      })),
      score,
      totalQuestions,
      correctAnswers: correctCount,
      timeTaken: serverTimeTaken,
      guestName: cleanName,
      guestPhone: normalizedPhone,
      guestEmail: cleanEmail,
    })

    const hideAnswers = quiz.isPublic === false

    return NextResponse.json({
      success: true,
      message: 'Result saved successfully!',
      result: {
        id: resultDoc._id,
        hideAnswers,
        score,
        correctAnswers: correctCount,
        totalQuestions,
        timeTaken: serverTimeTaken,
        completedAt: resultDoc.completedAt,
        ...(!hideAnswers && decoded ? { review } : {}),
      },
    })
  } catch (error) {
    if (error?.code === 11000) {
      return NextResponse.json(
        {
          alreadyAttempted: true,
          message: 'You have already submitted this quiz with this phone number.'
        },
        { status: 409 }
      )
    }
    console.error('Save result error:', error)
    return NextResponse.json(
      { message: 'Failed to save result' },
      { status: 500 }
    )
  }
}
