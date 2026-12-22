#if os(macOS)
  import AppKit
  import SwiftUI

  extension View {
    func listSelectionHidden() -> some View {
      background { ListSelectionProbe() }
        .vimDrawsOwnRowRing()
    }

    @ViewBuilder
    func rowHighlight(
      chosen: Bool = false, focused: Bool? = nil, pressed: Bool = false, radius: CGFloat = 0
    ) -> some View {
      if radius > 0 {
        rowHighlight(
          chosen: chosen, focused: focused, pressed: pressed,
          in: RoundedRectangle(cornerRadius: radius, style: .continuous))
      } else {
        rowHighlight(chosen: chosen, focused: focused, pressed: pressed, in: Rectangle())
      }
    }

    func rowHighlight<S: InsettableShape>(
      chosen: Bool = false, focused: Bool? = nil, pressed: Bool = false, in shape: S
    ) -> some View {
      modifier(RowHighlight(chosen: chosen, focused: focused, pressed: pressed, shape: shape))
    }
  }

  private struct RowHighlight<S: InsettableShape>: ViewModifier {
    let chosen: Bool
    let focused: Bool?
    let pressed: Bool
    let shape: S
    @State private var hovering = false
    @Environment(\.vimKeys) private var vim
    @Environment(\.vimArea) private var area
    @Environment(\.asideSections) private var aside

    private var ringed: Bool {
      guard let vim else { return false }

      return area.map(vim.showsRing(in:)) ?? vim.showsRing
    }

    func body(content: Content) -> some View {
      let ring = focused ?? (chosen && ringed)
      let active = chosen || ring
      let fill = Palette.text.opacity(pressed ? 0.1 : active ? 0.08 : hovering ? 0.04 : 0)

      if aside {
        // Rows in an aside section sit flush with its heading, so their highlight reaches past the text.
        let loose = RoundedRectangle(cornerRadius: Space.rowRadius, style: .continuous)

        content
          .contentShape(loose)
          .background { loose.fill(fill).padding(.horizontal, -Space.sm).animation(DeskMotion.hover, value: hovering) }
          .vimFocusRing(ring, in: loose)
          .onHover { hovering = $0 }
      } else {
        content
          .contentShape(shape)
          .background { shape.fill(fill).animation(DeskMotion.hover, value: hovering) }
          .vimFocusRing(ring, in: shape)
          .onHover { hovering = $0 }
      }
    }
  }

  private struct ListSelectionProbe: NSViewRepresentable {
    func makeNSView(context: Context) -> ListSelectionProbeView { ListSelectionProbeView() }

    func updateNSView(_ view: ListSelectionProbeView, context: Context) { view.apply() }
  }

  private final class ListSelectionProbeView: NSView {
    private weak var observedTable: NSTableView?
    private var observer: NSObjectProtocol?

    isolated deinit { observer.map(NotificationCenter.default.removeObserver) }

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()

      if window == nil {
        stopObserving()
        return
      }

      apply()
      DispatchQueue.main.async { [weak self] in self?.apply() }
    }

    override func layout() {
      super.layout()
      apply()
    }

    func apply() {
      guard let table = enclosingTable() else { return }

      strip(table)
      watch(table)
    }

    private func enclosingTable() -> NSTableView? {
      if let observedTable, observedTable.window === window { return observedTable }

      var ancestor = superview

      while let current = ancestor {
        if let table = current as? NSTableView { return table }

        ancestor = current.superview
      }

      guard let root = window?.contentView else { return nil }

      let mine = convert(bounds, to: nil)

      guard !mine.isEmpty else { return nil }

      return Self.table(in: root, matching: mine)
    }

    private static func table(in view: NSView, matching mine: CGRect) -> NSTableView? {
      var best: (table: NSTableView, gap: CGFloat)?

      collectTables(in: view, matching: mine, best: &best)

      return best?.table
    }

    private static func collectTables(
      in view: NSView, matching mine: CGRect, best: inout (table: NSTableView, gap: CGFloat)?
    ) {
      if let table = view as? NSTableView, !table.isHiddenOrHasHiddenAncestor {
        let host = table.enclosingScrollView ?? table
        let box = host.convert(host.bounds, to: nil)

        if !box.isEmpty, mine.insetBy(dx: -4, dy: -4).contains(CGPoint(x: box.midX, y: box.midY)) {
          let gap = abs(box.width - mine.width) + abs(box.height - mine.height)

          if best.map({ gap < $0.gap }) ?? true { best = (table, gap) }
        }
      }

      for child in view.subviews where !child.isHidden {
        collectTables(in: child, matching: mine, best: &best)
      }
    }

    private func strip(_ table: NSTableView) {
      if table.selectionHighlightStyle != .none { table.selectionHighlightStyle = .none }

      table.enumerateAvailableRowViews { rowView, _ in
        if rowView.selectionHighlightStyle != .none { rowView.selectionHighlightStyle = .none }
      }
    }

    private func watch(_ table: NSTableView) {
      guard observedTable !== table else { return }

      stopObserving()
      observedTable = table
      observer = NotificationCenter.default.addObserver(
        forName: NSTableView.selectionDidChangeNotification, object: table, queue: .main
      ) { [weak self] _ in
        MainActor.assumeIsolated {
          guard let self, let table = self.observedTable else { return }

          self.strip(table)
        }
      }
    }

    private func stopObserving() {
      observer.map(NotificationCenter.default.removeObserver)
      observer = nil
      observedTable = nil
    }
  }

  extension EnvironmentValues {
    @Entry var asideSections = false
  }
#endif
