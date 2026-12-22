import AppKit
import SwiftUI
import VisorKit

enum MenuKeys {
  static let highlights = true

  static var allowsMentions: Bool {
    !Keyboard.shared.preferences.vim || TextVim.shared.mode == .insert
  }
}

@MainActor
final class ComposerIntake: Equatable {
  var accepts: (NSPasteboard) -> Bool = { _ in false }
  var take: (NSPasteboard) -> Void = { _ in }
  var takeFiles: ([URL]) -> Void = { _ in }

  static func == (lhs: ComposerIntake, rhs: ComposerIntake) -> Bool { lhs === rhs }
}

@MainActor
final class ComposerVimHost: Equatable {
  var scroll: (VimMotion) -> Void = { _ in }
  var leave: () -> Void = {}

  static func == (lhs: ComposerVimHost, rhs: ComposerVimHost) -> Bool { lhs === rhs }
}

extension EnvironmentValues {
  @Entry var composerIntake: ComposerIntake? = nil
  @Entry var composerVimHost: ComposerVimHost? = nil
}

struct ComposerVimBadge: View {
  let focused: Bool
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard

  var body: some View {
    if keyboard.preferences.vim, app.viewing == nil {
      let mode: PromptMode = focused ? TextVim.shared.mode : .normal
      let pending = focused ? TextVim.shared.pending : ""

      VimModeBadge(mode: mode, pending: pending) {
        Task { await keyboard.setVim(false, app: app) }
      }
      .padding(.horizontal, Space.sm)
    }
  }
}

extension View {
  func menuKeys(
    focused: Bool, count: Int, chosen: Binding<Int>, pick: @escaping (Int) -> Void, close: @escaping () -> Void
  ) -> some View {
    background {
      KeyCatcher(order: .menu) { event in
        guard focused, count > 0, let step = MenuStep(event, keys: Keyboard.shared.preferences.keys) else {
          return false
        }

        switch step {
        case .up: chosen.wrappedValue = (min(chosen.wrappedValue, count - 1) - 1 + count) % count
        case .down: chosen.wrappedValue = (min(chosen.wrappedValue, count - 1) + 1) % count
        case .pick: if (0..<count).contains(chosen.wrappedValue) { pick(chosen.wrappedValue) }
        case .close: close()
        }
        return true
      }
    }
  }

  func composerKeys(
    focused: Bool, shell: Bool = false, canSend: Bool, send: @escaping () -> Void, leave: @escaping () -> Void = {},
    removeLastClip: @escaping () -> Bool = { false }, onExitShell: (() -> Void)? = nil,
    onStopShell: (() -> Void)? = nil, onStash: (() -> Void)? = nil
  ) -> some View {
    modifier(
      ComposerKeyboard(
        focused: focused, shell: shell, canSend: canSend, send: send, leave: leave, removeLastClip: removeLastClip,
        onExitShell: onExitShell, onStopShell: onStopShell, onStash: onStash))
  }
}

private enum MenuStep {
  case up, down, pick, close

  init?(_ event: NSEvent, keys: KeyMap) {
    let bare = event.modifierFlags.intersection([.command, .option, .control, .shift]).isEmpty

    if let chord = KeyChord(event) {
      if keys.sequences("picker.next").contains([chord]) {
        self = .down
        return
      }

      if keys.sequences("picker.previous").contains([chord]) {
        self = .up
        return
      }

      if keys.sequences("picker.close").contains([chord]) {
        self = .close
        return
      }
    }

    guard bare else { return nil }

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
  static let backspace: UInt16 = 51
  static let escape: UInt16 = 53
}

private struct ComposerKeyboard: ViewModifier {
  let focused: Bool
  let shell: Bool
  let canSend: Bool
  let send: () -> Void
  let leave: () -> Void
  let removeLastClip: () -> Bool
  let onExitShell: (() -> Void)?
  let onStopShell: (() -> Void)?
  let onStash: (() -> Void)?
  @Environment(Keyboard.self) private var keyboard
  @Environment(VimFocus.self) private var vimFocus
  @Environment(\.composerIntake) private var intake
  @Environment(\.composerVimHost) private var host
  @State private var dropping = false

  func body(content: Content) -> some View {
    let shape = RoundedRectangle(cornerRadius: ComposerLook.radius, style: .continuous)
    let mode: PromptMode? = focused && keyboard.preferences.vim ? TextVim.shared.mode : nil

    content
      .vimFieldRing(mode: mode, shell: focused && shell, in: shape)
      .overlay {
        shape.strokeBorder(Palette.accent, lineWidth: 2).opacity(dropping ? 1 : 0).allowsHitTesting(false)
      }
      .vimTextField(
        TextVimRegistration(
          kind: .field, multiline: true, styled: true, leader: true, shell: shell, canSend: { canSend }, onSend: send,
          onLeave: {
            leave()
            if let host { host.leave() } else { NSApp.keyWindow?.makeFirstResponder(nil) }
            vimFocus.keyboardActed(in: NSApp.keyWindow, lift: true)
          },
          onScroll: host?.scroll, onStopShell: onStopShell, onStash: onStash)
      )
      .overlay {
        KeyCatcher(order: .composer, focused: focused, intake: shell ? nil : intake, dropping: $dropping) { event in
          guard focused else { return false }

          return handle(event)
        }
      }
  }

  private func handle(_ event: NSEvent) -> Bool {
    let flags = event.modifierFlags.intersection([.command, .option, .control, .shift])
    let keys = keyboard.preferences.keys

    if let chord = KeyChord(event) {
      if let onStopShell, keys.sequences("edit.stop-command").contains([chord]) {
        onStopShell()

        return true
      }

      if let onStash, keys.sequences("edit.stash").contains([chord]) {
        onStash()

        return true
      }
    }

    if !keyboard.preferences.vim {
      if event.specialKey == .carriageReturn || event.specialKey == .enter, flags == .shift {
        if let textView = event.window?.firstResponder as? LiveMarkdownNSTextView, textView.handleMarkupNewline() {
          return true
        }

        (event.window?.firstResponder as? NSTextView)?.insertNewlineIgnoringFieldEditor(nil)

        return true
      }

      if let chord = KeyChord(event), keys.sequences("edit.send").contains([chord]) {
        if canSend { send() }

        return true
      }

      if shell, flags.isEmpty, event.keyCode == KeyCode.escape, let onExitShell {
        onExitShell()

        return true
      }
    }

    if flags.isEmpty, Self.isBackspace(event), let textView = event.window?.firstResponder as? NSTextView,
      textView.string.isEmpty, textView.selectedRange() == NSRange(location: 0, length: 0)
    {
      if shell, let onExitShell {
        onExitShell()

        return true
      }

      return removeLastClip()
    }

    guard !shell, flags == .command, event.charactersIgnoringModifiers == "v", let intake,
      ComposerPasteBridge.attaches(.general, intake)
    else { return false }

    intake.take(.general)

    return true
  }

  private static func isBackspace(_ event: NSEvent) -> Bool {
    event.keyCode == KeyCode.backspace || event.charactersIgnoringModifiers == "\u{7F}"
  }
}

private struct KeyCatcher: NSViewRepresentable {
  let order: KeyCatcherView.Order
  var focused = false
  var intake: ComposerIntake?
  var dropping: Binding<Bool>?
  let handle: (NSEvent) -> Bool

  func makeNSView(context: Context) -> KeyCatcherView { KeyCatcherView(order: order) }

  func updateNSView(_ view: KeyCatcherView, context: Context) {
    view.isFocusedComposer = focused
    view.handle = handle
    view.intake = intake
    view.dropping = { dropping?.wrappedValue = $0 }
  }
}

final class KeyCatcherView: NSView {
  enum Order: Int {
    case menu, composer
  }

  private static var shown: [KeyCatcherView] = []

  let order: Order
  var isFocusedComposer = false
  var handle: (NSEvent) -> Bool = { _ in false }
  var dropping: (Bool) -> Void = { _ in }
  private var acceptsDrops = false
  var intake: ComposerIntake? {
    didSet {
      let enabled = intake != nil

      guard enabled != acceptsDrops else { return }

      acceptsDrops = enabled

      if enabled { registerForDraggedTypes([.fileURL, .png, .tiff]) } else { unregisterDraggedTypes() }
    }
  }

  static func activeIntake(in window: NSWindow? = nil) -> ComposerIntake? {
    let target = window ?? NSApp.keyWindow ?? PaneWindows.main
    let matching = shown.filter { $0.order == .composer && $0.window === target && $0.intake != nil }

    return matching.last(where: \.isFocusedComposer)?.intake ?? matching.last?.intake
  }

  init(order: Order) {
    self.order = order
    super.init(frame: .zero)
    ComposerPasteBridge.lookup = { window in
      Self.shown.last { $0.order == .composer && $0.window === window && $0.intake != nil }?.intake
    }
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

  static func route(_ order: Order, event: NSEvent) -> Bool {
    guard let window = event.window, (window.firstResponder as? NSTextView)?.hasMarkedText() != true,
      window.firstResponder is NSTextView
    else { return false }

    return shown.filter { $0.order == order && $0.window === window }.contains { $0.handle(event) }
  }
}
