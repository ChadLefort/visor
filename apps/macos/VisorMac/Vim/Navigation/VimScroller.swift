import AppKit
import VisorKit

@MainActor
protocol VimReadingTarget: AnyObject {
  func read(_ motion: VimMotion, count: Int) -> Bool
}

@MainActor
protocol VimJumpingTarget: VimReadingTarget {
  func jump(forward: Bool, sections: Bool)
}

enum VimScroller {
  static let duration = 0.18

  static func read(_ motion: VimMotion, count: Int = 1, in window: NSWindow?) -> Bool {
    if let target = window?.firstResponder as? any VimReadingTarget { return target.read(motion, count: count) }

    if let page = BrowserFocus.keys(window?.firstResponder) {
      page.scroll(motion, count: count)

      return true
    }

    if let page = window?.firstResponder?.pageScroll { return page.read(motion, count: count) }

    guard let document = window?.firstResponder as? NSView, !(document is any KeyedRows), !(document is NSTextView),
      let surface = document.enclosingScrollView, surface.documentView === document
    else { return false }

    return scroll(surface, by: motion, count: count)
  }

  static func scroll(_ scroll: NSScrollView, by motion: VimMotion, count: Int = 1) -> Bool {
    let clip = scroll.contentView
    let page = max(120, clip.bounds.height - scroll.scrollerInsets.top - scroll.scrollerInsets.bottom)
    let lowest = max(0, (scroll.documentView?.bounds.height ?? 0) - clip.bounds.height)
    let flipped = scroll.documentView?.isFlipped ?? true
    let down: CGFloat

    switch motion.reach(count) {
    case .points(let points): down = points
    case .screens(let screens): down = page * screens
    case .start: down = -.greatestFiniteMagnitude
    case .end: down = .greatestFiniteMagnitude
    case nil: return false
    }

    let y = min(max(clip.bounds.minY + (flipped ? down : -down), 0), lowest)

    move(scroll, to: y)

    return true
  }

  static func motion(for event: NSEvent) -> VimMotion? {
    guard event.modifierFlags.isDisjoint(with: [.command, .option, .control, .shift]) else { return nil }

    return switch event.specialKey {
    case .downArrow: .down
    case .upArrow: .up
    case .leftArrow: .left
    case .rightArrow: .right
    case .pageDown: .pageDown
    case .pageUp: .pageUp
    case .home: .first
    case .end: .last
    default: nil
    }
  }

  static func motion(_ motion: KeyMotion) -> VimMotion? {
    switch motion {
    case .down: .down
    case .up: .up
    case .first: .first
    case .last: .last
    case .pageDown: .pageDown
    case .pageUp: .pageUp
    case .left, .right: nil
    }
  }

  static func reveal(_ rect: NSRect, in scroll: NSScrollView) {
    let shown = scroll.documentVisibleRect

    if rect.maxY > shown.maxY {
      move(scroll, to: rect.maxY - shown.height)
    } else if rect.minY < shown.minY {
      move(scroll, to: rect.minY)
    }
  }

  static func move(_ scroll: NSScrollView, to y: CGFloat) {
    let clip = scroll.contentView
    let target = CGPoint(x: clip.bounds.minX, y: y)

    guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else {
      clip.scroll(to: target)
      scroll.reflectScrolledClipView(clip)

      return
    }

    NSAnimationContext.runAnimationGroup { motion in
      motion.duration = duration
      motion.allowsImplicitAnimation = true
      clip.animator().setBoundsOrigin(target)
    } completionHandler: {
      MainActor.assumeIsolated { scroll.reflectScrolledClipView(clip) }
    }
  }
}

// oxlint-disable-next-line visor/comments -- macOS sends a held key as repeats only after its initial repeat delay
/// A held motion key scrolls on frame by frame until the key comes up, as far in a second as the key repeat rate set in
/// System Settings would take it. AppKit only repeats a held key after the system's initial delay and then in steps, so
/// the glide reads key up instead and drops the repeats.
@MainActor
final class VimGlide: NSObject {
  static let shared = VimGlide()

  private static let tap = VimScroller.duration
  static let rampUp = 0.12
  static let easeOut = 0.08

  // oxlint-disable-next-line visor/comments -- macOS allows a key repeat of 0 when it's set with `defaults`
  /// Seconds between a held key's repeats, never shorter than a frame.
  private static var interval: Double { max(NSEvent.keyRepeatInterval, 1.0 / 60) }

  private weak var scroll: NSScrollView?
  private weak var page: BrowserPageKeys?
  private var key: UInt16?
  private var speed: CGFloat = 0
  private var started: CFTimeInterval = 0
  private var releasedAt: CFTimeInterval?
  private var link: CADisplayLink?
  private var keyUp: Any?
  private var begin: Task<Void, Never>?
  #if DEBUG
    private var frames: [CFTimeInterval] = []
    private var travelled: CGFloat = 0
  #endif

  // oxlint-disable-next-line visor/comments -- a key let go in another app sends its key up there
  override private init() {
    super.init()

    NotificationCenter.default.addObserver(
      forName: NSApplication.didResignActiveNotification, object: nil, queue: .main
    ) { _ in
      MainActor.assumeIsolated { VimGlide.shared.stop() }
    }
  }

  func holds(_ event: NSEvent) -> Bool { event.isARepeat && key == event.keyCode }

  func arm(_ motion: VimMotion, for event: NSEvent, in window: NSWindow?) {
    stop()

    guard !event.isARepeat else { return }

    if let table = window?.firstResponder as? any KeyedRows, motion == .down || motion == .up {
      return repeatRows(motion == .down ? 1 : -1, in: table, for: event)
    }

    if let page = BrowserFocus.keys(window?.firstResponder), let perSecond = motion.reachPerSecond(every: Self.interval)
    {
      hold(event)
      begin = Task { [weak self, weak page] in
        try? await Task.sleep(for: .seconds(Self.tap))

        guard !Task.isCancelled, let page else { return }

        self?.page = page
        page.glide(perSecond)
      }

      return
    }

    guard let speed = speed(of: motion, in: window), let scroll = surface(in: window) else { return }

    self.scroll = scroll
    self.speed = speed
    hold(event)
    begin = Task { [weak self] in
      try? await Task.sleep(for: .seconds(Self.tap))

      if !Task.isCancelled { self?.start() }
    }
  }

  private func repeatRows(_ by: Int, in table: any KeyedRows, for event: NSEvent) {
    hold(event)
    begin = Task { [weak table] in
      try? await Task.sleep(for: .seconds(NSEvent.keyRepeatDelay))

      while !Task.isCancelled, let table {
        VimRows.step(by, in: table)
        try? await Task.sleep(for: .seconds(Self.interval))
      }
    }
  }

  private func hold(_ event: NSEvent) {
    key = event.keyCode
    keyUp = NSEvent.addLocalMonitorForEvents(matching: .keyUp) { [weak self] up in
      MainActor.assumeIsolated { self?.lifted(up) }

      return up
    }
  }

  func lifted(_ up: NSEvent) {
    if up.keyCode == key { release() }
  }

  func stop() {
    begin?.cancel()
    begin = nil
    link?.invalidate()
    link = nil
    page?.release()
    page = nil

    if let keyUp { NSEvent.removeMonitor(keyUp) }

    keyUp = nil
    key = nil
    releasedAt = nil
    report()
  }

  private func speed(of motion: VimMotion, in window: NSWindow?) -> CGFloat? {
    guard let scroll = surface(in: window) else { return nil }

    return switch motion.reachPerSecond(every: Self.interval) {
    case .points(let points): points
    case .screens(let screens): scroll.contentView.bounds.height * screens
    default: nil
    }
  }

  private func surface(in window: NSWindow?) -> NSScrollView? {
    guard let responder = window?.firstResponder as? NSView, !(responder is any KeyedRows), !(responder is NSTextView)
    else { return nil }

    if let page = responder.pageScroll { return page.steps == nil ? page : nil }

    return responder as? NSScrollView ?? responder.scrollAround
  }

  private func start() {
    guard let scroll, key != nil else { return stop() }

    let link = scroll.displayLink(target: self, selector: #selector(tick(_:)))

    link.add(to: .main, forMode: .common)
    self.link = link
    started = CACurrentMediaTime()
  }

  private func release() {
    guard link != nil else { return stop() }

    releasedAt = CACurrentMediaTime()
  }

  @objc private func tick(_ link: CADisplayLink) {
    guard let scroll else { return stop() }

    let now = link.timestamp
    let step = link.targetTimestamp - link.timestamp
    let ramp = min(1, (now - started) / Self.rampUp)
    var factor = ramp * ramp * (3 - 2 * ramp)

    if let releasedAt {
      let left = 1 - (now - releasedAt) / Self.easeOut

      guard left > 0 else { return stop() }

      factor *= left * left
    }

    let clip = scroll.contentView
    let lowest = max(0, (scroll.documentView?.bounds.height ?? 0) - clip.bounds.height)
    let flipped = scroll.documentView?.isFlipped ?? true
    let delta = speed * CGFloat(factor * step) * (flipped ? 1 : -1)
    let y = min(max(clip.bounds.minY + delta, 0), lowest)

    clip.scroll(to: CGPoint(x: clip.bounds.minX, y: y))
    scroll.reflectScrolledClipView(clip)
    scroll.window.map(ScrollRest.shared.scrolled(in:))
    #if DEBUG
      frames.append(now)
      travelled += abs(delta)
    #endif
  }

  private func report() {
    #if DEBUG
      defer {
        frames = []
        travelled = 0
      }

      guard frames.count > 1, let first = frames.first, let last = frames.last else { return }

      let gaps = zip(frames.dropFirst(), frames).map { ($0 - $1) * 1000 }
      let line = String(
        format: "vim-glide frames=%d seconds=%.3f distance=%.0f meanMs=%.2f maxMs=%.2f over12ms=%d\n", frames.count,
        last - first, travelled, gaps.reduce(0, +) / Double(gaps.count), gaps.max() ?? 0, gaps.filter { $0 > 12 }.count)

      FileHandle.standardError.write(Data(line.utf8))
    #endif
  }
}
