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

  private var tab: ConversationTab { coding ? ConversationTab(rawValue: stored) ?? .details : .details }

  var body: some View {
    VStack(spacing: 0) {
      if coding {
        DeskSegments(
          label: "Show", selection: Binding(get: { tab }, set: { stored = $0.rawValue }),
          choices: ConversationTab.allCases.map { ($0, GitChangesTab.title($0, git: git)) }, tabs: true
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
      case .changes:
        if model.instance == nil, let vmFolder = model.ticket?.vmFolder {
          VmFetchBanner(folder: vmFolder, git: git, client: model.client)
        }

        GitChangesTab(git: git, client: model.client)
      case .history:
        GitHistoryTab(
          git: git, client: model.client,
          compare: { review(DiffReview(scope: DiffChangesReport.commitScope($0.id))) }
        ) { git.opening = .commit($0) }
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

}
