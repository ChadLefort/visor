import SwiftUI
import VisorKit

/// What an item links, each row with Remove, and Link to search for more, as the web's link chips
/// and "+ Link" sit together.
struct LinkedSection: View {
  let items: [LinkChoice]
  let remove: (LinkChoice) -> Void
  /// Why some of its links couldn't be read, shown under them.
  var problem: String?
  let link: () -> Void

  var body: some View {
    Section {
      ForEach(items) { item in
        HStack {
          LinkRow(choice: item, linked: false)

          Button("Remove \(item.name)", systemImage: "xmark.circle.fill") { remove(item) }
            .labelStyle(.iconOnly)
            .buttonStyle(.plain)
            .foregroundStyle(Palette.dim)
        }
      }

      LinkButton(action: link)
    } header: {
      Text("Links")
    } footer: {
      if let problem { Text(problem) }
    }
    .listRowBackground(Palette.panel)
  }
}

/// The row that opens a place's link picker.
struct LinkButton: View {
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Label {
        Text("Link").foregroundStyle(Palette.text)
      } icon: {
        TintedIcon(symbol: "plus", tint: Palette.accent)
      }
    }
  }
}
