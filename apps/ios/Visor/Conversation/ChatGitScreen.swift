import SwiftUI
import VisorKit

/// A conversation's Git: Changes, its diff in the web app's page with its syntax colours under the
/// app's own bar, the changed files' tree under Files, and Comments; and History, the branch's
/// commits. Committing and the branch's moves sit in More, and the bar asks Visor to commit or sends
/// the review.
struct ChatGitScreen: View {
  @Environment(ConversationModel.self) private var model
  @Environment(\.dismiss) private var dismiss
  @State private var diff: EditorBridge
  @State private var git: GitModel
  @State private var mode = GitMode.changes
  @State private var picking = false
  @State private var sending = false

  init(key: String, folder: String) {
    _diff = State(initialValue: EditorBridge(folder: folder, menu: []))
    _git = State(initialValue: GitModel(target: .conversation(key)))
  }

  var body: some View {
    Group {
      switch mode {
      case .changes: changes
      default: GitHistoryList(git: git, client: model.client) { git.opening = .commit($0) }
      }
    }
    .screenBackground()
    .navigationTitle("Git")
    .navigationSubtitle(model.ticket?.summary ?? "")
    .navigationBarTitleDisplayMode(.inline)
    .pinnedBar(.top) { GitModePicker(mode: $mode, modes: [.changes, .history], git: git) }
    .pinnedBar(.top, capsule: false) {
      VStack(spacing: 0) {
        if let operation = git.status.value?.operation {
          GitOperationBanner(git: git, operation: operation, client: model.client)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(Palette.panel, in: .rect(cornerRadius: 16))
            .padding(.horizontal, 16)
            .padding(.bottom, 6)
        }
      }
    }
    // Asking Visor messages this chat, so the chat shows what it does.
    .onChange(of: git.asked) {
      guard git.asked != nil else { return }

      git.asked = nil
      dismiss()
    }
    .toolbar(.hidden, for: .tabBar)
    .toolbar {
      ToolbarItemGroup(placement: .topBarTrailing) {
        if mode == .changes, diff.ready {
          if diff.changes?.files.isEmpty == false {
            Button("Files", systemImage: "list.bullet.indent") { picking = true }
          }

          Button("Comments", systemImage: "text.bubble") { diff.listing = true }
            .badge(diff.threads.open)
        }

        Menu("More", systemImage: "ellipsis") {
          if mode == .changes, let changes = diff.changes {
            Picker("Compare", selection: Binding(get: { changes.scope }, set: { diff.compare($0) })) {
              ForEach(changes.scopes) { Text($0.label).tag($0.id) }
            }
            .pickerStyle(.inline)
          }

          GitMenuItems(git: git, client: model.client)
        }
      }
    }
    .sheet(isPresented: $picking) {
      if let changes = diff.changes {
        ChangedFilesSheet(files: changes.files, current: changes.active, pick: diff.showFile)
      }
    }
    .commentSheets(diff)
    .gitPrompts(git, client: model.client, isActive: git.opening == nil)
    .gitDestinations(git, client: model.client)
    .task { await git.refresh(model.client) }
  }

  private var changes: some View {
    Group {
      if let client = model.client, let url = url(client) {
        EditorWebView(url: url, client: client, editor: diff).ignoresSafeArea(edges: .bottom)
      } else {
        ContentUnavailableView("Not connected", systemImage: "network.slash")
      }
    }
    .overlay {
      if let problem = diff.problem {
        ContentUnavailableView(
          "Can't show the changes", systemImage: "exclamationmark.triangle", description: Text(problem))
      }
    }
    .bridgeProbes(diff)
    .pinnedBar(.bottom, capsule: false) {
      if diff.ready {
        GitActionBar {
          Button("Ask Visor to commit", systemImage: "sparkles") {
            Task { await git.askVisor(.commit, model.client) }
          }

          Button("Send review to Visor", systemImage: "paperplane") { sendReview() }
            .buttonStyle(.glassProminent)
            .disabled(sending || diff.drafts == 0)
        }
      }
    }
    .onChange(of: git.status.value) { Task { await diff.refresh() } }
    .onChange(of: diff.changes) { Task { await git.refresh(model.client) } }
  }

  private func sendReview() {
    sending = true

    Task {
      defer { sending = false }

      do {
        try await diff.sendReview()
      } catch {
        git.failure = "Couldn't send the review: \(error.localizedDescription)"
      }
    }
  }

  private func url(_ client: VisorClient) -> URL? {
    var parts = URLComponents(url: client.server.origin, resolvingAgainstBaseURL: false)

    parts?.path = "/changes/\(model.key)"
    // `phone` has the page leave out what the app's bar replaces from its first paint.
    parts?.queryItems = [.init(name: "phone", value: "true")]

    return parts?.url
  }
}
