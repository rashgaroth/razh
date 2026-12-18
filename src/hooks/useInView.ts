import { useEffect, useState } from 'react'

/** Whether the page is on screen (not a hidden tab or a minimized window), so what lands while away can stay unread. */
export function useInView() {
  const [inView, setInView] = useState(() => document.visibilityState === 'visible')
  useEffect(() => {
    const onChange = () => setInView(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return inView
}
