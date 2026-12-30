import AppKit
import SwiftUI

extension View {
  // oxlint-disable-next-line visor/comments -- SwiftUI focus leaves an AppKit first responder (composer, web view, terminal) holding the keys, so the palette takes them and gives them back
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

    // oxlint-disable-next-line visor/comments -- the palette takes clicks until AppKit removes it, and may have opened a page over the one that had the keys, so this waits for it to go
    Task { @MainActor in PageKeysView.giveUp(in: window) }
  }
}
