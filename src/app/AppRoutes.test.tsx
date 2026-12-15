import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'

import { AppRoutes } from './AppRoutes'

function renderRoute(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  )
}

afterEach(() => {
  localStorage.clear()
})

describe('AppRoutes', () => {
  it.each([
    ['/', /ready to make math feel easy/i],
    ['/practice/setup', /let's make your math plan/i],
    ['/practice/session', /let's make your math plan/i],
    ['/practice/summary', /let’s start a new practice session/i],
    ['/statistics', /see how far you've come/i],
    ['/settings', /choose your practice preferences/i],
    ['/a-route-that-does-not-exist', /that page isn't here/i],
  ])('renders a safe page for %s', async (path, heading) => {
    renderRoute(path)

    expect(
      await screen.findByRole('heading', { name: heading }),
    ).toBeInTheDocument()
  })
})
