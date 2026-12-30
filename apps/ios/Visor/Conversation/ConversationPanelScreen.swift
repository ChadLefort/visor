import SwiftUI
import VisorKit

struct ConversationPanelScreen: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(\.dismiss) private var dismiss
  @AppStorage(ConversationTab.storageKey) private var last = ConversationTab.details.rawValue
  @State private var picked: ConversationTab
  @State private var diff: EditorBridge
  @State private var git: GitModel
  @State private var historyQuery = ""
  @State private var picking = false
  @State private var comparing = false
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var sendingReview = false
  private let coding: Bool
  private let addRun: () -> Void

  init(key: String, directory: String?, opening tab: ConversationTab, addRun: @escaping () -> Void) {
    coding = directory != nil
    self.addRun = addRun
    _picked = State(initialValue: tab)
    _diff = State(initialValue: EditorBridge(directory: directory ?? "", menu: []))
    _git = State(initialValue: GitModel(target: .conversation(key)))
  }

  private var tab: ConversationTab { coding ? picked : .details }

  var body: some View {
    Group {
      switch tab {
      case .details:
        if let ticket = model.ticket { TicketDetailsView(ticket: ticket, addRun: addRun) } else { LoadingRing() }
      case .changes: ConversationChanges(git: git, diff: diff, sending: $sendingReview)
      case .history:
        GitHistoryList(git: git, client: model.client, compare: compareWithWorkingTree, query: historyQuery) {
          git.opening = .commit($0)
        }
      }
    }
    .screenBackground()
    .pageTitle(tab.title, subtitle: subtitle)
    .navigationBarTitleDisplayMode(.inline)
    .pinnedBar(.top) {
      if coding {
        Picker("Show", selection: $picked) {
          ForEach(ConversationTab.allCases, id: \.self) { each in
            Text(each == .changes ? changesTitle : each.title).tag(each)
          }
        }
        .segmentedTabs(picked)
        .accessibilityIdentifier("conversation-panel-tab")
      }
    }
    .pinnedBar(.top, inset: false) {
      VStack(spacing: 0) {
        if tab == .changes { ChatCommitsBar(model: model, git: git).padding(.horizontal, 16) }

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
    .onChange(of: picked) { last = picked.rawValue }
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
            NewPaneButton()

            if tab == .changes, let changes = diff.changes {
              CompareMenuItems(changes: changes, compare: diff.compare, canPickCommit: git.status.value?.head != nil) {
                comparing = true
              }
            }

            GitMenuItems(git: git, client: model.client, naming: $git.namingBranch, deleting: $git.deletingBranch)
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
      if coding { await git.refresh(model.client.map { app.queries(for: $0) }) }
    }
  }

  private func compareWithWorkingTree(_ row: GitGraphRow) {
    diff.compareOnceLoaded(DiffChangesReport.commitScope(row.id))
    picked = .changes
  }

  // oxlint-disable-next-line visor/comments -- the navigation bar doesn't cut a leading item short for its buttons
  // The bar draws a long subtitle under its buttons, and Changes has three.
  private var subtitle: String? { tab == .changes ? nil : model.ticket?.summary }

  private var changesTitle: String {
    git.status.value.map { "Changes \($0.staged.count + $0.unstaged.count)" } ?? "Changes"
  }
}
