#if os(macOS)
  import AppKit
  import SwiftUI
  import VisorKit

  // oxlint-disable-next-line visor/comments -- toolbar items, popovers and popped-out panes clip what's drawn in their own SwiftUI tree, so one panel shows every hint
  @MainActor
  final class HintPanel {
    static let shared = HintPanel()

    private static let gap = Space.xxs
    private static let edge = Space.xs
    private static let windowButtons: CGFloat = 48

    private weak var anchor: HintAnchorView?
    private weak var pressed: HintAnchorView?
    private var tip: HintTip?
    private var pending: Task<Void, Never>?
    private var monitor: Any?
    private var resizing: (any NSObjectProtocol)?
    private let host = NSHostingController(rootView: HintBubble(tip: HintTip(label: "", keys: nil)))

    private lazy var panel: NSPanel = {
      let panel = NSPanel(
        contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)

      panel.isOpaque = false
      panel.backgroundColor = .clear
      panel.hasShadow = true
      panel.ignoresMouseEvents = true
      panel.animationBehavior = .none
      panel.isReleasedWhenClosed = false
      panel.collectionBehavior = [.transient, .ignoresCycle, .fullScreenAuxiliary]
      host.sizingOptions = []
      host.view.autoresizingMask = [.width, .height]

      // oxlint-disable-next-line visor/comments -- as a content view, NSHostingView resizes the window during layout, which fought the hint's own size until AppKit ended the app
      let holder = NSView()

      holder.addSubview(host.view)
      panel.contentView = holder

      return panel
    }()

    func hover(view: HintAnchorView, tip: HintTip) {
      guard view !== pressed else { return }

      if view === anchor {
        self.tip = tip

        if panel.isVisible { present() }

        return
      }

      close()
      anchor = view
      self.tip = tip
      watch()
      pending = Task {
        try? await Task.sleep(for: HintLook.shared.delay)

        if !Task.isCancelled { present() }
      }
    }

    func leave(_ view: HintAnchorView) {
      if view === pressed { pressed = nil }

      if view === anchor { close() }
    }

    private func present() {
      pending = nil

      guard let anchor, let tip, let window = anchor.window, window.isVisible else { return close() }

      host.rootView = HintBubble(tip: tip)
      panel.appearance = window.effectiveAppearance

      // oxlint-disable-next-line visor/comments -- fittingSize lays text out on one unbounded line, so proposing the hint's widest width makes long hints wrap
      let fitting = host.sizeThatFits(in: NSSize(width: HintLook.shared.maxWidth, height: .greatestFiniteMagnitude))
      // oxlint-disable-next-line visor/comments -- AppKit rounds window frames to whole points, and a hint even a fraction narrower than its text wraps it
      let size = NSSize(width: fitting.width.rounded(.up), height: fitting.height.rounded(.up))
      let spot = window.convertToScreen(anchor.convert(anchor.bounds, to: nil))
      let room = (window.screen?.visibleFrame ?? window.frame).intersection(window.frame)
        .insetBy(dx: Self.edge, dy: Self.edge)

      // oxlint-disable-next-line visor/comments -- a window off its screen gives CGRect.null, whose edges are infinite, and AppKit raises on the frame that would give
      guard !room.isEmpty else { return close() }

      let place = tip.placement == .beside ? beside(spot, size) : below(spot, size, room: room)
      let x = min(max(place.x, room.minX), room.maxX - size.width)
      let y = min(max(place.y, room.minY), room.maxY - Self.windowButtons - size.height)

      panel.setFrame(NSRect(x: x, y: y, width: size.width, height: size.height), display: true)
      panel.invalidateShadow()

      if panel.parent !== window {
        panel.parent?.removeChildWindow(panel)
        window.addChildWindow(panel, ordered: .above)
      }

      panel.orderFront(nil)
    }

    private func beside(_ spot: NSRect, _ size: NSSize) -> NSPoint {
      NSPoint(x: spot.maxX + Self.gap, y: spot.midY - size.height / 2)
    }

    // oxlint-disable-next-line visor/comments -- below the control, or above it near the window's bottom edge, never into the top strip with the window buttons
    private func below(_ spot: NSRect, _ size: NSSize, room: NSRect) -> NSPoint {
      let below = spot.minY - Self.gap - size.height
      let above = spot.maxY + Self.gap
      let fitsAbove = above + size.height <= room.maxY - Self.windowButtons

      return NSPoint(x: spot.midX - size.width / 2, y: below >= room.minY || !fitsAbove ? below : above)
    }

    private func close() {
      pending?.cancel()
      pending = nil
      anchor = nil
      tip = nil
      unwatch()

      guard panel.isVisible || panel.parent != nil else { return }

      panel.parent?.removeChildWindow(panel)
      panel.orderOut(nil)
    }

    // oxlint-disable-next-line visor/comments -- a press, a key or a scroll closes the hint as on the web, and a pressed control stays quiet until it's left
    private func watch() {
      guard monitor == nil else { return }

      monitor = NSEvent.addLocalMonitorForEvents(
        matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown, .keyDown, .scrollWheel]
      ) { [weak self] event in
        if let self, let anchor {
          if event.type != .scrollWheel && event.type != .keyDown { pressed = anchor }

          close()
        }

        return event
      }

      resizing = NotificationCenter.default.addObserver(
        forName: NSWindow.didResizeNotification, object: nil, queue: .main
      ) { [weak self] note in
        let resized = (note.object as AnyObject?).map(ObjectIdentifier.init)

        MainActor.assumeIsolated {
          guard let self, let window = self.anchor?.window, resized == ObjectIdentifier(window), self.panel.isVisible
          else { return }

          self.present()
        }
      }
    }

    private func unwatch() {
      if let monitor { NSEvent.removeMonitor(monitor) }

      if let resizing { NotificationCenter.default.removeObserver(resizing) }

      monitor = nil
      resizing = nil
    }
  }
#endif
