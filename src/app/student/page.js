'use client'
import { useState, useEffect, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '../../lib/authContext'
import styles from './page.module.css'

import QuizList from '../components/quiz/QuizList'
import QuizTaking from '../components/quiz/QuizTaking'
import QuizResults from '../components/quiz/QuizResults'

const STUDENT_PROGRESS_PREFIX = 'intelliquiz_student_progress_'

function getStudentProgressKey(userId) {
  return `${STUDENT_PROGRESS_PREFIX}${userId}`
}

function saveStudentProgress(userId, data) {
  if (typeof window === 'undefined' || !userId) return
  try {
    localStorage.setItem(getStudentProgressKey(userId), JSON.stringify(data))
  } catch (e) {
    console.warn('Could not save student quiz progress:', e)
  }
}

function loadStudentProgress(userId) {
  if (typeof window === 'undefined' || !userId) return null
  try {
    const raw = localStorage.getItem(getStudentProgressKey(userId))
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function clearStudentProgress(userId) {
  if (typeof window === 'undefined') return
  try {
    if (userId) {
      localStorage.removeItem(getStudentProgressKey(userId))
    }
    const keysToRemove = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith(STUDENT_PROGRESS_PREFIX)) {
        keysToRemove.push(k)
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k))
  } catch (e) {
    console.warn('Could not clear student quiz progress:', e)
  }
}

export default function Student() {
  const { user, loading } = useAuth()
  const router = useRouter()

  const [quizzes, setQuizzes] = useState([])
  const [selectedQuiz, setSelectedQuiz] = useState(null)
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0)
  const [answers, setAnswers] = useState({})
  const [showResults, setShowResults] = useState(false)
  const [score, setScore] = useState(0)
  const [correctAnswersCount, setCorrectAnswersCount] = useState(0)
  const [serverTimeTaken, setServerTimeTaken] = useState(0)

  const [timeLeft, setTimeLeft] = useState(null)
  const [timeExpired, setTimeExpired] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')

  const [tabSwitchCount, setTabSwitchCount] = useState(0)
  const [showTabWarning, setShowTabWarning] = useState(false)

  const [explanations, setExplanations] = useState([])
  const [isFetchingExplanations, setIsFetchingExplanations] = useState(false)
  const [hidePrivateAnswers, setHidePrivateAnswers] = useState(false)

  const answersRef = useRef({})
  const selectedQuizRef = useRef(null)
  const startTimeRef = useRef(null)
  const attemptTokenRef = useRef(null)
  const timerRef = useRef(null)
  const isSubmittingRef = useRef(false)
  const timeExpiredRef = useRef(false)
  const tabSwitchCountRef = useRef(0)
  const restoredForUserRef = useRef(null)
  const submitQuizRef = useRef(null)

  useEffect(() => { answersRef.current = answers }, [answers])
  useEffect(() => { selectedQuizRef.current = selectedQuiz }, [selectedQuiz])
  useEffect(() => { timeExpiredRef.current = timeExpired }, [timeExpired])

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => stopTimer()
  }, [stopTimer])

  const fetchQuizzes = useCallback(async () => {
    try {
      const token = localStorage.getItem('token')
      const res = await fetch('/api/quizzes', {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      })
      const data = await res.json()
      if (res.ok) setQuizzes(data.quizzes || [])
    } catch (e) {
      console.error(e)
      setQuizzes([])
    }
  }, [])

  const fetchExplanationsFromReview = useCallback(async (review) => {
    const wrongQuestions = review
      .filter((r) => !r.isCorrect && r.selectedOptionIndex !== -1)
      .map((r) => ({
        questionId: r.questionId,
        question: r.question,
        options: r.options,
        correctAnswer: r.correctAnswer,
        studentAnswer: r.selectedOptionIndex
      }))

    if (wrongQuestions.length === 0) return

    setIsFetchingExplanations(true)
    try {
      const token = localStorage.getItem('token')
      const res = await fetch('/api/explain-answers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ wrongQuestions })
      })
      const data = await res.json()
      if (res.ok && data.explanations) setExplanations(data.explanations)
    } catch (e) {
      console.error('Failed to fetch explanations:', e)
    }
    setIsFetchingExplanations(false)
  }, [])

  const backToQuizList = useCallback(() => {
    stopTimer()
    clearStudentProgress(user?.id)
    startTimeRef.current = null
    attemptTokenRef.current = null
    isSubmittingRef.current = false
    setSelectedQuiz(null)
    selectedQuizRef.current = null
    setShowResults(false)
    setTimeLeft(null)
    setTimeExpired(false)
    setIsSubmitting(false)
    setSubmitError('')
    setAnswers({})
    answersRef.current = {}
    setCurrentQuestionIndex(0)
    tabSwitchCountRef.current = 0
    setTabSwitchCount(0)
    setShowTabWarning(false)
    setExplanations([])
    setHidePrivateAnswers(false)
    setServerTimeTaken(0)
  }, [stopTimer, user?.id])

  const submitQuiz = useCallback(async (expired = false, quizOverride = null, answersOverride = null) => {
    if (isSubmittingRef.current) return
    const activeQuiz = quizOverride || selectedQuizRef.current
    if (!activeQuiz) return

    isSubmittingRef.current = true
    setIsSubmitting(true)
    setSubmitError('')
    stopTimer()

    const curAnswers = answersOverride || answersRef.current || {}
    const payloadAnswers = (activeQuiz.questions || []).map((q, i) => {
      const questionId = q._id || q.id || i.toString()
      const selectedIndex = curAnswers[questionId]
      const selectedOptionText = selectedIndex !== undefined ? q.options[selectedIndex] : null
      return { questionId, selectedOptionText }
    })

    const elapsedSeconds = startTimeRef.current
      ? Math.max(1, Math.floor((Date.now() - startTimeRef.current) / 1000))
      : 0

    try {
      const token = localStorage.getItem('token')
      const res = await fetch('/api/results', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          quizId: activeQuiz._id,
          answers: payloadAnswers,
          timeTaken: elapsedSeconds,
          timeExpired: expired,
          attemptToken: attemptTokenRef.current
        })
      })
      const data = await res.json()

      if (res.ok && data.success && data.result) {
        clearStudentProgress(user?.id)
        attemptTokenRef.current = null

        const graded = data.result
        setScore(graded.score ?? 0)
        setCorrectAnswersCount(graded.correctAnswers ?? 0)
        setServerTimeTaken(graded.timeTaken ?? elapsedSeconds)

        const shouldHideAnswers = Boolean(graded.hideAnswers || activeQuiz.isPublic === false)
        setHidePrivateAnswers(shouldHideAnswers)

        if (!shouldHideAnswers && graded.review) {
          const updatedQuestions = activeQuiz.questions.map((q) => {
            const qid = String(q._id || q.id)
            const rev = graded.review.find((r) => String(r.questionId) === qid)
            const correctIdx = rev ? q.options.indexOf(rev.correctAnswerText) : -1
            return { ...q, correctAnswer: correctIdx }
          })
          setSelectedQuiz((prev) => (prev ? { ...prev, questions: updatedQuestions } : prev))
          fetchExplanationsFromReview(graded.review)
        }

        setShowResults(true)
      } else if (res.status === 409 || res.status === 403) {
        clearStudentProgress(user?.id)
        attemptTokenRef.current = null
        alert(data.message || 'This quiz cannot accept your submission.')
        backToQuizList()
        fetchQuizzes()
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
  }, [stopTimer, user?.id, fetchExplanationsFromReview, backToQuizList, fetchQuizzes])

  submitQuizRef.current = submitQuiz

  const startCountdown = useCallback((initialSeconds) => {
    stopTimer()
    setTimeLeft(initialSeconds)
    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          stopTimer()
          setTimeExpired(true)
          submitQuizRef.current?.(true)
          return 0
        }
        return prev - 1
      })
    }, 1000)
  }, [stopTimer])

  // Auth guard + restore any in-progress quiz after accidental browser refresh
  useEffect(() => {
    if (loading) return
    if (!user || user.role !== 'student') {
      router.push('/')
      return
    }

    fetchQuizzes()

    if (restoredForUserRef.current === user.id) return
    restoredForUserRef.current = user.id

    const saved = loadStudentProgress(user.id)
    if (!saved?.quiz?.questions?.length || !saved.startTime) return

    setSelectedQuiz(saved.quiz)
    selectedQuizRef.current = saved.quiz
    setAnswers(saved.answers || {})
    answersRef.current = saved.answers || {}
    setCurrentQuestionIndex(
      Math.min(saved.currentQuestionIndex || 0, Math.max(0, saved.quiz.questions.length - 1))
    )
    const restoredTabCount = saved.tabSwitchCount || 0
    tabSwitchCountRef.current = restoredTabCount
    setTabSwitchCount(restoredTabCount)
    setShowTabWarning(restoredTabCount === 1)
    setHidePrivateAnswers(saved.quiz.isPublic === false)
    setShowResults(false)
    setSubmitError('')
    startTimeRef.current = saved.startTime
    attemptTokenRef.current = saved.attemptToken || null

    if (saved.quiz.timerEnabled && saved.quiz.timeLimit > 0) {
      const totalSeconds = saved.quiz.timeLimit * 60
      const elapsed = Math.floor((Date.now() - saved.startTime) / 1000)
      const remaining = totalSeconds - elapsed
      if (remaining <= 0) {
        setTimeExpired(true)
        setTimeLeft(0)
        submitQuizRef.current?.(true, saved.quiz, saved.answers || {})
      } else {
        setTimeExpired(false)
        startCountdown(remaining)
      }
    } else {
      setTimeExpired(false)
      setTimeLeft(null)
    }
  }, [user, loading, router, fetchQuizzes, startCountdown])

  // Auto-save progress while taking a quiz
  useEffect(() => {
    if (!user?.id || !selectedQuiz || showResults || !startTimeRef.current) return
    saveStudentProgress(user.id, {
      quiz: selectedQuiz,
      answers,
      currentQuestionIndex,
      startTime: startTimeRef.current,
      attemptToken: attemptTokenRef.current,
      tabSwitchCount
    })
  }, [user?.id, selectedQuiz, showResults, answers, currentQuestionIndex, tabSwitchCount])

  // Anti-cheat: tab switch detection
  useEffect(() => {
    if (!selectedQuiz || showResults) return
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (isSubmittingRef.current || timeExpiredRef.current) return
        const next = tabSwitchCountRef.current + 1
        tabSwitchCountRef.current = next
        setTabSwitchCount(next)
        if (next === 1) setShowTabWarning(true)
        else if (next >= 2) submitQuizRef.current?.(false)
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [selectedQuiz, showResults])

  const shuffleArray = (arr) => [...arr].sort(() => Math.random() - 0.5)

  const startQuiz = async (quiz) => {
    if (!quiz?.questions?.length) {
      alert('This quiz has no questions.')
      return
    }

    try {
      const token = localStorage.getItem('token')
      const res = await fetch(`/api/quizzes/${quiz._id}/start`, {
        method: 'POST',
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      })
      const data = await res.json()
      if (!res.ok) {
        alert(data.message || 'This quiz is currently unavailable.')
        fetchQuizzes()
        return
      }
      attemptTokenRef.current = data.attemptToken || null
    } catch {
      alert('Network error while starting quiz. Please check your connection and try again.')
      return
    }

    const questionsWithShuffledOptions = quiz.questions.map((q) => ({
      ...q,
      options: shuffleArray(q.options || [])
    }))
    const preparedQuiz = { ...quiz, questions: questionsWithShuffledOptions }
    const now = Date.now()

    startTimeRef.current = now
    selectedQuizRef.current = preparedQuiz
    answersRef.current = {}
    isSubmittingRef.current = false

    setSelectedQuiz(preparedQuiz)
    setCurrentQuestionIndex(0)
    setAnswers({})
    setShowResults(false)
    setScore(0)
    setCorrectAnswersCount(0)
    setServerTimeTaken(0)
    setTimeExpired(false)
    setIsSubmitting(false)
    setSubmitError('')
    tabSwitchCountRef.current = 0
    setTabSwitchCount(0)
    setShowTabWarning(false)
    setExplanations([])
    setHidePrivateAnswers(quiz.isPublic === false)

    saveStudentProgress(user?.id, {
      quiz: preparedQuiz,
      answers: {},
      currentQuestionIndex: 0,
      startTime: now,
      attemptToken: attemptTokenRef.current,
      tabSwitchCount: 0
    })

    if (quiz.timerEnabled && quiz.timeLimit > 0) {
      startCountdown(quiz.timeLimit * 60)
    } else {
      stopTimer()
      setTimeLeft(null)
    }
  }

  const handleAnswer = (questionId, option) => {
    if (isSubmitting || timeExpired || tabSwitchCountRef.current >= 2) return
    setSubmitError('')
    setAnswers((prev) => ({ ...prev, [questionId]: option }))
  }

  if (loading) return (
    <div className={styles.container}>
      <div className={styles.loading}>Loading...</div>
    </div>
  )

  if (!user || user.role !== 'student') return (
    <div className={styles.container}>
      <div className={styles.loading}>Redirecting...</div>
    </div>
  )

  if (showResults && selectedQuiz) {
    return (
      <QuizResults
        quiz={selectedQuiz}
        score={score}
        correctAnswersCount={correctAnswersCount}
        answers={answers}
        timeTaken={serverTimeTaken}
        timeExpired={timeExpired}
        hideAnswers={hidePrivateAnswers || selectedQuiz.isPublic === false}
        explanations={explanations}
        isFetchingExplanations={isFetchingExplanations}
        user={user}
        onTakeAnother={backToQuizList}
        onViewResults={() => router.push('/results')}
        onGoHome={() => router.push('/')}
        onGoAllResults={() => router.push('/results')}
      />
    )
  }

  if (selectedQuiz?.questions?.length > 0) {
    return (
      <QuizTaking
        quiz={selectedQuiz}
        currentQuestionIndex={currentQuestionIndex}
        answers={answers}
        timeLeft={timeLeft}
        timeExpired={timeExpired}
        isSubmitting={isSubmitting}
        submitError={submitError}
        showTabWarning={showTabWarning}
        tabSwitchCount={tabSwitchCount}
        onAnswer={handleAnswer}
        onNext={() => setCurrentQuestionIndex((p) => p + 1)}
        onPrev={() => setCurrentQuestionIndex((p) => p - 1)}
        onNavigateTo={(i) => setCurrentQuestionIndex(i)}
        onSubmit={() => submitQuiz(false)}
        onRetrySubmit={() => submitQuiz(timeExpired)}
        onExit={backToQuizList}
        onDismissWarning={() => setShowTabWarning(false)}
      />
    )
  }

  return (
    <QuizList
      quizzes={quizzes}
      onStartQuiz={startQuiz}
      user={user}
      onGoHome={() => router.push('/')}
      onGoResults={() => router.push('/results')}
    />
  )
}
