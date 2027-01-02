import AppKit
import SwiftUI

// oxlint-disable-next-line visor/comments -- SwiftUIOutlineListView swallows leftMouseDown on unselected rows to track selection, so cell .onTapGesture misses click 1
/// Turns a plain single click in a macOS SwiftUI `List(selection:)` into an open action on `leftMouseUp`, preserving
/// Cmd/Shift multi-select, drag-to-reorder, keyboard navigation, right-click menus, and long-press previews.
@MainActor
enum ListRowClick {
  private struct Pending {
    let token: Int
    let downPoint: NSPoint
    let downWindow: Int
    let open: @MainActor () -> Void
  }

  private static let slop: CGFloat = 6
  private static var generation = 0
  private static var pending: Pending?
  private static var opened: TimeInterval?
  private static var monitor: Any?

  /// Runs `open` when a `List(selection:)` change comes from a plain primary click, waiting for a clean `leftMouseUp`
  /// when selection commits on `leftMouseDown` (single-selection lists) so drags and long-press previews still work.
  static func handleSelection(_ open: @escaping @MainActor () -> Void) {
    guard let event = NSApp.currentEvent else { return }

    handleMouse(event, open: open)
  }

  /// Like `handleSelection`, but also runs `open` when the selection change did not come from a mouse event (for
  /// example Accessibility selection in the sidebar).
  static func handleOrRun(_ open: @escaping @MainActor () -> Void) {
    guard let event = NSApp.currentEvent else {
      open()
      return
    }

    switch event.type {
    case .leftMouseDown, .leftMouseUp:
      handleMouse(event, open: open)
    case .leftMouseDragged, .rightMouseDown, .rightMouseUp:
      break
    default:
      open()
    }
  }

  static func handleTap(_ open: @MainActor () -> Void) {
    cancel()

    let modifiers = NSApp.currentEvent?.modifierFlags ?? NSEvent.modifierFlags

    guard modifiers.isDisjoint(with: [.command, .shift, .control]), !PressMonitor.shared.consumeOpened() else {
      return
    }

    opened = NSApp.currentEvent?.timestamp
    open()
  }

  private static func handleMouse(_ event: NSEvent, open: @escaping @MainActor () -> Void) {
    // oxlint-disable-next-line visor/comments -- a selection moved by a key gets here too, and NSEvent raises an exception when a key event is asked for its clickCount
    guard [.leftMouseDown, .leftMouseUp].contains(event.type), event.clickCount == 1,
      event.modifierFlags.isDisjoint(with: [.command, .shift, .control])
    else { return }

    switch event.type {
    case .leftMouseUp:
      // oxlint-disable-next-line visor/comments -- List commits its selection on the same mouse up a row's tap took, so that tap may have opened it already
      guard event.timestamp != opened, !PressMonitor.shared.consumeOpened() else { return }

      open()
    case .leftMouseDown:
      arm(from: event, open: open)
    default:
      break
    }
  }

  private static func cancel() {
    generation += 1
    pending = nil
  }

  private static func arm(from event: NSEvent, open: @escaping @MainActor () -> Void) {
    ensureMonitor()
    generation += 1
    let armed = Pending(
      token: generation, downPoint: event.locationInWindow, downWindow: event.windowNumber, open: open)
    pending = armed

    // oxlint-disable-next-line visor/comments -- fallback when an AppKit table tracking loop consumes leftMouseUp before local monitors run
    RunLoop.main.perform(inModes: [.default]) {
      MainActor.assumeIsolated {
        guard let current = pending, current.token == armed.token,
          let end = NSApp.currentEvent, end.type == .leftMouseUp
        else { return }

        finish(current, with: end)
      }
    }
  }

  private static func ensureMonitor() {
    guard monitor == nil else { return }

    monitor = NSEvent.addLocalMonitorForEvents(
      matching: [.leftMouseDown, .leftMouseDragged, .leftMouseUp, .rightMouseDown]
    ) { event in
      handle(event)
      return event
    }
  }

  private static func handle(_ event: NSEvent) {
    switch event.type {
    case .leftMouseDown, .rightMouseDown:
      cancel()
    case .leftMouseDragged:
      guard let current = pending else { return }

      if event.windowNumber != current.downWindow || movedPastSlop(current, to: event.locationInWindow) {
        cancel()
      }
    case .leftMouseUp:
      guard let current = pending else { return }

      finish(current, with: event)
    default:
      break
    }
  }

  private static func finish(_ current: Pending, with event: NSEvent) {
    pending = nil
    let token = current.token

    guard event.modifierFlags.isDisjoint(with: [.command, .shift, .control]) else { return }

    if event.windowNumber == current.downWindow, movedPastSlop(current, to: event.locationInWindow) { return }

    // oxlint-disable-next-line visor/comments -- run after PressMonitor and AppKit finish handling leftMouseUp
    DispatchQueue.main.async {
      guard token == generation, !PressMonitor.shared.consumeOpened() else { return }

      current.open()
    }
  }

  private static func movedPastSlop(_ current: Pending, to point: NSPoint) -> Bool {
    hypot(point.x - current.downPoint.x, point.y - current.downPoint.y) > slop
  }
}

extension View {
  // oxlint-disable-next-line visor/comments -- a click inside .draggable takes a trackpad press, so the drag never begins; a mouse still drags. It goes after .paneLiftable, and a List without a selection never passes the click on
  func rowClick(_ open: @escaping @MainActor () -> Void) -> some View {
    contentShape(.rect).onTapGesture { ListRowClick.handleTap(open) }
  }
}
