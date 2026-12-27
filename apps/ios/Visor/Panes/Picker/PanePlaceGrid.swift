import SwiftUI
import VisorKit

struct PanePlaceGrid: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dynamicTypeSize) private var typeSize
  let pane: PhonePane
  let pick: (() -> Void) -> Void

  var body: some View {
    let columns = Array(repeating: GridItem(.flexible(), spacing: 8), count: typeSize.isAccessibilitySize ? 2 : 4)

    LazyVGrid(columns: columns, spacing: 8) {
      tile("New chat", icon: Image(systemName: "square.and.pencil")) { app.compose = NewChatRequest() }
      place(.terminal)

      if let checkout {
        tile("Changes", icon: icon(.code)) {
          app.show([.code, .directory(checkout, changes: true)])
        }
      }

      ForEach([Place.home, .work, .todos, .calendar, .github]) { place($0) }
    }
  }

  @ViewBuilder
  private func place(_ place: Place) -> some View {
    if app.reachable(place) {
      tile(place.title, icon: icon(place)) { app.show(place.path) }
    }
  }

  private func icon(_ place: Place) -> Image { place.mark?.tabIcon ?? Image(systemName: place.symbol) }

  private func tile(_ title: String, icon: Image, open: @escaping () -> Void) -> some View {
    Button {
      pick(open)
    } label: {
      VStack(spacing: 6) {
        icon.font(.system(size: 19, weight: .medium)).foregroundStyle(Palette.accent).frame(height: 24)
        Text(title)
          .font(.footnote.weight(.medium))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
          .minimumScaleFactor(0.75)
      }
      .padding(.horizontal, 4)
      .frame(maxWidth: .infinity, minHeight: 64)
      .panel(radius: 14)
      .contentShape(.rect(cornerRadius: 14))
    }
    .buttonStyle(.plain)
  }

  private var checkout: CodeDirectory? {
    for case .conversation(let key)? in app.panes.others(than: pane.id).map(\.route) {
      if let path = app.conversation(key)?.checkout {
        return CodeDirectory(path: path, name: (path as NSString).lastPathComponent)
      }
    }

    return nil
  }
}
