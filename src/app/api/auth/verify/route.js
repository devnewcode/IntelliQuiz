import { NextResponse } from 'next/server'
import { verifyActiveUser, clearAuthCookie } from '../../../../lib/auth'

export async function GET(request) {
  try {
    const user = await verifyActiveUser(request)

    if (!user) {
      const response = NextResponse.json(
        { message: 'Invalid session or account no longer exists' },
        { status: 401 }
      )
      return clearAuthCookie(response)
    }

    return NextResponse.json({
      success: true,
      user
    })
  } catch (error) {
    console.error('Token verification error:', error)
    return NextResponse.json(
      { message: 'Internal server error' },
      { status: 500 }
    )
  }
}
