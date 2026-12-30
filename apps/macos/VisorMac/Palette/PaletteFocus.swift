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

private final class TakerView: ClickThroughView {
  private let focus: () -> Void
  private var saved: SavedFocus?
  private weak var field: NSResponder?

  init(focus: @escaping () -> Void) {
    self.focus = focus
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    guard let window else { return }

    saved = SavedFocus(in: window)

    // oxlint-disable-next-line visor/comments -- an open NSPopover is the key window, and SwiftUI focuses only in that one
    if !window.isKeyWindow { window.makeKey() }

    window.makeFirstResponder(nil)
    focus()
    Task { @MainActor [weak self] in self?.field = SavedFocus.owner(of: window.firstResponder) }
  }

  override func viewWillMove(toWindow next: NSWindow?) {
    super.viewWillMove(toWindow: next)

    guard next == nil, let window else { return }

    let now = window.firstResponder

    guard now === window || SavedFocus.owner(of: now) === field, saved?.restore(in: window) == true else { return }

    // oxlint-disable-next-line visor/comments -- the palette still takes clicks while AppKit removes it
    // The palette may have opened another page over the one that had the keys, which shows once the palette is gone.
    Task { @MainActor in PageKeysView.giveUp(in: window) }
  }
}
