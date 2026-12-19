import SwiftUI
import VisorKit

struct ConversationRowLabel: View {
  let item: Ticket
  var trailing: String?
  var icon: String?
  var status: String?

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      ConversationRow(item: item, trailing: trailing, icon: icon)

      if let status {
        Text(status).font(.caption).foregroundStyle(Palette.dim).padding(.leading, 30)
      }
    }
  }
}

extension View {
  func conversationSearch(_ prompt: String, text: Binding<String>, enabled: Bool) -> some View {
    searchInBar(prompt, text: text, enabled: enabled)
  }
}

// oxlint-disable-next-line visor/comments
/// A conversation in a card list. While its list is picking, a tap picks it instead of opening it and the swipes
/// step aside.
struct ConversationCardRow<Label: View>: View {
  @Environment(AppModel.self) private var app
  let item: Ticket
  let list: ConversationList
  @Binding var picked: Set<String>
  var places: RowPlaces?
  @ViewBuilder let label: Label

  var body: some View {
    if app.selecting == list {
      let chosen = picked.contains(item.key)

      Button {
        if chosen { picked.remove(item.key) } else { picked.insert(item.key) }
      } label: {
        HStack(spacing: 12) {
          Image(systemName: chosen ? "checkmark.circle.fill" : "circle")
            .font(.title3)
            .foregroundStyle(chosen ? Palette.accent : Palette.dim)
          label
        }
      }
      .buttonStyle(CardRowStyle())
      .accessibilityAddTraits(chosen ? .isSelected : [])
      .conversationMenu(item)
    } else {
      NavigationLink(value: Route.conversation(item.key)) { label }
        .buttonStyle(CardRowStyle())
        .conversationMenu(item, swipes: list, steps: places?.steps(item.key) ?? [])
        .rowReorderable(item, places)
    }
  }
}
