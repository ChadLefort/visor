import SwiftUI
import VisorKit

struct LinkedSection: View {
  let items: [LinkChoice]
  let remove: (LinkChoice) -> Void
  var problem: String?
  @Binding var linking: Bool

  var body: some View {
    Section {
      ForEach(items) { item in
        HStack {
          LinkRow(choice: item, linked: false)

          Button("Remove \(item.name)", systemImage: "xmark.circle.fill") { remove(item) }
            .labelStyle(.iconOnly)
            .buttonStyle(.plain)
            .foregroundStyle(Palette.dim)
            .hint("Remove \(item.name)")
        }
      }

      LinkButton { linking = true }
    } header: {
      Text("Links")
    } footer: {
      if let problem { Text(problem) }
    }
    .listRowBackground(Palette.panel)
  }
}

struct LinkButton: View {
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Label {
        Text("Link").foregroundStyle(Palette.text)
      } icon: {
        RowIcon(symbol: "plus")
      }
    }
  }
}
