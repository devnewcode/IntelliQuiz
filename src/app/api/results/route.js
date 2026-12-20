import { NextResponse } from 'next/server'
import dbConnect from '../../../lib/mongodb'
import Result from '../../../lib/models/Result'
import Quiz from '@/lib/models/Quiz'
import { verifyToken, getTokenFromRequest } from '../../../lib/auth'
import { gradeQuiz } from '../../../lib/scoring'
import { normalizePhone, isValidPhone, isValidOptionalEmail } from '../../../lib/phone'

export async function GET(request) {
  try {
    const token = getTokenFromRequest(request)
    if (!token) {
      return NextResponse.json(
        { message: 'Authentication required' },
        { status: 401 }
      )
    }

    const decoded = verifyToken(token)

    if (!decoded) {
      return NextResponse.json(
        { message: 'Invalid token' },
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
            hideResults: true,
            score: null,
            correctAnswers: null,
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
    const token = getTokenFromRequest(request)
    const decoded = token ? verifyToken(token) : null

    const body = await request.json()
    const { quizId, answers, timeTaken, guestName, guestPhone, guestEmail } = body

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

    if (quiz.acceptingResponses === false) {
      return NextResponse.json(
        { closed: true, message: 'This quiz is currently closed and no longer accepting responses.' },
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
      timeTaken: timeTaken || 0,
      guestName: cleanName,
      guestPhone: normalizedPhone,
      guestEmail: cleanEmail,
    })

    const hideResults = quiz.isPublic === false

    return NextResponse.json({
      success: true,
      message: 'Result saved successfully!',
      result: {
        id: resultDoc._id,
        hideResults,
        totalQuestions,
        timeTaken: timeTaken || 0,
        completedAt: resultDoc.completedAt,
        ...(hideResults
          ? {}
          : {
              score,
              correctAnswers: correctCount,
              ...(decoded ? { review } : {}),
            }),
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
