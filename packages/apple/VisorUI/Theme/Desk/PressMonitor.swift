#if os(macOS)
  import AppKit
  import QuartzCore

  @MainActor
  final class PressMonitor {
    static let shared = PressMonitor()
    static let hold: Duration = .milliseconds(500)
    private static let feedbackDelay: Duration = .milliseconds(100)
    private static let slop: CGFloat = 5

    private var targets: [ObjectIdentifier: Weak] = [:]
    private var monitor: Any?
    private var pressed: PressTarget?
    private var down = NSPoint.zero
    private var timer: Task<Void, Never>?
    private var opened = false
    private var lastOpened: CFTimeInterval = 0

    func consumeOpened() -> Bool {
      let recent = opened || CACurrentMediaTime() - lastOpened < 0.25

      if recent {
        opened = false
        lastOpened = 0
      }

      return recent
    }

    func add(_ target: PressTarget) {
      targets[ObjectIdentifier(target)] = Weak(target: target)
      start()
    }

    func remove(_ target: PressTarget) {
      targets[ObjectIdentifier(target)] = nil

      if pressed === target { cancel() }
    }

    private func start() {
      guard monitor == nil else { return }

      monitor = NSEvent.addLocalMonitorForEvents(
        matching: [.leftMouseDown, .leftMouseDragged, .leftMouseUp, .pressure]
      ) { [weak self] event in
        self?.handle(event) ?? event
      }
    }

    private func handle(_ event: NSEvent) -> NSEvent? {
      switch event.type {
      case .leftMouseDown:
        cancel()
        lastOpened = 0

        guard event.clickCount == 1, event.modifierFlags.isDisjoint(with: [.control, .command, .shift]),
          let target = target(at: event)
        else { return event }

        pressed = target
        down = event.locationInWindow
        timer = Task { [weak self] in await self?.watch() }
      case .leftMouseDragged:
        if !opened, hypot(event.locationInWindow.x - down.x, event.locationInWindow.y - down.y) > Self.slop {
          cancel()
        }
      case .pressure:
        if event.stage >= 2, pressed != nil, !opened { open() }
      case .leftMouseUp:
        let swallow = opened
        if swallow { lastOpened = CACurrentMediaTime() }
        cancel()

        // oxlint-disable-next-line visor/comments -- AppKit controls release without acting outside the window
        // The press already opened its preview, so the click it ends must not also press the view under it: the
        // release goes to a point outside the window, where buttons and rows let go without acting.
        if swallow { return released(event) }
      default: break
      }

      return event
    }

    // oxlint-disable-next-line visor/comments -- AppKit List/Table rows run their own tracking loop
    // A row of a List or Table follows the press in a tracking loop of its own, whose drags and release never reach
    // this monitor, so the press is watched until it opens: the button still down, the pointer still where it pressed.
    private func watch() async {
      let clock = ContinuousClock()
      let start = clock.now
      let feedback = start + Self.feedbackDelay
      let end = start + Self.hold
      var shownFeedback = false

      while clock.now < end {
        try? await Task.sleep(for: .milliseconds(50))

        if Task.isCancelled { return }

        guard stillPressed else { return cancel() }

        if !shownFeedback, clock.now >= feedback {
          shownFeedback = true
          pressed?.holding(true)
        }
      }

      open()
    }

    private var stillPressed: Bool {
      guard NSEvent.pressedMouseButtons & 1 != 0, let now = pressed?.window?.mouseLocationOutsideOfEventStream else {
        return false
      }

      return hypot(now.x - down.x, now.y - down.y) <= Self.slop
    }

    private func open() {
      guard let pressed, stillPressed else { return cancel() }

      timer?.cancel()
      opened = true
      lastOpened = CACurrentMediaTime()
      pressed.holding(false)
      Haptics.levelChange()
      pressed.open()
    }

    private func cancel() {
      timer?.cancel()
      timer = nil
      pressed?.holding(false)
      pressed = nil
      opened = false
    }

    private func target(at event: NSEvent) -> PressTarget? {
      targets.values.compactMap(\.target)
        .filter { $0.hovered && $0.window === event.window && !$0.isHiddenOrHasHiddenAncestor }
        .map { ($0, $0.convert($0.visibleRect, to: nil)) }
        .filter { $0.1.contains(event.locationInWindow) }
        .min { $0.1.width * $0.1.height < $1.1.width * $1.1.height }?.0
    }

    private func released(_ event: NSEvent) -> NSEvent? {
      NSEvent.mouseEvent(
        with: .leftMouseUp, location: NSPoint(x: -10_000, y: -10_000), modifierFlags: event.modifierFlags,
        timestamp: event.timestamp, windowNumber: event.windowNumber, context: nil,
        eventNumber: event.eventNumber, clickCount: event.clickCount, pressure: 0)
    }

    private struct Weak {
      weak var target: PressTarget?
    }
  }

  final class PressTarget: NSView {
    // oxlint-disable-next-line visor/comments -- SwiftUI hover skips covered views
    /// SwiftUI's hover, which a view covered by another doesn't get.
    var hovered = false
    var holding: (Bool) -> Void = { _ in }
    var open: () -> Void = {}

    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()

      if window == nil { PressMonitor.shared.remove(self) } else { PressMonitor.shared.add(self) }
    }

    override func hitTest(_ point: NSPoint) -> NSView? { nil }
  }
#endif
