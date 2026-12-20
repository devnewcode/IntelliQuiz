import { NextResponse } from 'next/server'
import dbConnect from '../../../../../lib/mongodb'
import Quiz from '../../../../../lib/models/Quiz'
import Result from '../../../../../lib/models/Result'
import { verifyToken, getTokenFromRequest } from '../../../../../lib/auth'

export async function DELETE(request, context) {
  try {
    const token = getTokenFromRequest(request)
    if (!token) {
      return NextResponse.json(
        { message: 'Authentication required' },
        { status: 401 }
      )
    }

    const decoded = verifyToken(token)
    if (!decoded || (decoded.role !== 'admin' && decoded.role !== 'superadmin')) {
      return NextResponse.json(
        { message: 'Admin access required' },
        { status: 403 }
      )
    }

    await dbConnect()

    const params = await context.params
    const quizId = params?.id

    const quizFilter = decoded.role === 'superadmin'
      ? { _id: quizId }
      : { _id: quizId, createdBy: decoded.id }

    const quiz = await Quiz.findOne(quizFilter).select('_id title')
    if (!quiz) {
      return NextResponse.json(
        { message: 'Quiz not found or you do not have permission to reset its results' },
        { status: 404 }
      )
    }

    const deleteRes = await Result.deleteMany({ quiz: quizId })

    return NextResponse.json({
      success: true,
      deletedCount: deleteRes.deletedCount || 0,
      message: `Cleared ${deleteRes.deletedCount || 0} result(s) for "${quiz.title}".`
    })
  } catch (error) {
    console.error('Reset quiz results error:', error)
    return NextResponse.json(
      { message: 'Failed to reset quiz results' },
      { status: 500 }
    )
  }
}
