import AppKit
import Observation
import SwiftUI
import WebKit

@MainActor
@Observable
final class HistorySwipe {
  static let shared = HistorySwipe()
  static let committing: CGFloat = 0.5

  private(set) var amount: CGFloat = 0
  @ObservationIgnored var commands: KeyCommands?
  @ObservationIgnored var area = CGRect.zero
  @ObservationIgnored weak var window: NSWindow?
  @ObservationIgnored private var monitor: Any?
  @ObservationIgnored private var deciding = false
  @ObservationIgnored private var tracking = false

  private init() {}

  func start() {
    guard monitor == nil else { return }

    #if DEBUG
      // oxlint-disable-next-line visor/comments -- launch argument passed by the screenshot capture scripts
      // For screenshots: `-historySwipe 0.7` holds the swipe's arrow at that amount, negative for forward. The
      // arguments are read directly because the defaults' argument domain takes `-0.3` for a key.
      let arguments = ProcessInfo.processInfo.arguments
      amount =
        arguments.firstIndex(of: "-historySwipe").flatMap { arguments.dropFirst($0 + 1).first }
        .flatMap(Double.init).map { CGFloat($0) } ?? 0
    #endif

    monitor = NSEvent.addLocalMonitorForEvents(matching: [.scrollWheel, .swipe, .otherMouseUp]) { [weak self] event in
      MainActor.assumeIsolated { self?.passes(event) ?? true } ? event : nil
    }
  }

  private func passes(_ event: NSEvent) -> Bool {
    switch event.type {
    case .scrollWheel: scrolled(event)
    case .swipe: if inArea(event) { step(back: event.deltaX > 0) }
    // oxlint-disable-next-line visor/comments -- AppKit numbers a mouse's side buttons 3 and 4
    // AppKit numbers a mouse's back and forward side buttons 3 and 4.
    case .otherMouseUp where [3, 4].contains(event.buttonNumber) && inArea(event):
      step(back: event.buttonNumber == 3)

      return false
    default: break
    }

    return true
  }

  private func scrolled(_ event: NSEvent) {
    if event.phase == .began { deciding = true }

    guard deciding, !tracking, event.phase == .began || event.phase == .changed else { return }

    let across = event.scrollingDeltaX

    guard across != 0 || event.scrollingDeltaY != 0 else { return }

    deciding = false

    guard abs(across) > abs(event.scrollingDeltaY), NSEvent.isSwipeTrackingFromScrollEventsEnabled, inArea(event),
      !scrollsAcross(event, back: across > 0)
    else { return }

    track(event)
  }

  private func track(_ event: NSEvent) {
    let back = enabled("mac.back")
    let forward = enabled("mac.forward")

    guard back || forward else { return }

    tracking = true
    event.trackSwipeEvent(
      options: [.lockDirection, .clampGestureAmount], dampenAmountThresholdMin: forward ? -1 : 0,
      max: back ? 1 : 0
    ) { [weak self] amount, phase, done, _ in
      MainActor.assumeIsolated { self?.follow(amount, phase: phase, done: done) }
    }
  }

  private func follow(_ now: CGFloat, phase: NSEvent.Phase, done: Bool) {
    amount = done ? 0 : now

    if phase == .ended, now != 0 {
      Haptics.levelChange()
      step(back: now > 0)
    }

    if done { tracking = false }
  }

  private func step(back: Bool) {
    commands?.command(back ? "mac.back" : "mac.forward")?.run()
  }

  private func enabled(_ id: String) -> Bool { commands?.command(id)?.enabled == true }

  private func inArea(_ event: NSEvent) -> Bool {
    guard let window = event.window, window === self.window, window.attachedSheet == nil, let commands,
      !commands.app.paletteOpen, !commands.keyboard.guideOpen, !PaneMap.shared.open, commands.app.compose == nil,
      let height = window.contentView?.bounds.height
    else { return false }

    let point = event.locationInWindow

    return area.contains(CGPoint(x: point.x, y: height - point.y))
  }

  private func takesText(_ view: NSView) -> Bool {
    if let text = view as? NSTextView { return text.isEditable }

    if let field = view as? NSTextField { return field.isEditable }

    return view is any NSTextInputClient || view is WKWebView
  }

  private func scrollsAcross(_ event: NSEvent, back: Bool) -> Bool {
    guard let content = event.window?.contentView else { return true }

    var view = content.hitTest(content.convert(event.locationInWindow, from: nil))

    while let next = view {
      if takesText(next) { return true }

      if let scroller = next as? NSScrollView, let document = scroller.documentView {
        let shown = scroller.contentView.bounds

        if document.frame.width > shown.width + 1 {
          return back ? shown.minX > 0 : shown.maxX < document.frame.width
        }
      }

      view = next.superview
    }

    return false
  }
}

extension View {
  func followsHistorySwipe() -> some View { modifier(HistorySwipeArea()) }
}

private struct HistorySwipeArea: ViewModifier {
  func body(content: Content) -> some View {
    content
      .overlay { HistorySwipeArrow(amount: HistorySwipe.shared.amount) }
      // oxlint-disable-next-line visor/comments -- SwiftUI pops the detail stack when its own geometry is observed
      // Measured from the background: observed on the detail stack itself, the split view pops a route pushed along
      // with a change of the sidebar's selection, such as a conversation opened at launch.
      .background {
        SwipeWindow().onGeometryChange(for: CGRect.self) {
          $0.frame(in: .global)
        } action: {
          HistorySwipe.shared.area = $0
        }
      }
  }
}

private struct HistorySwipeArrow: View {
  private static let size: CGFloat = 40
  let amount: CGFloat

  var body: some View {
    let reach = min(abs(amount), 1)
    let lit = reach >= HistorySwipe.committing

    Image(systemName: amount > 0 ? "chevron.left" : "chevron.right")
      .font(.system(size: 16, weight: .semibold))
      .foregroundStyle(lit ? Palette.bg : Palette.text)
      .frame(width: Self.size, height: Self.size)
      .background(lit ? Palette.accent : Palette.panel, in: .circle)
      .overlay { Circle().strokeBorder(lit ? .clear : Palette.border) }
      .offset(x: (amount > 0 ? 1 : -1) * (min(reach / HistorySwipe.committing, 1) * (Self.size + Space.lg) - Self.size))
      .opacity(reach == 0 ? 0 : 1)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: amount > 0 ? .leading : .trailing)
      .animation(DeskMotion.hover, value: lit)
      .allowsHitTesting(false)
      .accessibilityHidden(true)
  }
}

private struct SwipeWindow: NSViewRepresentable {
  func makeNSView(context: Context) -> WindowView { WindowView() }

  func updateNSView(_ view: WindowView, context: Context) {}
}

private final class WindowView: NSView {
  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if let window { HistorySwipe.shared.window = window }
  }
}
