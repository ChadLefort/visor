import SwiftUI
import VisorKit

struct ConversationFilterMenu: View {
  let label: String
  let filters: [ConversationFilter]
  @Binding var chosen: Set<ConversationFilter>
  let count: (ConversationFilter) -> Int

  var body: some View {
    Menu {
      ForEach(groups, id: \.self) { group in
        Section {
          ForEach(filters.filter { $0.group == group }) { filter in
            Toggle("\(filter.label) (\(count(filter)))", isOn: $chosen.contains(filter))
              .menuActionDismissBehavior(.disabled)
          }
        }
      }

      if !chosen.isEmpty {
        Button("Clear filters", systemImage: "xmark") { chosen = [] }
      }
    } label: {
      Label(label, systemImage: "line.3.horizontal.decrease")
        .foregroundStyle(chosen.isEmpty ? Palette.text : Palette.accent)
    }
  }

  private var groups: [String] {
    filters.reduce(into: []) { groups, filter in
      if !groups.contains(filter.group) { groups.append(filter.group) }
    }
  }
}
