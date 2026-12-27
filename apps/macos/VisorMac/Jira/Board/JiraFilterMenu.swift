import SwiftUI
import VisorKit

struct JiraFilterMenu: View {
  let board: JiraBoard?
  @Binding var filter: JiraBoardFilter
  @Binding var showsBacklog: Bool
  let backlogCount: Int
  let types: [FilterOption]

  var body: some View {
    HStack(spacing: Space.xs) {
      if let board {
        if board.backlogColumn != nil {
          Button {
            showsBacklog.toggle()
          } label: {
            HStack(spacing: Space.sm) {
              Text("Backlog")

              if !showsBacklog {
                Text("\(backlogCount)").font(.mono(.caption, weight: .medium)).foregroundStyle(Palette.dim)
              }
            }
            .filterChip(on: showsBacklog)
          }
          .buttonStyle(.plain)
          .accessibilityAddTraits(showsBacklog ? .isSelected : [])
        }

        if !types.isEmpty {
          let picked = filter.types
          let title = picked.count == 1 ? picked.first ?? "" : picked.isEmpty ? "All types" : "\(picked.count) types"

          FilterPill(title: title, active: !picked.isEmpty, group: typesGroup)
        }

        if filter.narrows {
          Button("Clear", systemImage: "xmark") { filter.clear() }
            .labelStyle(.titleAndIcon)
            .font(.desk(.body))
            .foregroundStyle(Palette.muted)
            .buttonStyle(.plain)
            .padding(.horizontal, Space.xs)
        }
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Board filters")
    .accessibilityIdentifier("jira-filters")
  }

  private var typesGroup: FilterGroup {
    FilterGroup(
      title: nil,
      rows: types.map { option in
        let on = $filter.types.contains(option.name)

        return FilterRow(
          id: "type:\(option.name)", title: option.name, count: option.count, selected: on.wrappedValue
        ) { on.wrappedValue.toggle() }
      })
  }
}
