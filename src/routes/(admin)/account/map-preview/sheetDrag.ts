/**
 * The one way a menu behaves along the bottom of a phone: the toolbox, every
 * tool opened from it, and the crew's card.
 *
 * It opens to a standard height (or as tall as what is in it, when that is
 * less). Its heading is the handle: it follows the finger to any height,
 * from nearly the whole screen down to the heading alone, resting against
 * the bottom edge, and it stays where it is let go. A tap on the bar at the
 * top of the heading folds it down; a tap on it folded brings it back.
 *
 * The height is shared: a tool opened from the toolbox stands as tall as
 * the toolbox was left, and so does the next menu opened.
 *
 * (The weather's sheet, Sheet.svelte, looks and moves the same way; it
 * keeps a height of its own because it lives on the map with the radar.)
 */
import { get, writable } from "svelte/store"

/** The height the sheets were last dragged to (px); null until one is. */
export const sheetTall = writable<number | null>(null)
/** Folded down to the heading. */
export const sheetTucked = writable(false)

export type DragSheet = {
  /** Only on a phone: on a wide screen the menus are in the side rail. */
  on: boolean
  /** The heading to drag it by (a selector, inside the sheet). */
  handle: string
  /** What is showing in it: said so the handle is found again when it changes. */
  view?: string
  /** Told how tall it stands, so the map's buttons can ride above it. */
  tall?: (px: number) => void
}

export function dragSheet(node: HTMLElement, options: DragSheet) {
  let opts = options
  let grab: {
    id: number
    y: number
    from: number
    moved: boolean
    button: boolean
    /** How far down the heading it was touched. */
    top: number
  } | null = null
  /** The height under the finger. */
  let held = 0

  const cap = () => Math.round(window.innerHeight * 0.88)
  const handle = () => node.querySelector<HTMLElement>(opts.handle)
  /** (The Map tool is a strip down the side on a phone: it isn't one.) */
  const inert = () => !opts.on || node.classList.contains("t-map")
  const least = () => handle()?.offsetHeight ?? 56
  /** All of it, up to what the screen has room for. */
  const whole = () =>
    node.classList.contains("chat") ? cap() : Math.min(cap(), node.scrollHeight)

  function apply() {
    if (inert()) {
      node.classList.remove("mn-dragsheet", "tucked", "dragging")
      node.style.removeProperty("--sheet-h")
      node.style.removeProperty("--sheet-min")
      return
    }
    node.classList.add("mn-dragsheet")
    const tall = get(sheetTall)
    if (tall === null) node.style.removeProperty("--sheet-h")
    else node.style.setProperty("--sheet-h", `${tall}px`)
    node.style.setProperty("--sheet-min", `${least()}px`)
    node.classList.toggle("tucked", get(sheetTucked))
  }

  function down(e: PointerEvent) {
    if (inert() || e.button > 0) return
    const target = e.target as Element
    const head = target.closest(opts.handle)
    if (!head || !node.contains(head)) return
    // (A list or a box in the heading is left to be itself.)
    if (target.closest("input, select, textarea, [role='listbox']")) return
    grab = {
      id: e.pointerId,
      y: e.clientY,
      from: node.offsetHeight,
      moved: false,
      button: !!target.closest("button, a"),
      top: e.clientY - head.getBoundingClientRect().top,
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
  }
  function move(e: PointerEvent) {
    if (!grab || grab.id !== e.pointerId) return
    const by = e.clientY - grab.y
    if (!grab.moved) {
      if (Math.abs(by) < 6) return
      grab.moved = true
      node.classList.add("dragging")
      node.classList.remove("tucked")
    }
    held = Math.max(least(), Math.min(whole(), grab.from - by))
    node.style.setProperty("--sheet-h", `${held}px`)
  }
  function up(e: PointerEvent) {
    if (!grab || grab.id !== e.pointerId) return
    const was = grab
    grab = null
    window.removeEventListener("pointermove", move)
    window.removeEventListener("pointerup", up)
    window.removeEventListener("pointercancel", up)
    if (!was.moved) {
      // A tap. On a button it is the button's; folded down, anywhere on
      // the heading opens it; open, the bar at the top folds it down.
      if (get(sheetTucked)) {
        if (!was.button) sheetTucked.set(false)
      } else if (!was.button && was.top < 22) sheetTucked.set(true)
      return
    }
    node.classList.remove("dragging")
    // (Dragged from one of the heading's buttons: that isn't a press.)
    const swallow = (click: Event) => {
      click.stopPropagation()
      click.preventDefault()
    }
    window.addEventListener("click", swallow, { capture: true, once: true })
    setTimeout(() => window.removeEventListener("click", swallow, true), 350)
    // Let go nearly shut, it rests on the bottom edge.
    if (held < least() + 40) sheetTucked.set(true)
    else {
      sheetTall.set(Math.round(held))
      sheetTucked.set(false)
    }
    apply()
  }

  // (A menu just opened is never folded away.)
  sheetTucked.set(false)
  node.addEventListener("pointerdown", down)
  const stops = [sheetTall.subscribe(apply), sheetTucked.subscribe(apply)]
  const watch = new ResizeObserver(() => opts.tall?.(node.offsetHeight))
  watch.observe(node)
  // (Once it is laid out, so the heading's height is known.)
  const first = requestAnimationFrame(apply)

  return {
    update(next: DragSheet) {
      opts = next
      // (A different view has a different heading: measured once it is in.)
      requestAnimationFrame(apply)
    },
    destroy() {
      cancelAnimationFrame(first)
      node.removeEventListener("pointerdown", down)
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", up)
      for (const stop of stops) stop()
      watch.disconnect()
      opts.tall?.(0)
    },
  }
}
