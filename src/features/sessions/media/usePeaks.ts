import { useEffect, useState } from 'react'

/** Bars in the audio waveform. */
export const BARS = 56

/** Peaks of an audio file for the waveform, decoded once; undefined while loading, for big files, or on failure. */
export function usePeaks(url: string, size?: number) {
  const [peaks, setPeaks] = useState<number[]>()
  useEffect(() => {
    // ponytail: files over 25 MB get flat bars; decode in a worker if long recordings matter.
    if (size === undefined || size > 25 * 1024 * 1024) return
    let gone = false
    void (async () => {
      try {
        const data = await (await fetch(url)).arrayBuffer()
        const audio = await new OfflineAudioContext(1, 1, 44_100).decodeAudioData(data)
        const channel = audio.getChannelData(0)
        const block = Math.floor(channel.length / BARS) || 1
        const raw = Array.from({ length: BARS }, (_, i) => {
          let max = 0
          for (let j = i * block; j < Math.min(channel.length, (i + 1) * block); j++) max = Math.max(max, Math.abs(channel[j]))
          return max
        })
        const top = Math.max(...raw) || 1
        if (!gone) setPeaks(raw.map((v) => v / top))
      } catch {
        // Flat bars are fine.
      }
    })()
    return () => {
      gone = true
    }
  }, [url, size])
  return peaks
}
