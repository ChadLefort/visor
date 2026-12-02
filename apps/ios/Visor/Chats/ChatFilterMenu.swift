import SwiftUI
import VisorKit

struct ChatFilterMenu: View {
  @Binding var chosen: Set<ChatFilter>
  let items: [Ticket]

  var body: some View {
    Menu {
      ForEach(ChatFilter.Group.allCases, id: \.self) { group in
        Section {
          ForEach(ChatFilter.allCases.filter { $0.group == group }) { filter in
            Toggle("\(filter.label) (\(items.filter(filter.keeps).count))", isOn: $chosen.contains(filter))
              .menuActionDismissBehavior(.disabled)
          }
        }
      }

      if !chosen.isEmpty {
        Button("Clear filters", systemImage: "xmark") { chosen = [] }
      }
    } label: {
      Label("Filter chats", systemImage: "line.3.horizontal.decrease")
        .foregroundStyle(chosen.isEmpty ? Palette.text : Palette.accent)
    }
  }
}
