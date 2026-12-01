import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import IconPlay from '~icons/solar/play-bold'
import IconPause from '~icons/solar/pause-bold'
import IconSound from '~icons/solar/volume-loud-bold-duotone'
import IconMuted from '~icons/solar/volume-cross-bold-duotone'
import IconFull from '~icons/solar/full-screen-square-bold-duotone'
import IconExitFull from '~icons/solar/quit-full-screen-square-bold-duotone'
import type { Output } from '@/lib/outputs'
import { cn } from '@/lib/utils'
import { MediaFooter } from './parts'
import { Scrubber } from './Seek'
import { claimPlayback, ease, fileUrl, formatTime, type FileInfo } from './shared'

const IDLE_MS = 1500
const control = 'pressable grid size-7 shrink-0 place-items-center rounded-md text-term-fg transition-colors duration-150 hover:bg-term-fg/15'

/** Play and pause swap with a short blur crossfade, the way the send button does. */
function Swap({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <AnimatePresence initial={false} mode="popLayout">
      <motion.span
        key={id}
        initial={{ opacity: 0, scale: 0.6, filter: 'blur(2px)' }}
        animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
        exit={{ opacity: 0, scale: 0.6, filter: 'blur(2px)' }}
        transition={{ duration: 0.16, ease }}
        className="grid place-items-center"
      >
        {children}
      </motion.span>
    </AnimatePresence>
  )
}

/**
 * A video in a dark well with its own controls: a big play button at rest, a
 * bar over an eased scrim while playing that hides when the pointer rests.
 * Focused, it takes Space or K, arrows (5 s), M and F.
 */
export function VideoPlayer({ output, info }: { output: Output; info?: FileInfo }) {
  const wrap = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [playing, setPlaying] = useState(false)
  const [started, setStarted] = useState(false)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)
  const [buffered, setBuffered] = useState(0)
  const [muted, setMuted] = useState(false)
  const [full, setFull] = useState(false)
  const [awake, setAwake] = useState(true)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const onFull = () => setFull(document.fullscreenElement === wrap.current)
    document.addEventListener('fullscreenchange', onFull)
    return () => {
      document.removeEventListener('fullscreenchange', onFull)
      clearTimeout(idle.current)
    }
  }, [])

  const wake = () => {
    setAwake(true)
    clearTimeout(idle.current)
    idle.current = setTimeout(() => setAwake(false), IDLE_MS)
  }
  const toggle = () => {
    const v = video.current
    if (!v) return
    // play() also rejects when a pause interrupts it; only the error event means the file cannot play.
    if (v.paused) void v.play().catch(() => {})
    else v.pause()
  }
  const seek = (t: number) => {
    if (video.current) video.current.currentTime = t
    setCurrent(t)
  }
  const fullscreen = () => (document.fullscreenElement ? void document.exitFullscreen() : void wrap.current?.requestFullscreen())
  const showBar = !playing || awake

  if (failed)
    return (
      <div className="squircle w-full max-w-[80ch] overflow-hidden rounded-lg bg-paper-2">
        <p className="px-3 pt-2.5 text-2xs text-ink-3">This video cannot play in the browser. Open it in Finder instead.</p>
        <MediaFooter output={output} info={info} />
      </div>
    )

  return (
    <div className="squircle w-full max-w-[80ch] overflow-hidden rounded-lg bg-paper-2">
      <div
        ref={wrap}
        tabIndex={0}
        aria-label={`Video ${output.name}`}
        onPointerMove={wake}
        onPointerLeave={() => playing && setAwake(false)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return
          const key = e.key.toLowerCase()
          if (key === ' ' || key === 'k') toggle()
          else if (key === 'arrowleft' || key === 'arrowright') seek(Math.min(duration, Math.max(0, current + (key === 'arrowleft' ? -5 : 5))))
          else if (key === 'm') setMuted((m) => !m)
          else if (key === 'f') fullscreen()
          else return
          e.preventDefault()
          wake()
        }}
        className={cn(
          'group/video relative grid place-items-center overflow-hidden bg-term outline-none focus-visible:ring-2 focus-visible:ring-ink-3/60 focus-visible:ring-inset',
          !showBar && 'cursor-none',
        )}
      >
        <video
          ref={video}
          // The fragment makes the browser draw the first frame as a poster.
          src={`${fileUrl(output, info?.mtime)}#t=0.1`}
          preload="metadata"
          playsInline
          muted={muted}
          onClick={toggle}
          onPlay={(e) => {
            claimPlayback(e.currentTarget)
            setPlaying(true)
            setStarted(true)
            wake()
          }}
          onPause={() => {
            setPlaying(false)
            setAwake(true)
          }}
          onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
          onProgress={(e) => {
            const b = e.currentTarget.buffered
            if (b.length) setBuffered(b.end(b.length - 1))
          }}
          onEnded={() => setAwake(true)}
          onError={() => setFailed(true)}
          className={cn('block max-h-[60vh] w-full object-contain', full && 'max-h-none')}
        />

        <AnimatePresence>
          {!playing && (
            <motion.button
              type="button"
              key="big-play"
              onClick={toggle}
              aria-label={started ? 'Resume' : 'Play'}
              initial={{ opacity: 0, transform: 'scale(0.9)' }}
              animate={{ opacity: 1, transform: 'scale(1)' }}
              exit={{ opacity: 0, transform: 'scale(0.9)', transition: { duration: 0.12 } }}
              transition={{ duration: 0.18, ease }}
              className="squircle pressable absolute grid size-14 place-items-center rounded-xl bg-term-fg text-term shadow-[0_8px_32px_-8px_oklch(0.1_0.004_70/0.6)]"
            >
              <IconPlay className="size-6 translate-x-px" />
            </motion.button>
          )}
        </AnimatePresence>

        <div
          className={cn(
            'absolute inset-x-0 bottom-0 flex items-center gap-1 bg-linear-to-t from-term/90 via-term/50 to-transparent px-2 pt-8 pb-1.5 transition-opacity duration-200 ease-out',
            showBar || full ? 'opacity-100' : 'opacity-0',
            // Not started yet: the big button is the only control.
            !started && 'pointer-events-none opacity-0',
          )}
        >
          <button type="button" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} className={control}>
            <Swap id={playing ? 'pause' : 'play'}>{playing ? <IconPause className="size-4" /> : <IconPlay className="size-4" />}</Swap>
          </button>
          <span className="w-[5.5rem] shrink-0 text-center text-2xs text-term-fg tabular">
            {formatTime(current)} / {formatTime(duration)}
          </span>
          <Scrubber duration={duration} current={current} buffered={buffered} onSeek={seek} label={`Seek ${output.name}`} />
          <button type="button" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'} aria-pressed={muted} className={control}>
            <Swap id={muted ? 'muted' : 'sound'}>{muted ? <IconMuted className="size-4" /> : <IconSound className="size-4" />}</Swap>
          </button>
          <button type="button" onClick={fullscreen} aria-label={full ? 'Exit full screen' : 'Full screen'} className={control}>
            {full ? <IconExitFull className="size-4" /> : <IconFull className="size-4" />}
          </button>
        </div>
      </div>
      <MediaFooter output={output} info={info} detail={duration ? formatTime(duration) : undefined} />
    </div>
  )
}
