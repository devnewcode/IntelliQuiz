import mongoose from 'mongoose'
import dbConnect from '../mongodb'
import Quiz from '../models/Quiz'
import Result from '../models/Result'
import User from '../models/User'
import SourceDocument from '../models/SourceDocument'

function generateQuizCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase()
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function formatQuizCode(quiz) {
  return quiz?.quizCode?.trim() || 'No code assigned'
}

async function findQuizByIdentifier(ownerFilter, identifier) {
  const target = identifier?.trim()
  if (!target) return null

  const byCode = await Quiz.findOne({ ...ownerFilter, quizCode: target.toUpperCase() })
  if (byCode) return byCode

  const safeRegex = new RegExp(escapeRegex(target), 'i')
  return Quiz.findOne({ ...ownerFilter, title: safeRegex })
}

async function requireQuiz(ownerFilter, args) {
  const target = (args.quizTitleOrCode || args.quizCode)?.trim()
  if (!target) return { error: 'Quiz title or code is required.' }
  const quiz = await findQuizByIdentifier(ownerFilter, target)
  if (!quiz) return { error: `Quiz matching "${target}" not found.` }
  return { quiz }
}

function computeQuizQuestionStats(quiz, results) {
  return (quiz.questions || []).map((q, qIndex) => {
    const qId = String(q._id)
    let incorrectCount = 0
    let correctCount = 0

    for (const res of results) {
      const ans =
        res.answers?.find((a) => String(a.questionId) === qId) ||
        res.answers?.[qIndex]
      if (ans) {
        if (ans.isCorrect) correctCount++
        else incorrectCount++
      }
    }

    const answeredCount = correctCount + incorrectCount
    const failureRate = answeredCount > 0 ? Math.round((incorrectCount / answeredCount) * 100) : 0

    return {
      questionNumber: qIndex + 1,
      questionText: q.question,
      failureRatePercent: failureRate,
      correctSubmissions: correctCount,
      incorrectSubmissions: incorrectCount
    }
  })
}

export const functionDeclarations = [
  {
    name: 'getOverviewStats',
    description: 'Fetch high-level platform statistics including total quizzes, active vs inactive count, total student submissions, student user count, and uploaded RAG documents.',
    parameters: {
      type: 'OBJECT',
      properties: {}
    }
  },
  {
    name: 'listQuizzes',
    description: 'List existing quizzes with key details such as title, quiz code, category, difficulty, question count, and active status.',
    parameters: {
      type: 'OBJECT',
      properties: {
        limit: {
          type: 'NUMBER',
          description: 'Maximum number of quizzes to return (default 10).'
        },
        status: {
          type: 'STRING',
          description: 'Filter by status: "all", "active", or "inactive". Default is "all".'
        }
      }
    }
  },
  {
    name: 'getQuizAnalytics',
    description: 'Retrieve aggregate performance analytics across quizzes, including average score, attempt count, pass rate, and high/low scores without exposing individual student identities.',
    parameters: {
      type: 'OBJECT',
      properties: {
        quizTitleOrCode: {
          type: 'STRING',
          description: 'Optional quiz code (e.g. "AB12CD") or title snippet to inspect a specific quiz.'
        }
      }
    }
  },
  {
    name: 'getQuestionDifficultyBreakdown',
    description: 'Analyze question-level error rates to identify which questions and concepts students fail the most. Provide quizTitleOrCode for a specific quiz, or omit it to analyze across ALL quizzes.',
    parameters: {
      type: 'OBJECT',
      properties: {
        quizTitleOrCode: {
          type: 'STRING',
          description: 'Optional 6-character quiz code (e.g. "AB12CD") or quiz title snippet. Omit to analyze failing concepts across all quizzes.'
        }
      }
    }
  },
  {
    name: 'getScoreDistribution',
    description: 'Get anonymous score bracket distributions (e.g., 90-100%, 70-89%, 50-69%, below 50%), pass/fail ratio, and median score for a quiz.',
    parameters: {
      type: 'OBJECT',
      properties: {
        quizTitleOrCode: {
          type: 'STRING',
          description: 'The 6-character code or title of the quiz.'
        }
      },
      required: ['quizTitleOrCode']
    }
  },
  {
    name: 'getRecentResults',
    description: 'Fetch anonymous recent submissions with scores, percentages, and completed dates (PII-stripped).',
    parameters: {
      type: 'OBJECT',
      properties: {
        limit: {
          type: 'NUMBER',
          description: 'Number of recent results to fetch (default 6).'
        }
      }
    }
  },
  {
    name: 'toggleQuizStatus',
    description: 'Activate or deactivate a quiz by its title or quiz code.',
    parameters: {
      type: 'OBJECT',
      properties: {
        quizTitleOrCode: {
          type: 'STRING',
          description: 'The 6-character code or title of the quiz.'
        },
        setActive: {
          type: 'BOOLEAN',
          description: 'True to activate, false to deactivate.'
        }
      },
      required: ['quizTitleOrCode', 'setActive']
    }
  },
  {
    name: 'deleteQuiz',
    description: 'Permanently delete a quiz. Requires explicit confirmation (confirmed: true) to execute, otherwise asks for verification first.',
    parameters: {
      type: 'OBJECT',
      properties: {
        quizTitleOrCode: {
          type: 'STRING',
          description: 'The 6-character code or title of the quiz to delete.'
        },
        confirmed: {
          type: 'BOOLEAN',
          description: 'Must be true to permanently execute deletion. False or omitted will return a confirmation prompt.'
        }
      },
      required: ['quizTitleOrCode']
    }
  },
  {
    name: 'updateQuizDetails',
    description: 'Update metadata for an existing quiz (title, category, difficulty, timeLimit, isPublic).',
    parameters: {
      type: 'OBJECT',
      properties: {
        quizTitleOrCode: {
          type: 'STRING',
          description: 'The 6-character code or title of the quiz to modify.'
        },
        title: {
          type: 'STRING',
          description: 'New title for the quiz.'
        },
        category: {
          type: 'STRING',
          description: 'New category for the quiz.'
        },
        difficulty: {
          type: 'STRING',
          description: 'New difficulty: "easy", "medium", or "hard".'
        },
        timeLimit: {
          type: 'NUMBER',
          description: 'Time limit in minutes (1 to 300).'
        },
        isPublic: {
          type: 'BOOLEAN',
          description: 'True to make public, false to keep private.'
        }
      },
      required: ['quizTitleOrCode']
    }
  },
  {
    name: 'getQuizQuestions',
    description: 'Inspect all questions, options, and correct answers for a quiz (by title or code). Useful before editing or fixing a question.',
    parameters: {
      type: 'OBJECT',
      properties: {
        quizTitleOrCode: {
          type: 'STRING',
          description: 'The 6-character code or title of the quiz.'
        }
      },
      required: ['quizTitleOrCode']
    }
  },
  {
    name: 'addQuestionToQuiz',
    description: 'Add a new multiple-choice question to an existing quiz.',
    parameters: {
      type: 'OBJECT',
      properties: {
        quizTitleOrCode: {
          type: 'STRING',
          description: 'The 6-character code or title of the quiz.'
        },
        question: {
          type: 'STRING',
          description: 'The question text.'
        },
        options: {
          type: 'ARRAY',
          description: 'Array of exactly 4 option strings.',
          items: { type: 'STRING' }
        },
        correctAnswer: {
          type: 'NUMBER',
          description: 'Zero-based index of correct option (0, 1, 2, or 3).'
        }
      },
      required: ['quizTitleOrCode', 'question', 'options', 'correctAnswer']
    }
  },
  {
    name: 'updateQuestionInQuiz',
    description: 'Edit or rewrite an existing question in a quiz by its 1-based question number. Only provided fields (question, options, correctAnswer) are updated.',
    parameters: {
      type: 'OBJECT',
      properties: {
        quizTitleOrCode: {
          type: 'STRING',
          description: 'The 6-character code or title of the quiz.'
        },
        questionNumber: {
          type: 'NUMBER',
          description: '1-based question number (e.g. 1 for first question, 2 for second).'
        },
        question: {
          type: 'STRING',
          description: 'Updated question text.'
        },
        options: {
          type: 'ARRAY',
          description: 'Updated array of exactly 4 option strings.',
          items: { type: 'STRING' }
        },
        correctAnswer: {
          type: 'NUMBER',
          description: 'Updated zero-based index of the correct option (0, 1, 2, or 3).'
        }
      },
      required: ['quizTitleOrCode', 'questionNumber']
    }
  },
  {
    name: 'removeQuestionFromQuiz',
    description: 'Remove a specific question by its 1-based question number from an existing quiz. Requires confirmation (confirmed: true) to permanently delete.',
    parameters: {
      type: 'OBJECT',
      properties: {
        quizTitleOrCode: {
          type: 'STRING',
          description: 'The 6-character code or title of the quiz.'
        },
        questionNumber: {
          type: 'NUMBER',
          description: '1-based question number (e.g. 1 for first question, 2 for second).'
        },
        confirmed: {
          type: 'BOOLEAN',
          description: 'Must be true to permanently remove the question. False asks for confirmation.'
        }
      },
      required: ['quizTitleOrCode', 'questionNumber']
    }
  },
  {
    name: 'createQuizDraft',
    description: 'Create and persist a new multiple-choice quiz directly into the database.',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: {
          type: 'STRING',
          description: 'Title of the quiz.'
        },
        category: {
          type: 'STRING',
          description: 'Category or subject (e.g. Science, JavaScript, History).'
        },
        difficulty: {
          type: 'STRING',
          description: 'Difficulty level: "easy", "medium", or "hard".'
        },
        questions: {
          type: 'ARRAY',
          description: 'Array of question objects with question, 4 options, and correctAnswer index (0-3).',
          items: {
            type: 'OBJECT',
            properties: {
              question: { type: 'STRING' },
              options: {
                type: 'ARRAY',
                items: { type: 'STRING' }
              },
              correctAnswer: { type: 'NUMBER' }
            },
            required: ['question', 'options', 'correctAnswer']
          }
        }
      },
      required: ['title', 'questions']
    }
  },
  {
    name: 'getDocumentStats',
    description: 'List uploaded RAG knowledge documents, file types, chunk counts, and indexing status.',
    parameters: {
      type: 'OBJECT',
      properties: {}
    }
  }
]

export async function executeTool(name, args, { userId, role }) {
  await dbConnect()

  const isSuper = role === 'superadmin'
  const ownerFilter = isSuper ? {} : { createdBy: userId }

  switch (name) {
    case 'getOverviewStats': {
      const [totalQuizzes, activeQuizzes, totalResults, studentUsers, totalDocs] = await Promise.all([
        Quiz.countDocuments(ownerFilter),
        Quiz.countDocuments({ ...ownerFilter, isActive: true }),
        Result.countDocuments({}),
        User.countDocuments({ role: 'student' }),
        SourceDocument.countDocuments(isSuper ? {} : { uploadedBy: userId })
      ])

      const recentAttempts = await Result.find({})
        .sort({ completedAt: -1 })
        .limit(50)
        .select('score')

      const avgScore = recentAttempts.length > 0
        ? Math.round((recentAttempts.reduce((sum, r) => sum + (r.score || 0), 0) / recentAttempts.length) * 10) / 10
        : 0

      return {
        totalQuizzes,
        activeQuizzes,
        inactiveQuizzes: totalQuizzes - activeQuizzes,
        totalStudentAttempts: totalResults,
        totalRegisteredStudents: studentUsers,
        totalKnowledgeDocs: totalDocs,
        recentAverageScorePercent: avgScore
      }
    }

    case 'listQuizzes': {
      const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 25)
      const query = { ...ownerFilter }

      if (args.status === 'active') query.isActive = true
      if (args.status === 'inactive') query.isActive = false

      const quizzes = await Quiz.find(query)
        .sort({ createdAt: -1 })
        .limit(limit)
        .select('title quizCode category difficulty isActive isPublic questions timeLimit createdAt')

      return {
        count: quizzes.length,
        quizzes: quizzes.map((q) => ({
          title: q.title,
          quizCode: formatQuizCode(q),
          category: q.category,
          difficulty: q.difficulty,
          timeLimit: q.timeLimit,
          isActive: q.isActive,
          isPublic: q.isPublic,
          questionCount: q.questions?.length || 0,
          createdAt: q.createdAt?.toISOString().split('T')[0]
        }))
      }
    }

    case 'getQuizAnalytics': {
      const target = args.quizTitleOrCode?.trim()

      if (target) {
        const quiz = await findQuizByIdentifier(ownerFilter, target)

        if (!quiz) {
          return { error: `No quiz found matching "${target}".` }
        }

        const results = await Result.find({ quiz: quiz._id }).select('score timeTaken completedAt')

        if (results.length === 0) {
          return {
            title: quiz.title,
            quizCode: formatQuizCode(quiz),
            totalAttempts: 0,
            message: 'No student submissions recorded for this quiz yet.'
          }
        }

        const scores = results.map((r) => r.score || 0)
        const avg = Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10
        const passedCount = scores.filter((s) => s >= 50).length

        return {
          title: quiz.title,
          quizCode: formatQuizCode(quiz),
          totalAttempts: results.length,
          averageScorePercent: avg,
          highestScorePercent: Math.max(...scores),
          lowestScorePercent: Math.min(...scores),
          passRatePercent: Math.round((passedCount / results.length) * 100),
          averageTimeSeconds: Math.round(results.reduce((s, r) => s + (r.timeTaken || 0), 0) / results.length)
        }
      }

      // Aggregate metrics across quizzes
      const aggregate = await Result.aggregate([
        {
          $group: {
            _id: '$quiz',
            attemptCount: { $sum: 1 },
            avgScore: { $avg: '$score' },
            maxScore: { $max: '$score' }
          }
        },
        { $sort: { attemptCount: -1 } },
        { $limit: 6 },
        {
          $lookup: {
            from: 'quizzes',
            localField: '_id',
            foreignField: '_id',
            as: 'quizData'
          }
        },
        { $unwind: '$quizData' },
        {
          $project: {
            title: '$quizData.title',
            quizCode: '$quizData.quizCode',
            attemptCount: 1,
            avgScore: { $round: ['$avgScore', 1] },
            maxScore: 1
          }
        }
      ])

      return {
        topQuizzesByAttempts: aggregate
      }
    }

    case 'getQuestionDifficultyBreakdown': {
      const target = (args.quizTitleOrCode || args.quizCode)?.trim()

      if (target) {
        const quiz = await findQuizByIdentifier(ownerFilter, target)
        if (!quiz) return { error: `Quiz matching "${target}" not found.` }

        const results = await Result.find({ quiz: quiz._id }).select('answers')
        if (results.length === 0) {
          return {
            quizTitle: quiz.title,
            quizCode: formatQuizCode(quiz),
            totalAttempts: 0,
            message: 'No student submissions recorded yet to analyze question difficulty.'
          }
        }

        const questionStats = computeQuizQuestionStats(quiz, results)
        questionStats.sort((a, b) => b.failureRatePercent - a.failureRatePercent)

        return {
          quizTitle: quiz.title,
          quizCode: formatQuizCode(quiz),
          totalAttempts: results.length,
          hardestQuestions: questionStats.slice(0, 5),
          allQuestions: questionStats
        }
      }

      const quizzes = await Quiz.find(ownerFilter).select('title quizCode category questions')
      if (quizzes.length === 0) {
        return { message: 'No quizzes found.' }
      }

      const quizIds = quizzes.map((q) => q._id)
      const allResults = await Result.find({ quiz: { $in: quizIds } }).select('quiz answers')
      if (allResults.length === 0) {
        return {
          quizzesAnalyzed: quizzes.length,
          totalAttempts: 0,
          message: 'No student submissions recorded across any quiz yet.'
        }
      }

      const resultsByQuiz = new Map()
      for (const r of allResults) {
        const key = String(r.quiz)
        if (!resultsByQuiz.has(key)) resultsByQuiz.set(key, [])
        resultsByQuiz.get(key).push(r)
      }

      const combinedStats = []
      for (const quiz of quizzes) {
        const quizResults = resultsByQuiz.get(String(quiz._id)) || []
        if (quizResults.length === 0) continue

        const stats = computeQuizQuestionStats(quiz, quizResults)
        for (const s of stats) {
          if (s.correctSubmissions + s.incorrectSubmissions > 0) {
            combinedStats.push({
              quizTitle: quiz.title,
              quizCode: formatQuizCode(quiz),
              category: quiz.category,
              totalQuizAttempts: quizResults.length,
              ...s
            })
          }
        }
      }

      combinedStats.sort((a, b) => b.failureRatePercent - a.failureRatePercent)

      return {
        quizzesWithSubmissions: resultsByQuiz.size,
        totalSubmissionsAnalyzed: allResults.length,
        hardestQuestionsAcrossAllQuizzes: combinedStats.slice(0, 10)
      }
    }

    case 'getScoreDistribution': {
      const target = (args.quizTitleOrCode || args.quizCode)?.trim()
      if (!target) return { error: 'Quiz title or code is required.' }

      const quiz = await findQuizByIdentifier(ownerFilter, target)
      if (!quiz) return { error: `Quiz matching "${target}" not found.` }

      const results = await Result.find({ quiz: quiz._id }).select('score')
      if (results.length === 0) {
        return {
          quizTitle: quiz.title,
          quizCode: formatQuizCode(quiz),
          totalAttempts: 0,
          message: 'No submissions yet for score distribution analysis.'
        }
      }

      const scores = results.map((r) => r.score || 0).sort((a, b) => a - b)
      const median = scores[Math.floor(scores.length / 2)]

      const brackets = {
        '90% - 100% (Excellent)': scores.filter((s) => s >= 90).length,
        '70% - 89% (Good)': scores.filter((s) => s >= 70 && s < 90).length,
        '50% - 69% (Average)': scores.filter((s) => s >= 50 && s < 70).length,
        'Below 50% (Needs Improvement)': scores.filter((s) => s < 50).length
      }

      return {
        quizTitle: quiz.title,
        quizCode: formatQuizCode(quiz),
        totalAttempts: scores.length,
        medianScorePercent: median,
        passCount: scores.filter((s) => s >= 50).length,
        failCount: scores.filter((s) => s < 50).length,
        scoreBrackets: brackets
      }
    }

    case 'getRecentResults': {
      const limit = Math.min(Math.max(Number(args.limit) || 6, 1), 20)
      const results = await Result.find({})
        .populate('quiz', 'title quizCode')
        .sort({ completedAt: -1 })
        .limit(limit)

      return {
        recentResults: results.map((r, i) => ({
          attemptId: `Attempt #${i + 1}`,
          quizTitle: r.quiz?.title || 'Deleted Quiz',
          quizCode: r.quiz?.quizCode || 'N/A',
          score: `${r.correctAnswers}/${r.totalQuestions} (${r.score}%)`,
          timeTakenSeconds: r.timeTaken || 0,
          date: r.completedAt?.toISOString().split('T')[0]
        }))
      }
    }

    case 'toggleQuizStatus': {
      const lookup = await requireQuiz(ownerFilter, args)
      if (lookup.error) return lookup
      const { quiz } = lookup

      quiz.isActive = Boolean(args.setActive)
      await quiz.save()

      return {
        success: true,
        message: `Quiz "${quiz.title}" (${formatQuizCode(quiz)}) is now ${quiz.isActive ? 'ACTIVE' : 'INACTIVE'}.`
      }
    }

    case 'deleteQuiz': {
      const lookup = await requireQuiz(ownerFilter, args)
      if (lookup.error) return lookup
      const { quiz } = lookup

      // Check confirmation guardrail
      if (!args.confirmed) {
        const attemptCount = await Result.countDocuments({ quiz: quiz._id })
        return {
          requiresConfirmation: true,
          action: 'confirmDeleteQuiz',
          quizTitle: quiz.title,
          quizCode: formatQuizCode(quiz),
          questionCount: quiz.questions?.length || 0,
          attemptCount,
          message: `Warning: You are about to permanently delete "${quiz.title}" (${formatQuizCode(quiz)}) with ${quiz.questions?.length || 0} questions and ${attemptCount} student attempts.`
        }
      }

      await Result.deleteMany({ quiz: quiz._id })
      await Quiz.deleteOne({ _id: quiz._id })

      return {
        success: true,
        deleted: true,
        quizCode: formatQuizCode(quiz),
        message: `Quiz "${quiz.title}" (${formatQuizCode(quiz)}) and its associated results have been permanently deleted.`
      }
    }

    case 'updateQuizDetails': {
      const lookup = await requireQuiz(ownerFilter, args)
      if (lookup.error) return lookup
      const { quiz } = lookup

      const updated = []
      if (args.title?.trim()) {
        quiz.title = args.title.trim()
        updated.push(`title: "${quiz.title}"`)
      }
      if (args.category?.trim()) {
        quiz.category = args.category.trim()
        updated.push(`category: "${quiz.category}"`)
      }
      if (['easy', 'medium', 'hard'].includes(args.difficulty?.toLowerCase())) {
        quiz.difficulty = args.difficulty.toLowerCase()
        updated.push(`difficulty: "${quiz.difficulty}"`)
      }
      if (typeof args.timeLimit === 'number' && args.timeLimit >= 1 && args.timeLimit <= 300) {
        quiz.timeLimit = args.timeLimit
        updated.push(`timeLimit: ${quiz.timeLimit} mins`)
      }
      if (typeof args.isPublic === 'boolean') {
        quiz.isPublic = args.isPublic
        updated.push(`public: ${quiz.isPublic}`)
      }

      if (updated.length === 0) {
        return { message: 'No valid update fields were provided.' }
      }

      await quiz.save()

      return {
        success: true,
        quizCode: formatQuizCode(quiz),
        title: quiz.title,
        message: `Quiz "${quiz.title}" updated: ${updated.join(', ')}.`
      }
    }

    case 'getQuizQuestions': {
      const lookup = await requireQuiz(ownerFilter, args)
      if (lookup.error) return lookup
      const { quiz } = lookup

      return {
        quizTitle: quiz.title,
        quizCode: formatQuizCode(quiz),
        totalQuestions: quiz.questions?.length || 0,
        questions: (quiz.questions || []).map((q, idx) => ({
          questionNumber: idx + 1,
          question: q.question,
          options: q.options,
          correctAnswerIndex: q.correctAnswer,
          correctAnswerText: q.options?.[q.correctAnswer] ?? 'Unknown'
        }))
      }
    }

    case 'addQuestionToQuiz': {
      const lookup = await requireQuiz(ownerFilter, args)
      if (lookup.error) return lookup
      const { quiz } = lookup

      if (!args.question || !Array.isArray(args.options) || args.options.length !== 4) {
        return { error: 'A question string and an array of exactly 4 options are required.' }
      }

      const newQ = {
        question: args.question.trim(),
        options: args.options.map((o) => String(o).trim()),
        correctAnswer: typeof args.correctAnswer === 'number' && args.correctAnswer >= 0 && args.correctAnswer <= 3
          ? args.correctAnswer
          : 0
      }

      quiz.questions.push(newQ)
      await quiz.save()

      return {
        success: true,
        quizCode: formatQuizCode(quiz),
        quizTitle: quiz.title,
        totalQuestions: quiz.questions.length,
        message: `Added question "${newQ.question}" to "${quiz.title}". Quiz now has ${quiz.questions.length} questions.`
      }
    }

    case 'updateQuestionInQuiz': {
      const lookup = await requireQuiz(ownerFilter, args)
      if (lookup.error) return lookup
      const { quiz } = lookup

      const qNum = Number(args.questionNumber)
      if (isNaN(qNum) || qNum < 1 || qNum > quiz.questions.length) {
        return { error: `Invalid question number. Quiz "${quiz.title}" has ${quiz.questions.length} questions.` }
      }

      const targetQ = quiz.questions[qNum - 1]
      const updatedFields = []

      if (typeof args.question === 'string' && args.question.trim()) {
        targetQ.question = args.question.trim()
        updatedFields.push('question text')
      }

      if (Array.isArray(args.options)) {
        const cleanedOptions = args.options.map((o) => String(o).trim()).filter(Boolean)
        if (cleanedOptions.length !== 4) {
          return { error: 'Options must be an array of exactly 4 non-empty strings.' }
        }
        targetQ.options = cleanedOptions
        updatedFields.push('options')
      }

      if (typeof args.correctAnswer === 'number') {
        if (!Number.isInteger(args.correctAnswer) || args.correctAnswer < 0 || args.correctAnswer > 3) {
          return { error: 'correctAnswer must be an integer between 0 and 3.' }
        }
        targetQ.correctAnswer = args.correctAnswer
        updatedFields.push('correctAnswer')
      }

      if (updatedFields.length === 0) {
        return { error: 'Provide at least one field to update (question, options, or correctAnswer).' }
      }

      await quiz.save()

      return {
        success: true,
        quizCode: formatQuizCode(quiz),
        quizTitle: quiz.title,
        questionNumber: qNum,
        updatedQuestion: {
          question: targetQ.question,
          options: targetQ.options,
          correctAnswerIndex: targetQ.correctAnswer,
          correctAnswerText: targetQ.options?.[targetQ.correctAnswer]
        },
        message: `Updated ${updatedFields.join(', ')} for question ${qNum} in "${quiz.title}".`
      }
    }

    case 'removeQuestionFromQuiz': {
      const lookup = await requireQuiz(ownerFilter, args)
      if (lookup.error) return lookup
      const { quiz } = lookup

      const qNum = Number(args.questionNumber)
      if (isNaN(qNum) || qNum < 1 || qNum > quiz.questions.length) {
        return { error: `Invalid question number. Quiz "${quiz.title}" has ${quiz.questions.length} questions.` }
      }

      const targetQ = quiz.questions[qNum - 1]

      if (!args.confirmed) {
        return {
          requiresConfirmation: true,
          action: 'confirmRemoveQuestion',
          quizTitle: quiz.title,
          quizCode: formatQuizCode(quiz),
          questionNumber: qNum,
          questionText: targetQ.question,
          message: `Warning: You are about to remove question ${qNum} ("${targetQ.question}") from "${quiz.title}".`
        }
      }

      quiz.questions.splice(qNum - 1, 1)
      await quiz.save()

      return {
        success: true,
        quizCode: formatQuizCode(quiz),
        quizTitle: quiz.title,
        totalQuestionsRemaining: quiz.questions.length,
        message: `Question ${qNum} was removed from "${quiz.title}". ${quiz.questions.length} questions remain.`
      }
    }

    case 'createQuizDraft': {
      const { title, category, difficulty, questions } = args
      if (!title || !Array.isArray(questions) || questions.length === 0) {
        return { error: 'Title and at least one question are required.' }
      }

      let code = generateQuizCode()
      let exists = await Quiz.findOne({ quizCode: code })
      while (exists) {
        code = generateQuizCode()
        exists = await Quiz.findOne({ quizCode: code })
      }

      const formattedQuestions = questions.map((q) => ({
        question: q.question,
        options: Array.isArray(q.options) && q.options.length === 4
          ? q.options
          : ['Option A', 'Option B', 'Option C', 'Option D'],
        correctAnswer: typeof q.correctAnswer === 'number' && q.correctAnswer >= 0 && q.correctAnswer <= 3
          ? q.correctAnswer
          : 0
      }))

      // Strip any accidental code prefix like [AB12CD] or AB12CD - from title
      let cleanTitle = title.trim()
        .replace(/^(\[[A-Z0-9_-]+\]|[A-Z0-9]{4,8}\s*[:-]\s*)/i, '')
        .trim()
      if (!cleanTitle) cleanTitle = title.trim()

      const created = await Quiz.create({
        title: cleanTitle,
        category: category?.trim() || 'General',
        difficulty: ['easy', 'medium', 'hard'].includes(difficulty?.toLowerCase())
          ? difficulty.toLowerCase()
          : 'medium',
        questions: formattedQuestions,
        quizCode: code,
        createdBy: userId,
        isActive: true,
        isPublic: false
      })

      return {
        success: true,
        action: 'quizCreated',
        quizId: created._id.toString(),
        quizCode: created.quizCode,
        title: created.title,
        category: created.category,
        difficulty: created.difficulty,
        questionCount: formattedQuestions.length,
        message: `Quiz "${created.title}" was created successfully with code ${created.quizCode}.`
      }
    }

    case 'getDocumentStats': {
      const docs = await SourceDocument.find(isSuper ? {} : { uploadedBy: userId })
        .sort({ createdAt: -1 })
        .select('fileName fileType chunkCount status createdAt')

      return {
        totalDocuments: docs.length,
        documents: docs.map((d) => ({
          fileName: d.fileName,
          fileType: d.fileType,
          chunks: d.chunkCount,
          status: d.status,
          uploadedAt: d.createdAt?.toISOString().split('T')[0]
        }))
      }
    }

    default:
      return { error: `Tool "${name}" is not implemented.` }
  }
}
