import SwiftUI
import VisorKit

struct ConversationFilterMenu: View {
  let label: String
  let headings: [ConversationFilters.Heading]
  @Binding var chosen: Set<String>

  var body: some View {
    Menu {
      ForEach(headings) { heading in
        Section(heading.label) {
          ForEach(heading.choices) { choice in
            Toggle(isOn: $chosen.contains(choice.id)) { Text(verbatim: "\(choice.label) (\(choice.count))") }
              .menuActionDismissBehavior(.disabled)
          }
        }
      }

      Section {
        Button("Clear filters", systemImage: "xmark") { chosen = [] }.disabled(chosen.isEmpty)
      }
    } label: {
      Label(label, systemImage: "line.3.horizontal.decrease")
        .foregroundStyle(chosen.isEmpty ? Palette.text : Palette.accent)
    }
  }
}
