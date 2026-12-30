#if os(macOS)
  import AppKit
  import SwiftUI

  extension View {
    // oxlint-disable-next-line visor/comments -- SwiftUI's onKeyPress follows its own focus, which a list in a nested NSHostingView often never gets
    /// Runs when Return is pressed while this list has the keys, for a list in a details drawer. SwiftUI often doesn't
    /// notice that a list hosted there got the keys, and then never calls `onKeyPress`.
    func onRowReturn(_ act: @escaping () -> KeyPress.Result) -> some View {
      background { RowReturn(act: act) }
    }
  }

  private struct RowReturn: NSViewRepresentable {
    let act: () -> KeyPress.Result

    func makeNSView(context: Context) -> RowReturnView { RowReturnView(act: act) }

    func updateNSView(_ view: RowReturnView, context: Context) { view.act = act }
  }

  final class RowReturnView: ClickThroughView {
    private static var lists: [Weak<RowReturnView>] = []

    fileprivate var act: () -> KeyPress.Result

    fileprivate init(act: @escaping () -> KeyPress.Result) {
      self.act = act
      super.init(frame: .zero)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()
      Self.lists.removeAll { $0.value == nil || $0.value === self }

      if window != nil { Self.lists.append(Weak(value: self)) }
    }

    static func takes(_ event: NSEvent) -> Bool {
      guard event.specialKey == .carriageReturn || event.specialKey == .enter,
        event.modifierFlags.isDisjoint(with: [.command, .option, .control, .shift]),
        let table = event.window?.firstResponder as? NSTableView, table.takesClicks
      else { return false }

      return nearest(to: table)?.act() == .handled
    }

    private static func nearest(to table: NSView) -> RowReturnView? {
      let mounted = lists.compactMap(\.value)

      return sequence(first: table, next: \.superview).lazy
        .compactMap { around in mounted.first { $0.isDescendant(of: around) } }.first
    }
  }
#endif
