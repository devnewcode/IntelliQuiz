'use client'

import { useState, useRef, useEffect } from 'react'
import styles from './AdminCopilot.module.css'

const SUGGESTIONS = [
  { label: 'Platform Overview', prompt: 'Give me a complete overview of total quizzes, active status, student users, and submission counts.' },
  { label: 'Question Error Rates', prompt: 'Which specific questions have the highest failure rates across our quizzes?' },
  { label: 'Score Distribution', prompt: 'Show me the score bracket distribution and pass rates for my active quizzes.' },
  { label: 'List Active Quizzes', prompt: 'List all currently active quizzes with their codes, categories, and question counts.' },
  { label: 'Create Web Dev Quiz', prompt: 'Create an easy 3-question quiz on Web Development basics titled "Web Dev 101".' }
]

function renderFormattedMessage(content) {
  if (!content) return null

  const lines = content.split('\n')
  return lines.map((line, idx) => {
    const trimmed = line.trim()

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      const text = trimmed.slice(2)
      return (
        <li key={idx} dangerouslySetInnerHTML={{ __html: formatInline(text) }} />
      )
    }

    const numMatch = trimmed.match(/^(\d+)\.\s+(.*)/)
    if (numMatch) {
      return (
        <li key={idx} dangerouslySetInnerHTML={{ __html: formatInline(numMatch[2]) }} />
      )
    }

    if (trimmed.startsWith('### ')) {
      return <h4 key={idx} style={{ margin: '8px 0 3px', fontSize: '13px', fontWeight: 600 }}>{trimmed.slice(4)}</h4>
    }
    if (trimmed.startsWith('## ')) {
      return <h3 key={idx} style={{ margin: '10px 0 4px', fontSize: '14px', fontWeight: 600 }}>{trimmed.slice(3)}</h3>
    }

    if (!trimmed) {
      return <div key={idx} style={{ height: '4px' }} />
    }

    return (
      <p key={idx} dangerouslySetInnerHTML={{ __html: formatInline(line) }} />
    )
  })
}

function formatInline(text) {
  return text
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/`(.*?)`/g, '<code style="background: rgba(255,255,255,0.08); padding: 1px 4px; border-radius: 4px; font-size: 11.5px;">$1</code>')
}

export default function AdminCopilot({ onQuizUpdated }) {
  const [isOpen, setIsOpen] = useState(false)
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [copiedCode, setCopiedCode] = useState(null)
  const chatEndRef = useRef(null)

  useEffect(() => {
    if (isOpen) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages, loading, isOpen])

  const handleCopy = (code) => {
    if (!code) return
    navigator.clipboard.writeText(code)
    setCopiedCode(code)
    setTimeout(() => setCopiedCode(null), 2000)
  }

  const sendMessage = async (textToSend) => {
    const message = (textToSend || input).trim()
    if (!message || loading) return

    const newMessages = [...messages, { role: 'user', text: message }]
    setMessages(newMessages)
    setInput('')
    setLoading(true)

    try {
      const historyPayload = messages.map((m) => ({
        role: m.role,
        text: m.text
      }))

      const res = await fetch('/api/admin/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, history: historyPayload })
      })

      const data = await res.json()

      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          { role: 'model', text: data.message || 'Failed to process request.' }
        ])
        return
      }

      setMessages((prev) => [
        ...prev,
        {
          role: 'model',
          text: data.reply,
          actionCard: data.actionCard || null
        }
      ])

      const modifiedDb = data.toolsUsed?.some((t) =>
        [
          'createQuizDraft',
          'toggleQuizStatus',
          'deleteQuiz',
          'updateQuizDetails',
          'addQuestionToQuiz',
          'updateQuestionInQuiz',
          'removeQuestionFromQuiz'
        ].includes(t.name)
      )
      if (modifiedDb && typeof onQuizUpdated === 'function') {
        onQuizUpdated()
      }
    } catch (err) {
      console.error('AiAssist request failed:', err)
      setMessages((prev) => [
        ...prev,
        { role: 'model', text: 'Error connecting to the assistant service.' }
      ])
    } finally {
      setLoading(false)
    }
  }

  const handleClear = () => {
    setMessages([])
  }

  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className={styles.floatingTrigger}
        aria-label="Open AiAssist">
        <span className={styles.triggerIconSvg}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        </span>
        <span>AiAssist</span>
      </button>
    )
  }

  return (
    <div className={styles.floatingWindow}>
      <div className={styles.copilotHeader}>
        <div className={styles.headerInfo}>
          <div className={styles.aiBadge}>AI</div>
          <div>
            <h3 className={styles.copilotTitle}>AiAssist</h3>
            <p className={styles.copilotSubtitle}>Admin Assistant</p>
          </div>
        </div>
        <div className={styles.headerActions}>
          {messages.length > 0 && (
            <button onClick={handleClear} className={styles.clearTextBtn}>
              Clear chat
            </button>
          )}
          <button onClick={() => setIsOpen(false)} className={styles.closeBtn} title="Close">
            ✕
          </button>
        </div>
      </div>

      <div className={styles.chatBody}>
        {messages.length === 0 ? (
          <div className={styles.welcomeBox}>
            <div className={styles.welcomeHeading}>How can I help you today?</div>
            <p className={styles.welcomeDesc}>
              Ask about database statistics, student performance, uploaded documents, or request quiz operations.
            </p>
            <div className={styles.chipsContainer}>
              {SUGGESTIONS.map((item, i) => (
                <button
                  key={i}
                  className={styles.chipBtn}
                  onClick={() => sendMessage(item.prompt)}>
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m, idx) => (
            <div
              key={idx}
              className={`${styles.messageRow} ${m.role === 'user' ? styles.userRow : styles.assistantRow}`}>
              <div className={m.role === 'user' ? styles.userBubble : styles.assistantBubble}>
                {renderFormattedMessage(m.text)}

                {/* Generative UI: Confirmation Card */}
                {m.actionCard && m.actionCard.type === 'confirmDelete' && (
                  <div className={`${styles.actionCard} ${styles.confirmCard}`}>
                    <div className={styles.cardHeader}>
                      <h4 className={styles.cardWarningTitle}>Confirmation Required</h4>
                      <span className={styles.cardCodeBadge}>{m.actionCard.quizCode}</span>
                    </div>
                    <p className={styles.cardSubtitle}>
                      Permanently delete <strong>&ldquo;{m.actionCard.quizTitle}&rdquo;</strong>? This will remove {m.actionCard.questionCount} questions and {m.actionCard.attemptCount} student attempts.
                    </p>
                    <div className={styles.cardActions}>
                      <button
                        type="button"
                        onClick={() => {
                          const ref = m.actionCard.quizCode && m.actionCard.quizCode !== 'No code assigned'
                            ? m.actionCard.quizCode
                            : m.actionCard.quizTitle
                          sendMessage(`confirm delete ${ref}`)
                        }}
                        className={styles.cardBtnDanger}>
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => sendMessage('cancel')}
                        className={styles.cardBtnSecondary}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {m.actionCard && m.actionCard.type === 'confirmRemoveQuestion' && (
                  <div className={`${styles.actionCard} ${styles.confirmCard}`}>
                    <div className={styles.cardHeader}>
                      <h4 className={styles.cardWarningTitle}>Confirm Question Removal</h4>
                      <span className={styles.cardCodeBadge}>{m.actionCard.quizCode}</span>
                    </div>
                    <p className={styles.cardSubtitle}>
                      Remove question {m.actionCard.questionNumber} (&ldquo;{m.actionCard.questionText}&rdquo;) from <strong>&ldquo;{m.actionCard.quizTitle}&rdquo;</strong>?
                    </p>
                    <div className={styles.cardActions}>
                      <button
                        type="button"
                        onClick={() => {
                          const ref = m.actionCard.quizCode && m.actionCard.quizCode !== 'No code assigned'
                            ? m.actionCard.quizCode
                            : m.actionCard.quizTitle
                          sendMessage(`confirm remove question ${m.actionCard.questionNumber} from ${ref}`)
                        }}
                        className={styles.cardBtnDanger}>
                        Confirm Remove
                      </button>
                      <button
                        type="button"
                        onClick={() => sendMessage('cancel')}
                        className={styles.cardBtnSecondary}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {/* Generative UI: Quiz Created Card */}
                {m.actionCard && m.actionCard.type === 'quizCreated' && (
                  <div className={styles.actionCard}>
                    <div className={styles.cardHeader}>
                      <h4 className={styles.cardTitle}>{m.actionCard.title}</h4>
                      <span className={styles.cardCodeBadge}>{m.actionCard.quizCode}</span>
                    </div>
                    <p className={styles.cardSubtitle}>
                      {m.actionCard.category} • {m.actionCard.difficulty} • {m.actionCard.questionCount} Questions
                    </p>
                    <div className={styles.cardActions}>
                      <button
                        type="button"
                        onClick={() => handleCopy(m.actionCard.quizCode)}
                        className={styles.cardBtnPrimary}>
                        {copiedCode === m.actionCard.quizCode ? '✓ Copied!' : 'Copy Code'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))
        )}

        {loading && (
          <div className={styles.typingIndicator}>
            <div className={styles.spinner}></div>
            Processing request...
          </div>
        )}
        <div ref={chatEndRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          sendMessage()
        }}
        className={styles.inputForm}>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask for stats or create a quiz..."
          className={styles.textInput}
          disabled={loading}
          autoFocus
        />
        <button type="submit" className={styles.sendBtn} disabled={loading || !input.trim()}>
          Send
        </button>
      </form>
    </div>
  )
}
