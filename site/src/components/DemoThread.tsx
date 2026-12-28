import { useEffect, useRef, useState } from 'react'
import { THREAD } from '../content.ts'

const STEP_MS = 700

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

// A short, made-up chat thread built from the chat page's own parts. It plays
// once, the first time it scrolls into view.
export function DemoThread() {
  const listRef = useRef<HTMLOListElement>(null)
  const [shown, setShown] = useState(0)

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    if (prefersReducedMotion() || !('IntersectionObserver' in window)) {
      setShown(THREAD.length)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer.disconnect()
        setShown(1)
      },
      { threshold: 0.4 },
    )
    observer.observe(list)
    return () => observer.disconnect()
  }, [])

  // Once started, show the next message every STEP_MS until all are in.
  useEffect(() => {
    if (shown === 0 || shown >= THREAD.length) return
    const timer = window.setTimeout(() => setShown(shown + 1), STEP_MS)
    return () => window.clearTimeout(timer)
  }, [shown])

  return (
    <figure className="thread">
      <ol className="thread-list" ref={listRef}>
        {THREAD.map((msg, index) => {
          const isYou = msg.fromColor === 'you'
          return (
            <li
              key={index}
              className={`msg${isYou ? ' msg-you' : ''}`}
              data-shown={index < shown}
            >
              <div className="msg-head">
                <span className="chip" data-color={msg.fromColor}>
                  {msg.from}
                </span>
                <span className="msg-to">
                  <span aria-hidden="true">→ </span>
                  <span className="visually-hidden">to </span>
                  {msg.to.map((to, toIndex) => (
                    <span key={to.label}>
                      {toIndex > 0 && ', '}
                      <span className="msg-to-role" data-color={to.color}>
                        {to.label}
                      </span>
                    </span>
                  ))}
                </span>
                {msg.status !== 'message' && (
                  <span className="badge" data-status={msg.status}>
                    {msg.status}
                  </span>
                )}
              </div>
              <p className="msg-text">{msg.text}</p>
            </li>
          )
        })}
      </ol>
      <figcaption>
        A made-up bug, start to finish: Nora reports it, Amelia fixes it, Nora retests, and the
        orchestrator asks you before it opens the pull request.
      </figcaption>
    </figure>
  )
}
