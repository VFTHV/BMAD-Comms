import { useEffect, useRef, useState } from 'react'
import { INSTALL_COMMAND } from '../content.ts'

type Props = {
  // Accessible name for the command box, unique per instance on the page.
  label: string
}

type CopyState = 'idle' | 'copied' | 'failed'

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Permission denied or no focus: fall through to the older way.
    }
  }
  // Plain http (for example a preview opened over a LAN address) has no
  // Clipboard API, so copy through a temporary off-screen textarea.
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.top = '-1000px'
  document.body.appendChild(area)
  area.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  area.remove()
  return ok
}

export function CopyCommand({ label }: Props) {
  const [state, setState] = useState<CopyState>('idle')
  const codeRef = useRef<HTMLElement>(null)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  async function handleCopy() {
    const ok = await copyText(INSTALL_COMMAND)
    if (!ok && codeRef.current) {
      // Select the command so a keyboard copy works right away.
      const range = document.createRange()
      range.selectNodeContents(codeRef.current)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
    }
    setState(ok ? 'copied' : 'failed')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setState('idle'), ok ? 2000 : 6000)
  }

  return (
    <div className="cmd" role="group" aria-label={label}>
      <pre className="cmd-text">
        <span className="cmd-prompt" aria-hidden="true">
          $
        </span>
        <code ref={codeRef}>{INSTALL_COMMAND}</code>
      </pre>
      <button
        type="button"
        className="btn btn-primary cmd-copy"
        onClick={handleCopy}
        data-state={state}
      >
        {state === 'copied' ? 'Copied' : 'Copy'}
      </button>
      <p className="cmd-status" role="status">
        {state === 'copied' && 'Install command copied.'}
        {state === 'failed' && 'Copy is blocked here. The command is selected: press Cmd+C or Ctrl+C.'}
      </p>
    </div>
  )
}
