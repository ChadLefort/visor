import SwiftUI
import VisorKit

@Observable
final class SidebarSearch {
  var query = ""
  var chosen: Set<String> = []
  let archived = Resource<[Ticket]>()

  #if DEBUG
    // oxlint-disable-next-line visor/comments -- launch argument read by the screenshot capture script
    // For screenshots, `-sidebarSearch TEXT` starts with a search.
    init() { query = UserDefaults.standard.string(forKey: "sidebarSearch") ?? "" }
  #endif

  var active: Bool { !query.trimmingCharacters(in: .whitespaces).isEmpty || !chosen.isEmpty }

  func findArchived(_ client: VisorClient?) async {
    let term = LinkSearch.term(query)

    guard !term.isEmpty else { return archived.set([]) }

    await archived.load(after: LinkSearch.pause, client) { try await $0.archived(matching: term) }
  }
}

struct SidebarFound {
  let query: String
  let label: String
  let open: [Ticket]
  let archived: [Ticket]
  let menu: [ConversationFilters.Heading]

  init(_ search: SidebarSearch, place: Place, dashboard: Dashboard?, waiting: Set<String>) {
    let chats = place == .chats
    let projects = dashboard?.projects ?? []
    let names = Dictionary(projects.map { ($0.path, $0.name) }) { first, _ in first }
    let inView = { (item: Ticket) in
      let chat = item.repository == nil && item.isChat

      return chats ? chat : place != .work || !chat
    }
    let items = (dashboard?.conversations ?? []).filter { !$0.isArchived && inView($0) }
    let typed = items.filter { $0.matches(search.query) { names[$0] } }
    let archived = (search.archived.value ?? []).filter(inView)
    let options = (chats ? ConversationFilters.chats : ConversationFilters.work)
      .options(items + archived, chosen: search.chosen, projects: projects)

    query = search.query
    label = chats ? "Filter chats" : "Filter work"
    open = typed.filter { options.keeps($0, chosen: search.chosen, waiting: waiting) }
    self.archived = archived.filter { options.keeps($0, chosen: search.chosen, waiting: waiting) }
    menu = options.menu(typed + archived, chosen: search.chosen, waiting: waiting)
  }
}

struct SidebarSearchField: View {
  @Bindable var search: SidebarSearch
  let found: SidebarFound?
  let scope: SidebarGroup.Scope
  var typing: FocusState<Bool>.Binding
  @Environment(AppModel.self) private var app

  var body: some View {
    let keyboard = Keyboard.shared

    HStack(spacing: Space.xs) {
      Image(systemName: "magnifyingglass")
        .font(.system(size: 12.5))
        .foregroundStyle(Palette.muted)
        .accessibilityHidden(true)

      TextField(scope.prompt, text: $search.query)
        .textFieldStyle(.plain)
        .font(.system(size: 13.5))
        .focused(typing)
        .onKeyPress(.escape) {
          guard search.active else { return .ignored }

          search.query = ""
          search.chosen = []

          return .handled
        }
        .accessibilityLabel(scope.prompt)

      if !search.query.isEmpty {
        Button("Clear search", systemImage: "xmark.circle.fill") { search.query = "" }
          .labelStyle(.iconOnly)
          .buttonStyle(.plain)
          .foregroundStyle(Palette.muted)
      } else if let key = keyboard.preferences.keys.labels("app.filter").first, !typing.wrappedValue {
        Text(key).font(.system(size: 11.5)).foregroundStyle(Palette.dim)
      }

      if let found, found.menu.showsMenu(chosen: search.chosen) {
        ConversationFilterMenu(label: found.label, headings: found.menu, chosen: $search.chosen)
          .labelStyle(.iconOnly)
          .menuStyle(.button)
          .buttonStyle(.plain)
          .menuIndicator(.hidden)
          .fixedSize()
          .help(found.label)
      }
    }
    .searchGlass()
    .task(id: search.query) { if scope.conversations { await search.findArchived(app.client) } }
    .onChange(of: keyboard.searching, initial: true) { _, asked in
      guard asked else { return }

      typing.wrappedValue = true
      keyboard.searching = false
    }
  }
}
