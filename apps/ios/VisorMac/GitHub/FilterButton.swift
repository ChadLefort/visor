import SwiftUI

struct FilterRow: Identifiable {
  let id: String
  let title: String
  var count: Int?
  var symbol: String?
  let selected: Bool
  let pick: () -> Void
}

struct FilterGroup: Identifiable {
  let title: String?
  let rows: [FilterRow]

  var id: String { title ?? rows.first?.id ?? "" }
}

struct FilterButton: View {
  let active: Bool
  let groups: [FilterGroup]
  @State private var open = false

  var body: some View {
    Button("Filter", systemImage: "line.3.horizontal.decrease") { open.toggle() }
      .buttonStyle(ToolbarButtonStyle(iconOnly: true))
      .overlay(alignment: .topTrailing) {
        if active { Circle().fill(Palette.accent).frame(width: 7, height: 7).offset(x: -2, y: 2) }
      }
      .help("Filter")
      .accessibilityValue(active ? "Narrowed" : "Everything")
      .popover(isPresented: $open, arrowEdge: .bottom) { FilterChoices(groups: groups) }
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
      HStack(spacing: Space.xs) {
        Text(title).lineLimit(1)
        Image(systemName: "chevron.down").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.dim)
      }
      .font(.system(size: 13, weight: .medium))
      .foregroundStyle(active ? Palette.accent : Palette.muted)
      .boardChip(open: open)
    }
    .buttonStyle(.plain)
    .accessibilityValue(active ? "Narrowed" : "Everything")
    .popover(isPresented: $open, arrowEdge: .bottom) { FilterChoices(groups: [group]) }
  }
}

private struct FilterChoices: View {
  let groups: [FilterGroup]
  @State private var keyed: String?

  var body: some View {
    PopoverPanel {
      ForEach(Array(groups.enumerated()), id: \.element.id) { index, group in
        if index > 0 { PopoverSeparator() }
        if let title = group.title { PopoverHeading(title) }

        ForEach(group.rows) { row in
          PopoverRow(row.title, selected: row.selected, highlighted: keyed == row.id, action: row.pick) {
            if let symbol = row.symbol {
              Image(systemName: symbol).font(.system(size: 13)).foregroundStyle(Palette.muted)
            }
          } trailing: {
            if let count = row.count { Text("\(count)").font(.mono(12)).foregroundStyle(Palette.dim) }
          }
        }
      }
    }
    .popoverKeys(rows.map(\.id), highlighted: $keyed) { id in rows.first { $0.id == id }?.pick() }
  }

  private var rows: [FilterRow] { groups.flatMap(\.rows) }
}
