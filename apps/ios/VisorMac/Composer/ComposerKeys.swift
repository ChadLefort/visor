import AppKit
import SwiftUI

enum MenuKeys {
  static let highlights = true
}

struct ComposerIntake {
  let accepts: (NSPasteboard) -> Bool
  let take: (NSPasteboard) -> Void
}

extension EnvironmentValues {
  @Entry var composerIntake: ComposerIntake? = nil
}

extension View {
  func menuKeys(
    focused: Bool, count: Int, chosen: Binding<Int>, pick: @escaping (Int) -> Void, close: @escaping () -> Void
  ) -> some View {
    background {
      KeyCatcher(order: .menu) { event in
        guard focused, count > 0, let step = MenuStep(event) else { return false }

        switch step {
        case .up: chosen.wrappedValue = max(chosen.wrappedValue - 1, 0)
        case .down: chosen.wrappedValue = min(chosen.wrappedValue + 1, max(count - 1, 0))
        case .pick: if (0..<count).contains(chosen.wrappedValue) { pick(chosen.wrappedValue) }
        case .close: close()
        }
        return true
      }
    }
  }

  func composerKeys(focused: Bool, canSend: Bool, send: @escaping () -> Void) -> some View {
    modifier(ComposerKeyboard(focused: focused, canSend: canSend, send: send))
  }
}

private enum MenuStep {
  case up, down, pick, close

  init?(_ event: NSEvent) {
    guard event.modifierFlags.intersection([.command, .option, .control, .shift]).isEmpty else { return nil }

    switch event.specialKey {
    case .upArrow: self = .up
    case .downArrow: self = .down
    case .carriageReturn, .enter, .tab: self = .pick
    default:
      guard event.keyCode == KeyCode.escape else { return nil }

      self = .close
    }
  }
}

private enum KeyCode {
  static let escape: UInt16 = 53
}

private struct ComposerKeyboard: ViewModifier {
  let focused: Bool
  let canSend: Bool
  let send: () -> Void
  @Environment(\.composerIntake) private var intake
  @State private var dropping = false

  func body(content: Content) -> some View {
    content
      .overlay {
        RoundedRectangle(cornerRadius: 26).strokeBorder(Palette.accent, lineWidth: 2).opacity(dropping ? 1 : 0)
      }
      .overlay {
        KeyCatcher(order: .composer, intake: intake, dropping: $dropping) { event in
          guard focused else { return false }

          return handle(event)
        }
      }
  }

  private func handle(_ event: NSEvent) -> Bool {
    let flags = event.modifierFlags.intersection([.command, .option, .control, .shift])

    if event.specialKey == .carriageReturn || event.specialKey == .enter {
      switch flags {
      case []:
        if canSend { send() }

        return true
      case .shift:
        (event.window?.firstResponder as? NSTextView)?.insertNewlineIgnoringFieldEditor(nil)

        return true
      default: return false
      }
    }

    guard flags == .command, event.charactersIgnoringModifiers == "v", let intake, Self.attaches(.general, intake)
    else { return false }

    intake.take(.general)

    return true
  }

  // oxlint-disable-next-line visor/comments -- apps often put an image of copied text on the pasteboard too
  // Copied text stays text, though apps often copy a picture of it too; copied files attach.
  private static func attaches(_ board: NSPasteboard, _ intake: ComposerIntake) -> Bool {
    guard intake.accepts(board) else { return false }

    return board.canReadObject(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true])
      || board.string(forType: .string) == nil
  }
}

private struct KeyCatcher: NSViewRepresentable {
  let order: KeyCatcherView.Order
  var intake: ComposerIntake?
  var dropping: Binding<Bool>?
  let handle: (NSEvent) -> Bool

  func makeNSView(context: Context) -> KeyCatcherView { KeyCatcherView(order: order) }

  func updateNSView(_ view: KeyCatcherView, context: Context) {
    view.handle = handle
    view.intake = intake
    view.dropping = { dropping?.wrappedValue = $0 }
  }
}

private final class KeyCatcherView: NSView {
  enum Order: Int {
    case menu, composer
  }

  private static var shown: [KeyCatcherView] = []
  private static var monitor: Any?

  let order: Order
  var handle: (NSEvent) -> Bool = { _ in false }
  var dropping: (Bool) -> Void = { _ in }
  var intake: ComposerIntake? {
    didSet {
      if intake == nil { unregisterDraggedTypes() } else { registerForDraggedTypes([.fileURL, .png, .tiff]) }
    }
  }

  init(order: Order) {
    self.order = order
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  // oxlint-disable-next-line visor/comments -- AppKit finds drag destinations by registered types, not hit testing
  // Clicks and typing reach the field under it; only drags look for a view by the types it takes.
  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    Self.shown.removeAll { $0 === self }

    if window != nil { Self.shown.append(self) }

    Self.listen()
  }

  override func draggingEntered(_ sender: any NSDraggingInfo) -> NSDragOperation {
    let accepted = intake?.accepts(sender.draggingPasteboard) == true

    dropping(accepted)

    return accepted ? .copy : []
  }

  override func draggingExited(_ sender: (any NSDraggingInfo)?) { dropping(false) }

  override func performDragOperation(_ sender: any NSDraggingInfo) -> Bool {
    dropping(false)

    guard let intake, intake.accepts(sender.draggingPasteboard) else { return false }

    intake.take(sender.draggingPasteboard)

    return true
  }

  private static func listen() {
    if shown.isEmpty, let monitor {
      NSEvent.removeMonitor(monitor)
      self.monitor = nil
    } else if !shown.isEmpty, monitor == nil {
      monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
        let handled = MainActor.assumeIsolated { route(event) }

        return handled ? nil : event
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- input methods use these keys to finish marked text
  // Keys that finish a word an input method is still composing are the input method's.
  private static func route(_ event: NSEvent) -> Bool {
    guard let window = event.window, (window.firstResponder as? NSTextView)?.hasMarkedText() != true,
      window.firstResponder is NSTextView
    else { return false }

    return shown.filter { $0.window === window }.sorted { $0.order.rawValue < $1.order.rawValue }
      .contains { $0.handle(event) }
  }
}
