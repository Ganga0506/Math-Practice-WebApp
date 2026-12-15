import { useCallback, useEffect, useState } from 'react'

import type { Question } from '../../types'
import { getFeedbackMessage } from '../../services/feedback'

import { AnswerChoice } from './AnswerChoice'

export type SelfReportedResult = 'correct' | 'incorrect'

interface QuestionCardProps {
  question: Question
  currentQuestion: number
  totalQuestions?: number
  animationEnabled?: boolean
  feedbackEnabled?: boolean
  showExplanations?: boolean
  initialSelectedAnswer?: number | null
  onAnswerSelect?: (answer: number) => void
  onResult?: (result: SelfReportedResult, selectedAnswer: number) => void
}

function formatQuestionWithAnswer(question: Question) {
  return question.displayText.replace('?', String(question.correctAnswer))
}

function explainAnswer(question: Question) {
  const { firstOperand: a, secondOperand: b, correctAnswer: answer } = question
  switch (question.operation) {
    case 'addition':
      return `Start at ${a}. Move forward ${b} ${b === 1 ? 'step' : 'steps'} to reach ${answer}.`
    case 'subtraction':
      return `Add back ${b} to check. ${answer} + ${b} = ${a}.`
    case 'multiplication':
      if (a === 0 || b === 0) return 'Multiplying by 0 always gives 0.'
      if (a === 1) return `1 group of ${b} makes ${answer} in all.`
      return `${a} groups of ${b} make ${answer} in all.`
    case 'division':
      return `Check by multiplying. ${b} × ${answer} = ${a}.`
  }
}

function usePrefersReducedMotion(): boolean {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  )

  useEffect(() => {
    if (!window.matchMedia) {
      return undefined
    }

    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    const updatePreference = () => setPrefersReducedMotion(mediaQuery.matches)

    updatePreference()
    mediaQuery.addEventListener('change', updatePreference)
    return () => mediaQuery.removeEventListener('change', updatePreference)
  }, [])

  return prefersReducedMotion
}

export function QuestionCard({ question, ...props }: QuestionCardProps) {
  return <QuestionCardContent key={question.id} question={question} {...props} />
}

function QuestionCardContent({
  question,
  currentQuestion,
  totalQuestions,
  animationEnabled = true,
  feedbackEnabled = true,
  showExplanations = true,
  initialSelectedAnswer = null,
  onAnswerSelect,
  onResult,
}: QuestionCardProps) {
  const [selectedAnswer, setSelectedAnswer] = useState<number | null>(
    initialSelectedAnswer,
  )
  const [isCardFlipped, setIsCardFlipped] = useState(false)
  const [recordedResult, setRecordedResult] = useState<SelfReportedResult | null>(null)
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null)
  const prefersReducedMotion = usePrefersReducedMotion()
  const animationsActive = animationEnabled && !prefersReducedMotion

  const handleAnswerSelect = useCallback(
    (answer: number) => {
      setSelectedAnswer(answer)
      onAnswerSelect?.(answer)
    },
    [onAnswerSelect],
  )

  useEffect(() => {
    function handleNumberKey(event: KeyboardEvent) {
      const activeElement = document.activeElement
      const isTypingTarget =
        activeElement instanceof HTMLInputElement ||
        activeElement instanceof HTMLSelectElement ||
        activeElement instanceof HTMLTextAreaElement ||
        activeElement?.getAttribute('contenteditable') === 'true'
      const answerIndex = Number(event.key) - 1

      if (
        isTypingTarget ||
        isCardFlipped ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        !Number.isInteger(answerIndex) ||
        answerIndex < 0 ||
        answerIndex >= question.choices.length
      ) {
        return
      }

      event.preventDefault()
      handleAnswerSelect(question.choices[answerIndex])
    }

    window.addEventListener('keydown', handleNumberKey)
    return () => window.removeEventListener('keydown', handleNumberKey)
  }, [handleAnswerSelect, isCardFlipped, question.choices])

  function handleFlip() {
    if (selectedAnswer !== null) {
      setIsCardFlipped(true)
    }
  }

  function handleResult(result: SelfReportedResult) {
    if (recordedResult !== null) {
      return
    }

    setRecordedResult(result)
    setFeedbackMessage(feedbackEnabled ? getFeedbackMessage(result) : null)
    if (selectedAnswer !== null) {
      onResult?.(result, selectedAnswer)
    }
  }

  const questionProgress = totalQuestions
    ? `Question ${currentQuestion} of ${totalQuestions}`
    : `Question ${currentQuestion}`
  const cardClassName = [
    'question-card',
    isCardFlipped ? 'question-card--flipped' : '',
    animationsActive ? '' : 'question-card--no-animation',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <section aria-label={questionProgress} className="question-card-scene">
      <p aria-live="polite" className="sr-only" role="status">
        {questionProgress}. {question.displayText}
      </p>
      <p className="question-progress">{questionProgress}</p>
      <div className={cardClassName}>
        <div className="question-card__inner">
          <section
            aria-hidden={isCardFlipped}
            className="question-card__face question-card__face--front"
            inert={isCardFlipped}
          >
            <p className="card-kicker">Solve this problem</p>
            <p className="math-question">{question.displayText}</p>
            <fieldset className="answer-choice-grid">
              <legend className="sr-only">Choose an answer</legend>
              {question.choices.map((choice, index) => (
                <AnswerChoice
                  index={index}
                  isDisabled={isCardFlipped}
                  isSelected={selectedAnswer === choice}
                  key={choice}
                  onSelect={handleAnswerSelect}
                  value={choice}
                />
              ))}
            </fieldset>
            <button
              aria-expanded={isCardFlipped}
              className="button button--primary flip-button"
              disabled={selectedAnswer === null}
              onClick={handleFlip}
              type="button"
            >
              Flip Card <span aria-hidden="true">↻</span>
            </button>
          </section>

          <section
            aria-hidden={!isCardFlipped}
            className="question-card__face question-card__face--back"
            inert={!isCardFlipped}
          >
            <p className="card-kicker">Check your answer</p>
            <p className="math-answer">{formatQuestionWithAnswer(question)}</p>
            <div className="answer-review">
              <p>
                <span>Correct answer</span>
                <strong>{question.correctAnswer}</strong>
              </p>
              <p>
                <span>Your answer</span>
                <strong>{selectedAnswer}</strong>
              </p>
            </div>
            {isCardFlipped && showExplanations && (
              <p className="answer-explanation">{explainAnswer(question)}</p>
            )}
            <div className="result-actions">
              <button
                className="button result-button result-button--right"
                disabled={recordedResult !== null}
                onClick={() => handleResult('correct')}
                type="button"
              >
                <span aria-hidden="true">✓</span> I Got It Right
              </button>
              <button
                className="button result-button result-button--wrong"
                disabled={recordedResult !== null}
                onClick={() => handleResult('incorrect')}
                type="button"
              >
                <span aria-hidden="true">↗</span> I Got It Wrong
              </button>
            </div>
            {feedbackMessage && (
              <p className="result-confirmation" role="status">
                {feedbackMessage}
              </p>
            )}
          </section>
        </div>
      </div>
      <p aria-live="polite" className="sr-only" role="status">
        {isCardFlipped
          ? `The answer is revealed. The correct answer is ${question.correctAnswer}.`
          : ''}
      </p>
    </section>
  )
}
