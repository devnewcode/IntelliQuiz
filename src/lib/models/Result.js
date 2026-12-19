import mongoose from 'mongoose'
import './Quiz'
import './User'

const ResultSchema = new mongoose.Schema({
  quiz: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Quiz',
    required: true
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: false // Optional for guest player submissions
  },
  answers: [{
    questionId: String,
    selectedOption: Number,
    isCorrect: Boolean
  }],
  score: {
    type: Number,
    required: true,
    min: 0,
    max: 100
  },
  totalQuestions: {
    type: Number,
    required: true
  },
  correctAnswers: {
    type: Number,
    required: true
  },
  timeTaken: {
    type: Number,
    default: 0
  },
  completedAt: {
    type: Date,
    default: Date.now
  },
  guestName: { type: String, trim: true, default: '' },
  guestPhone: { type: String, trim: true, default: '' },
  guestEmail: { type: String, trim: true, default: '' }
})

ResultSchema.index({ quiz: 1, user: 1 })
ResultSchema.index(
  { quiz: 1, guestPhone: 1 },
  { unique: true, partialFilterExpression: { guestPhone: { $gt: '' } } }
)

export default mongoose.models.Result || mongoose.model('Result', ResultSchema)