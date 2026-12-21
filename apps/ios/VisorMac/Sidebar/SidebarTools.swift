import SwiftUI
import VisorKit

struct SidebarTools: View {
  @Environment(AppModel.self) private var app
  @Bindable var search: SidebarSearch
  let place: Place

  var body: some View {
    let scope = SidebarGroup.Scope(place)
    let found =
      scope.conversations
      ? SidebarFound(
        search, place: place, dashboard: app.dashboard, waiting: Set(app.live.needs.rows.compactMap(\.conversation)))
      : nil
    let closes = search.open || !search.query.isEmpty

    HStack(spacing: Space.xxs) {
      Button(closes ? "Close search" : scope.prompt, systemImage: closes ? "xmark" : "magnifyingglass") {
        if closes { search.query = "" }

        search.open = !closes
      }
      .hint(closes ? "Close search" : scope.prompt)

      if let found, found.menu.showsMenu(chosen: search.chosen) {
        ConversationFilterMenu(label: found.label, headings: found.menu, chosen: $search.chosen)
      }
    }
    .labelStyle(QuietIconLabel())
    .font(.system(size: 15))
    .buttonStyle(QuietButtonStyle())
    .underPaneMap()
  }
}
