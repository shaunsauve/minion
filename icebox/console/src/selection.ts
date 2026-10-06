import type { SelectionBus } from '@tswb/core'

/** The one selected row, shared by the list panel and the detail panel.
 *
 * `SelectionBus` is a framework CONTRACT, not a framework class — core declares the
 * three methods and leaves the store to the host, so this is the host half. It is
 * deliberately not a field on the domain panel: the detail panel is a sibling in
 * the layout tree, not a child, and reaching across the tree for it is how two
 * panels end up with two ideas of what is selected. */
export class ConsoleSelection implements SelectionBus {
  private current: { kind: string; id: string } | null = null
  private readonly listeners = new Set<(s: { kind: string; id: string } | null) => void>()

  get(): { kind: string; id: string } | null {
    return this.current
  }

  set(next: { kind: string; id: string } | null): void {
    const same = this.current?.kind === next?.kind && this.current?.id === next?.id
    if (same) return
    this.current = next
    for (const l of this.listeners) l(this.current)
  }

  subscribe(listener: (s: { kind: string; id: string } | null) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
