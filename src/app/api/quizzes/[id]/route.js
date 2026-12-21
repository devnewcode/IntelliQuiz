import { NextResponse } from 'next/server'
import dbConnect from '../../../../lib/mongodb'
import Quiz from '../../../../lib/models/Quiz'
import { verifyActiveUser } from '../../../../lib/auth'

export async function PUT(request, context) {
  try {
    const decoded = await verifyActiveUser(request)
    if (!decoded) {
      return NextResponse.json(
        { message: 'Authentication required' },
        { status: 401 }
      )
    }

    if (decoded.role !== 'admin' && decoded.role !== 'superadmin') {
      return NextResponse.json(
        { message: 'Admin access required' },
        { status: 403 }
      )
    }

    await dbConnect()

    const params = await context.params
    const quizId = params?.id

    const body = await request.json()
    const {
      title,
      description,
      category,
      difficulty,
      timeLimit,
      timerEnabled,
      isPublic,
      acceptingResponses,
      quizCode,
      passcode,
      questions
    } = body

    if (!title || !questions || questions.length === 0) {
      return NextResponse.json(
        { message: 'Title and questions are required' },
        { status: 400 }
      )
    }

    const filter = decoded.role === 'superadmin'
      ? { _id: quizId }
      : { _id: quizId, createdBy: decoded.id }

    const updateFields = {
      title,
      description,
      category,
      difficulty,
      timeLimit: timeLimit || 30,
      timerEnabled: timerEnabled !== false,
      isPublic: Boolean(isPublic),
      ...(typeof acceptingResponses === 'boolean'
        ? { acceptingResponses, closedAt: acceptingResponses ? null : new Date() }
        : {}),
      passcode: passcode || '',
      questions
    }

    if (quizCode) {
      const formattedCode = quizCode.trim().toUpperCase()
      const existing = await Quiz.findOne({ quizCode: formattedCode, _id: { $ne: quizId } })
      if (existing) {
        return NextResponse.json(
          { message: `Quiz code "${formattedCode}" is already in use by another quiz.` },
          { status: 409 }
        )
      }
      updateFields.quizCode = formattedCode
    }

    const updatedQuiz = await Quiz.findOneAndUpdate(
      filter,
      { $set: updateFields },
      { new: true, runValidators: true }
    ).populate('createdBy', 'name username')

    if (!updatedQuiz) {
      return NextResponse.json(
        { message: 'Quiz not found or you do not have permission to edit it' },
        { status: 404 }
      )
    }

    return NextResponse.json({
      success: true,
      message: 'Quiz updated successfully!',
      quiz: updatedQuiz
    })
  } catch (error) {
    console.error('Update quiz error:', error)
    return NextResponse.json(
      { message: 'Failed to update quiz' },
      { status: 500 }
    )
  }
}

export async function DELETE(request, context) {
  try {
    const decoded = await verifyActiveUser(request)
    if (!decoded) {
      return NextResponse.json(
        { message: 'Authentication required' },
        { status: 401 }
      )
    }
    
    if (decoded.role !== 'admin' && decoded.role !== 'superadmin') {
      return NextResponse.json(
        { message: 'Admin access required' },
        { status: 403 }
      )
    }

    await dbConnect()

    const params = await context.params
    const quizId = params?.id
    
    // Find and delete the quiz
    const deletedQuiz = decoded.role === 'superadmin'
      ? await Quiz.findOneAndDelete({ _id: quizId })
      : await Quiz.findOneAndDelete({ _id: quizId, createdBy: decoded.id })

    if (!deletedQuiz) {
      return NextResponse.json(
        { message: 'Quiz not found or you do not have permission to delete it' },
        { status: 404 }
      )
    }

    return NextResponse.json({
      success: true,
      message: 'Quiz deleted successfully!'
    })

  } catch (error) {
    console.error('Delete quiz error:', error)
    return NextResponse.json(
      { message: 'Failed to delete quiz' },
      { status: 500 }
    )
  }
}

export async function PATCH(request, context) {
  try {
    const decoded = await verifyActiveUser(request)
    if (!decoded) {
      return NextResponse.json(
        { message: 'Authentication required' },
        { status: 401 }
      )
    }

    if (decoded.role !== 'admin' && decoded.role !== 'superadmin') {
      return NextResponse.json(
        { message: 'Admin access required' },
        { status: 403 }
      )
    }

    await dbConnect()

    const params = await context.params
    const quizId = params?.id
    const { acceptingResponses } = await request.json()

    if (typeof acceptingResponses !== 'boolean') {
      return NextResponse.json(
        { message: 'acceptingResponses boolean is required' },
        { status: 400 }
      )
    }

    const filter = decoded.role === 'superadmin'
      ? { _id: quizId }
      : { _id: quizId, createdBy: decoded.id }

    const updatedQuiz = await Quiz.findOneAndUpdate(
      filter,
      {
        $set: {
          acceptingResponses,
          closedAt: acceptingResponses ? null : new Date()
        }
      },
      { new: true }
    ).populate('createdBy', 'name username')

    if (!updatedQuiz) {
      return NextResponse.json(
        { message: 'Quiz not found or you do not have permission to update it' },
        { status: 404 }
      )
    }

    return NextResponse.json({
      success: true,
      message: acceptingResponses
        ? 'Quiz is now live and accepting responses.'
        : 'Quiz has been closed to new responses.',
      quiz: updatedQuiz
    })
  } catch (error) {
    console.error('Toggle quiz status error:', error)
    return NextResponse.json(
      { message: 'Failed to update quiz status' },
      { status: 500 }
    )
  }
}
