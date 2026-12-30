#if os(macOS)
  import AppKit
  import SwiftUI

  @MainActor
  final class ScrollRest {
    static let shared = ScrollRest()

    private static let rest: TimeInterval = 0.15

    private weak var window: NSWindow?
    private var moved: TimeInterval = 0
    private(set) var scrolling = false
    private var waiting: [UUID: () -> Void] = [:]

    private init() {}

    func start() {
      // oxlint-disable-next-line visor/comments -- AppKit sends no end for a mouse wheel or a scroll view that leaves, only this, so a rest after the last one ends the scroll
      NotificationCenter.default.addObserver(
        self, selector: #selector(scrolled(_:)), name: NSScrollView.didLiveScrollNotification, object: nil)
    }

    @objc private func scrolled(_ notification: Notification) {
      if let window = (notification.object as? NSScrollView)?.window { scrolled(in: window) }
    }

    func scrolled(in window: NSWindow) {
      moved = ProcessInfo.processInfo.systemUptime
      hold(window)

      if !scrolling { check(after: Self.rest) }
    }

    // oxlint-disable-next-line visor/comments -- AppKit works out where a movable window can be dragged after every layout, and a list lays out on every frame it scrolls
    private func hold(_ next: NSWindow) {
      guard window !== next, next.isMovable else { return }

      window?.isMovable = true
      window = next
      next.isMovable = false
    }

    private func check(after delay: TimeInterval) {
      scrolling = true
      DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [self] in
        let left = moved + Self.rest - ProcessInfo.processInfo.systemUptime

        guard left <= 0 else { return check(after: left) }

        scrolling = false
        window?.isMovable = true
        window = nil

        let rested = waiting.values

        waiting = [:]

        for tell in rested { tell() }
      }
    }

    fileprivate func pointer(inside: Bool, of row: UUID, tell: @escaping (Bool) -> Void) {
      if inside, scrolling {
        waiting[row] = { tell(true) }
      } else if waiting.removeValue(forKey: row) == nil {
        tell(inside)
      }
    }
  }

  extension View {
    func onRestingHover(perform: @escaping (Bool) -> Void) -> some View { modifier(RestingHover(perform: perform)) }
  }

  private struct RestingHover: ViewModifier {
    let perform: (Bool) -> Void
    @State private var id = UUID()

    func body(content: Content) -> some View {
      content.onHover { ScrollRest.shared.pointer(inside: $0, of: id, tell: perform) }
    }
  }
#endif
