import { afterEach, describe, expect, it, vi } from 'vitest'

import type {
  ActivePracticeState,
  AppSettings,
  MistakePattern,
  PracticeAttempt,
  PracticeSetupConfig,
  Question,
} from '../types'

import {
  CURRENT_STORAGE_SCHEMA_VERSION,
  defaultSettings,
  MAX_STORED_ATTEMPTS,
  storageService,
  STORAGE_KEY,
} from './storage'
import { calculateStatistics, mergeStatistics } from './statistics'
import {
  completeSession,
  createPracticeAttempt,
  createPracticeSession,
} from './practiceSession'

const configuration: PracticeSetupConfig = {
  operations: ['addition'],
  difficulty: 1,
  sessionLength: 5,
  mode: 'regular',
}

const question: Question = {
  id: 'question-1',
  operation: 'addition',
  firstOperand: 3,
  secondOperand: 4,
  displayText: '3 + 4 = ?',
  correctAnswer: 7,
  choices: [7, 6, 8, 5],
  difficulty: 1,
  source: 'regular',
}

const mistakePattern: MistakePattern = {
  id: 'mistake-1',
  operation: 'addition',
  firstOperand: 3,
  secondOperand: 4,
  correctAnswer: 7,
  difficulty: 1,
  incorrectCount: 1,
  similarCorrectCount: 0,
  lastIncorrectAt: '2026-10-21T10:00:00.000Z',
  mastered: false,
}

function createActivePractice(): ActivePracticeState {
  return {
    configuration,
    session: createPracticeSession(configuration),
    attempts: [],
    currentQuestion: question,
    selectedAnswer: 6,
    reviewPatterns: [],
    reviewPatternIndex: 0,
  }
}

function createReview(): ActivePracticeState {
  return {
    ...createActivePractice(),
    configuration: { ...configuration, mode: 'mistake-review' },
    currentQuestion: {
      ...question,
      source: 'mistake-review',
      mistakePatternId: mistakePattern.id,
    },
    reviewPatterns: [mistakePattern],
  }
}

function createUnavailableStorage(): Storage {
  const unavailable = () => {
    throw new Error('Storage is unavailable')
  }

  return {
    clear: unavailable,
    getItem: unavailable,
    key: unavailable,
    length: 0,
    removeItem: unavailable,
    setItem: unavailable,
  } as unknown as Storage
}

function createFullStorage(): Storage {
  return {
    clear: () => undefined,
    getItem: () => null,
    key: () => null,
    length: 0,
    removeItem: () => undefined,
    setItem: () => {
      throw new DOMException('Storage quota exceeded', 'QuotaExceededError')
    },
  } as unknown as Storage
}

function createValidStoredData() {
  const settings: AppSettings = {
    ...defaultSettings,
    defaultDifficulty: 3,
    defaultOperations: ['multiplication'],
  }
  const session = completeSession(createPracticeSession(configuration))
  const attempt = createPracticeAttempt(session, question, 6, false)

  return {
    schemaVersion: CURRENT_STORAGE_SCHEMA_VERSION,
    settings,
    sessions: [session],
    attempts: [attempt],
    archivedAttemptStatistics: {
      appStatistics: {
        attempted: 0,
        correct: 0,
        incorrect: 0,
        byOperation: {
          addition: { attempted: 0, correct: 0, incorrect: 0 },
          subtraction: { attempted: 0, correct: 0, incorrect: 0 },
          multiplication: { attempted: 0, correct: 0, incorrect: 0 },
          division: { attempted: 0, correct: 0, incorrect: 0 },
        },
        byDifficulty: {
          1: { attempted: 0, correct: 0, incorrect: 0 },
          2: { attempted: 0, correct: 0, incorrect: 0 },
          3: { attempted: 0, correct: 0, incorrect: 0 },
          4: { attempted: 0, correct: 0, incorrect: 0 },
        },
      },
      mistakeReviewAttempted: 0,
      mistakeReviewCorrect: 0,
    },
    mistakePatterns: [mistakePattern],
    activePractice: null,
  }
}

function createLargeAttempt(index: number): PracticeAttempt {
  const facts = [
    ['addition', 3, 4, 7],
    ['subtraction', 19, 8, 11],
    ['multiplication', 7, 12, 84],
    ['division', 90, 15, 6],
  ] as const
  const [operation, firstOperand, secondOperand, correctAnswer] =
    facts[index % facts.length]
  const source = index % 5 === 0 ? 'mistake-review' : 'regular'
  const selfReportedCorrect = index % 3 !== 0

  return {
    id: `large-attempt-${index}`,
    questionId: `large-question-${index}`,
    operation,
    firstOperand,
    secondOperand,
    correctAnswer,
    selectedAnswer: selfReportedCorrect ? correctAnswer : correctAnswer - 1,
    selfReportedCorrect,
    difficulty: ((index % 4) + 1) as 1 | 2 | 3 | 4,
    source,
    ...(source === 'mistake-review' ? { mistakePatternId: 'mistake-1' } : {}),
    attemptedAt: new Date(1_700_000_000_000 + index * 1_000).toISOString(),
    sessionId: `large-session-${Math.floor(index / 10)}`,
  }
}

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('storageService', () => {
  it('uses safe defaults when no stored data exists', () => {
    expect(storageService.loadSettings()).toEqual(defaultSettings)
    expect(storageService.loadCompletedSessions()).toEqual([])
    expect(storageService.loadAttempts()).toEqual([])
  })

  it('saves and loads selected settings with a schema version', () => {
    const settings: AppSettings = {
      ...defaultSettings,
      defaultDifficulty: 3,
      defaultOperations: ['multiplication'],
      defaultSessionLength: 20,
    }

    expect(storageService.saveSettings(settings)).toBe(true)
    expect(storageService.loadSettings()).toEqual(settings)

    const savedData = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as {
      schemaVersion: number
    }
    expect(savedData.schemaVersion).toBe(CURRENT_STORAGE_SCHEMA_VERSION)
  })

  it('recovers from corrupted, invalid, or unsupported stored data', () => {
    localStorage.setItem(STORAGE_KEY, '{not valid JSON')
    expect(storageService.loadSettings()).toEqual(defaultSettings)

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        schemaVersion: CURRENT_STORAGE_SCHEMA_VERSION,
        settings: { ...defaultSettings, defaultDifficulty: 99 },
        sessions: [],
        attempts: [],
      }),
    )
    expect(storageService.loadSettings()).toEqual(defaultSettings)

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ schemaVersion: CURRENT_STORAGE_SCHEMA_VERSION + 1 }),
    )
    expect(storageService.loadCompletedSessions()).toEqual([])

    localStorage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: 0 }))
    expect(storageService.loadAttempts()).toEqual([])
  })

  it('migrates v1 data and resets an invalid mistake-pattern category', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        settings: defaultSettings,
        sessions: [],
        attempts: [],
      }),
    )
    expect(storageService.loadSettings()).toEqual(defaultSettings)
    expect(storageService.loadMistakePatterns()).toEqual([])

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        schemaVersion: CURRENT_STORAGE_SCHEMA_VERSION,
        settings: defaultSettings,
        sessions: [],
        attempts: [],
        mistakePatterns: [mistakePattern, { id: 'not-a-complete-pattern' }],
      }),
    )
    expect(storageService.loadSettings()).toEqual(defaultSettings)
    expect(storageService.loadMistakePatterns()).toEqual([])
  })

  it('resets only invalid stored categories while preserving valid data', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const validData = createValidStoredData()

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...validData,
        settings: { ...validData.settings, defaultDifficulty: 99 },
      }),
    )
    expect(storageService.loadSettings()).toEqual(defaultSettings)
    expect(storageService.loadAttempts()).toEqual(validData.attempts)
    expect(storageService.loadCompletedSessions()).toEqual(validData.sessions)
    expect(storageService.loadMistakePatterns()).toEqual(validData.mistakePatterns)

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...validData, attempts: [{ id: 'incomplete-attempt' }] }),
    )
    expect(storageService.loadAttempts()).toEqual([])
    expect(storageService.loadSettings()).toEqual(validData.settings)
    expect(storageService.loadCompletedSessions()).toEqual(validData.sessions)
    expect(storageService.loadMistakePatterns()).toEqual(validData.mistakePatterns)

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...validData, sessions: [{ id: 'incomplete-session' }] }),
    )
    expect(storageService.loadCompletedSessions()).toEqual([])
    expect(storageService.loadSettings()).toEqual(validData.settings)
    expect(storageService.loadAttempts()).toEqual(validData.attempts)
    expect(storageService.loadMistakePatterns()).toEqual(validData.mistakePatterns)

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...validData, mistakePatterns: [{ id: 'incomplete-pattern' }] }),
    )
    expect(storageService.loadMistakePatterns()).toEqual([])
    expect(storageService.loadSettings()).toEqual(validData.settings)
    expect(storageService.loadAttempts()).toEqual(validData.attempts)
    expect(storageService.loadCompletedSessions()).toEqual(validData.sessions)
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/reset invalid stored settings/i),
      undefined,
    )
  })

  it('migrates the former mastery threshold to the new default of three', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 2,
        settings: { ...defaultSettings, masteryThreshold: 80 },
        sessions: [],
        attempts: [],
        mistakePatterns: [],
      }),
    )

    expect(storageService.loadSettings().masteryThreshold).toBe(3)
  })

  it('migrates existing settings with encouraging feedback enabled', () => {
    const legacySettings = { ...defaultSettings }
    Reflect.deleteProperty(legacySettings, 'feedbackEnabled')
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 3,
        settings: legacySettings,
        sessions: [],
        attempts: [],
        mistakePatterns: [],
      }),
    )

    expect(storageService.loadSettings().feedbackEnabled).toBe(true)
    expect(storageService.loadActivePractice()).toBeNull()
  })

  it('persists a validated active session and safely drops an invalid snapshot', () => {
    const activePractice = createActivePractice()

    expect(storageService.saveActivePractice(activePractice)).toBe(true)
    expect(storageService.loadActivePractice()).toEqual(activePractice)

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        schemaVersion: CURRENT_STORAGE_SCHEMA_VERSION,
        settings: defaultSettings,
        sessions: [],
        attempts: [],
        mistakePatterns: [],
        activePractice: { ...activePractice, selectedAnswer: 99 },
      }),
    )

    expect(storageService.loadActivePractice()).toBeNull()
    expect(storageService.loadSettings()).toEqual(defaultSettings)
  })

  it.each([
    ['missing correct choice', { choices: [0, 6, 8, 5] }],
    ['wrong sum among the choices', { correctAnswer: 8 }],
    [
      'wrong difference',
      { operation: 'subtraction', firstOperand: 10, displayText: '10 − 4 = ?' },
    ],
    ['wrong product', { operation: 'multiplication', displayText: '3 × 4 = ?' }],
    [
      'wrong quotient',
      { operation: 'division', firstOperand: 24, displayText: '24 ÷ 4 = ?' },
    ],
    [
      'division by zero',
      { operation: 'division', secondOperand: 0, displayText: '3 ÷ 0 = ?' },
    ],
    [
      'fractional division',
      {
        operation: 'division',
        displayText: '3 ÷ 4 = ?',
        correctAnswer: 0.75,
        choices: [0.75, 6, 8, 5],
      },
    ],
    ['misleading equation', { displayText: '9 + 4 = ?' }],
  ] satisfies [string, Partial<Question>][])(
    'drops only the active session for %s',
    (_, changes) => {
      const data = createValidStoredData()
      const activePractice = {
        ...createActivePractice(),
        currentQuestion: { ...question, ...changes },
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...data, activePractice }))

      expect(storageService.loadActivePractice()).toBeNull()
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual(data)
      expect(storageService.saveActivePractice(activePractice)).toBe(false)
    },
  )

  it.each([
    ['empty review list', { reviewPatterns: [] }],
    [
      'no unmastered review pattern',
      { reviewPatterns: [{ ...mistakePattern, mastered: true }] },
    ],
    ['invalid review index', { reviewPatternIndex: 1 }],
    ['unrelated pattern', { reviewPatterns: [{ ...mistakePattern, id: 'different' }] }],
    [
      'invalid review fact',
      { reviewPatterns: [{ ...mistakePattern, correctAnswer: 42 }] },
    ],
    [
      'empty review operations',
      { configuration: { ...configuration, mode: 'mistake-review', operations: [] } },
    ],
  ] satisfies [string, Partial<ActivePracticeState>][])(
    'drops only the saved review for %s',
    (_, changes) => {
      const data = createValidStoredData()
      const activePractice = { ...createReview(), ...changes }
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...data, activePractice }))

      expect(storageService.loadActivePractice()).toBeNull()
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual(data)
      expect(storageService.saveActivePractice(activePractice)).toBe(false)
    },
  )

  it.each([
    ['incorrect answer', { correctAnswer: 8 }],
    ['negative subtraction', { operation: 'subtraction', correctAnswer: -1 }],
    ['zero divisor', { operation: 'division', secondOperand: 0 }],
    ['remainder', { operation: 'division', correctAnswer: 0.75 }],
    [
      'negative divisor',
      { operation: 'division', firstOperand: 0, secondOperand: -2, correctAnswer: 0 },
    ],
    ['fractional operands', { firstOperand: 3.5, secondOperand: 3.5 }],
  ] satisfies [string, Partial<Question>][])(
    'isolates corrupt math in attempts and patterns: %s',
    (_, changes) => {
      const data = {
        ...createValidStoredData(),
        activePractice: createActivePractice(),
      }
      const attempt = { ...data.attempts[0], ...changes }
      const pattern = { ...mistakePattern, ...changes }
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...data, attempts: [attempt] }),
      )
      expect(storageService.loadAttempts()).toEqual([])
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
        ...data,
        attempts: [],
      })
      expect(storageService.saveAttempt(attempt)).toBe(false)

      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...data, mistakePatterns: [pattern] }),
      )
      expect(storageService.loadMistakePatterns()).toEqual([])
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
        ...data,
        mistakePatterns: [],
      })
      expect(storageService.saveMistakePatterns([pattern])).toBe(false)

      const activePractice = { ...data.activePractice, attempts: [attempt] }
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...data, activePractice }))
      expect(storageService.loadActivePractice()).toBeNull()
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
        ...data,
        activePractice: null,
      })
    },
  )

  it('keeps a valid review with a zero quotient and a self-reported result', () => {
    const review = createReview()
    const division: Question = {
      ...review.currentQuestion,
      operation: 'division',
      firstOperand: 0,
      secondOperand: 4,
      correctAnswer: 0,
      displayText: '0 ÷ 4 = ?',
      choices: [4, 1, 0, 2],
    }
    const saved = { ...review, currentQuestion: division, selectedAnswer: 0 }
    expect(storageService.saveActivePractice(saved)).toBe(true)
    expect(storageService.loadActivePractice()).toEqual(saved)
    const attempt = createPracticeAttempt(review.session, division, 1, true)
    expect(storageService.saveAttempt(attempt)).toBe(true)
    expect(storageService.loadAttempts()).toEqual([attempt])
  })

  it('persists validated mistake patterns', () => {
    expect(storageService.saveMistakePatterns([mistakePattern])).toBe(true)
    expect(storageService.loadMistakePatterns()).toEqual([mistakePattern])
    expect(
      storageService.saveMistakePatterns([{ id: 'invalid' } as MistakePattern]),
    ).toBe(false)
  })

  it('persists completed sessions and all required attempt fields', () => {
    const session = completeSession(createPracticeSession(configuration))
    const attempt = createPracticeAttempt(session, question, 6, false)

    expect(storageService.saveAttempt(attempt)).toBe(true)
    expect(storageService.saveCompletedSession(session)).toBe(true)
    expect(storageService.loadCompletedSessions()).toEqual([session])
    expect(storageService.loadAttempts()).toEqual([attempt])

    expect(storageService.loadAttempts()[0]).toMatchObject({
      selectedAnswer: 6,
      selfReportedCorrect: false,
      operation: 'addition',
      difficulty: 1,
      sessionId: session.id,
      attemptedAt: expect.any(String),
    })
  })

  it('keeps only the most recent detailed session summaries', () => {
    const completedSessions = Array.from({ length: 30 }, () =>
      completeSession(createPracticeSession(configuration)),
    )

    completedSessions.forEach((session) => {
      expect(storageService.saveCompletedSession(session)).toBe(true)
    })

    expect(storageService.loadCompletedSessions()).toHaveLength(25)
    expect(storageService.loadCompletedSessions()[0]?.id).toBe(completedSessions[5]?.id)
  })

  it('archives a several-thousand-attempt history while preserving aggregate totals', () => {
    const largeHistory = Array.from({ length: 5_000 }, (_, index) =>
      createLargeAttempt(index),
    )
    const finalAttempt = createLargeAttempt(5_000)

    storageService.saveSettings(defaultSettings)
    const storedData = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<
      string,
      unknown
    >
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...storedData, attempts: largeHistory }),
    )
    const usageBeforeArchiving = storageService.getStorageUsage()

    expect(storageService.saveAttempt(finalAttempt)).toBe(true)

    const detailedAttempts = storageService.loadAttempts()
    const archivedStatistics = storageService.loadArchivedAttemptStatistics()
    const combinedStatistics = mergeStatistics(
      archivedStatistics.appStatistics,
      calculateStatistics(detailedAttempts),
    )
    const usageAfterArchiving = storageService.getStorageUsage()

    expect(detailedAttempts).toHaveLength(MAX_STORED_ATTEMPTS)
    expect(combinedStatistics).toMatchObject({
      attempted: 5_001,
      correct: largeHistory.filter((attempt) => attempt.selfReportedCorrect).length + 1,
    })
    expect(archivedStatistics.mistakeReviewAttempted).toBeGreaterThan(0)
    expect(usageAfterArchiving.bytes).toBeLessThan(usageBeforeArchiving.bytes)
  })

  it('resets statistics without changing settings, then clears all app data', () => {
    const settings: AppSettings = {
      ...defaultSettings,
      defaultDifficulty: 4,
      defaultOperations: ['division'],
    }
    const session = completeSession(createPracticeSession(configuration))
    const attempt = createPracticeAttempt(session, question, 7, true)

    storageService.saveSettings(settings)
    storageService.saveAttempt(attempt)
    storageService.saveCompletedSession(session)
    storageService.saveMistakePatterns([mistakePattern])
    storageService.saveActivePractice(createActivePractice())

    expect(storageService.clearStatistics()).toBe(true)
    expect(storageService.loadSettings()).toEqual(settings)
    expect(storageService.loadAttempts()).toEqual([])
    expect(storageService.loadCompletedSessions()).toEqual([])
    expect(storageService.loadMistakePatterns()).toEqual([mistakePattern])
    expect(storageService.loadActivePractice()).not.toBeNull()

    expect(storageService.clear()).toBe(true)
    expect(storageService.loadSettings()).toEqual(defaultSettings)
    expect(storageService.loadMistakePatterns()).toEqual([])
    expect(storageService.loadActivePractice()).toBeNull()
  })

  it('clears only the active session snapshot when a session ends', () => {
    const activePractice = createActivePractice()
    storageService.saveActivePractice(activePractice)
    storageService.saveSettings({ ...defaultSettings, defaultDifficulty: 3 })

    expect(storageService.clearActivePractice()).toBe(true)
    expect(storageService.loadActivePractice()).toBeNull()
    expect(storageService.loadSettings().defaultDifficulty).toBe(3)
  })

  it('returns safe values when storage is unavailable or full', () => {
    const unavailableStorage = createUnavailableStorage()
    const fullStorage = createFullStorage()
    const session = completeSession(createPracticeSession(configuration))

    expect(storageService.loadSettings(unavailableStorage)).toEqual(defaultSettings)
    expect(storageService.saveSettings(defaultSettings, unavailableStorage)).toBe(false)
    expect(storageService.saveCompletedSession(session, fullStorage)).toBe(false)
  })
})
