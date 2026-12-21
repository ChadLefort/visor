import SwiftUI
import VisorKit

struct RunDrawer: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @AppStorage(ConversationTab.storageKey) private var stored = ConversationTab.details.rawValue
  let git: GitModel
  let coding: Bool
  let reviewing: Bool
  let review: (DiffReview) -> Void
  let external: TicketLinks?
  let addRun: () -> Void
  @State private var historyQuery = ""

  private var tab: ConversationTab { coding ? ConversationTab(rawValue: stored) ?? .details : .details }

  var body: some View {
    VStack(spacing: 0) {
      if coding {
        DeskSegments(
          label: "Show", selection: Binding(get: { tab }, set: { stored = $0.rawValue }),
          choices: ConversationTab.allCases.map { ($0, title($0)) }, tabs: true
        )
        .frame(maxWidth: .infinity)
        .padding(.bottom, Space.sm)

        SidebarDivider()
      }

      switch tab {
      case .details:
        if let ticket = model.ticket {
          RunDetails(
            ticket: ticket, git: git,
            review: coding && !reviewing ? { review(DiffReview()) } : nil, external: external, addRun: addRun)
        } else {
          VStack(spacing: 0) {
            ForEach(0..<3, id: \.self) { card in
              DetailsSection(GhostSamples.line(card + 2), ruled: card > 0) {
                ForEach(0..<(card == 0 ? 2 : 3), id: \.self) { row in
                  Text(GhostSamples.line(card * 3 + row)).lineLimit(1).drawerRow()
                }
              }
              .ghost(card, label: card == 0 ? "Loading the details" : nil)
            }
          }
        }
      case .changes: changes
      case .history: history
      }
    }
    .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    .padding(.horizontal, Space.md)
    .padding(.top, 14)
    .floatingPanel()
    .padding([.horizontal, .bottom], Space.floatInset)
    .focusSection()
    .task(id: coding) {
      if coding { await git.refresh(model.client.map { app.queries(for: $0) }) }
    }
  }

  private func title(_ tab: ConversationTab) -> String {
    guard tab == .changes, let status = git.status.value else { return tab.title }

    return "Changes \(status.staged.count + status.unstaged.count)"
  }

  private var changes: some View {
    VStack(spacing: 0) {
      GitChangesList(git: git, client: model.client) { git.opening = .file($0.path, staged: $1) }
      GitCommitBox(git: git, client: model.client).padding(.vertical, Space.md)
    }
  }

  private var history: some View {
    VStack(spacing: 0) {
      GitHistorySearch(git: git, client: model.client, text: $historyQuery)
      GitHistoryList(
        git: git, client: model.client, compare: { review(DiffReview(scope: DiffChangesReport.commitScope($0.id))) },
        query: historyQuery
      ) { git.opening = .commit($0) }
    }
  }
}
