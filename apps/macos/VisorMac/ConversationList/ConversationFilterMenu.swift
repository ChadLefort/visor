import SwiftUI
import VisorKit

struct ConversationFilterMenu: View {
  let label: String
  let headings: [ConversationFilters.Heading]
  @Binding var chosen: Set<String>
  @State private var open = false
  @State private var keyed: String?
  private static let clear = "clear"
  private static let oneColumn = 8
  private static let twoColumns = PopoverWidth.rich + 2 * Space.xxl

  var body: some View {
    let columns = columns

    Button {
      open.toggle()
    } label: {
      FilterLabel(title: label, active: !chosen.isEmpty)
    }
    .hint(label)
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      PopoverPanel(width: columns.count > 1 ? Self.twoColumns : PopoverWidth.short) {
        HStack(alignment: .top, spacing: Space.xxs) {
          ForEach(columns.indices, id: \.self) { column in
            VStack(alignment: .leading, spacing: 0) {
              ForEach(columns[column]) { heading in
                if heading.id != columns[column].first?.id { PopoverSeparator() }

                section(heading)
              }
            }
          }
        }

        if !chosen.isEmpty {
          PopoverSeparator()

          PopoverRow("Clear filters", highlighted: keyed == Self.clear, action: { toggle(Self.clear) }) {
            Image(systemName: "xmark").font(.system(size: 12)).foregroundStyle(Palette.muted)
          }
        }
      }
      .popoverKeys(
        columns.flatMap { $0 }.flatMap { $0.choices.filter { !$0.disabled }.map(\.id) } + clearKey,
        highlighted: $keyed, choose: toggle)
    }
  }

  private func section(_ heading: ConversationFilters.Heading) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      PopoverHeading(heading.label)

      ForEach(heading.choices) { choice in
        PopoverRow(
          choice.label, selected: chosen.contains(choice.id), highlighted: keyed == choice.id,
          action: { toggle(choice.id) }
        ) {
          EmptyView()
        } trailing: {
          Text(choice.count, format: .number).font(.mono(.caption)).foregroundStyle(Palette.dim)
        }
        .disabled(choice.disabled)
      }
    }
  }

  private var columns: [[ConversationFilters.Heading]] {
    let total = headings.reduce(0) { $0 + $1.choices.count }

    guard total > Self.oneColumn, headings.count > 1 else { return [headings] }

    var count = 0
    let left = headings.prefix { heading in
      count += heading.choices.count

      return count <= (total + 1) / 2
    }
    let split = max(left.count, 1)

    return [Array(headings.prefix(split)), Array(headings.dropFirst(split))].filter { !$0.isEmpty }
  }

  private var clearKey: [String] { chosen.isEmpty ? [] : [Self.clear] }

  private func toggle(_ id: String) {
    if id == Self.clear {
      chosen = []
    } else if chosen.contains(id) {
      chosen.remove(id)
    } else {
      chosen.insert(id)
    }
  }
}
