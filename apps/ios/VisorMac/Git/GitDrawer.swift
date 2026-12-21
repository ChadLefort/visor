import SwiftUI
import VisorKit

struct ConversationDrawer {
  let content: () -> AnyView
}

extension EnvironmentValues {
  @Entry var conversationDrawer: ConversationDrawer?
}

struct GitDrawer: View {
  @Environment(AppModel.self) private var app
  @AppStorage(ConversationTab.storageKey) private var stored = ConversationTab.changes.rawValue
  let git: GitModel
  let client: VisorClient?
  let openCommit: (GitGraphRow) -> Void

  private var tab: ConversationTab { ConversationTab(rawValue: stored) == .history ? .history : .changes }

  var body: some View {
    VStack(spacing: 0) {
      DeskSegments(
        label: "Show", selection: Binding(get: { tab }, set: { stored = $0.rawValue }),
        choices: [ConversationTab.changes, .history].map { ($0, GitChangesTab.title($0, git: git)) }, tabs: true
      )
      .frame(maxWidth: .infinity)
      .padding(.bottom, Space.sm)

      SidebarDivider()

      switch tab {
      case .history: GitHistoryTab(git: git, client: client, compare: nil, open: openCommit)
      default: GitChangesTab(git: git, client: client)
      }
    }
    .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    .padding(.horizontal, Space.md)
    .padding(.top, 14)
    .floatingPanel()
    .padding([.horizontal, .bottom], Space.floatInset)
    .focusSection()
    .task { await git.refresh(client.map { app.queries(for: $0) }) }
  }
}

struct GitChangesTab: View {
  let git: GitModel
  let client: VisorClient?

  var body: some View {
    VStack(spacing: 0) {
      GitChangesList(git: git, client: client) { git.opening = .file($0.path, staged: $1) }
      GitCommitBox(git: git, client: client).padding(.vertical, Space.md)
    }
  }

  static func title(_ tab: ConversationTab, git: GitModel) -> String {
    guard tab == .changes, let status = git.status.value else { return tab.title }

    return "Changes \(status.staged.count + status.unstaged.count)"
  }
}

struct GitHistoryTab: View {
  let git: GitModel
  let client: VisorClient?
  let compare: ((GitGraphRow) -> Void)?
  let open: (GitGraphRow) -> Void
  @State private var query = ""

  var body: some View {
    VStack(spacing: 0) {
      GitHistorySearch(git: git, client: client, text: $query)
      GitHistoryList(git: git, client: client, compare: compare, query: query, open: open)
    }
  }
}
