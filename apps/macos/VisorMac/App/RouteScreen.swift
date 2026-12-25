import SwiftUI
import VisorKit

struct RouteScreen: View {
  let route: Route

  var body: some View {
    Group {
      if opensAtOnce {
        screen
      } else {
        GhostFirst {
          screen
        } ghost: {
          PageGhost(route: route)
        }
      }
    }
    .id(identity)
  }

  private var opensAtOnce: Bool {
    switch route {
    case .settings, .sites, .site, .newPage, .editor, .terminal, .terminals, .rexTerminal, .newChat: true
    default: false
    }
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI takes down and builds every toolbar item of a view whose identity changes
  /// Chats share one page, which itself builds anew what belongs to a chat.
  private var identity: Route? {
    if case .conversation = route { nil } else { route }
  }

  @ViewBuilder private var screen: some View {
    switch route {
    case .conversation(let key): ConversationView(key: key)
    case .linked(let key, let instance): ConversationView(key: key, instance: instance)
    case .needsYou: NeedsYouView()
    case .archived: ArchivedView()
    case .chats: ChatsView()
    case .todos: TodosView()
    case .calendar: CalendarView()
    case .code: CodeView()
    case .work: WorkView()
    case .directory(let directory): DirectoryView(directory: directory)
    case .file(let directory, let path): FileView(directory: directory, path: path)
    case .jira: JiraView()
    case .jiraIssue(let key): JiraIssueView(key: key)
    case .github: GithubView()
    case .pull(let repository, let number): PullView(repository: repository, number: number)
    case .pullFiles(let repository, let number): PullFilesView(repository: repository, number: number)
    case .run(let repository, let id): RunView(repository: repository, id: id)
    case .settings: SettingsView()
    case .servers: ServersView()
    case .server(let id, let name): ServerDetailView(id: id, name: name)
    case .container(let systemId, let systemName, let ref, let containerId, let name):
      ContainerDetailView(
        systemId: systemId, systemName: systemName, ref: ref, containerId: containerId, name: name)
    case .sites: SitesView()
    case .site(let site, let layout): SiteScreen(site: site, layout: layout)
    case .newPage: SiteScreen(site: nil, layout: nil)
    case .editor(let directory, let path, let line): EditorScreen(directory: directory, path: path, line: line)
    case .terminal, .terminals, .rexTerminal: TerminalRouteScreen(route: route)
    case .usage: UsagePage()
    case .bot: BotPage()
    case .newChat(let project): ProjectNewChat(path: project)
    }
  }
}
