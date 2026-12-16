import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, Link, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PracticeSetupConfig } from '../types'
import type { MistakePattern } from '../types'
import { STORAGE_KEY, storageService } from '../services/storage'

import { PracticeSessionPage } from './PracticeSessionPage'
import { PracticeSetupPage } from './PracticeSetupPage'
import { SessionSummaryPage } from './SessionSummaryPage'

const fiveQuestionConfiguration: PracticeSetupConfig = {
  operations: ['addition'],
  difficulty: 1,
  sessionLength: 5,
  mode: 'regular',
}

const reviewPattern: MistakePattern = {
  id: 'mistake-review-1',
  operation: 'addition',
  firstOperand: 4,
  secondOperand: 3,
  correctAnswer: 7,
  difficulty: 1,
  incorrectCount: 1,
  similarCorrectCount: 0,
  lastIncorrectAt: '2026-10-21T10:00:00.000Z',
  mastered: false,
}

function renderSession(configuration?: PracticeSetupConfig, key?: string) {
  const router = createMemoryRouter(
    [
      { path: '/practice/setup', element: <PracticeSetupPage /> },
      {
        path: '/practice/session',
        element: (
          <>
            <Link to="/statistics">Leave practice</Link>
            <PracticeSessionPage />
          </>
        ),
      },
      { path: '/practice/summary', element: <SessionSummaryPage /> },
      { path: '/statistics', element: <h1>Statistics destination</h1> },
    ],
    {
      initialEntries: [
        '/practice/setup',
        {
          pathname: '/practice/session',
          key,
          state: configuration ? { configuration } : null,
        },
        '/statistics',
      ],
      initialIndex: 1,
    },
  )
  return { ...render(<RouterProvider router={router} />), router }
}

async function answerCurrentQuestion(user: ReturnType<typeof userEvent.setup>) {
  const answerChoice = screen.getAllByRole('button', { name: /^answer choice 1:/i })[0]
  await user.click(answerChoice)
  await user.click(screen.getByRole('button', { name: /flip card/i }))
  await user.click(screen.getByRole('button', { name: /i got it right/i }))
}

async function recordCurrentQuestionAsWrong(user: ReturnType<typeof userEvent.setup>) {
  const answerChoice = screen.getAllByRole('button', { name: /^answer choice 1:/i })[0]
  await user.click(answerChoice)
  await user.click(screen.getByRole('button', { name: /flip card/i }))
  await user.click(screen.getByRole('button', { name: /i got it wrong/i }))
}

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('PracticeSessionPage', () => {
  it.each([
    ['no setup or saved session', undefined],
    ['no selected operations', { ...fiveQuestionConfiguration, operations: [] }],
    [
      'no active mistakes to review',
      { ...fiveQuestionConfiguration, mode: 'mistake-review' },
    ],
  ] satisfies [string, PracticeSetupConfig | undefined][])(
    'redirects to setup with %s',
    async (_, configuration) => {
      const { router } = renderSession(configuration)

      await waitFor(() =>
        expect(router.state.location.pathname).toBe('/practice/setup'),
      )
      expect(router.state.historyAction).toBe('REPLACE')
      expect(
        screen.getByRole('heading', { name: /let's make your math plan/i }),
      ).toBeVisible()
      expect(screen.getByRole('button', { name: /start session/i })).toBeVisible()
      expect(storageService.loadActivePractice()).toBeNull()
      expect(storageService.loadCompletedSessions()).toHaveLength(0)
    },
  )

  it.each([true, false])('honors Show explanations set to %s', async (enabled) => {
    const user = userEvent.setup()
    storageService.saveSettings({
      ...storageService.loadSettings(),
      showExplanations: enabled,
    })
    renderSession(fiveQuestionConfiguration)
    const { currentQuestion } = storageService.loadActivePractice()!

    await user.keyboard('2')
    await user.click(screen.getByRole('button', { name: /flip card/i }))
    const equation = currentQuestion.displayText.replace(
      '?',
      String(currentQuestion.correctAnswer),
    )
    expect(screen.getByText(equation)).toBeVisible()
    expect(screen.getByText('Your answer')).toBeVisible()
    expect(screen.queryByText(/look at the numbers and operation/i)).toBeNull()
    expect(screen.queryByText(/^Start at /) !== null).toBe(enabled)
  })

  it('plays sounds only for self-reported results when sound effects are enabled', async () => {
    const user = userEvent.setup()
    const start = vi.fn()
    const setFrequency = vi.fn()
    const AudioContextMock = vi.fn(
      class {
        currentTime = 0
        state = 'running'
        destination = {}
        createOscillator() {
          return {
            frequency: { setValueAtTime: setFrequency },
            connect: vi.fn(),
            start,
            stop: vi.fn(),
          }
        }
        createGain() {
          return {
            gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
            connect: vi.fn(),
          }
        }
      },
    )
    vi.stubGlobal('AudioContext', AudioContextMock)
    storageService.saveSettings({
      ...storageService.loadSettings(),
      soundEffectsEnabled: true,
      feedbackEnabled: false,
      showExplanations: false,
    })
    const first = renderSession(fiveQuestionConfiguration)
    await user.keyboard('1')
    await user.click(screen.getByRole('button', { name: /flip card/i }))
    expect(AudioContextMock).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /i got it right/i }))
    expect(start).toHaveBeenCalledTimes(1)
    const rightNotes = setFrequency.mock.calls
    setFrequency.mockClear()
    await recordCurrentQuestionAsWrong(user)
    expect(start).toHaveBeenCalledTimes(2)
    expect(setFrequency.mock.calls).not.toEqual(rightNotes)
    expect(AudioContextMock).toHaveBeenCalledOnce()
    first.unmount()

    storageService.saveSettings({
      ...storageService.loadSettings(),
      soundEffectsEnabled: false,
      feedbackEnabled: true,
    })
    renderSession(fiveQuestionConfiguration)
    await answerCurrentQuestion(user)
    await recordCurrentQuestionAsWrong(user)
    expect(start).toHaveBeenCalledTimes(2)
    expect(storageService.loadAttempts()).toHaveLength(4)
  })

  it('completes a five-question session end to end and shows the summary', async () => {
    const user = userEvent.setup()
    renderSession(fiveQuestionConfiguration)

    expect(screen.getByText('Question 1 of 5')).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')

    for (let questionNumber = 1; questionNumber <= 5; questionNumber += 1) {
      await answerCurrentQuestion(user)

      if (questionNumber < 5) {
        await screen.findByText(`Question ${questionNumber + 1} of 5`)
      }
    }

    expect(
      await screen.findByRole('heading', { name: /great effort/i }),
    ).toBeInTheDocument()
    expect(screen.getByText('5 correct answers')).toBeInTheDocument()
    expect(screen.getByText('Questions attempted').parentElement).toHaveTextContent('5')
    expect(storageService.loadAttempts()).toHaveLength(5)
    expect(storageService.loadCompletedSessions()).toHaveLength(1)
    expect(storageService.loadActivePractice()).toBeNull()
    expect(screen.getByRole('button', { name: /practice again/i })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /practice mistakes/i }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /change settings/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /view statistics/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /return home/i })).toBeInTheDocument()
  })

  it('ends a continuous session end to end and shows its partial summary', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    renderSession({ ...fiveQuestionConfiguration, sessionLength: 'continuous' })

    expect(screen.getByText('Question 1')).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()

    await answerCurrentQuestion(user)
    await screen.findByText('Question 2')
    await answerCurrentQuestion(user)
    await screen.findByText('Question 3')

    await user.click(screen.getByRole('button', { name: /end session/i }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /great effort/i })).toBeInTheDocument()
    })
    expect(screen.getByText('2 correct answers')).toBeInTheDocument()
    expect(screen.getByText('Questions attempted').parentElement).toHaveTextContent('2')
    expect(storageService.loadActivePractice()).toBeNull()
  })

  it('restores progress when reload retains the original history entry and setup', async () => {
    const user = userEvent.setup()
    const first = renderSession(fiveQuestionConfiguration)
    await recordCurrentQuestionAsWrong(user)
    await user.click(screen.getByRole('button', { name: /^answer choice 2:/i }))
    const saved = storageService.loadActivePractice()
    expect(saved?.session.attempted).toBe(1)
    const entry = first.router.state.location
    first.unmount()

    renderSession(entry.state.configuration, entry.key)

    expect(screen.getByText('Question 2 of 5')).toBeVisible()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1')
    expect(screen.getByRole('button', { name: /^answer choice 2:/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(storageService.loadActivePractice()).toEqual(saved)
    await user.click(screen.getByRole('button', { name: /flip card/i }))
    await user.click(screen.getByRole('button', { name: /i got it right/i }))
    expect(screen.getByText('Question 3 of 5')).toBeVisible()
    expect(storageService.loadActivePractice()?.session).toMatchObject({
      id: saved?.session.id,
      attempted: 2,
      correct: 1,
      incorrect: 1,
    })
    expect(storageService.loadAttempts()).toHaveLength(2)
  })

  it.each([1, 2, 3, 4])('persists number key %i across reload', async (key) => {
    const user = userEvent.setup()
    const first = renderSession(fiveQuestionConfiguration)
    const entry = first.router.state.location
    const question = storageService.loadActivePractice()!.currentQuestion
    const answer = question.choices[key - 1]
    const name = `Answer choice ${key}: ${answer}`

    await user.keyboard(String(key))
    expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true')
    expect(storageService.loadActivePractice()?.selectedAnswer).toBe(answer)
    first.unmount()

    renderSession(entry.state.configuration, entry.key)
    expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: /flip card/i }))
    await user.keyboard(key === 1 ? '2' : '1')
    expect(storageService.loadActivePractice()?.selectedAnswer).toBe(answer)
    await user.click(screen.getByRole('button', { name: /i got it right/i }))
    expect(storageService.loadAttempts()).toMatchObject([
      { questionId: question.id, selectedAnswer: answer },
    ])
    expect(storageService.loadActivePractice()?.selectedAnswer).toBeNull()
  })

  it('starts fresh for a different history entry with the same setup', async () => {
    const user = userEvent.setup()
    const first = renderSession(fiveQuestionConfiguration, 'first')
    await answerCurrentQuestion(user)
    const saved = storageService.loadActivePractice()
    first.unmount()

    renderSession(fiveQuestionConfiguration, 'second')

    expect(screen.getByText('Question 1 of 5')).toBeVisible()
    expect(storageService.loadActivePractice()?.session.id).not.toBe(saved?.session.id)
  })

  it('restores the active question and a selected answer without router state', async () => {
    const user = userEvent.setup()
    const firstRender = renderSession(fiveQuestionConfiguration)
    const answerChoice = screen.getAllByRole('button', {
      name: /^answer choice 2:/i,
    })[0]
    const questionText = document.querySelector('.math-question')?.textContent

    await user.click(answerChoice)
    await waitFor(() => {
      expect(storageService.loadActivePractice()?.selectedAnswer).toBe(
        Number(answerChoice.getAttribute('aria-label')?.replace(/^.*: /, '')),
      )
    })

    firstRender.unmount()
    renderSession()

    expect(screen.getByText(questionText ?? '')).toBeInTheDocument()
    expect(
      screen.getAllByRole('button', { name: /^answer choice 2:/i })[0],
    ).toHaveAttribute('aria-pressed', 'true')
  })

  it.each([
    ['Back', -1, '/practice/setup'],
    ['Forward', 1, '/statistics'],
  ] as const)('protects progress on browser %s', async (_, delta, destination) => {
    const user = userEvent.setup()
    const { router } = renderSession(fiveQuestionConfiguration)
    await answerCurrentQuestion(user)
    await screen.findByText('Question 2 of 5')
    const choice = screen.getByRole('button', { name: /^answer choice 2:/i })
    await user.click(choice)
    const saved = storageService.loadActivePractice()

    await act(() => router.navigate(delta))
    expect(screen.getByRole('dialog', { name: /keep practicing/i })).toBeVisible()
    await user.click(screen.getByRole('button', { name: /continue session/i }))
    expect(router.state.location.pathname).toBe('/practice/session')
    expect(screen.getByText('Question 2 of 5')).toBeVisible()
    expect(choice).toHaveAttribute('aria-pressed', 'true')
    expect(storageService.loadActivePractice()).toEqual(saved)
    expect(storageService.loadCompletedSessions()).toHaveLength(0)

    await act(() => router.navigate(delta))
    await user.click(screen.getByRole('button', { name: /end and leave/i }))
    await waitFor(() => expect(router.state.location.pathname).toBe(destination))
    expect(storageService.loadActivePractice()).toBeNull()
    expect(storageService.loadCompletedSessions()).toMatchObject([
      { id: saved?.session.id, attempted: 1, correct: 1, isActive: false },
    ])
    expect(storageService.loadAttempts()).toHaveLength(1)
  })

  it('lets a child continue or end an active session before leaving', async () => {
    const user = userEvent.setup()
    renderSession(fiveQuestionConfiguration)

    await user.click(screen.getByRole('link', { name: /leave practice/i }))
    expect(screen.getByRole('dialog', { name: /keep practicing/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /continue session/i }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('Question 1 of 5')).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: /leave practice/i }))
    await user.click(screen.getByRole('button', { name: /end and leave/i }))

    expect(
      await screen.findByRole('heading', { name: /statistics destination/i }),
    ).toBeInTheDocument()
    expect(storageService.loadActivePractice()).toBeNull()
    expect(storageService.loadCompletedSessions()).toHaveLength(1)
  })

  it('stores an incorrect self-reported answer as a mistake pattern', async () => {
    const user = userEvent.setup()
    renderSession(fiveQuestionConfiguration)

    await recordCurrentQuestionAsWrong(user)
    await screen.findByText('Question 2 of 5')

    expect(storageService.loadMistakePatterns()).toHaveLength(1)
    expect(storageService.loadMistakePatterns()[0]).toMatchObject({
      operation: 'addition',
      difficulty: 1,
      incorrectCount: 1,
      similarCorrectCount: 0,
    })
  })

  it('redirects an empty saved review to setup without recording mastery', async () => {
    storageService.saveMistakePatterns([reviewPattern])
    const first = renderSession({
      ...fiveQuestionConfiguration,
      mode: 'mistake-review',
    })
    first.unmount()
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
    data.activePractice.reviewPatterns = []
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))

    const { router } = renderSession()
    await waitFor(() => expect(router.state.location.pathname).toBe('/practice/setup'))
    expect(storageService.loadActivePractice()).toBeNull()
    expect(storageService.loadMistakePatterns()).toEqual([reviewPattern])
    expect(storageService.loadCompletedSessions()).toEqual([])
  })

  it('does not record false mastery when saved mistake data is corrupt', async () => {
    const user = userEvent.setup()
    storageService.saveMistakePatterns([reviewPattern])
    const first = renderSession({
      ...fiveQuestionConfiguration,
      mode: 'mistake-review',
    })
    const saved = storageService.loadActivePractice()
    first.unmount()
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
    data.mistakePatterns[0].correctAnswer = 99
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))

    renderSession(undefined, saved?.historyKey)
    expect(storageService.loadMistakePatterns()).toEqual([])
    expect(storageService.loadActivePractice()).toEqual(saved)
    expect(storageService.loadCompletedSessions()).toEqual([])
    expect(screen.queryByText(/mastered all/i)).toBeNull()
    await answerCurrentQuestion(user)
    expect(screen.getByText('Question 2 of 5')).toBeVisible()
    expect(storageService.loadMistakePatterns()).toMatchObject([
      { id: reviewPattern.id, similarCorrectCount: 1, mastered: false },
    ])
  })

  it.each([true, false])(
    'skips mastery for a fallback after reload (right: %s)',
    async (right) => {
      const first = {
        ...reviewPattern,
        firstOperand: 4,
        secondOperand: 4,
        correctAnswer: 8,
        incorrectCount: 5,
      }
      const other = { ...reviewPattern, id: 'other' }
      storageService.saveMistakePatterns([first, other])
      vi.spyOn(Math, 'random').mockReturnValue(0.5)
      const user = userEvent.setup()
      const view = renderSession({
        ...fiveQuestionConfiguration,
        mode: 'mistake-review',
      })
      const saved = storageService.loadActivePractice()!
      expect(saved.currentQuestion.source).toBe('regular')
      expect(saved.currentQuestion.mistakePatternId).toBeUndefined()
      view.unmount()
      renderSession(undefined, saved.historyKey)
      expect(storageService.loadActivePractice()?.currentQuestion).toEqual(
        saved.currentQuestion,
      )
      if (right) await answerCurrentQuestion(user)
      else await recordCurrentQuestionAsWrong(user)
      expect(storageService.loadMistakePatterns()).toEqual([first, other])
      expect(storageService.loadAttempts()).toMatchObject([
        { source: 'regular', selfReportedCorrect: right },
      ])
      expect(
        storageService.loadActivePractice()?.currentQuestion.mistakePatternId,
      ).toBe(other.id)
    },
  )

  it('records correct review progress on the source mistake pattern', async () => {
    storageService.saveMistakePatterns([reviewPattern])
    const user = userEvent.setup()
    renderSession({
      operations: ['addition'],
      difficulty: 1,
      sessionLength: 5,
      mode: 'mistake-review',
    })

    await answerCurrentQuestion(user)
    await screen.findByText('Question 2 of 5')

    expect(storageService.loadMistakePatterns()[0]).toMatchObject({
      id: reviewPattern.id,
      similarCorrectCount: 1,
      mastered: false,
    })
    expect(storageService.loadAttempts()[0]).toMatchObject({
      source: 'mistake-review',
      mistakePatternId: reviewPattern.id,
    })
  })

  it('completes a mixed-operation session and records only enabled operations', async () => {
    const user = userEvent.setup()
    const configuration: PracticeSetupConfig = {
      ...fiveQuestionConfiguration,
      operations: ['addition', 'subtraction', 'multiplication', 'division'],
    }
    renderSession(configuration)

    for (let questionNumber = 1; questionNumber <= 5; questionNumber += 1) {
      await answerCurrentQuestion(user)
      if (questionNumber < 5) {
        await screen.findByText(`Question ${questionNumber + 1} of 5`)
      }
    }

    expect(
      await screen.findByRole('heading', { name: /great effort/i }),
    ).toBeInTheDocument()
    expect(storageService.loadAttempts()).toHaveLength(5)
    expect(
      storageService
        .loadAttempts()
        .every((attempt) => configuration.operations.includes(attempt.operation)),
    ).toBe(true)
  })

  it.each([5, 'continuous'] as const)(
    'finishes review (length %s) when the last pattern is mastered',
    async (sessionLength) => {
      storageService.saveMistakePatterns([reviewPattern])
      storageService.saveSettings({
        ...storageService.loadSettings(),
        masteryThreshold: 1,
      })
      const user = userEvent.setup()
      renderSession({
        ...fiveQuestionConfiguration,
        sessionLength,
        mode: 'mistake-review',
      })

      await answerCurrentQuestion(user)

      expect(storageService.loadMistakePatterns()).toMatchObject([
        { id: reviewPattern.id, similarCorrectCount: 1, mastered: true },
      ])
      expect(storageService.loadActivePractice()).toBeNull()
      expect(storageService.loadCompletedSessions()).toMatchObject([
        { attempted: 1, correct: 1, isActive: false },
      ])
      expect(storageService.loadAttempts()).toHaveLength(1)
      expect(screen.getByRole('heading', { name: /great effort/i })).toBeVisible()
      expect(screen.getByText(/mastered all/i)).toBeVisible()
      expect(
        screen.getByText('Mistake-review questions').parentElement,
      ).toHaveTextContent('1')
      const action =
        sessionLength === 'continuous' ? /practice mistakes/i : /practice again/i
      await user.click(screen.getByRole('button', { name: action }))
      expect(screen.getByRole('radio', { name: /regular practice/i })).toBeChecked()
      expect(screen.getByRole('radio', { name: /practice mistakes/i })).toBeDisabled()
    },
  )

  it.each([true, false])(
    'removes a stale mastered card on reload with more patterns remaining: %s',
    async (hasMore) => {
      const other = { ...reviewPattern, id: 'other', firstOperand: 5, correctAnswer: 8 }
      const patterns = [
        { ...reviewPattern, incorrectCount: 3 },
        ...(hasMore ? [other] : []),
      ]
      storageService.saveMistakePatterns(patterns)
      const user = userEvent.setup()
      const configuration: PracticeSetupConfig = {
        ...fiveQuestionConfiguration,
        mode: 'mistake-review',
      }
      const view = renderSession(configuration)
      await user.keyboard('2')
      const saved = storageService.loadActivePractice()!
      view.unmount()

      // Older sessions kept a separate copy of patterns from before mastery.
      storageService.saveMistakePatterns([
        { ...patterns[0], similarCorrectCount: 3, mastered: true },
        ...patterns.slice(1),
      ])
      renderSession(configuration, saved.historyKey)

      if (hasMore) {
        expect(storageService.loadActivePractice()).toMatchObject({
          session: { id: saved.session.id, attempted: 0 },
          currentQuestion: { mistakePatternId: other.id },
          selectedAnswer: null,
          reviewPatterns: [other],
        })
        expect(screen.getByRole('button', { name: /flip card/i })).toBeDisabled()
      } else {
        expect(await screen.findByText(/mastered all/i)).toBeVisible()
        expect(storageService.loadActivePractice()).toBeNull()
        expect(storageService.loadCompletedSessions()).toMatchObject([
          { id: saved.session.id, attempted: 0 },
        ])
      }
      expect(storageService.loadAttempts()).toHaveLength(0)
    },
  )

  it('drops mastered patterns without skipping the next one, including after reload', async () => {
    const first = { ...reviewPattern, incorrectCount: 3, similarCorrectCount: 2 }
    const second = {
      ...reviewPattern,
      id: 'second',
      firstOperand: 2,
      correctAnswer: 5,
      incorrectCount: 2,
    }
    const third = {
      ...reviewPattern,
      id: 'third',
      firstOperand: 5,
      correctAnswer: 8,
      similarCorrectCount: 2,
    }
    storageService.saveMistakePatterns([third, first, second])
    const user = userEvent.setup()
    const configuration = {
      ...fiveQuestionConfiguration,
      mode: 'mistake-review',
    } as const
    const view = renderSession(configuration)

    await answerCurrentQuestion(user)
    const saved = storageService.loadActivePractice()!
    expect(saved.reviewPatterns.map((pattern) => pattern.id)).toEqual([
      second.id,
      third.id,
    ])
    expect(saved.currentQuestion.mistakePatternId).toBe(second.id)
    view.unmount()
    renderSession(configuration, saved.historyKey)

    await recordCurrentQuestionAsWrong(user)
    expect(storageService.loadActivePractice()?.currentQuestion.mistakePatternId).toBe(
      third.id,
    )
    await answerCurrentQuestion(user)
    expect(storageService.loadActivePractice()).toMatchObject({
      reviewPatterns: [{ id: second.id, incorrectCount: 3, similarCorrectCount: 0 }],
      reviewPatternIndex: 0,
      currentQuestion: { mistakePatternId: second.id },
    })
    await answerCurrentQuestion(user)
    await answerCurrentQuestion(user)
    expect(
      storageService.loadAttempts().map((attempt) => attempt.mistakePatternId),
    ).toEqual([first.id, second.id, third.id, second.id, second.id])
    expect(storageService.loadActivePractice()).toBeNull()
    expect(storageService.loadCompletedSessions()).toMatchObject([
      { attempted: 5, correct: 4 },
    ])
    expect(screen.queryByText(/mastered all/i)).toBeNull()
  })

  it('can complete a full session using only keyboard activation', async () => {
    const user = userEvent.setup()
    renderSession(fiveQuestionConfiguration)

    for (let questionNumber = 1; questionNumber <= 5; questionNumber += 1) {
      const choice = screen.getAllByRole('button', {
        name: /^answer choice 1:/i,
      })[0]
      choice.focus()
      await user.keyboard('{Enter}')

      const flipButton = screen.getByRole('button', { name: /flip card/i })
      flipButton.focus()
      await user.keyboard(' ')

      const rightButton = screen.getByRole('button', { name: /i got it right/i })
      rightButton.focus()
      await user.keyboard('{Enter}')

      if (questionNumber < 5) {
        await screen.findByText(`Question ${questionNumber + 1} of 5`)
      }
    }

    expect(
      await screen.findByRole('heading', { name: /great effort/i }),
    ).toBeInTheDocument()
  })
})
