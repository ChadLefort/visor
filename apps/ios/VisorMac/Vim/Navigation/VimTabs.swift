import AppKit
import SwiftUI

@MainActor
final class VimTabs {
  static let shared = VimTabs()

  private var rows: [WeakRow] = []

  private struct WeakRow {
    weak var view: VimTabsAnchorView?
  }

  private init() {}

  fileprivate func register(_ view: VimTabsAnchorView) {
    rows.removeAll { $0.view == nil || $0.view === view }
    rows.append(WeakRow(view: view))
  }

  fileprivate func unregister(_ view: VimTabsAnchorView) {
    rows.removeAll { $0.view == nil || $0.view === view }
  }

  func step(_ by: Int, in window: NSWindow?) -> Bool {
    guard let window else { return false }

    let shown = rows.compactMap(\.view).filter {
      $0.window === window && !$0.covered && !$0.isHiddenOrHasHiddenAncestor && !$0.bounds.isEmpty
    }
    let focus = VimFocus.shared
    let area = focus.area(of: window.firstResponder, in: window)
    let top = { (view: NSView) in view.convert(view.bounds, to: nil).maxY }
    let row = shown.first { focus.area(of: $0, in: window) == area } ?? shown.max { top($0) < top($1) }

    guard let row else { return false }

    row.step(by)

    return true
  }
}

extension EnvironmentValues {
  @Entry var vimCovered = false
}

extension View {
  func vimTabs(step: @escaping (Int) -> Void) -> some View {
    modifier(VimTabsModifier(step: step))
  }

  func vimTabs<Value: Equatable>(_ selection: Binding<Value>, among choices: [Value]) -> some View {
    vimTabs { by in
      guard let at = choices.firstIndex(of: selection.wrappedValue) else { return }

      selection.wrappedValue = choices[(at + by + choices.count) % choices.count]
    }
  }
}

private struct VimTabsModifier: ViewModifier {
  let step: (Int) -> Void
  @Environment(\.vimCovered) private var covered

  func body(content: Content) -> some View {
    content.background { VimTabsAnchor(step: step, covered: covered) }
  }
}

private struct VimTabsAnchor: NSViewRepresentable {
  let step: (Int) -> Void
  let covered: Bool

  func makeNSView(context: Context) -> VimTabsAnchorView { VimTabsAnchorView(step: step) }

  func updateNSView(_ view: VimTabsAnchorView, context: Context) {
    view.step = step
    view.covered = covered
  }
}

final class VimTabsAnchorView: NSView {
  var step: (Int) -> Void
  var covered = false

  init(step: @escaping (Int) -> Void) {
    self.step = step
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if window != nil {
      VimTabs.shared.register(self)
    } else {
      VimTabs.shared.unregister(self)
    }
  }
}
