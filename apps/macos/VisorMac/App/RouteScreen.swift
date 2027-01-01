import SwiftUI
import VisorKit

struct RouteScreen: View {
  let route: Route
  @Environment(AppModel.self) private var app

  var body: some View { screen.id(identity) }

  // oxlint-disable-next-line visor/comments -- SwiftUI rebuilds every toolbar item when a view's identity changes, so chats share one page that rebuilds its own parts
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
      GhostFirst(place: .needs) {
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
      GhostFirst(place: .chats) {
        ChatsView()
      } ghost: {
        ChatsGhost()
      }
    case .todos:
      GhostFirst(place: .todos) {
        TodosView()
      } ghost: {
        TodosGhost()
      }
    case .calendar:
      GhostFirst(place: .calendar) {
        CalendarView()
      } ghost: {
        CalendarGhost()
      }
    case .code:
      GhostFirst(place: .code) {
        CodeView()
      } ghost: {
        CodeGhost()
      }
    case .work:
      GhostFirst(place: .work) {
        WorkView()
      } ghost: {
        WorkGhost()
      }
    case .jira:
      GhostFirst(place: .jira) {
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
      GhostFirst(place: .github) {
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
      GhostFirst(place: .servers) {
        ServersView()
      } ghost: {
        ServersGhost()
      }
    case .server(let id, let name):
      GhostFirst(place: .servers) {
        ServerDetailView(id: id, name: name)
      } ghost: {
        ServersGhost(shown: .systems)
      }
    case .usage:
      GhostFirst(place: .usage) {
        UsagePage()
      } ghost: {
        UsageGhost()
      }
    case .bot:
      GhostFirst(place: .bot) {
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
    case .site(let site, _): SiteScreen(site: site)
    case .newPage: SiteScreen(site: nil)
    case .editor(let directory, let path, let line): EditorScreen(directory: directory, path: path, line: line)
    case .terminal, .terminals, .rexTerminal: TerminalRouteScreen(route: route)
    case .newChat(let project): NewChatScreen(path: project)
    }
  }

  private var transcript: some View {
    TranscriptGhost().transcriptRoom().frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}
