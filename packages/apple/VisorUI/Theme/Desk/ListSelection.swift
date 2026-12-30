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
        let loose = RoundedRectangle(cornerRadius: Space.rowRadius, style: .continuous)

        content
          .contentShape(loose)
          .background { loose.fill(fill).padding(.horizontal, -Space.sm).animation(DeskMotion.hover, value: hovering) }
          .vimFocusRing(ring, in: loose)
          .onRestingHover { hovering = $0 }
      } else {
        content
          .contentShape(shape)
          .background { shape.fill(fill).animation(DeskMotion.hover, value: hovering) }
          .vimFocusRing(ring, in: shape)
          .onRestingHover { hovering = $0 }
      }
    }
  }

  private struct ListSelectionProbe: NSViewRepresentable {
    func makeNSView(context: Context) -> ListSelectionProbeView { ListSelectionProbeView() }

    func updateNSView(_ view: ListSelectionProbeView, context: Context) { view.apply() }
  }

  private final class ListSelectionProbeView: NSView {
    private let found = NSHashTable<NSTableView>.weakObjects()
    private let holds = NSMapTable<NSTableView, NSKeyValueObservation>.weakToStrongObjects()
    private var observers: [NSObjectProtocol] = []

    isolated deinit { stopObserving() }

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()

      if window == nil {
        stopObserving()
        return
      }

      watch()
      apply()
      DispatchQueue.main.async { [weak self] in self?.apply() }
    }

    override func layout() {
      super.layout()
      apply()
    }

    func apply() {
      for table in tables() {
        found.add(table)
        strip(table)
        keep(table)
      }
    }

    // oxlint-disable-next-line visor/comments -- SwiftUI keeps the pages behind the shown one in the window, unhidden and just as large
    /// Every list that fills this view, since which of them is this page's own can't be told apart.
    private func tables() -> [NSTableView] {
      let known = found.allObjects

      if !known.isEmpty, known.allSatisfy({ $0.window === window }) { return known }

      found.removeAllObjects()

      var ancestor = superview

      while let current = ancestor {
        if let table = current as? NSTableView { return [table] }

        ancestor = current.superview
      }

      guard let root = window?.contentView else { return [] }

      let near = nearTables(in: root)
      let least = near.map(\.gap).min() ?? 0

      return near.filter { $0.gap <= least + 1 }.map(\.table)
    }

    private func nearTables(in view: NSView) -> [(table: NSTableView, gap: CGFloat)] {
      let own = (view as? NSTableView).flatMap { table in gap(to: table).map { (table: table, gap: $0) } }

      return [own].compactMap(\.self) + view.subviews.filter { !$0.isHidden }.flatMap(nearTables)
    }

    private func gap(to table: NSTableView) -> CGFloat? {
      guard !table.isHiddenOrHasHiddenAncestor else { return nil }

      let mine = convert(bounds, to: nil)
      let host = table.enclosingScrollView ?? table
      let box = host.convert(host.bounds, to: nil)

      guard !mine.isEmpty, !box.isEmpty,
        mine.insetBy(dx: -4, dy: -4).contains(CGPoint(x: box.midX, y: box.midY))
      else { return nil }

      return abs(box.width - mine.width) + abs(box.height - mine.height)
    }

    // oxlint-disable-next-line visor/comments -- SwiftUI's List sets its table's style again whenever it likes, as on the way back to a page
    /// Turns the highlight off again each time the List turns it on, also while its page is out of the window.
    private func keep(_ table: NSTableView) {
      guard holds.object(forKey: table) == nil else { return }

      let hold = table.observe(\.selectionHighlightStyle) { [weak self] table, _ in
        MainActor.assumeIsolated { self?.strip(table) }
      }

      holds.setObject(hold, forKey: table)
    }

    private func strip(_ table: NSTableView) {
      if table.selectionHighlightStyle != .none { table.selectionHighlightStyle = .none }

      // oxlint-disable-next-line visor/comments -- AppKit rings a List's table or scroll view, and focusEffectDisabled() doesn't reach the table
      // AppKit can ring the whole list once it takes the keys, and SwiftUI's focusEffectDisabled() leaves the table's on.
      for view in [table, table.enclosingScrollView].compactMap(\.self) where view.focusRingType != .none {
        view.focusRingType = .none
      }

      table.enumerateAvailableRowViews { rowView, _ in
        if rowView.selectionHighlightStyle != .none { rowView.selectionHighlightStyle = .none }
      }
    }

    // oxlint-disable-next-line visor/comments -- a List replaces its NSTableView, and AppKit highlights a row at mouse down
    /// Follows every table in the window rather than the one found first, since a list that takes a loading one's
    /// place brings a table of its own. AppKit highlights a row while the button is still down.
    private func watch() {
      stopObserving()
      observers = [NSTableView.selectionIsChangingNotification, NSTableView.selectionDidChangeNotification].map {
        NotificationCenter.default.addObserver(forName: $0, object: nil, queue: .main) { [weak self] note in
          let table = note.object as? NSTableView

          MainActor.assumeIsolated {
            guard let self, let table, table.window === self.window, self.gap(to: table) != nil else { return }

            if !self.found.contains(table) { self.found.removeAllObjects() }

            self.apply()
          }
        }
      }
    }

    private func stopObserving() {
      observers.forEach(NotificationCenter.default.removeObserver)
      observers = []
      found.removeAllObjects()
    }
  }

  extension EnvironmentValues {
    @Entry var asideSections = false
  }
#endif
