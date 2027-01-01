import SwiftUI

struct FilterRow: Identifiable {
  let id: String
  let title: String
  var count: Int?
  var symbol: String?
  var disabled = false
  let selected: Bool
  let pick: () -> Void
}

struct FilterGroup: Identifiable {
  let title: String?
  let rows: [FilterRow]

  var id: String { title ?? rows.first?.id ?? "" }
}

struct FilterButton: View {
  var title = "Filter"
  let active: Bool
  let groups: [FilterGroup]
  var clear: (() -> Void)?
  @State private var open = false

  var body: some View {
    Button {
      open.toggle()
    } label: {
      FilterLabel(title: title, active: active)
    }
    .hint(title)
    .accessibilityValue(active ? "Narrowed" : "Everything")
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) { FilterChoices(groups: groups + clearing) }
  }

  private var clearing: [FilterGroup] {
    guard active, let clear else { return [] }

    return [
      FilterGroup(
        title: nil,
        rows: [FilterRow(id: "clear", title: "Clear filters", symbol: "xmark", selected: false, pick: clear)])
    ]
  }
}

struct FilterPill: View {
  let title: String
  let active: Bool
  let group: FilterGroup
  @State private var open = false

  var body: some View {
    Button {
      open.toggle()
    } label: {
      HStack(spacing: Space.sm) {
        Text(title).lineLimit(1)
        Image(systemName: "chevron.down").font(.system(size: 12, weight: .medium))
      }
      .foregroundStyle(active ? Palette.accent : Palette.muted)
      .quietControl(open: open)
    }
    .buttonStyle(.plain)
    .accessibilityValue(active ? "Narrowed" : "Everything")
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) { FilterChoices(groups: [group]) }
  }
}

extension View {
  func quietControl(open: Bool = false) -> some View {
    font(.desk(.body, weight: .medium))
      .padding(.horizontal, Space.md)
      .frame(height: ControlHeight.regular)
      .rowHighlight(pressed: open, radius: 8)
      .fixedSize()
  }

  func filterChip(on: Bool, tint: Color = Palette.accent) -> some View {
    font(.desk(.body))
      .foregroundStyle(on ? tint : Palette.muted)
      .padding(.horizontal, Space.sm)
      .frame(height: ControlHeight.regular)
      .background(on ? tint.opacity(0.12) : .clear, in: .capsule)
      .overlay { Capsule().strokeBorder(on ? tint.opacity(0.5) : Palette.border) }
      .contentShape(.capsule)
      .fixedSize()
  }
}

private struct FilterChoices: View {
  let groups: [FilterGroup]
  private let folds: Bool
  @State private var opened: String?
  @State private var keyed: String?

  private static let withoutFolding = 8

  init(groups: [FilterGroup]) {
    let titled = groups.filter { $0.title != nil }

    self.groups = groups
    folds = titled.count > 1 && titled.reduce(0) { $0 + $1.rows.count } > Self.withoutFolding
    _opened = State(initialValue: (titled.first { $0.rows.contains(where: \.selected) } ?? titled.first)?.id)
  }

  var body: some View {
    PopoverPanel {
      ForEach(Array(groups.enumerated()), id: \.element.id) { index, group in
        if index > 0, !folds || group.title == nil { DeskDivider() }

        if folds, let title = group.title {
          fold(group, title: title)
        } else if let title = group.title {
          PopoverHeading(title)
        }

        if shows(group) { ForEach(group.rows) { choice($0, indented: folds && group.title != nil) } }
      }
    }
    .popoverKeys(keys, highlighted: $keyed, choose: choose)
  }

  private func fold(_ group: FilterGroup, title: String) -> some View {
    let chosen = group.rows.filter(\.selected).map(\.title)

    return PopoverRow(title, highlighted: keyed == group.id, action: { choose(group.id) }) {
      EmptyView()
    } trailing: {
      HStack(spacing: Space.sm) {
        if !chosen.isEmpty {
          Text(chosen.formatted(.list(type: .and, width: .narrow))).font(.desk(.note)).foregroundStyle(Palette.accent)
            .lineLimit(1)
        }

        Image(systemName: "chevron.right").font(.system(size: 11, weight: .medium)).foregroundStyle(Palette.dim)
          .rotationEffect(.degrees(opened == group.id ? 90 : 0))
      }
    }
    .accessibilityValue(opened == group.id ? "Open" : "Closed")
  }

  private func choice(_ row: FilterRow, indented: Bool) -> some View {
    PopoverRow(row.title, selected: row.selected, highlighted: keyed == row.id, action: row.pick) {
      if let symbol = row.symbol {
        Image(systemName: symbol).font(.system(size: 13)).foregroundStyle(Palette.muted)
      } else if indented {
        Color.clear.frame(height: 1)
      }
    } trailing: {
      if let count = row.count { Text(count, format: .number).font(.mono(.note)).foregroundStyle(Palette.dim) }
    }
    .disabled(row.disabled)
  }

  private func shows(_ group: FilterGroup) -> Bool { !folds || group.title == nil || opened == group.id }

  private var keys: [String] {
    groups.flatMap { group in
      (folds && group.title != nil ? [group.id] : [])
        + (shows(group) ? group.rows.filter { !$0.disabled }.map(\.id) : [])
    }
  }

  private func choose(_ id: String) {
    if folds, groups.contains(where: { $0.title == id }) {
      opened = opened == id ? nil : id
    } else {
      groups.flatMap(\.rows).first { $0.id == id }?.pick()
    }
  }
}
