import { afterEach, expect, it, vi } from 'vitest'

import { playResultSound } from './resultSound'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('continues silently if the browser blocks audio playback', async () => {
  const resume = vi.fn().mockRejectedValue(new Error('Audio blocked'))
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'suspended'
      resume = resume
    },
  )

  await expect(playResultSound('correct')).resolves.toBeUndefined()
  expect(resume).toHaveBeenCalledOnce()
})
