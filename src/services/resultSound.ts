import type { SelfReportedResult } from '../components/practice/QuestionCard'

let context: AudioContext | undefined

/** Create audio only in response to a student's action, and reuse it across cards. */
export async function playResultSound(result: SelfReportedResult): Promise<void> {
  if (typeof AudioContext === 'undefined') return

  try {
    if (!context || context.state === 'closed') context = new AudioContext()
    if (context.state === 'suspended') await context.resume()
    if (context.state !== 'running') return

    const start = context.currentTime
    const tone = context.createOscillator()
    const volume = context.createGain()
    const correct = result === 'correct'
    tone.frequency.setValueAtTime(correct ? 523 : 392, start)
    tone.frequency.setValueAtTime(correct ? 784 : 440, start + 0.12)
    // Fade each note in and out to avoid clicks or a harsh wrong-answer buzzer.
    volume.gain.setValueAtTime(0, start)
    volume.gain.linearRampToValueAtTime(0.07, start + 0.01)
    volume.gain.linearRampToValueAtTime(0, start + 0.12)
    volume.gain.linearRampToValueAtTime(0.07, start + 0.13)
    volume.gain.linearRampToValueAtTime(0, start + 0.32)
    tone.connect(volume)
    volume.connect(context.destination)
    tone.start(start)
    tone.stop(start + 0.32)
  } catch {
    // A browser or device may block audio. Practice can continue silently.
  }
}
