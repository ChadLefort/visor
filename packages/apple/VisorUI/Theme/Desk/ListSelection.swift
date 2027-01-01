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
      chosen: Bool = false, focused: Bool? = nil, pressed: Bool = false, radius: CGFloat? = nil
    ) -> some View {
      if let radius {
        rowHighlight(
          chosen: chosen, focused: focused, pressed: pressed,
          in: RoundedRectangle(cornerRadius: radius, style: .continuous))
      } else {
        modifier(ShapedRowHighlight(chosen: chosen, focused: focused, pressed: pressed))
      }
    }

    func rowHighlight<S: InsettableShape>(
      chosen: Bool = false, focused: Bool? = nil, pressed: Bool = false, in shape: S
    ) -> some View {
      modifier(RowHighlight(chosen: chosen, focused: focused, pressed: pressed, shape: shape))
    }
  }

  nonisolated struct RowShape: InsettableShape {
    private static let gap = CGSize(width: Space.xxs, height: 2)
    private static let inCard = Space.cardRadius - gap.width
    static let inPopover = PopoverWidth.radius - gap.width
    var radius = Space.rowRadius
    var first = false
    var last = false
    var amount: CGFloat = 0

    func path(in rect: CGRect) -> Path {
      let side = Self.gap.width + amount
      let above = (first ? Self.gap.width : Self.gap.height) + amount
      let below = (last ? Self.gap.width : Self.gap.height) + amount
      let top = max((first ? Self.inCard : radius) - amount, 0)
      let bottom = max((last ? Self.inCard : radius) - amount, 0)
      let row = CGRect(
        x: rect.minX + side, y: rect.minY + above,
        width: max(rect.width - side * 2, 0), height: max(rect.height - above - below, 0))

      return UnevenRoundedRectangle(
        topLeadingRadius: top, bottomLeadingRadius: bottom, bottomTrailingRadius: bottom, topTrailingRadius: top,
        style: .continuous
      )
      .path(in: row)
    }

    func inset(by amount: CGFloat) -> RowShape {
      var shape = self
      shape.amount += amount

      return shape
    }
  }

  extension EnvironmentValues {
    @Entry var rowRadius = Space.rowRadius
  }

  private struct ShapedRowHighlight: ViewModifier {
    let chosen: Bool
    let focused: Bool?
    let pressed: Bool
    @Environment(\.rowRadius) private var radius

    func body(content: Content) -> some View {
      content.rowHighlight(chosen: chosen, focused: focused, pressed: pressed, in: RowShape(radius: radius))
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
          .contentShape(.rect)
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

  private final class ListSelectionProbeView: ClickThroughView {
    private let found = NSHashTable<NSTableView>.weakObjects()
    private let holds = NSMapTable<NSTableView, NSKeyValueObservation>.weakToStrongObjects()
    private var observers: [NSObjectProtocol] = []

    isolated deinit { stopObserving() }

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

    // oxlint-disable-next-line visor/comments -- every list that fills this view, since SwiftUI keeps other pages' lists in the window, unhidden and just as large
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

    // oxlint-disable-next-line visor/comments -- SwiftUI's List turns its table's highlight on again whenever it likes, also while its page is out of the window
    private func keep(_ table: NSTableView) {
      guard holds.object(forKey: table) == nil else { return }

      let hold = table.observe(\.selectionHighlightStyle) { [weak self] table, _ in
        MainActor.assumeIsolated { self?.strip(table) }
      }

      holds.setObject(hold, forKey: table)
    }

    private func strip(_ table: NSTableView) {
      if table.selectionHighlightStyle != .none { table.selectionHighlightStyle = .none }

      // oxlint-disable-next-line visor/comments -- AppKit can ring a List's table or scroll view once it takes the keys, and focusEffectDisabled() doesn't reach the table
      for view in [table, table.enclosingScrollView].compactMap(\.self) where view.focusRingType != .none {
        view.focusRingType = .none
      }

      table.enumerateAvailableRowViews { rowView, _ in
        if rowView.selectionHighlightStyle != .none { rowView.selectionHighlightStyle = .none }
      }
    }

    // oxlint-disable-next-line visor/comments -- watches every table, since a List can replace its own, and mid-change too, since AppKit highlights a row at mouse down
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
