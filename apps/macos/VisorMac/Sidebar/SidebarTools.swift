import SwiftUI
import VisorKit

struct SidebarTools: View {
  @Environment(AppModel.self) private var app
  @Bindable var search: SidebarSearch
  let reads: SidebarReads
  let place: Place

  var body: some View {
    let scope = SidebarGroup.Scope(place)
    let found =
      scope.conversations
      ? SidebarFound(
        search, scope: scope, dashboard: app.dashboard, waiting: Set(app.live.needs.rows.compactMap(\.conversation)))
      : nil
    let scoped = SidebarScoped(scope, search: search, reads: reads, app: app, viewing: nil)
    let menu = found?.menu ?? scoped?.menu ?? []
    let closes = search.open || !search.query.isEmpty

    HStack(spacing: Space.xxs) {
      Button(closes ? "Close search" : scope.prompt, systemImage: closes ? "xmark" : "magnifyingglass") {
        if closes { search.query = "" }

        search.open = !closes
      }
      .hint(closes ? "Close search" : scope.prompt)

      if menu.showsMenu(chosen: search.chosen) {
        ConversationFilterMenu(
          label: found?.label ?? scoped?.label ?? "Filter", headings: menu, chosen: $search.chosen)
      }

      if scope.conversations {
        Button("New chat", systemImage: "square.and.pencil") { app.newChat(NewChatRequest()) }
          .hint("New chat", action: "mac.new-chat")
      }
    }
    .labelStyle(QuietIconLabel())
    .font(.desk(.body))
    .buttonStyle(QuietButtonStyle())
    .underPaneMap()
  }
}
