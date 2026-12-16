import type { Question } from '../types'

type MathFact = Record<string, unknown> &
  Pick<Question, 'operation' | 'firstOperand' | 'secondOperand' | 'correctAnswer'>

export function isValidMathFact(value: unknown): value is MathFact {
  if (!value || typeof value !== 'object') return false
  const {
    operation,
    firstOperand: a,
    secondOperand: b,
    correctAnswer,
  } = value as Record<string, unknown>
  if (
    typeof a !== 'number' ||
    !Number.isSafeInteger(a) ||
    a < 0 ||
    typeof b !== 'number' ||
    !Number.isSafeInteger(b) ||
    b < 0 ||
    !Number.isSafeInteger(correctAnswer)
  ) {
    return false
  }

  switch (operation) {
    case 'addition':
      return a + b === correctAnswer
    case 'subtraction':
      return a >= b && a - b === correctAnswer
    case 'multiplication':
      return a * b === correctAnswer
    case 'division':
      return b > 0 && a % b === 0 && a / b === correctAnswer
    default:
      return false
  }
}

export function isValidQuestion(
  question: unknown,
): question is MathFact & { choices: number[] } {
  if (!isValidMathFact(question) || !('choices' in question)) return false
  const { choices } = question
  return (
    Array.isArray(choices) &&
    choices.length === 4 &&
    choices.every(Number.isSafeInteger) &&
    new Set(choices).size === 4 &&
    choices.includes(question.correctAnswer)
  )
}
