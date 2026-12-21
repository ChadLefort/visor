import SwiftUI
import VisorKit

@Observable
final class SidebarSearch {
  var query = ""
  var chosen: Set<String> = []
  var open = false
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

    await archived.load(after: LinkSearch.pause, client) { try await ChatsService.archived(matching: term).run(on: $0) }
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
  let scope: SidebarGroup.Scope
  var typing: FocusState<Bool>.Binding
  @Environment(AppModel.self) private var app

  var body: some View {
    let keyboard = Keyboard.shared
    let vimMode: PromptMode? = typing.wrappedValue && keyboard.preferences.vim ? TextVim.shared.mode : nil

    HStack(spacing: Space.sm) {
      Image(systemName: "magnifyingglass")
        .font(.system(size: 12.5))
        .foregroundStyle(Palette.muted)
        .accessibilityHidden(true)

      TextField(scope.prompt, text: $search.query)
        .fieldText()
        .focused(typing)
        .onKeyPress(.escape) {
          guard search.active else { return .ignored }

          search.query = ""
          search.chosen = []

          return .handled
        }
        .accessibilityLabel(scope.prompt)

      if let vimMode { VimModeBadge(mode: vimMode, pending: TextVim.shared.pending) }

      if !search.query.isEmpty {
        Button("Clear search", systemImage: "xmark.circle.fill") { search.query = "" }
          .labelStyle(.iconOnly)
          .buttonStyle(.plain)
          .foregroundStyle(Palette.muted)
          .hint("Clear search")
      } else if let key = keyboard.preferences.keys.labels("app.filter").first, !typing.wrappedValue {
        Text(key).font(.system(size: 11.5)).foregroundStyle(Palette.dim)
      }

    }
    .searchGlass()
    .vimFieldRing(mode: vimMode, in: Capsule())
    .vimTextField(TextVimRegistration(kind: .field, multiline: false, styled: true))
    .task(id: search.query) { if scope.conversations { await search.findArchived(app.client) } }
    .onChange(of: keyboard.searching, initial: true) { _, asked in
      guard asked else { return }

      typing.wrappedValue = true
      keyboard.searching = false
    }
  }
}
