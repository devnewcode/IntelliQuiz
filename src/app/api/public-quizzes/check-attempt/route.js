import { NextResponse } from 'next/server'
import dbConnect from '../../../../lib/mongodb'
import Quiz from '../../../../lib/models/Quiz'
import Result from '../../../../lib/models/Result'
import { normalizePhone, isValidPhone } from '../../../../lib/phone'
import { signAttemptToken } from '../../../../lib/attemptToken'

export async function POST(request) {
  try {
    const { quizId, guestPhone, passcode } = await request.json()

    if (!quizId) {
      return NextResponse.json({ message: 'Quiz ID is required' }, { status: 400 })
    }

    if (!isValidPhone(guestPhone)) {
      return NextResponse.json(
        { message: 'Please enter a valid 10-digit phone number.' },
        { status: 400 }
      )
    }

    const normalizedPhone = normalizePhone(guestPhone)

    await dbConnect()

    const quiz = await Quiz.findOne({ _id: quizId, isActive: true }).select('acceptingResponses passcode')
    if (!quiz) {
      return NextResponse.json({ message: 'Quiz not found' }, { status: 404 })
    }

    if (quiz.acceptingResponses === false) {
      return NextResponse.json(
        {
          closed: true,
          message: 'This quiz is currently closed and no longer accepting responses.'
        },
        { status: 403 }
      )
    }

    if (quiz.passcode && quiz.passcode.trim() !== '') {
      if ((passcode || '').trim() !== quiz.passcode.trim()) {
        return NextResponse.json(
          {
            invalidPasscode: true,
            message: 'Incorrect passcode for this quiz'
          },
          { status: 403 }
        )
      }
    }

    const existing = await Result.findOne({ quiz: quizId, guestPhone: normalizedPhone })
      .select('_id score correctAnswers totalQuestions completedAt')

    if (existing) {
      return NextResponse.json({
        alreadyAttempted: true,
        message: 'You have already submitted this quiz with this phone number.'
      })
    }

    const attemptToken = signAttemptToken({
      quizId,
      guestPhone: normalizedPhone,
      startedAt: Date.now()
    })

    return NextResponse.json({ alreadyAttempted: false, attemptToken })
  } catch (error) {
    console.error('Check attempt error:', error)
    return NextResponse.json(
      { message: 'Failed to verify attempt status. Please try again.' },
      { status: 500 }
    )
  }
}
