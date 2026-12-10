import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { backNav } from '../lib/backNav'
import { CloseIcon } from './icons'

export function Modal({ title, onClose, wide = false, children, variant, header, footer }: { title: string; onClose: () => void; wide?: boolean; children: React.ReactNode; variant?: 'detail'; header?: React.ReactNode; footer?: React.ReactNode }) {
  // Every dialog in the app is one of these, nested ones included, so this is
  // the one place that has to know the phone's back button closes things.
  const backKey = useId()
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const remove = backNav.add(backKey, () => closeRef.current())
    return () => { remove() }
  }, [backKey])
  const backdrop = useRef<HTMLDivElement>(null)
  const returnFocus = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null)

  useEffect(() => {
    const container = backdrop.current
    const dialog = container?.querySelector<HTMLElement>('[role="dialog"]')
    if (!container || !dialog) return
    const previous = returnFocus.current
    const behind = [...document.body.children].filter((element): element is HTMLElement => element instanceof HTMLElement && element !== container)
    const wasInert = behind.map(element => element.inert)
    behind.forEach(element => { element.inert = true })
    const topmost = () => [...document.querySelectorAll('.modal-backdrop')].at(-1) === container
    const focusable = () => [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]')].filter(element => element.getClientRects().length > 0)
    if (!dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true })
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !topmost()) return
      const elements = focusable()
      const first = elements[0], last = elements.at(-1)
      if (!first) { event.preventDefault(); dialog.focus(); return }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', trap)
    return () => {
      document.removeEventListener('keydown', trap)
      behind.forEach((element, index) => { element.inert = wasInert[index] })
      if (previous?.isConnected && !container.contains(previous)) previous.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const backdrops = document.querySelectorAll('.modal-backdrop')
      if (backdrops[backdrops.length - 1] === backdrop.current) onClose()
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose])

  useEffect(() => {
    const body = document.body
    const scrollY = window.scrollY
    const previousBodyStyles = {
      position: body.style.position,
      top: body.style.top,
      right: body.style.right,
      left: body.style.left,
      overflow: body.style.overflow,
    }
    const viewport = window.visualViewport
    // The backdrop must always cover the whole screen — it is the dimmer and
    // the tap-catcher. Only the card has to fit above the keyboard, so the
    // keyboard's height is published separately as padding rather than by
    // shrinking the backdrop, which used to leave the page behind visible and
    // tappable in the gap.
    const syncViewport = () => {
      const element = backdrop.current
      if (!element) return
      const visible = viewport?.height ?? window.innerHeight
      const offsetTop = viewport?.offsetTop ?? 0
      const keyboard = Math.max(0, window.innerHeight - (visible + offsetTop))
      element.style.setProperty('--modal-viewport-height', `${visible}px`)
      element.style.setProperty('--modal-viewport-top', `${offsetTop}px`)
      element.style.setProperty('--modal-keyboard-inset', `${keyboard}px`)
    }

    body.style.position = 'fixed'
    body.style.top = `-${scrollY}px`
    body.style.right = '0'
    body.style.left = '0'
    body.style.overflow = 'hidden'
    syncViewport()
    window.addEventListener('resize', syncViewport)
    viewport?.addEventListener('resize', syncViewport)
    viewport?.addEventListener('scroll', syncViewport)

    return () => {
      window.removeEventListener('resize', syncViewport)
      viewport?.removeEventListener('resize', syncViewport)
      viewport?.removeEventListener('scroll', syncViewport)
      Object.assign(body.style, previousBodyStyles)
      window.scrollTo(0, scrollY)
    }
  }, [])
  // Pull the sheet down to close it, as on a phone: from the handle or the
  // header at any time, and from the content when it is scrolled to the top.
  //
  // Touch events rather than pointer events, because only a non-passive
  // touchmove can stop the browser scrolling while the sheet follows the
  // finger. The sheet moves through `translate`, not `transform`, because the
  // opening animation owns `transform` and would hold it in place.
  const sheet = useRef<HTMLElement>(null)
  useEffect(() => {
    const element = sheet.current
    if (!element) return
    let start: { y: number; t: number; fromBody: boolean } | null = null
    let dy = 0, dragging = false
    const scroller = () => element.querySelector<HTMLElement>('.modal-body')
    const onStart = (event: TouchEvent) => {
      if (window.innerWidth >= 640 || event.touches.length !== 1) return
      const target = event.target as HTMLElement
      if (target.closest('input, textarea, select, [contenteditable]')) return
      const body = scroller()
      const fromBody = !!body?.contains(target)
      if (fromBody && body!.scrollTop > 0) return
      start = { y: event.touches[0].clientY, t: performance.now(), fromBody }
      dy = 0; dragging = false
    }
    const onMove = (event: TouchEvent) => {
      if (!start) return
      dy = event.touches[0].clientY - start.y
      if (!dragging) {
        // Upwards, or content that has started scrolling: not ours.
        if (dy < 0 || (start.fromBody && (scroller()?.scrollTop ?? 0) > 0)) { start = null; return }
        if (dy < 8) return
        dragging = true
        element.style.transition = 'none'
      }
      event.preventDefault()
      element.style.translate = `0 ${Math.max(0, dy - 8)}px`
    }
    const onEnd = () => {
      if (!start) return
      const elapsed = performance.now() - start.t
      start = null
      if (!dragging) return
      dragging = false
      const speed = dy / Math.max(1, elapsed)
      element.style.transition = 'translate 220ms cubic-bezier(.2, .8, .3, 1)'
      if (dy > Math.min(160, element.offsetHeight * .28) || (speed > .5 && dy > 40)) {
        element.style.translate = '0 100%'
        backdrop.current?.classList.add('closing')
        window.setTimeout(() => closeRef.current(), 200)
      } else {
        element.style.translate = ''
      }
    }
    element.addEventListener('touchstart', onStart, { passive: true })
    element.addEventListener('touchmove', onMove, { passive: false })
    element.addEventListener('touchend', onEnd)
    element.addEventListener('touchcancel', onEnd)
    return () => {
      element.removeEventListener('touchstart', onStart)
      element.removeEventListener('touchmove', onMove)
      element.removeEventListener('touchend', onEnd)
      element.removeEventListener('touchcancel', onEnd)
    }
  }, [])

  // Rendered into the body rather than in place. A modal opened from inside
  // another one would otherwise be a descendant of that modal's scroll
  // container, so focusing a field in the inner one scrolls the list behind
  // it; and the parent's backdrop-filter makes it the containing block for
  // anything fixed inside, which is not where a modal belongs.
  return createPortal(
    <div ref={backdrop} className={`modal-backdrop ${variant === 'detail' ? 'detail-backdrop' : ''}`} onMouseDown={(event) => event.target === event.currentTarget && onClose()}><section ref={sheet} className={`modal ${wide ? 'wide-modal' : ''} ${variant === 'detail' ? 'recipe-modal' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}><div className="sheet-handle" aria-hidden="true" /><header>{header ?? <><h2>{title}</h2><button className="icon-button" aria-label="Uždaryti" onClick={onClose}><CloseIcon size={18} /></button></>}</header><div className="modal-body">{children}</div>{footer}</section></div>,
    document.body,
  )
}
