import SwiftUI
import VisorKit

extension View {
  func codeGit(_ session: CodeSession, client: VisorClient?, sidebar: Double) -> some View {
    modifier(CodeGit(session: session, client: client, sidebar: sidebar))
  }
}

struct CodeGitHint: ViewModifier {
  let session: CodeSession
  @Environment(Keyboard.self) private var keyboard

  func body(content: Content) -> some View {
    content.hint(
      session.gitOpen ? "Hide Git" : "Show Git",
      keys: keyboard.preferences.vim ? keyboard.preferences.keys.labels("leader.diff").first : nil)
  }
}

private struct CodeGit: ViewModifier {
  let session: CodeSession
  let client: VisorClient?
  let sidebar: Double
  @AppStorage(ConversationTab.storageKey) private var tab = ConversationTab.changes.rawValue
  @Environment(AppModel.self) private var app
  @Environment(\.paneWidth) private var paneWidth

  private func drawer(_ git: GitModel) -> GitPageDrawer {
    GitPageDrawer(isPresented: Bindable(session).gitOpen) {
      AnyView(
        GitDrawer(git: git, client: client) { git.opening = .commit($0) }
          .padding(.top, paneWidth == nil ? -ToolbarButtonStyle.itemGap : 0))
    }
  }

  func body(content: Content) -> some View {
    if let git = session.git {
      content
        .gitPageDrawer(drawer(git), beside: sidebar)
        .gitPrompts(git, client: client, isActive: git.opening == nil)
        .gitDestinations(git, client: client)
        .environment(\.gitPageDrawer, drawer(git))
        .hostsDrawers()
        .paneValue(\.gitKeys, GitKeys(target: git.target, toggle: { session.gitOpen.toggle() }, show: show))
        .onChange(of: git.asked) {
          guard let key = git.asked else { return }

          git.asked = nil
          git.opening = nil
          app.show([.conversation(key)])
        }
        .onChange(of: git.status.value) { Task { await session.refresh(client) } }
        .onChange(of: session.status) {
          if session.gitOpen { Task { await git.reload(client.map { app.queries(for: $0) }) } }
        }
    } else {
      content
    }
  }

  private func show(_ next: ConversationTab) {
    tab = next.rawValue
    session.gitOpen = true
  }
}
