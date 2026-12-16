import { useEffect, useState } from 'react'
import {
  Navigate,
  useBeforeUnload,
  useBlocker,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router'

import {
  QuestionCard,
  type SelfReportedResult,
} from '../components/practice/QuestionCard'
import { ProgressBar } from '../components/practice/ProgressBar'
import { AppErrorMessage } from '../components/common/AppErrorMessage'
import { PageContainer } from '../components/layout/PageContainer'
import { usePracticeSession } from '../hooks/usePracticeSession'
import {
  getActiveMistakePatterns,
  remainingReviewPatterns,
} from '../services/mistakePatterns'
import { completeSession, isValidPracticeSetup } from '../services/practiceSession'
import {
  generateSimilarQuestion,
  isRelatedReviewQuestion,
} from '../services/similarQuestionGenerator'
import { getFeedbackMessage } from '../services/feedback'
import { playResultSound } from '../services/resultSound'
import { storageService } from '../services/storage'
import type { ActivePracticeState, PracticeSetupConfig } from '../types'

interface PracticeSessionLocationState {
  configuration?: PracticeSetupConfig
}

export function PracticeSessionPage() {
  const location = useLocation()
  const navigationType = useNavigationType()
  const state = location.state as PracticeSessionLocationState | null
  const [restoredPractice] = useState(() => {
    // Reload retains both the setup and the history key. Start Session pushes a new entry.
    if (state?.configuration && navigationType !== 'POP') return null

    const saved = storageService.loadActivePractice()
    if (
      state?.configuration &&
      saved?.historyKey &&
      saved.historyKey !== location.key
    ) {
      return null
    }
    if (saved?.configuration.mode !== 'mistake-review') return saved

    // Older saves may still point at a pattern that has since been mastered.
    const latest = storageService.loadMistakePatterns()
    const reviewPatterns = remainingReviewPatterns(
      saved.reviewPatterns,
      latest.length ? latest : saved.reviewPatterns,
      saved.reviewPatternIndex,
    )
    const next = reviewPatterns[0]
    const restored = { ...saved, reviewPatterns, reviewPatternIndex: 0 }
    if (!next || saved.currentQuestion.source === 'regular') return restored
    if (next.id === saved.currentQuestion.mistakePatternId) {
      if (isRelatedReviewQuestion(saved.currentQuestion, next)) return restored
      // Earlier versions tagged generic fallback questions with the pattern ID.
      const currentQuestion = { ...saved.currentQuestion, source: 'regular' as const }
      delete currentQuestion.mistakePatternId
      return { ...restored, currentQuestion }
    }
    return {
      ...restored,
      currentQuestion: generateSimilarQuestion(next, {
        previousQuestion: saved.currentQuestion,
      }),
      selectedAnswer: null,
    }
  })
  const configuration = restoredPractice?.configuration ?? state?.configuration

  if (
    !isValidPracticeSetup(configuration) ||
    (configuration.mode === 'mistake-review' &&
      !restoredPractice &&
      getActiveMistakePatterns(storageService.loadMistakePatterns()).length === 0)
  ) {
    return <Navigate to="/practice/setup" replace />
  }

  if (
    restoredPractice?.configuration.mode === 'mistake-review' &&
    restoredPractice.reviewPatterns.length === 0
  ) {
    return <FinishRestoredReview saved={restoredPractice} />
  }

  return (
    <ActivePracticeSession
      configuration={configuration}
      historyKey={location.key}
      restoredPractice={restoredPractice}
    />
  )
}

function FinishRestoredReview({ saved }: { saved: ActivePracticeState }) {
  const navigate = useNavigate()
  useEffect(() => {
    const session = completeSession(saved.session)
    storageService.saveCompletedSession(session)
    storageService.clearActivePractice()
    navigate('/practice/summary', {
      replace: true,
      state: {
        configuration: saved.configuration,
        session,
        attempts: saved.attempts,
        masteredAll: true,
      },
    })
  }, [navigate, saved])
  return null
}

interface ActivePracticeSessionProps {
  configuration: PracticeSetupConfig
  historyKey: string
  restoredPractice: ActivePracticeState | null
}

function ActivePracticeSession({
  configuration,
  historyKey,
  restoredPractice,
}: ActivePracticeSessionProps) {
  const navigate = useNavigate()
  const [preferences] = useState(() => storageService.loadSettings())
  const { feedbackEnabled, showExplanations, soundEffectsEnabled } = preferences
  const [animationEnabled, setAnimationEnabled] = useState(
    preferences.cardAnimationEnabled,
  )
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null)
  const {
    attempts,
    currentQuestion,
    endSession,
    recordResult,
    selectedAnswer,
    session,
    setSelectedAnswer,
    setStorageWarning,
    storageWarning,
  } = usePracticeSession(configuration, historyKey, restoredPractice)
  const totalQuestions =
    session.sessionLength === 'continuous' ? undefined : session.sessionLength
  const isContinuous = totalQuestions === undefined

  useEffect(() => {
    if (!feedbackMessage) {
      return undefined
    }

    const timeoutId = window.setTimeout(() => setFeedbackMessage(null), 3_000)
    return () => window.clearTimeout(timeoutId)
  }, [feedbackMessage])

  useBeforeUnload(
    (event) => {
      if (!session.isActive) {
        return
      }

      event.preventDefault()
      event.returnValue = ''
    },
    { capture: true },
  )

  const blocker = useBlocker(({ historyAction, nextLocation }) => {
    // Completion replaces the session route before React renders the inactive state.
    const finishingSession =
      historyAction === 'REPLACE' && nextLocation.pathname === '/practice/summary'
    return session.isActive && !finishingSession
  })

  function navigateToSummary() {
    const completedSession = endSession()
    navigate('/practice/summary', {
      replace: true,
      state: { configuration, ...completedSession },
    })
  }

  function handleResult(result: SelfReportedResult, selectedAnswer: number) {
    setFeedbackMessage(feedbackEnabled ? getFeedbackMessage(result) : null)
    const outcome = recordResult(result, selectedAnswer)
    if (soundEffectsEnabled) void playResultSound(result)

    if (outcome.kind === 'completed') {
      navigate('/practice/summary', {
        replace: true,
        state: { configuration, ...outcome.completedSession },
      })
    }
  }

  function handleEndSession() {
    const shouldEnd = window.confirm('End this practice session and view your summary?')
    if (shouldEnd) {
      navigateToSummary()
    }
  }

  function handleAnimationChange(enabled: boolean) {
    setAnimationEnabled(enabled)

    const settings = storageService.loadSettings()
    if (!storageService.saveSettings({ ...settings, cardAnimationEnabled: enabled })) {
      setStorageWarning(
        'Your card preference will work for now, but it could not be saved on this device.',
      )
    }
  }

  return (
    <PageContainer className="practice-session-page">
      <div className="practice-session-header">
        <div>
          <p className="eyebrow">Practice time</p>
          <h1>Take your time—you&apos;ve got this!</h1>
        </div>
        <label className="animation-setting">
          <input
            checked={animationEnabled}
            onChange={(event) => handleAnimationChange(event.target.checked)}
            type="checkbox"
          />
          <span>Use card-flip animation</span>
        </label>
      </div>

      {totalQuestions !== undefined && (
        <ProgressBar completed={attempts.length} total={totalQuestions} />
      )}

      {configuration.mode === 'mistake-review' &&
        currentQuestion.source === 'regular' && (
          <p>
            This is a regular practice question. Your mastery progress stays the same.
          </p>
        )}
      <QuestionCard
        animationEnabled={animationEnabled}
        currentQuestion={session.currentQuestionIndex + 1}
        feedbackEnabled={feedbackEnabled}
        initialSelectedAnswer={selectedAnswer}
        onAnswerSelect={setSelectedAnswer}
        onResult={handleResult}
        question={currentQuestion}
        showExplanations={showExplanations}
        totalQuestions={totalQuestions}
      />

      {feedbackMessage && (
        <p aria-live="polite" className="session-feedback" role="status">
          {feedbackMessage}
        </p>
      )}

      {storageWarning && <AppErrorMessage kind="storage" inline />}

      {isContinuous && (
        <button
          className="button button--secondary end-session-button"
          onClick={handleEndSession}
          type="button"
        >
          End Session
        </button>
      )}

      {blocker.state === 'blocked' && (
        <div
          aria-describedby="leave-session-description"
          aria-labelledby="leave-session-title"
          aria-modal="true"
          className="leave-session-dialog"
          role="dialog"
        >
          <div className="leave-session-dialog__content">
            <h2 id="leave-session-title">Keep practicing?</h2>
            <p id="leave-session-description">
              Your current question is saved. Continue to keep practicing, or end this
              session and leave.
            </p>
            <div className="leave-session-dialog__actions">
              <button
                className="button button--secondary"
                onClick={blocker.reset}
                type="button"
              >
                Continue Session
              </button>
              <button
                className="button button--primary"
                onClick={() => {
                  endSession()
                  blocker.proceed()
                }}
                type="button"
              >
                End and Leave
              </button>
            </div>
          </div>
        </div>
      )}
    </PageContainer>
  )
}
