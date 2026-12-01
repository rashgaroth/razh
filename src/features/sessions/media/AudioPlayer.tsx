import { AnimatePresence, motion } from 'motion/react'
import { useRef, useState } from 'react'
import IconPlay from '~icons/solar/play-bold'
import IconPause from '~icons/solar/pause-bold'
import type { Output } from '@/lib/outputs'
import { MediaActions } from './parts'
import { Waveform } from './Seek'
import { usePeaks } from './usePeaks'
import { claimPlayback, ease, fileUrl, formatSize, formatTime, type FileInfo } from './shared'

/**
 * A song as a compact card: an ink play button, the file name, and its real
 * waveform that fills as it plays and seeks on click or drag.
 */
export function AudioPlayer({ output, info }: { output: Output; info?: FileInfo }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)
  const [failed, setFailed] = useState(false)
  const src = fileUrl(output, info?.mtime)
  const peaks = usePeaks(src, output.remote ? undefined : info?.size)

  const toggle = () => {
    const a = audio.current
    if (!a) return
    // play() also rejects when a pause interrupts it; only the error event means the file cannot play.
    if (a.paused) void a.play().catch(() => {})
    else a.pause()
  }
  const seek = (t: number) => {
    if (audio.current) audio.current.currentTime = t
    setCurrent(t)
  }

  return (
    <div className="squircle flex w-full max-w-md items-center gap-3 rounded-lg bg-paper-2 p-2 pr-1">
      <button
        type="button"
        onClick={toggle}
        disabled={failed}
        aria-label={playing ? `Pause ${output.name}` : `Play ${output.name}`}
        className="squircle pressable grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-ink text-paper disabled:opacity-30"
      >
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span
            key={playing ? 'pause' : 'play'}
            initial={{ opacity: 0, scale: 0.6, filter: 'blur(2px)' }}
            animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, scale: 0.6, filter: 'blur(2px)' }}
            transition={{ duration: 0.16, ease }}
            className="grid place-items-center"
          >
            {playing ? <IconPause className="size-4" /> : <IconPlay className="size-4 translate-x-px" />}
          </motion.span>
        </AnimatePresence>
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate font-mono text-2xs text-ink-2">{output.name}</span>
          <span className="shrink-0 text-2xs text-ink-3 tabular">
            {failed ? 'Cannot play here' : duration ? `${formatTime(current)} / ${formatTime(duration)}` : formatSize(info?.size)}
          </span>
        </div>
        <Waveform peaks={peaks} duration={duration} current={current} onSeek={seek} label={`Seek ${output.name}`} />
      </div>
      <MediaActions output={output} info={info} />
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onPlay={(e) => {
          claimPlayback(e.currentTarget)
          setPlaying(true)
        }}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onError={() => setFailed(true)}
        className="hidden"
      />
    </div>
  )
}
