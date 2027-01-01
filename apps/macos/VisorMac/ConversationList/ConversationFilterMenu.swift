import SwiftUI
import VisorKit

struct ConversationFilterMenu: View {
  let label: String
  let headings: [ConversationFilters.Heading]
  @Binding var chosen: Set<String>

  var body: some View {
    FilterButton(title: label, active: !chosen.isEmpty, groups: headings.map(group)) { chosen = [] }
  }

  private func group(_ heading: ConversationFilters.Heading) -> FilterGroup {
    FilterGroup(
      title: heading.label,
      rows: heading.choices.map { choice in
        let on = $chosen.contains(choice.id)

        return FilterRow(
          id: choice.id, title: choice.label, count: choice.count, disabled: choice.disabled, selected: on.wrappedValue
        ) { on.wrappedValue.toggle() }
      })
  }
}
