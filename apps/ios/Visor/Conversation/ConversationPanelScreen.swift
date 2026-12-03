import SwiftUI
import VisorKit

enum ConversationTab: String, CaseIterable {
  case details, changes, history

  static let storageKey = "conversation.panel.tab"

  var title: String {
    switch self {
    case .details: "Details"
    case .changes: "Changes"
    case .history: "History"
    }
  }
}

struct ConversationPanelScreen: View {
  @Environment(ConversationModel.self) private var model
  @Environment(\.dismiss) private var dismiss
  @AppStorage(ConversationTab.storageKey) private var stored = ConversationTab.details.rawValue
  @State private var diff: EditorBridge
  @State private var git: GitModel
  @State private var historyQuery = ""
  @State private var picking = false
  @State private var comparing = false
  @State private var sending = false
  @State private var refreshingFromDiff = false
  private let coding: Bool

  init(key: String, directory: String?) {
    coding = directory != nil
    _diff = State(initialValue: EditorBridge(directory: directory ?? "", menu: []))
    _git = State(initialValue: GitModel(target: .conversation(key)))
  }

  private var tab: ConversationTab {
    let picked = ConversationTab(rawValue: stored) ?? .details

    return coding ? picked : .details
  }

  var body: some View {
    Group {
      switch tab {
      case .details:
        if let ticket = model.ticket { TicketDetailsView(ticket: ticket) } else { ProgressView() }
      case .changes: changes
      case .history:
        GitHistoryList(git: git, client: model.client, compare: compareWithWorkingTree, query: historyQuery) {
          git.opening = .commit($0)
        }
      }
    }
    .screenBackground()
    .pageTitle(tab.title, subtitle: model.ticket?.summary ?? "")
    .navigationBarTitleDisplayMode(.inline)
    .pinnedBar(.top) {
      if coding {
        Picker("Show", selection: $stored) {
          ForEach(ConversationTab.allCases, id: \.self) { each in
            Text(each == .changes ? changesTitle : each.title).tag(each.rawValue)
          }
        }
        .pickerStyle(.segmented)
        .accessibilityIdentifier("conversation-panel-tab")
      }
    }
    .pinnedBar(.top, inset: false) {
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
    .searchInBar(text: $historyQuery, enabled: tab == .history) {
      GitHistorySearch(git: git, client: model.client, text: $historyQuery)
    }
    .onChange(of: git.asked) {
      guard git.asked != nil else { return }

      git.asked = nil
      dismiss()
    }
    .toolbar {
      ToolbarItemGroup(placement: .topBarTrailing) {
        if tab == .changes, diff.ready {
          if diff.changes?.files.isEmpty == false {
            Button("Files", systemImage: "list.bullet.indent") { picking = true }
          }

          Button("Comments", systemImage: "text.bubble") { diff.listing = true }
            .badge(diff.threads.open)
        }

        if tab != .details {
          Menu("More", systemImage: "ellipsis") {
            if tab == .changes, let changes = diff.changes {
              CompareMenuItems(changes: changes, compare: diff.compare, canPickCommit: git.status.value?.head != nil) {
                comparing = true
              }
            }

            GitMenuItems(git: git, client: model.client)
          }
        }
      }
    }
    .sheet(isPresented: $picking) {
      if let changes = diff.changes {
        ChangedFilesSheet(files: changes.files, current: changes.active, pick: diff.showFile)
      }
    }
    .sheet(isPresented: $comparing) {
      CommitPickerSheet(
        target: git.target, branch: git.status.value?.branch, client: model.client
      ) { diff.compare(DiffChangesReport.commitScope($0.id)) }
    }
    .commentSheets(diff)
    .gitPrompts(git, client: model.client, isActive: git.opening == nil)
    .gitDestinations(git, client: model.client)
    .task {
      if coding { await git.refresh(model.client) }
    }
  }

  private func compareWithWorkingTree(_ row: GitGraphRow) {
    diff.compareOnceLoaded(DiffChangesReport.commitScope(row.id))
    stored = ConversationTab.changes.rawValue
  }

  private var changesTitle: String {
    git.status.value.map { "Changes \($0.staged.count + $0.unstaged.count)" } ?? "Changes"
  }

  private var changes: some View {
    Group {
      if let client = model.client, let url = url(client) {
        EditorPage(url: url, client: client, editor: diff).ignoresSafeArea(edges: .bottom)
      } else {
        ContentUnavailableView("Not connected", systemImage: "network.slash")
      }
    }
    .overlay {
      if let problem = diff.problem {
        ContentUnavailableView(
          "Can't show the changes", systemImage: "exclamationmark.triangle", description: Text(problem))
      } else if let reason = diff.changes?.unavailable {
        ContentUnavailableView("Can't compare", systemImage: "arrow.left.arrow.right", description: Text(reason))
      }
    }
    .bridgeProbes(diff)
    .pinnedBar(.bottom, inset: false) {
      if diff.ready {
        GitActionBar {
          Button("Commit", systemImage: "checkmark.circle") { git.composingCommit = true }
            .disabled(git.status.value?.staged.isEmpty ?? true)
            .accessibilityIdentifier("git-commit")

          Button("Ask Visor", systemImage: "sparkles") {
            Task { await git.askVisor(.commit, model.client) }
          }
          .disabled(git.status.value.map { $0.staged.isEmpty && $0.unstaged.isEmpty } ?? false)
          .accessibilityLabel("Ask Visor to commit")

          Button("Send review", systemImage: "paperplane") { sendReview() }
            .buttonStyle(.glassProminent)
            .disabled(sending || diff.drafts == 0)
            .accessibilityLabel("Send review to Visor")
        }
        .controlSize(.small)
      }
    }
    .onChange(of: statusSignature) { old, new in
      guard old != nil, new != nil else { return }

      if refreshingFromDiff {
        refreshingFromDiff = false

        return
      }

      Task { await diff.refresh() }
    }
    .onChange(of: diff.changes?.files) { old, new in
      guard old != nil, new != nil else { return }

      Task {
        let before = statusSignature

        refreshingFromDiff = true
        await git.refresh(model.client)
        if statusSignature == before { refreshingFromDiff = false }
      }
    }
  }

  private struct StatusSignature: Equatable {
    let branch: String?
    let head: String?
    let operation: GitOperation?
    let staged: [GitFileChange]
    let unstaged: [GitFileChange]
  }

  private var statusSignature: StatusSignature? {
    git.status.value.map {
      StatusSignature(
        branch: $0.branch, head: $0.head, operation: $0.operation, staged: $0.staged, unstaged: $0.unstaged)
    }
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
