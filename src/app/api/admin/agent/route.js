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

HUMAN-IN-THE-LOOP (SAFETY CONFIRMATION):
- Destructive actions (deleteQuiz, removeQuestionFromQuiz) must NEVER be performed silently.
- If the user asks to delete a quiz or remove a question, call the tool first with confirmed: false. The tool will return a confirmation prompt with affected counts.
- Relate that warning to the user and explicitly ask: "Are you sure you want to proceed? Please reply with 'confirm' to execute."
- Only call the tool with confirmed: true when the user clearly says "confirm", "yes", or "proceed".

AVAILABLE TOOLS:
- getOverviewStats: High-level platform counts and submission aggregates.
- listQuizzes: Filter and inspect existing quizzes (title, code, questions count, timer, visibility).
- getQuizAnalytics: Pass rates, attempt counts, and score averages per quiz or overall.
- getQuestionDifficultyBreakdown: Pinpoints which specific questions in a quiz had the highest student error rate.
- getScoreDistribution: Score brackets (90-100%, 70-89%, 50-69%, <50%) and pass/fail numbers.
- getRecentResults: Anonymous recent submission timestamps and scores.
- toggleQuizStatus: Activate or deactivate a quiz.
- deleteQuiz: Delete a quiz (guarded by confirmation).
- updateQuizDetails: Modify title, difficulty, timeLimit, or public status.
- addQuestionToQuiz: Add a new multiple-choice question to an existing quiz.
- removeQuestionFromQuiz: Remove a question by number (guarded by confirmation).
- createQuizDraft: Create and persist a new quiz with questions into MongoDB.
- getDocumentStats: List uploaded RAG knowledge files.

Guidelines:
- Maintain conversational context across multiple turns.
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
    let loopCount = 0
    const MAX_TOOL_ROUNDS = 5

    while (response.functionCalls && response.functionCalls.length > 0 && loopCount < MAX_TOOL_ROUNDS) {
      loopCount++
      const call = response.functionCalls[0]
      toolsUsed.push({ name: call.name, args: call.args })

      let toolOutput
      try {
        toolOutput = await executeTool(call.name, call.args || {}, {
          userId: decoded.id,
          role: decoded.role
        })
      } catch (err) {
        console.error(`Tool execution error [${call.name}]:`, err)
        toolOutput = { error: err.message || 'Execution failed' }
      }

      response = await chat.sendMessage({
        message: [
          {
            functionResponse: {
              name: call.name,
              response: toolOutput
            }
          }
        ]
      })
    }

    return NextResponse.json({
      success: true,
      reply: response.text || 'Action completed.',
      toolsUsed,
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
