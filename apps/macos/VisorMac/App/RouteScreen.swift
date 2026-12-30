import SwiftUI
import VisorKit

struct RouteScreen: View {
  let route: Route
  @Environment(AppModel.self) private var app

  var body: some View { screen.id(identity) }

  // oxlint-disable-next-line visor/comments -- SwiftUI takes down and builds every toolbar item of a view whose identity changes
  /// Chats share one page, which itself builds anew what belongs to a chat.
  private var identity: Route? {
    if case .conversation = route { nil } else { route }
  }

  @ViewBuilder private var screen: some View {
    switch route {
    case .conversation(let key):
      GhostFirst(skipped: app.startedChat == key) {
        ConversationView(key: key)
      } ghost: {
        transcript
      }
    case .linked(let key, let instance):
      GhostFirst {
        ConversationView(key: key, instance: instance)
      } ghost: {
        transcript
      }
    case .needsYou:
      GhostFirst(title: Place.needs.title) {
        NeedsYouView()
      } ghost: {
        NeedsYouGhost()
      }
    case .archived:
      GhostFirst(title: "Archived") {
        ArchivedView()
      } ghost: {
        ArchivedGhost()
      }
    case .chats:
      GhostFirst(title: Place.chats.title) {
        ChatsView()
      } ghost: {
        ChatsGhost()
      }
    case .todos:
      GhostFirst(title: Place.todos.title) {
        TodosView()
      } ghost: {
        TodosGhost()
      }
    case .calendar:
      GhostFirst(title: Place.calendar.title) {
        CalendarView()
      } ghost: {
        CalendarGhost()
      }
    case .code:
      GhostFirst(title: Place.code.title) {
        CodeView()
      } ghost: {
        CodeGhost()
      }
    case .work:
      GhostFirst(title: Place.work.title) {
        WorkView()
      } ghost: {
        WorkGhost()
      }
    case .jira:
      GhostFirst(title: Place.jira.title) {
        JiraView()
      } ghost: {
        JiraGhost()
      }
    case .jiraIssue(let key):
      GhostFirst(title: key) {
        JiraIssueView(key: key)
      } ghost: {
        JiraIssueGhost(key: key)
      }
    case .github:
      GhostFirst(title: Place.github.title) {
        GithubView()
      } ghost: {
        GithubGhost()
      }
    case .pull(let repository, let number):
      GhostFirst(title: repository) {
        PullView(repository: repository, number: number)
      } ghost: {
        PullGhost(repository: repository, number: number, tab: .conversation)
      }
    case .pullFiles(let repository, let number):
      GhostFirst(title: repository) {
        PullView(repository: repository, number: number, tab: .files)
      } ghost: {
        PullGhost(repository: repository, number: number, tab: .files)
      }
    case .run(let repository, let id):
      GhostFirst(title: "Run \(id)") {
        RunView(repository: repository, id: id)
      } ghost: {
        RunGhost(repository: repository, id: id)
      }
    case .servers:
      GhostFirst(title: Place.servers.title) {
        ServersView()
      } ghost: {
        ServersGhost()
      }
    case .server(let id, let name):
      GhostFirst(title: Place.servers.title) {
        ServerDetailView(id: id, name: name)
      } ghost: {
        ServersGhost(shown: .systems)
      }
    case .usage:
      GhostFirst(title: Place.usage.title) {
        UsagePage()
      } ghost: {
        UsageGhost()
      }
    case .bot:
      GhostFirst(title: Place.bot.title) {
        BotPage()
      } ghost: {
        BotGhost()
      }
    case .settings: SettingsView().id(app.server?.origin)
    case .directory(let directory, _): DirectoryView(directory: directory)
    case .file(let directory, let path): FileView(directory: directory, path: path)
    case .container(let systemId, let systemName, let ref, let containerId, let name):
      ContainerDetailView(
        systemId: systemId, systemName: systemName, ref: ref, containerId: containerId, name: name)
    case .sites: SitesView()
    case .site(let site, let layout): SiteScreen(site: site, layout: layout)
    case .newPage: SiteScreen(site: nil, layout: nil)
    case .editor(let directory, let path, let line): EditorScreen(directory: directory, path: path, line: line)
    case .terminal, .terminals, .rexTerminal: TerminalRouteScreen(route: route)
    case .newChat(let project): ProjectNewChat(path: project)
    }
  }

  private var transcript: some View {
    TranscriptGhost().transcriptRoom().frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}
