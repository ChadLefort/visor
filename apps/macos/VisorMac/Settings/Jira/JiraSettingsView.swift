import SwiftUI
import VisorKit

struct JiraSettingsView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.desktopLayout) private var desktopLayout
  @Environment(\.settingsInline) private var inline
  @State private var jira: JiraSettingsModel

  init(store: SettingsStore) { _jira = State(initialValue: JiraSettingsModel(store: store)) }

  private var store: SettingsStore { jira.store }
  private var connectionRead: Cached<JiraConnection> { app.queries[JiraService.connection] }
  private var connected: Bool { connectionRead.value?.connected == true }
  private var boardListRead: Cached<JiraBoardList> { app.queries[JiraService.boardList] }

  var body: some View {
    ScrollViewReader { proxy in
      SettingsList {
        JiraConnectionSection(
          connection: connectionRead.value,
          problem: connectionRead.problem,
          onRetry: { Task { await connectionRead.refresh() } }
        )

        if let defaultBoard = jira.defaultBoard {
          let mapped = jira.mappedBoard(defaultBoard: defaultBoard)

          JiraBoardSection(
            defaultBoard: defaultBoard,
            keys: jira.linkedKeys(defaultBoard: defaultBoard),
            links: jira.projectLinks,
            workflows: jira.keyWorkflows,
            projects: app.dashboard?.projects,
            workflowChoices: WorkflowName.all(store.saved),
            connected: connected,
            boardList: boardListRead.value,
            boardListProblem: boardListRead.problem,
            actionError: jira.actionError,
            unsaved: !store.pending.isEmpty,
            disabled: jira.saving,
            switchingBoard: jira.switchingBoard,
            refreshing: jira.refreshingBoards,
            refreshFailed: jira.refreshFailed,
            onSelectDefaultBoard: { jira.selectDefaultBoard($0, app.queries) },
            onLinkChange: jira.stageLinks,
            onWorkflowChange: jira.stageWorkflows,
            onRefreshBoards: { jira.refreshBoards(app.queries) },
            onRetryBoardList: { Task { await boardListRead.refresh() } },
            onDismissError: { jira.actionError = nil },
            onMapUnmapped: {
              jira.pickedBoardId = nil
              withAnimation(DeskMotion.enter) { proxy.scrollTo("jira-workflow", anchor: .top) }
            }
          )

          JiraWorkflowMappingSection(
            defaultBoard: defaultBoard,
            otherBoards: jira.otherBoards,
            mappedBoard: mapped.board,
            mappedIsDefault: mapped.isDefault,
            pickedBoardId: $jira.pickedBoardId,
            disabled: jira.busy,
            onChangeBoard: { jira.stageBoard($0, isDefault: mapped.isDefault) }
          )
          .id("jira-workflow")
        } else if store.problem == nil {
          GhostSections(
            label: "Loading Jira settings",
            sections: [
              GhostSection("Board", [.button("Default board"), .button("Refresh boards")]),
              GhostSection("Workflow", [.button("Board to map"), .area(320)]),
            ])
        }
      }
    }
    .task {
      async let connectionLoad: Void = connectionRead.load()
      async let boardListLoad: Void = app.queries.readJiraBoards { await $0.load() }
      _ = await (connectionLoad, boardListLoad)
    }
    .onDisappear { if inline { store.discard() } }
    .safeAreaInset(edge: .bottom, spacing: 0) {
      if !inline, !store.pending.isEmpty || jira.saving || jira.savedBanner {
        JiraSaveBar(
          status: saveStatus,
          dirty: !store.pending.isEmpty,
          saving: jira.saving,
          canSave: jira.validationProblem == nil,
          validationProblem: jira.validationProblem,
          discard: jira.discard,
          save: { Task { await jira.save(app.queries) } }
        )
        .padding(.bottom, Space.md)
        .frame(maxWidth: desktopLayout.pageWidth)
      }
    }
  }

  private var saveStatus: String {
    if jira.saving { return "Saving..." }

    if !store.pending.isEmpty {
      let names = unsavedNames

      return names.isEmpty || names.count >= 4 ? "Unsaved changes" : "Unsaved: \(Self.listed(names))"
    }

    return store.restartRequired
      ? "Saved. Restart Visor's backend to apply it."
      : "Saved. No tasks were started or resumed."
  }

  private var unsavedNames: [String] {
    var seen = Set<String>()
    let order: [(SettingKey, String)] = [
      (.jiraProjects, "Project keys Visor links"),
      (.jiraWorkflows, "Each project key's workflow"),
      (.jiraBoard, "Jira workflow"),
      (.jiraBoards, "Jira workflow"),
    ]

    return order.compactMap { key, label in
      guard store.pending[key] != nil, seen.insert(label).inserted else { return nil }
      return label
    }
  }

  private static func listed(_ names: [String]) -> String {
    guard names.count > 1, let last = names.last else { return names.first ?? "" }
    return "\(names.dropLast().joined(separator: ", ")) and \(last)"
  }
}

private struct JiraSaveBar: View {
  let status: String
  let dirty: Bool
  let saving: Bool
  let canSave: Bool
  let validationProblem: String?
  let discard: () -> Void
  let save: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(spacing: 14) {
        Text(status)
          .font(.desk(.row, weight: .medium))
          .foregroundStyle(Palette.muted)
          .lineLimit(1)

        Spacer(minLength: Space.sm)

        Button("Discard", action: discard)
          .buttonStyle(BoardButtonStyle())
          .disabled(saving || !dirty)

        Button(saving ? "Saving..." : "Save changes", action: save)
          .buttonStyle(BoardButtonStyle(prominent: true))
          .disabled(saving || !dirty || !canSave)
      }

      if let validationProblem, dirty {
        Text(validationProblem)
          .font(.desk(.caption))
          .foregroundStyle(Palette.red)
      }
    }
    .padding(.horizontal, 18)
    .padding(.vertical, 11)
    .controlGlass(in: .capsule, interactive: false)
    .padding(.horizontal, 12)
  }
}
