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
  // Drag the handle or the header down to close, as a phone sheet does. The
  // drag starts only after a few pixels, so taps on header buttons still work,
  // and a drag that did move swallows the click it would end in.
  const sheet = useRef<HTMLElement>(null)
  const drag = useRef<{ y: number; t: number; dy: number; moved: boolean } | null>(null)
  const justDragged = useRef(false)
  const onDragStart = (event: React.PointerEvent) => {
    if (window.innerWidth >= 640 || event.button !== 0) return
    drag.current = { y: event.clientY, t: performance.now(), dy: 0, moved: false }
  }
  const onDragMove = (event: React.PointerEvent) => {
    const state = drag.current, element = sheet.current
    if (!state || !element) return
    state.dy = Math.max(0, event.clientY - state.y)
    if (!state.moved && state.dy < 6) return
    if (!state.moved) { state.moved = true; (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId) }
    element.style.transition = 'none'
    element.style.transform = `translateY(${state.dy}px)`
  }
  const onDragEnd = () => {
    const state = drag.current, element = sheet.current
    drag.current = null
    if (!state?.moved || !element) return
    justDragged.current = true
    window.setTimeout(() => { justDragged.current = false }, 0)
    const speed = state.dy / Math.max(1, performance.now() - state.t)
    element.style.transition = 'transform 180ms cubic-bezier(.2, .8, .3, 1)'
    if (state.dy > Math.min(140, element.offsetHeight * .3) || speed > .7) {
      element.style.transform = 'translateY(100%)'
      window.setTimeout(() => closeRef.current(), 170)
    } else {
      element.style.transform = ''
    }
  }
  const swallowDragClick = (event: React.MouseEvent) => {
    if (justDragged.current) { event.stopPropagation(); event.preventDefault() }
  }
  const dragProps = { onPointerDown: onDragStart, onPointerMove: onDragMove, onPointerUp: onDragEnd, onPointerCancel: onDragEnd, onClickCapture: swallowDragClick }

  // Rendered into the body rather than in place. A modal opened from inside
  // another one would otherwise be a descendant of that modal's scroll
  // container, so focusing a field in the inner one scrolls the list behind
  // it; and the parent's backdrop-filter makes it the containing block for
  // anything fixed inside, which is not where a modal belongs.
  return createPortal(
    <div ref={backdrop} className={`modal-backdrop ${variant === 'detail' ? 'detail-backdrop' : ''}`} onMouseDown={(event) => event.target === event.currentTarget && onClose()}><section ref={sheet} className={`modal ${wide ? 'wide-modal' : ''} ${variant === 'detail' ? 'recipe-modal' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}><div className="sheet-handle" aria-hidden="true" {...dragProps} /><header {...dragProps}>{header ?? <><h2>{title}</h2><button className="icon-button" aria-label="Uždaryti" onClick={onClose}><CloseIcon size={18} /></button></>}</header><div className="modal-body">{children}</div>{footer}</section></div>,
    document.body,
  )
}
