'use client'
import { Suspense, useState, useEffect, useRef, useCallback } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { normalizePhone, isValidPhone, isValidOptionalEmail } from '../../lib/phone'
import styles from './page.module.css'
import quizStyles from '../student/page.module.css'

const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E', 'F']
const PROGRESS_KEY_PREFIX = 'intelliquiz_play_progress_'

function getProgressKey(quizId) {
  return `${PROGRESS_KEY_PREFIX}${quizId}`
}

function clearPlayProgress(quizId) {
  if (typeof window === 'undefined') return
  try {
    if (quizId) {
      localStorage.removeItem(getProgressKey(quizId))
    }
    const keysToRemove = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith(PROGRESS_KEY_PREFIX)) {
        keysToRemove.push(k)
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k))
  } catch (e) {
    console.warn('Could not clear play progress:', e)
  }
}

function savePlayProgress(quizId, data) {
  if (typeof window === 'undefined' || !quizId) return
  try {
    localStorage.setItem(getProgressKey(quizId), JSON.stringify(data))
  } catch (e) {
    console.warn('Could not save play progress:', e)
  }
}

function loadPlayProgress(quizId) {
  if (typeof window === 'undefined' || !quizId) return null
  try {
    const raw = localStorage.getItem(getProgressKey(quizId))
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function findSavedProgressByCode(quizCode) {
  if (typeof window === 'undefined' || !quizCode) return null
  const clean = quizCode.trim().toUpperCase()
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || !k.startsWith(PROGRESS_KEY_PREFIX)) continue
      const parsed = JSON.parse(localStorage.getItem(k) || 'null')
      if (parsed?.quizMeta?.quizCode?.toUpperCase() === clean && parsed?.attemptToken) {
        return parsed
      }
    }
  } catch {
    return null
  }
  return null
}

function extractQuizMeta(q) {
  if (!q) return null
  return {
    _id: q._id,
    title: q.title,
    category: q.category,
    difficulty: q.difficulty,
    timeLimit: q.timeLimit,
    timerEnabled: q.timerEnabled,
    isPublic: q.isPublic,
    quizCode: q.quizCode,
  }
}

function PlayContent() {
  const searchParams = useSearchParams()
  const codeParam = searchParams ? searchParams.get('code') : ''

  const [screen, setScreen] = useState('entry')

  const [guestName, setGuestName] = useState('')
  const [guestPhone, setGuestPhone] = useState('')
  const [guestEmail, setGuestEmail] = useState('')
  const [passcode, setPasscode] = useState('')
  const [entryError, setEntryError] = useState('')
  const [isCheckingStart, setIsCheckingStart] = useState(false)
  const [quizSearch, setQuizSearch] = useState('')

  const [codeInputValue, setCodeInputValue] = useState(codeParam || '')
  const [codeQuiz, setCodeQuiz] = useState(null)
  const [isFetchingCodeQuiz, setIsFetchingCodeQuiz] = useState(false)
  const [codeError, setCodeError] = useState('')

  const [quizzes, setQuizzes] = useState([])
  const [selectedQuizId, setSelectedQuizId] = useState('')
  const [quizzesLoading, setQuizzesLoading] = useState(true)

  const [quiz, setQuiz] = useState(null)
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0)
  const [answers, setAnswers] = useState({})
  const [timeLeft, setTimeLeft] = useState(null)
  const [timeExpired, setTimeExpired] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [showUnansweredConfirm, setShowUnansweredConfirm] = useState(false)
  const [tabSwitchCount, setTabSwitchCount] = useState(0)
  const [showTabWarning, setShowTabWarning] = useState(false)

  const [score, setScore] = useState(0)
  const [correctAnswersCount, setCorrectAnswersCount] = useState(0)
  const [totalQuestionsCount, setTotalQuestionsCount] = useState(0)
  const [timeTaken, setTimeTaken] = useState(0)
  const [submittedAt, setSubmittedAt] = useState(null)

  const answersRef = useRef({})
  const quizRef = useRef(null)
  const startTimeRef = useRef(null)
  const attemptTokenRef = useRef(null)
  const timerRef = useRef(null)
  const isSubmittingRef = useRef(false)
  const timeExpiredRef = useRef(false)
  const tabSwitchCountRef = useRef(0)
  const submitQuizRef = useRef(null)
  const guestInfoRef = useRef({ name: '', phone: '', email: '' })

  useEffect(() => { answersRef.current = answers }, [answers])
  useEffect(() => { quizRef.current = quiz }, [quiz])
  useEffect(() => { timeExpiredRef.current = timeExpired }, [timeExpired])
  useEffect(() => {
    guestInfoRef.current = {
      name: guestName,
      phone: guestPhone,
      email: guestEmail
    }
  }, [guestName, guestPhone, guestEmail])

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => stopTimer()
  }, [stopTimer])

  const fetchPublicQuizzes = useCallback(async () => {
    try {
      const res = await fetch('/api/public-quizzes')
      const data = await res.json()
      if (res.ok) setQuizzes(data.quizzes || [])
    } catch (e) {
      console.error('Failed to fetch public quizzes:', e)
    }
    setQuizzesLoading(false)
  }, [])

  useEffect(() => {
    fetchPublicQuizzes()
  }, [fetchPublicQuizzes])

  const submitQuiz = useCallback(async (quizData, answersData, expired = false) => {
    if (isSubmittingRef.current) return
    isSubmittingRef.current = true
    setIsSubmitting(true)
    setSubmitError('')
    setShowUnansweredConfirm(false)
    stopTimer()

    const dataQuiz = quizData
    const dataAnswers = answersData || {}
    const info = guestInfoRef.current

    const startedMs = startTimeRef.current
    const taken = startedMs ? Math.max(1, Math.floor((Date.now() - startedMs) / 1000)) : 0
    setTimeTaken(taken)

    const payloadAnswers = (dataQuiz?.questions || []).map((q, i) => {
      const questionId = q._id || q.id || i.toString()
      const selectedIndex = dataAnswers[questionId]
      const selectedOptionText = selectedIndex !== undefined ? q.options[selectedIndex] : null
      return { questionId, selectedOptionText }
    })

    try {
      const res = await fetch('/api/results', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quizId: dataQuiz._id,
          answers: payloadAnswers,
          timeTaken: taken,
          guestName: info.name.trim(),
          guestPhone: normalizePhone(info.phone),
          guestEmail: info.email.trim(),
          attemptToken: attemptTokenRef.current
        })
      })
      const data = await res.json()

      if (res.ok && data.success && data.result) {
        clearPlayProgress(dataQuiz._id)
        attemptTokenRef.current = null
        setScore(data.result.score ?? 0)
        setCorrectAnswersCount(data.result.correctAnswers ?? 0)
        setTotalQuestionsCount(data.result.totalQuestions || dataQuiz.questions?.length || 0)
        setTimeTaken(data.result.timeTaken ?? taken)
        setSubmittedAt(data.result.completedAt || new Date().toISOString())
        setScreen('results')
      } else if (res.status === 409 || res.status === 403) {
        clearPlayProgress(dataQuiz._id)
        attemptTokenRef.current = null
        setSubmitError(data.message || 'This quiz cannot accept your submission.')
      } else {
        setSubmitError(data.message || 'Could not save your submission. Please tap Retry Submit.')
      }
    } catch (e) {
      console.error('Failed to save result:', e)
      setSubmitError('Network error while submitting. Your answers are safe — please tap Retry Submit.')
    } finally {
      isSubmittingRef.current = false
      setIsSubmitting(false)
    }
  }, [stopTimer])

  submitQuizRef.current = submitQuiz

  // Anti-cheat: 2-strike tab-switch detection on active quiz
  useEffect(() => {
    if (screen !== 'quiz' || !quiz) return

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (isSubmittingRef.current || timeExpiredRef.current) return
        const next = tabSwitchCountRef.current + 1
        tabSwitchCountRef.current = next
        setTabSwitchCount(next)
        if (next === 1) {
          setShowTabWarning(true)
        } else if (next >= 2) {
          submitQuizRef.current?.(quizRef.current, answersRef.current, false)
        }
      }
    }

    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [screen, quiz])

  const startCountdown = useCallback((quizObj, initialSeconds) => {
    stopTimer()
    setTimeLeft(initialSeconds)
    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          stopTimer()
          setTimeExpired(true)
          submitQuiz(quizObj, answersRef.current, true)
          return 0
        }
        return prev - 1
      })
    }, 1000)
  }, [stopTimer, submitQuiz])

  const restoreSessionIfAvailable = useCallback((loadedQuiz) => {
    if (!loadedQuiz?._id) return false
    const saved = loadPlayProgress(loadedQuiz._id)
    if (!saved || !Array.isArray(saved.questions) || !saved.startTime) return false

    const restoredQuiz = { ...loadedQuiz, questions: saved.questions }
    setGuestName(saved.guestName || '')
    setGuestPhone(saved.guestPhone || '')
    setGuestEmail(saved.guestEmail || '')
    guestInfoRef.current = {
      name: saved.guestName || '',
      phone: saved.guestPhone || '',
      email: saved.guestEmail || ''
    }
    setQuiz(restoredQuiz)
    setAnswers(saved.answers || {})
    answersRef.current = saved.answers || {}
    setCurrentQuestionIndex(
      Math.min(saved.currentQuestionIndex || 0, Math.max(0, restoredQuiz.questions.length - 1))
    )
    startTimeRef.current = saved.startTime
    attemptTokenRef.current = saved.attemptToken || attemptTokenRef.current
    const savedTabSwitches = saved.tabSwitchCount || 0
    tabSwitchCountRef.current = savedTabSwitches
    setTabSwitchCount(savedTabSwitches)
    setShowTabWarning(savedTabSwitches === 1)
    setSubmitError('')
    setShowUnansweredConfirm(false)
    setScreen('quiz')

    if (loadedQuiz.timerEnabled && loadedQuiz.timeLimit > 0) {
      const totalSeconds = loadedQuiz.timeLimit * 60
      const elapsedSeconds = Math.floor((Date.now() - saved.startTime) / 1000)
      const remaining = totalSeconds - elapsedSeconds
      if (remaining <= 0) {
        setTimeExpired(true)
        setTimeLeft(0)
        submitQuiz(restoredQuiz, saved.answers || {}, true)
      } else {
        setTimeExpired(false)
        startCountdown(restoredQuiz, remaining)
      }
    } else {
      setTimeExpired(false)
      setTimeLeft(null)
    }

    return true
  }, [startCountdown, submitQuiz])

  const loadQuizByCode = useCallback(async (codeToLoad) => {
    const clean = (codeToLoad || '').trim().toUpperCase()
    if (!clean) return
    setIsFetchingCodeQuiz(true)
    setCodeError('')
    setEntryError('')
    try {
      const res = await fetch(`/api/quizzes/by-code/${encodeURIComponent(clean)}`)
      const data = await res.json()
      if (res.ok && data.quiz) {
        setCodeQuiz(data.quiz)
        setSelectedQuizId(data.quiz._id)
        restoreSessionIfAvailable(data.quiz)
      } else {
        const savedInProgress = res.status === 403 ? findSavedProgressByCode(clean) : null
        if (savedInProgress?.quizMeta) {
          setCodeQuiz(savedInProgress.quizMeta)
          setSelectedQuizId(savedInProgress.quizMeta._id)
          restoreSessionIfAvailable(savedInProgress.quizMeta)
        } else {
          setCodeQuiz(null)
          setSelectedQuizId('')
          setCodeError(data.message || `No active quiz found with code "${clean}"`)
        }
      }
    } catch (e) {
      console.error('Failed to load quiz by code:', e)
      setCodeError('Could not load quiz by code. Please try again.')
    } finally {
      setIsFetchingCodeQuiz(false)
    }
  }, [restoreSessionIfAvailable])

  useEffect(() => {
    if (codeParam) {
      loadQuizByCode(codeParam)
    }
  }, [codeParam, loadQuizByCode])

  // Auto-save progress while taking the quiz
  useEffect(() => {
    if (screen !== 'quiz' || !quiz?._id || !startTimeRef.current) return
    savePlayProgress(quiz._id, {
      quizId: quiz._id,
      quizMeta: extractQuizMeta(quiz),
      guestName: guestName.trim(),
      guestPhone: normalizePhone(guestPhone),
      guestEmail: guestEmail.trim(),
      questions: quiz.questions,
      answers,
      startTime: startTimeRef.current,
      attemptToken: attemptTokenRef.current,
      tabSwitchCount,
      currentQuestionIndex
    })
  }, [screen, quiz, answers, currentQuestionIndex, tabSwitchCount, guestName, guestPhone, guestEmail])

  const handleAnswer = useCallback((questionId, optionIndex) => {
    if (isSubmitting || timeExpired || tabSwitchCountRef.current >= 2) return
    setSubmitError('')
    setAnswers((prev) => ({ ...prev, [questionId]: optionIndex }))
  }, [isSubmitting, timeExpired])

  useEffect(() => {
    if (screen !== 'quiz' || !quiz || isSubmitting || timeExpired || tabSwitchCount >= 2) return

    const currentQuestion = quiz.questions[currentQuestionIndex]
    if (!currentQuestion) return

    const questionId = currentQuestion._id || currentQuestion.id || currentQuestionIndex.toString()

    const handleKeyDown = (e) => {
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return

      const key = e.key.toLowerCase()

      if (['1', '2', '3', '4'].includes(key)) {
        const optIdx = parseInt(key, 10) - 1
        if (optIdx < (currentQuestion.options?.length || 0)) {
          handleAnswer(questionId, optIdx)
        }
      } else if (['a', 'b', 'c', 'd'].includes(key)) {
        const optIdx = key.charCodeAt(0) - 97
        if (optIdx < (currentQuestion.options?.length || 0)) {
          handleAnswer(questionId, optIdx)
        }
      } else if (e.key === 'ArrowRight' || e.key === 'Right') {
        if (currentQuestionIndex < quiz.questions.length - 1) {
          setCurrentQuestionIndex((p) => p + 1)
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'Left') {
        if (currentQuestionIndex > 0) {
          setCurrentQuestionIndex((p) => p - 1)
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [screen, quiz, currentQuestionIndex, isSubmitting, timeExpired, tabSwitchCount, handleAnswer])

  const shuffleArray = (arr) => [...arr].sort(() => Math.random() - 0.5)

  const startQuiz = (selectedQuiz) => {
    const restored = restoreSessionIfAvailable(selectedQuiz)
    if (restored) return

    const shuffledQuestions = shuffleArray(selectedQuiz.questions).map((q) => ({
      ...q,
      options: shuffleArray(q.options)
    }))

    const quizWithShuffled = { ...selectedQuiz, questions: shuffledQuestions }
    const now = Date.now()
    startTimeRef.current = now

    setQuiz(quizWithShuffled)
    setCurrentQuestionIndex(0)
    setAnswers({})
    answersRef.current = {}
    setTimeExpired(false)
    setIsSubmitting(false)
    isSubmittingRef.current = false
    setSubmitError('')
    setShowUnansweredConfirm(false)
    tabSwitchCountRef.current = 0
    setTabSwitchCount(0)
    setShowTabWarning(false)
    setScreen('quiz')

    savePlayProgress(selectedQuiz._id, {
      quizId: selectedQuiz._id,
      quizMeta: extractQuizMeta(selectedQuiz),
      guestName: guestName.trim(),
      guestPhone: normalizePhone(guestPhone),
      guestEmail: guestEmail.trim(),
      questions: shuffledQuestions,
      answers: {},
      startTime: now,
      attemptToken: attemptTokenRef.current,
      tabSwitchCount: 0,
      currentQuestionIndex: 0
    })

    if (selectedQuiz.timerEnabled && selectedQuiz.timeLimit > 0) {
      startCountdown(quizWithShuffled, selectedQuiz.timeLimit * 60)
    } else {
      stopTimer()
      setTimeLeft(null)
    }
  }

  const handleStart = async () => {
    setEntryError('')

    if (!guestName.trim()) {
      setEntryError('Please enter your full name')
      return
    }
    if (!isValidPhone(guestPhone)) {
      setEntryError('Please enter a valid 10-digit phone number')
      return
    }
    if (!isValidOptionalEmail(guestEmail)) {
      setEntryError('Please enter a valid email address or leave it blank')
      return
    }

    const selectedQuiz = (codeQuiz && codeQuiz._id === selectedQuizId)
      ? codeQuiz
      : quizzes.find((q) => q._id === selectedQuizId)

    if (!selectedQuiz) {
      setEntryError('Please select a quiz or enter a valid quiz code')
      return
    }

    setIsCheckingStart(true)
    try {
      if (selectedQuiz.hasPasscode) {
        const passRes = await fetch('/api/public-quizzes/verify-passcode', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ quizId: selectedQuiz._id, passcode })
        })
        const passData = await passRes.json()
        if (!passRes.ok || !passData.valid) {
          setEntryError('Incorrect passcode for this quiz')
          setIsCheckingStart(false)
          return
        }
      }

      const checkRes = await fetch('/api/public-quizzes/check-attempt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quizId: selectedQuiz._id,
          guestPhone: normalizePhone(guestPhone),
          passcode
        })
      })
      const checkData = await checkRes.json()

      if (!checkRes.ok) {
        setEntryError(checkData.message || 'This quiz is currently unavailable.')
        setIsCheckingStart(false)
        return
      }

      if (checkData.alreadyAttempted) {
        clearPlayProgress(selectedQuiz._id)
        attemptTokenRef.current = null
        setEntryError(checkData.message || 'You have already submitted this quiz with this phone number.')
        setIsCheckingStart(false)
        return
      }

      attemptTokenRef.current = checkData.attemptToken || null
    } catch {
      setEntryError('Network error while starting. Please check your connection and try again.')
      setIsCheckingStart(false)
      return
    }

    setIsCheckingStart(false)
    startQuiz(selectedQuiz)
  }

  const handleExit = () => {
    if (!window.confirm('Exit this quiz? Your progress will be lost.')) return
    stopTimer()
    clearPlayProgress(quiz?._id)
    startTimeRef.current = null
    attemptTokenRef.current = null
    setScreen('entry')
    setQuiz(null)
    setAnswers({})
    setSubmitError('')
    setShowUnansweredConfirm(false)
    tabSwitchCountRef.current = 0
    setTabSwitchCount(0)
    setShowTabWarning(false)
    if (!codeParam) {
      setSelectedQuizId('')
    }
    setPasscode('')
  }

  const handleAttemptSubmit = () => {
    if (!quiz || isSubmitting || timeExpired) return
    const answeredCount = Object.keys(answers).length
    const remainingCount = (quiz.questions.length || 0) - answeredCount
    if (remainingCount > 0 && !showUnansweredConfirm) {
      setShowUnansweredConfirm(true)
      return
    }
    submitQuiz(quiz, answers, false)
  }

  const formatTime = (s) => `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`
  const getScoreEmoji = (s) => s >= 90 ? '🏆' : s >= 80 ? '⭐' : s >= 60 ? '👍' : s >= 40 ? '📚' : '💪'

  const getGradeInfo = (s) => {
    if (s >= 90) return { grade: 'Grade A+', label: 'Outstanding Mastery' }
    if (s >= 80) return { grade: 'Grade A', label: 'Excellent Performance' }
    if (s >= 60) return { grade: 'Grade B', label: 'Good Understanding' }
    if (s >= 40) return { grade: 'Grade C', label: 'Passing Score' }
    return { grade: 'Needs Review', label: 'Keep Practicing' }
  }

  const getDifficultyTag = (d) =>
    d === 'easy' ? quizStyles.metaTagGreen :
    d === 'hard' ? quizStyles.metaTagRed :
    quizStyles.metaTagAmber

  // ────────────────────────────────────────────────────────
  // ENTRY SCREEN
  // ────────────────────────────────────────────────────────
  if (screen === 'entry') {
    const filteredQuizzes = quizzes.filter((q) =>
      q.title?.toLowerCase().includes(quizSearch.toLowerCase()) ||
      q.category?.toLowerCase().includes(quizSearch.toLowerCase())
    )
    const activeQuizObj = codeQuiz && codeQuiz._id === selectedQuizId
      ? codeQuiz
      : quizzes.find((q) => q._id === selectedQuizId)

    return (
      <div className={styles.page}>
        <div className={styles.entryCard}>

          <div className={styles.entryHeader}>
            <div className={styles.entryLogo}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 10v6M2 10l10-5 10 5-10 5z"/>
                <path d="M6 12v5c0 2 3 3 6 3s6-1 6-3v-5"/>
              </svg>
            </div>
            <h1 className={styles.entryTitle}>IntelliQuiz</h1>
            <p className={styles.entrySubtitle}>
              {codeQuiz || codeParam
                ? 'Enter your details to start the quiz'
                : 'Enter a quiz code or choose a public quiz'}
            </p>
          </div>

          <div className={styles.entryBody}>

            <div className={styles.formGroup}>
              <label className={styles.label}>Full Name</label>
              <input
                className={styles.input}
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Enter your full name"
                autoFocus={Boolean(codeParam)}
              />
            </div>

            <div className={styles.formGroup}>
              <label className={styles.label}>Phone Number</label>
              <input
                className={styles.input}
                type="tel"
                inputMode="numeric"
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
                placeholder="Enter your 10-digit mobile number"
              />
            </div>

            <div className={styles.formGroup}>
              <div className={styles.labelRow}>
                <label className={styles.label} style={{ margin: 0 }}>Email Address</label>
                <span className={styles.optionalTag}>Optional</span>
              </div>
              <input
                className={styles.input}
                type="email"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                placeholder="Optional (e.g. name@example.com)"
              />
            </div>

            {codeQuiz ? (
              <div className={styles.codeUnlockedCard}>
                <div className={styles.codeUnlockedInfo}>
                  <div style={{ fontSize: '11px', fontWeight: '800', color: 'var(--primary-300)', letterSpacing: '0.6px' }}>
                    QUIZ UNLOCKED WITH CODE
                  </div>
                  <div className={styles.codeUnlockedTitle}>{codeQuiz.title}</div>
                  <div className={styles.codeUnlockedMeta}>
                    <span className={styles.quizCodePillSmall}>Code: {codeQuiz.quizCode}</span>
                    <span>{codeQuiz.category || 'General'}</span>
                    <span>{codeQuiz.questions?.length || 0} Questions</span>
                    <span>{codeQuiz.timerEnabled ? `${codeQuiz.timeLimit} min` : 'No timer'}</span>
                  </div>
                </div>
                {!codeParam && (
                  <button
                    type="button"
                    className={styles.clearCodeBtn}
                    onClick={() => { setCodeQuiz(null); setSelectedQuizId(''); setCodeInputValue('') }}>
                    Switch Quiz
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className={styles.codeEntryBox}>
                  <label className={styles.label} style={{ margin: 0 }}>
                    Have a Quiz Code? (Event / Private Quiz)
                  </label>
                  <div className={styles.codeEntryRow}>
                    <input
                      type="text"
                      placeholder="e.g. YF2026 or X7K9P2"
                      value={codeInputValue}
                      onChange={(e) => setCodeInputValue(e.target.value.toUpperCase())}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          loadQuizByCode(codeInputValue)
                        }
                      }}
                      className={styles.codeEntryInput}
                      maxLength={12}
                    />
                    <button
                      type="button"
                      onClick={() => loadQuizByCode(codeInputValue)}
                      disabled={isFetchingCodeQuiz || !codeInputValue.trim()}
                      className={styles.codeEntryBtn}>
                      {isFetchingCodeQuiz ? 'Checking…' : 'Unlock →'}
                    </button>
                  </div>
                  {codeError && (
                    <div className={styles.errorAlert} style={{ padding: '10px 12px', fontSize: '12.5px' }}>
                      {codeError}
                    </div>
                  )}
                </div>

                {!codeParam && (
                  <div className={styles.formGroup}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                      <label className={styles.label} style={{ margin: 0 }}>Or Choose a Public Quiz</label>
                      {quizzes.length > 3 && (
                        <input
                          type="text"
                          placeholder="Filter quizzes..."
                          value={quizSearch}
                          onChange={(e) => setQuizSearch(e.target.value)}
                          className={styles.miniSearchInput}
                        />
                      )}
                    </div>

                    {quizzesLoading ? (
                      <div className={styles.loadingText}>Loading quizzes...</div>
                    ) : quizzes.length === 0 ? (
                      <div className={styles.noQuizzes}>No public quizzes available right now.</div>
                    ) : (
                      <div className={styles.quizPickerList}>
                        {filteredQuizzes.map((q) => (
                          <div
                            key={q._id}
                            className={`${styles.quizPickerItem} ${selectedQuizId === q._id ? styles.quizPickerSelected : ''}`}
                            onClick={() => setSelectedQuizId(q._id)}>
                            <div className={styles.quizPickerRadio}>
                              {selectedQuizId === q._id && <div className={styles.quizPickerRadioDot} />}
                            </div>
                            <div className={styles.quizPickerInfo}>
                              <div className={styles.quizPickerTitle}>{q.title}</div>
                              <div className={styles.quizPickerMeta}>
                                <span className={`${quizStyles.metaTag} ${getDifficultyTag(q.difficulty)}`}>
                                  {q.difficulty ? q.difficulty.toUpperCase() : 'MEDIUM'}
                                </span>
                                <span>{q.category || 'General'}</span>
                                <span>{q.questions?.length || 0} Qs</span>
                                <span>{q.timerEnabled ? `${q.timeLimit} min` : 'No timer'}</span>
                                {q.hasPasscode && <span className={styles.passcodeTag}>Passcode Required</span>}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {Boolean(selectedQuizId && activeQuizObj?.hasPasscode) && (
              <div className={styles.formGroup}>
                <label className={styles.label}>Quiz Passcode</label>
                <input
                  className={styles.input}
                  type="text"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter access passcode"
                />
              </div>
            )}

            {entryError && (
              <div className={styles.errorAlert}>{entryError}</div>
            )}

            <button
              className={styles.startBtn}
              onClick={handleStart}
              disabled={!selectedQuizId || isCheckingStart}>
              {isCheckingStart ? 'Verifying Details…' : 'Start Quiz →'}
            </button>

            {!codeParam && (
              <div style={{ textAlign: 'center', marginTop: '16px' }}>
                <Link href="/" style={{ color: 'var(--primary-400)', fontSize: '13px', textDecoration: 'none', fontWeight: 600 }}>
                  ← Return to Student & Admin Portal
                </Link>
              </div>
            )}

          </div>
        </div>
      </div>
    )
  }

  // ────────────────────────────────────────────────────────
  // QUIZ SCREEN
  // ────────────────────────────────────────────────────────
  if (screen === 'quiz' && quiz) {
    const currentQuestion = quiz.questions[currentQuestionIndex]
    const questionId = currentQuestion._id || currentQuestion.id || currentQuestionIndex.toString()
    const progress = ((currentQuestionIndex + 1) / quiz.questions.length) * 100
    const answeredCount = Object.keys(answers).length
    const remainingCount = (quiz.questions.length || 0) - answeredCount
    const isAttemptLocked = isSubmitting || timeExpired || tabSwitchCount >= 2

    return (
      <div
        className={quizStyles.container}
        onCopy={(e) => e.preventDefault()}
        onPaste={(e) => e.preventDefault()}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && ['c', 'v', 'u', 's'].includes(e.key.toLowerCase())) {
            e.preventDefault()
          }
          if (e.key === 'F12') e.preventDefault()
        }}
      >
        <div className={quizStyles.nav}>
          <h1 className={quizStyles.navTitle}>{quiz.title}</h1>
          <div className={quizStyles.navRight}>
            {quiz.timerEnabled && timeLeft !== null && !timeExpired && (
              <span className={timeLeft < 60 ? quizStyles.timerWarning : quizStyles.timerNormal}>
                ⏰ {formatTime(timeLeft)}
              </span>
            )}
            <span className={quizStyles.navUser}>{guestName}</span>
            <button className={quizStyles.navBtnDanger} onClick={handleExit} disabled={isSubmitting}>
              Exit Quiz
            </button>
          </div>
        </div>

        {quiz.timerEnabled && timeLeft !== null && timeLeft < 60 && !timeExpired && (
          <div className={quizStyles.alertWarning}>⚠️ Less than a minute remaining!</div>
        )}
        {timeExpired && !submitError && (
          <div className={quizStyles.alertExpired}>⏰ Time expired! Submitting your quiz...</div>
        )}
        {tabSwitchCount >= 2 && !timeExpired && !submitError && (
          <div className={quizStyles.alertExpired}>🚫 Tab-switch limit reached (2/2)! Submitting your quiz...</div>
        )}
        {showTabWarning && tabSwitchCount < 2 && (
          <div className={quizStyles.alertWarning}>
            ⚠️ Warning ({tabSwitchCount}/2) — You switched tabs! One more switch will auto-submit your quiz (last chance).
            <button
              type="button"
              onClick={() => setShowTabWarning(false)}
              style={{ marginLeft: 12, cursor: 'pointer', fontWeight: 700, background: 'transparent', border: '1px solid currentColor', color: 'inherit', borderRadius: 6, padding: '2px 8px' }}>
              Dismiss
            </button>
          </div>
        )}

        {submitError && (
          <div className={styles.submitRetryBanner}>
            <div>
              <strong>Submission failed:</strong> {submitError}
            </div>
            <button
              type="button"
              className={styles.retrySubmitBtn}
              onClick={() => submitQuiz(quiz, answers, timeExpired)}
              disabled={isSubmitting}>
              {isSubmitting ? 'Retrying…' : '↻ Retry Submit'}
            </button>
          </div>
        )}

        {showUnansweredConfirm && (
          <div className={styles.confirmSubmitBanner}>
            <div>
              <strong>You have {remainingCount} unanswered question{remainingCount > 1 ? 's' : ''}.</strong> Submit your quiz anyway?
            </div>
            <div className={styles.confirmSubmitActions}>
              <button
                type="button"
                className={styles.clearCodeBtn}
                onClick={() => setShowUnansweredConfirm(false)}
                disabled={isSubmitting}>
                Review Questions
              </button>
              <button
                type="button"
                className={styles.retrySubmitBtn}
                onClick={() => submitQuiz(quiz, answers, false)}
                disabled={isSubmitting}>
                {isSubmitting ? 'Submitting…' : 'Yes, Submit Now'}
              </button>
            </div>
          </div>
        )}

        <div className={quizStyles.progressBar}>
          <div className={quizStyles.progressFill} style={{ width: `${progress}%` }} />
        </div>

        <div className={quizStyles.dotsNav}>
          {quiz.questions.map((_, i) => {
            const qid = quiz.questions[i]._id || quiz.questions[i].id || i.toString()
            return (
              <button
                key={i}
                className={`${quizStyles.dot} ${i === currentQuestionIndex ? quizStyles.dotCurrent : ''} ${answers[qid] !== undefined && i !== currentQuestionIndex ? quizStyles.dotAnswered : ''}`}
                onClick={() => !isAttemptLocked && setCurrentQuestionIndex(i)}>
                {i + 1}
              </button>
            )
          })}
        </div>

        <div className={quizStyles.questionCard}>
          <div className={quizStyles.questionMeta}>
            <span className={quizStyles.questionNum}>
              Question {currentQuestionIndex + 1} of {quiz.questions.length}
            </span>
            <div className={quizStyles.questionTags}>
              <span className={`${quizStyles.metaTag} ${getDifficultyTag(quiz.difficulty)}`}>
                {quiz.difficulty ? quiz.difficulty.toUpperCase() : 'MEDIUM'}
              </span>
              <span className={quizStyles.metaTag}>{quiz.category || 'General'}</span>
            </div>
          </div>

          <div className={quizStyles.questionText}>{currentQuestion.question}</div>

          <div className={quizStyles.optionsList}>
            {currentQuestion.options?.map((option, i) => {
              const isSelected = answers[questionId] === i
              return (
                <div
                  key={i}
                  className={`${quizStyles.optionItem} ${isSelected ? quizStyles.optionSelected : ''} ${isAttemptLocked ? quizStyles.optionDisabled : ''}`}
                  onClick={() => handleAnswer(questionId, i)}>
                  <span className={quizStyles.optionLetterBadge}>
                    {OPTION_KEYS[i] || i + 1}
                  </span>
                  <div className={`${quizStyles.optionRadio} ${isSelected ? quizStyles.optionRadioSelected : ''}`} />
                  <span className={`${quizStyles.optionText} ${isSelected ? quizStyles.optionTextSelected : ''}`}>
                    {option}
                  </span>
                </div>
              )
            })}
          </div>
        </div>

        <div className={quizStyles.quizNav}>
          <button
            className={quizStyles.btnNav}
            onClick={() => {
              setShowUnansweredConfirm(false)
              setCurrentQuestionIndex((p) => p - 1)
            }}
            disabled={currentQuestionIndex === 0 || isAttemptLocked}>
            ← Previous
          </button>

          <span className={quizStyles.answeredStatusText}>
            {answeredCount}/{quiz.questions.length} answered {remainingCount > 0 && `(${remainingCount} remaining)`}
          </span>

          {currentQuestionIndex < quiz.questions.length - 1 ? (
            <button
              className={quizStyles.btnNav}
              onClick={() => {
                setShowUnansweredConfirm(false)
                setCurrentQuestionIndex((p) => p + 1)
              }}
              disabled={isAttemptLocked}>
              Next →
            </button>
          ) : (
            <button
              className={quizStyles.btnSubmit}
              onClick={handleAttemptSubmit}
              disabled={isAttemptLocked}>
              {isSubmitting ? '⏳ Submitting...' : '✓ Submit Quiz'}
            </button>
          )}
        </div>

        <div className={quizStyles.keyboardHintPill}>
          <span>⌨️ Shortcuts: Press <strong>1–4</strong> (or <strong>A–D</strong>) to select • <strong>← / →</strong> to navigate</span>
        </div>

      </div>
    )
  }

  // ────────────────────────────────────────────────────────
  // RESULTS SCREEN
  // ────────────────────────────────────────────────────────
  if (screen === 'results' && quiz) {
    const totalQuestions = totalQuestionsCount || quiz.questions?.length || 0
    const wrongAnswersCount = Math.max(0, totalQuestions - correctAnswersCount)
    const gradeInfo = getGradeInfo(score)
    const avgTimePerQuestion = timeTaken > 0 && totalQuestions > 0 ? Math.round(timeTaken / totalQuestions) : null
    const isPrivateEventQuiz = quiz.isPublic === false
    const isCodeOrPrivateQuiz = Boolean(codeParam || codeQuiz || isPrivateEventQuiz)

    return (
      <div className={quizStyles.container}>

        <div className={quizStyles.nav}>
          <h1 className={quizStyles.navTitle}>
            {isPrivateEventQuiz ? 'Quiz Submitted' : 'Quiz Results'}
          </h1>
          <div className={quizStyles.navRight}>
            <span className={quizStyles.navUser}>{guestName}</span>
            {!isCodeOrPrivateQuiz && (
              <Link href="/" className={quizStyles.navBtn}>Home</Link>
            )}
          </div>
        </div>

        <div className={quizStyles.scoreCard}>
          <div className={quizStyles.scoreEmoji}>
            {timeExpired ? '⏰' : getScoreEmoji(score)}
          </div>
          <div className={quizStyles.scoreTitle}>
            {timeExpired ? 'Time Expired — Submitted!' : 'Thank You! Quiz Submitted'}
          </div>
          <div className={quizStyles.scoreQuiz}>{quiz.title}</div>
          <div className={quizStyles.scoreBig}>{score}%</div>

          {isPrivateEventQuiz ? (
            <div className={quizStyles.gradeBadge}>
              <span>{correctAnswersCount} / {totalQuestions} Correct</span>
              <span className={quizStyles.gradeLabel}>• {Math.floor(timeTaken / 60)}m {timeTaken % 60}s</span>
            </div>
          ) : (
            <>
              <div className={quizStyles.gradeBadge}>
                <span>{gradeInfo.grade}</span>
                <span className={quizStyles.gradeLabel}>• {gradeInfo.label}</span>
              </div>

              <div className={quizStyles.scoreStats}>
                <div className={quizStyles.scoreStat}>
                  <span className={quizStyles.scoreStatVal}>{correctAnswersCount}</span>
                  <span className={quizStyles.scoreStatLbl}>Correct</span>
                </div>
                <div className={quizStyles.scoreStat}>
                  <span className={quizStyles.scoreStatVal}>{wrongAnswersCount}</span>
                  <span className={quizStyles.scoreStatLbl}>Wrong</span>
                </div>
                <div className={quizStyles.scoreStat}>
                  <span className={quizStyles.scoreStatVal}>{Math.floor(timeTaken / 60)}m {timeTaken % 60}s</span>
                  <span className={quizStyles.scoreStatLbl}>Total Time</span>
                </div>
                {avgTimePerQuestion && (
                  <div className={quizStyles.scoreStat}>
                    <span className={quizStyles.scoreStatVal}>~{avgTimePerQuestion}s</span>
                    <span className={quizStyles.scoreStatLbl}>Avg / Q</span>
                  </div>
                )}
              </div>
            </>
          )}

          <div className={styles.receiptCard}>
            <div className={styles.receiptBadge}>✓ Response Recorded</div>
            <div className={styles.receiptGrid}>
              <div>
                <span className={styles.receiptLabel}>Participant</span>
                <div className={styles.receiptValue}>{guestName}</div>
              </div>
              <div>
                <span className={styles.receiptLabel}>Phone</span>
                <div className={styles.receiptValue}>{normalizePhone(guestPhone)}</div>
              </div>
              {guestEmail.trim() && (
                <div>
                  <span className={styles.receiptLabel}>Email</span>
                  <div className={styles.receiptValue}>{guestEmail.trim()}</div>
                </div>
              )}
              {submittedAt && (
                <div>
                  <span className={styles.receiptLabel}>Submitted At</span>
                  <div className={styles.receiptValue}>
                    {new Date(submittedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
              )}
            </div>
            <p className={styles.receiptNote}>
              Thank you for participating! Answer keys are kept hidden while the quiz is live.
            </p>
          </div>

          {!isCodeOrPrivateQuiz && (
            <div className={quizStyles.scoreActions}>
              <button
                className={quizStyles.btnPrimary}
                onClick={() => {
                  setScreen('entry')
                  setSelectedQuizId('')
                  setAnswers({})
                  setPasscode('')
                }}>
                Play Another Quiz
              </button>
              <Link href="/" className={quizStyles.btnOutline}>
                Go to Home Page
              </Link>
            </div>
          )}
        </div>

      </div>
    )
  }

  return null
}

export default function PlayPage() {
  return (
    <Suspense fallback={
      <div className={styles.page}>
        <div style={{ color: 'var(--text-muted)', fontSize: '15px' }}>Loading Quiz Player...</div>
      </div>
    }>
      <PlayContent />
    </Suspense>
  )
}
