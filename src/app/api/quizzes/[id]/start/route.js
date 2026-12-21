import { NextResponse } from 'next/server'
import dbConnect from '../../../../../lib/mongodb'
import Quiz from '../../../../../lib/models/Quiz'
import Result from '../../../../../lib/models/Result'
import { verifyActiveUser } from '../../../../../lib/auth'
import { signAttemptToken } from '../../../../../lib/attemptToken'

export async function POST(request, context) {
  try {
    const user = await verifyActiveUser(request)
    if (!user) {
      return NextResponse.json(
        { message: 'Authentication required' },
        { status: 401 }
      )
    }

    await dbConnect()

    const params = await context.params
    const quizId = params?.id

    const quiz = await Quiz.findOne({ _id: quizId, isActive: true }).select('acceptingResponses isPublic')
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

    if (user.role === 'student' && quiz.isPublic === false) {
      const existingAttempt = await Result.findOne({ quiz: quizId, user: user.id }).select('_id')
      if (existingAttempt) {
        return NextResponse.json(
          {
            alreadyAttempted: true,
            message: 'You have already submitted this quiz.'
          },
          { status: 409 }
        )
      }
    }

    const attemptToken = signAttemptToken({
      quizId,
      userId: user.id,
      startedAt: Date.now()
    })

    return NextResponse.json({
      success: true,
      attemptToken
    })
  } catch (error) {
    console.error('Start student quiz attempt error:', error)
    return NextResponse.json(
      { message: 'Failed to start quiz session' },
      { status: 500 }
    )
  }
}
