import { NextResponse } from 'next/server'
import { GoogleGenAI } from '@google/genai'
import { verifyToken, getTokenFromRequest } from '../../../../lib/auth'
import { functionDeclarations, executeTool } from '../../../../lib/agent/adminTools'

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'

const SYSTEM_INSTRUCTION = `You are AiAssist, the AI assistant integrated into the IntelliQuiz admin dashboard.
You help administrators manage quizzes, inspect real-time platform statistics, analyze student failure rates, and perform quiz maintenance.

PRIVACY-FIRST ARCHITECTURE:
- All student performance data is strictly aggregated and anonymized to protect student privacy.
- You do NOT look up or output individual student names, usernames, or emails.
- When asked about performance, focus on macro trends: question difficulty breakdowns, error rates, score distribution brackets, and pass/fail ratios.

QUIZ CREATION RULES:
- When creating a quiz with createQuizDraft, provide ONLY the clean topic/title (e.g. "Web Development Basics" or "React Hooks").
- NEVER prepend or append the quiz code, random letters, IDs, or brackets (e.g. DO NOT write "WD101 - Web Dev" or "[WD101] Web Dev"). The system generates and attaches the quiz code independently.

HUMAN-IN-THE-LOOP (SAFETY CONFIRMATION):
- Destructive actions (deleteQuiz, removeQuestionFromQuiz) must NEVER be performed silently.
- If the user asks to delete a quiz or remove a question, call the tool first with confirmed: false. The tool will return a confirmation prompt with affected counts.
- Explain the warning clearly to the user.
- Only call the tool with confirmed: true when the user clearly says "confirm", "yes", or clicks the confirmation button.

AVAILABLE TOOLS:
- getOverviewStats: High-level platform counts and submission aggregates.
- listQuizzes: Filter and inspect existing quizzes (title, code, questions count, timer, visibility).
- getQuizAnalytics: Pass rates, attempt counts, and score averages per quiz (by title or code) or overall.
- getQuestionDifficultyBreakdown: Pinpoints which specific questions/concepts had the highest student error rate (for one quiz by title or code, or across all quizzes when omitted).
- getScoreDistribution: Score brackets (90-100%, 70-89%, 50-69%, <50%) and pass/fail numbers (by title or code).
- getRecentResults: Anonymous recent submission timestamps and scores.
- toggleQuizStatus: Activate or deactivate a quiz.
- deleteQuiz: Delete a quiz (guarded by confirmation).
- updateQuizDetails: Modify title, difficulty, timeLimit, or public status.
- getQuizQuestions: Inspect all questions, options, and correct answers inside a quiz.
- addQuestionToQuiz: Add a new multiple-choice question to an existing quiz.
- updateQuestionInQuiz: Edit or rewrite an existing question's text, options, or correct answer.
- removeQuestionFromQuiz: Remove a question by number (guarded by confirmation).
- createQuizDraft: Create and persist a new quiz with questions into MongoDB.
- getDocumentStats: List uploaded RAG knowledge files.

Guidelines:
- Maintain conversational context across multiple turns.
- If a quiz has "No code assigned" for quizCode, NEVER invent or guess a quiz code—refer to it by its exact title and pass the title to analytics tools.
- Provide clear, professional answers with concise bullet points or markdown tables.
- Never output raw tool function names or schemas.`

export async function POST(request) {
  try {
    const token = getTokenFromRequest(request)
    if (!token) {
      return NextResponse.json({ message: 'Authentication required' }, { status: 401 })
    }

    const decoded = verifyToken(token)
    if (!decoded || (decoded.role !== 'admin' && decoded.role !== 'superadmin')) {
      return NextResponse.json({ message: 'Admin privileges required' }, { status: 403 })
    }

    const { message, history } = await request.json()
    if (!message || typeof message !== 'string' || !message.trim()) {
      return NextResponse.json({ message: 'Prompt message is required' }, { status: 400 })
    }

    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json(
        { message: 'Gemini API key is not configured on the server.' },
        { status: 500 }
      )
    }

    const formattedHistory = Array.isArray(history)
      ? history
          .filter((h) => (h.role === 'user' || h.role === 'model') && h.text && typeof h.text === 'string')
          .map((h) => ({
            role: h.role,
            parts: [{ text: h.text }]
          }))
          .slice(-14)
      : []

    const chat = ai.chats.create({
      model: GEMINI_MODEL,
      history: formattedHistory,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        tools: [{ functionDeclarations }]
      }
    })

    let response = await chat.sendMessage({ message: message.trim() })

    const toolsUsed = []
    let actionCard = null
    let loopCount = 0
    const MAX_TOOL_ROUNDS = 8

    while (response.functionCalls && response.functionCalls.length > 0 && loopCount < MAX_TOOL_ROUNDS) {
      loopCount++
      const functionResponses = []

      for (const call of response.functionCalls) {
        toolsUsed.push({ name: call.name, args: call.args })

        let toolOutput
        try {
          toolOutput = await executeTool(call.name, call.args || {}, {
            userId: decoded.id,
            role: decoded.role
          })

          if (toolOutput?.action === 'confirmDeleteQuiz') {
            actionCard = {
              type: 'confirmDelete',
              quizCode: toolOutput.quizCode,
              quizTitle: toolOutput.quizTitle,
              questionCount: toolOutput.questionCount,
              attemptCount: toolOutput.attemptCount,
              message: toolOutput.message
            }
          } else if (toolOutput?.action === 'confirmRemoveQuestion') {
            actionCard = {
              type: 'confirmRemoveQuestion',
              quizCode: toolOutput.quizCode,
              quizTitle: toolOutput.quizTitle,
              questionNumber: toolOutput.questionNumber,
              questionText: toolOutput.questionText,
              message: toolOutput.message
            }
          } else if (toolOutput?.action === 'quizCreated') {
            actionCard = {
              type: 'quizCreated',
              title: toolOutput.title,
              quizCode: toolOutput.quizCode,
              category: toolOutput.category,
              difficulty: toolOutput.difficulty,
              questionCount: toolOutput.questionCount
            }
          }
        } catch (err) {
          console.error(`Tool execution error [${call.name}]:`, err)
          toolOutput = { error: err.message || 'Execution failed' }
        }

        functionResponses.push({
          functionResponse: {
            name: call.name,
            response: toolOutput
          }
        })
      }

      response = await chat.sendMessage({ message: functionResponses })
    }

    let replyText = response.text?.trim()
    if (!replyText && toolsUsed.length > 0) {
      const summaryResponse = await chat.sendMessage({
        message: 'Summarize your findings based on the tool data already retrieved.'
      })
      replyText = summaryResponse.text?.trim()
    }

    return NextResponse.json({
      success: true,
      reply: replyText || 'Action completed.',
      toolsUsed,
      actionCard,
      modelUsed: GEMINI_MODEL
    })
  } catch (error) {
    console.error('AiAssist error:', error)
    return NextResponse.json(
      { message: error.message || 'Assistant request failed' },
      { status: 500 }
    )
  }
}
