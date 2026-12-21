import SwiftUI
import VisorKit

struct ConversationFilterMenu: View {
  let label: String
  let headings: [ConversationFilters.Heading]
  @Binding var chosen: Set<String>
  @State private var open = false
  @State private var keyed: String?
  #if DEBUG
    @State private var place = CGRect.zero
  #endif
  private static let clear = "clear"
  private static let oneColumn = 8

  var body: some View {
    let columns = columns

    Button {
      open.toggle()
    } label: {
      FilterLabel(title: label, active: !chosen.isEmpty)
    }
    .hint(label)
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      PopoverPanel(width: columns.count > 1 ? PopoverWidth.rich : PopoverWidth.short) {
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
    #if DEBUG
      // oxlint-disable-next-line visor/comments -- -VisorShow is passed by the screenshot capture script
      // For screenshots: `-VisorShow filter` opens the popover once the button has held still a moment, since a
      // capture resizes the window and moving the button closes its popover.
      .onGeometryChange(for: CGRect.self) {
        $0.frame(in: .global)
      } action: {
        place = $0
      }
      .task(id: place) {
        guard DemoMode.panel == "filter" else { return }

        try? await Task.sleep(for: .seconds(1))

        if !Task.isCancelled { open = true }
      }
    #endif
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
          Text(choice.count, format: .number).font(.mono(12)).foregroundStyle(Palette.dim)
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
