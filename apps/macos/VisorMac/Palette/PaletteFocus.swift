import AppKit
import SwiftUI

extension View {
  // oxlint-disable-next-line visor/comments -- SwiftUI focus doesn't take first responder from AppKit views
  /// SwiftUI's focus leaves an AppKit first responder (the composer's text view, a web view, the terminal) holding the
  /// keys, so the palette takes it from the window, focuses its field, and hands it back on closing unless something
  /// the palette ran took focus since.
  func takesWindowFocus(_ focus: @escaping () -> Void) -> some View {
    background { FocusTaker(focus: focus) }
  }
}

private struct FocusTaker: NSViewRepresentable {
  let focus: () -> Void

  func makeNSView(context: Context) -> TakerView { TakerView(focus: focus) }

  func updateNSView(_ view: TakerView, context: Context) {}
}

private final class TakerView: NSView {
  private let focus: () -> Void
  private weak var previous: NSResponder?
  private weak var field: NSResponder?
  private var selection: NSRange?

  init(focus: @escaping () -> Void) {
    self.focus = focus
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    guard let window else { return }

    previous = Self.owner(of: window.firstResponder)
    selection = (window.firstResponder as? NSTextView)?.selectedRange()
    window.makeFirstResponder(nil)
    focus()
    Task { @MainActor [weak self] in self?.field = Self.owner(of: window.firstResponder) }
  }

  // oxlint-disable-next-line visor/comments -- AppKit's shared field editor
  /// A text field edits through the window's shared field editor, which leaves the window once focus moves on, so the
  /// field itself is what gets focus back.
  private static func owner(of responder: NSResponder?) -> NSResponder? {
    guard let editor = responder as? NSTextView, editor.isFieldEditor else { return responder }

    return editor.delegate as? NSResponder ?? responder
  }

  override func viewWillMove(toWindow next: NSWindow?) {
    super.viewWillMove(toWindow: next)

    guard next == nil, let window, let previous, (previous as? NSView)?.window === window else { return }

    let now = window.firstResponder

    guard now === window || Self.owner(of: now) === field, window.makeFirstResponder(previous) else { return }

    // oxlint-disable-next-line visor/comments -- AppKit selects a text field's whole text when it takes focus
    // AppKit selects all of a text field's text when it becomes first responder, which the next key would replace.
    if let selection, let editor = window.firstResponder as? NSTextView { editor.setSelectedRange(selection) }
  }
}
