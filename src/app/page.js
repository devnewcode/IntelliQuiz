'use client'
import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '../lib/authContext'
import styles from './page.module.css'

import AuthForm from './components/AuthForm'
import StudentDashboard from './components/StudentDashboard'

export default function Home() {
  const { user, login, register, logout, loading } = useAuth()
  const router = useRouter()
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const isAdminRole = (role) => role === 'admin' || role === 'superadmin'

  useEffect(() => {
    if (!loading && user && isAdminRole(user.role)) {
      router.replace('/admin')
    }
  }, [user, loading, router])

  const handleLogin = async (formData) => {
    setError('')
    setIsSubmitting(true)
    const result = await login(formData.username, formData.password)
    if (result.success) {
      if (isAdminRole(result.user?.role)) {
        router.push('/admin')
      }
    } else {
      setError(result.error)
    }
    setIsSubmitting(false)
  }

  const handleRegister = async (formData) => {
    setError('')
    setSuccess('')
    setIsSubmitting(true)
    const result = await register({ ...formData, role: 'student' })
    if (result.success) {
      setSuccess('Account created successfully!')
    } else {
      setError(result.error)
    }
    setIsSubmitting(false)
  }

  if (loading) {
    return (
      <div className={styles.loadingContainer}>
        <div className={styles.spinner}></div>
        <p>Loading...</p>
      </div>
    )
  }

  if (user && isAdminRole(user.role)) {
    return (
      <div className={styles.loadingContainer}>
        <div className={styles.spinner}></div>
        <p>Redirecting to Admin Dashboard...</p>
      </div>
    )
  }

  if (user) {
    return <StudentDashboard user={user} logout={logout} />
  }

  return (
    <AuthForm
      onLogin={handleLogin}
      onRegister={handleRegister}
      isSubmitting={isSubmitting}
      error={error}
      success={success}
    />
  )
}
