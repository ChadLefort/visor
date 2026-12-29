import SwiftUI
import VisorKit

struct JiraSettingsView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.desktopLayout) private var desktopLayout
  @Environment(\.settingsInline) private var inline
  let store: SettingsStore

  @State private var pickedBoardId: Int?
  @State private var switchingBoard = false
  @State private var refreshingBoards = false
  @State private var saving = false
  @State private var savedBanner = false
  @State private var refreshFailed: [String]?
  @State private var actionError: String?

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

        if let defaultBoard {
          let mapped = mappedBoard(defaultBoard: defaultBoard)

          JiraBoardSection(
            defaultBoard: defaultBoard,
            keys: linkedKeys(defaultBoard: defaultBoard),
            links: projectLinks,
            workflows: keyWorkflows,
            projects: app.dashboard?.projects,
            workflowChoices: WorkflowName.all(store.saved),
            connected: connected,
            boardList: boardListRead.value,
            boardListProblem: boardListRead.problem,
            actionError: actionError,
            unsaved: !store.pending.isEmpty,
            disabled: saving,
            switchingBoard: switchingBoard,
            refreshing: refreshingBoards,
            refreshFailed: refreshFailed,
            onSelectDefaultBoard: selectDefaultBoard,
            onLinkChange: stageLinks,
            onWorkflowChange: stageWorkflows,
            onRefreshBoards: refreshBoards,
            onRetryBoardList: { Task { await boardListRead.refresh() } },
            onDismissError: { actionError = nil },
            onMapUnmapped: {
              pickedBoardId = nil
              withAnimation(DeskMotion.enter) { proxy.scrollTo("jira-workflow", anchor: .top) }
            }
          )

          JiraWorkflowMappingSection(
            defaultBoard: defaultBoard,
            otherBoards: otherBoards,
            mappedBoard: mapped.board,
            mappedIsDefault: mapped.isDefault,
            pickedBoardId: $pickedBoardId,
            disabled: saving || switchingBoard || refreshingBoards,
            onChangeBoard: { stageBoard($0, isDefault: mapped.isDefault) }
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
      async let boardListLoad: Void = readBoards { await boardListRead.load() }
      _ = await (connectionLoad, boardListLoad)
    }
    .onDisappear { if inline { store.discard() } }
    .safeAreaInset(edge: .bottom, spacing: 0) {
      if !inline, !store.pending.isEmpty || saving || savedBanner {
        JiraSaveBar(
          status: saveStatus,
          dirty: !store.pending.isEmpty,
          saving: saving,
          canSave: canSave,
          validationProblem: validationProblem,
          discard: {
            savedBanner = false
            store.discard()
          },
          save: commitSave
        )
        .padding(.bottom, Space.md)
        .frame(maxWidth: desktopLayout.pageWidth)
      }
    }
  }

  private var defaultBoard: JiraBoard? {
    try? store.value(.jiraBoard)?.decode(JiraBoard.self)
  }

  private var otherBoards: [JiraBoard] {
    (try? store.value(.jiraBoards)?.decode([JiraBoard].self)) ?? []
  }

  private var validationProblem: String? {
    guard let defaultBoard else { return nil }

    let boards = [defaultBoard] + otherBoards

    if boards.contains(where: { !$0.hasShownStatus }) {
      return "Show at least one status on the board."
    }

    return nil
  }

  private var canSave: Bool { validationProblem == nil }

  private var saveStatus: String {
    if saving { return "Saving..." }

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

  private func mappedBoard(defaultBoard: JiraBoard) -> (board: JiraBoard, isDefault: Bool) {
    guard let pickedBoardId, pickedBoardId != defaultBoard.id,
      let matched = otherBoards.first(where: { $0.id == pickedBoardId })
    else {
      return (defaultBoard, true)
    }

    return (matched, false)
  }

  private func linkedKeys(defaultBoard: JiraBoard) -> [String] {
    JiraBoard.linkedProjectKeys(in: [defaultBoard] + otherBoards)
  }

  private var projectLinks: [String: [String]] {
    (store.value(.jiraProjects)?.object ?? [:]).mapValues { $0.array?.compactMap(\.string) ?? [] }
  }

  private var keyWorkflows: [String: String] {
    (store.value(.jiraWorkflows)?.object ?? [:]).compactMapValues(\.string)
  }

  private func stageLinks(_ next: [String: [String]]) {
    savedBanner = false
    let emptySaved = store.saved[SettingKey.jiraProjects.rawValue]?.object?.isEmpty == true
    let encoded: JSONValue =
      next.isEmpty
      ? (emptySaved ? .object([:]) : .null)
      : .object(next.mapValues { .array($0.map(JSONValue.string)) })

    store.stage(.jiraProjects, encoded)
  }

  private func stageWorkflows(_ next: [String: String]) {
    savedBanner = false
    let emptySaved = store.saved[SettingKey.jiraWorkflows.rawValue]?.object?.isEmpty == true
    let encoded: JSONValue =
      next.isEmpty
      ? (emptySaved ? .object([:]) : .null)
      : .object(next.mapValues(JSONValue.string))

    store.stage(.jiraWorkflows, encoded)
  }

  private func stageBoard(_ board: JiraBoard, isDefault: Bool) {
    savedBanner = false

    if isDefault {
      store.stage(.jiraBoard, board.jsonValue)
    } else {
      let updated = otherBoards.map { $0.id == board.id ? board : $0 }

      store.stage(.jiraBoards, .array(updated.map(\.jsonValue)))
    }
  }

  private func commitSave() {
    guard !saving, canSave, !store.pending.isEmpty else { return }

    Task {
      saving = true
      savedBanner = false
      defer { saving = false }
      await store.save(app.queries)

      if store.failure == nil, store.pending.isEmpty {
        savedBanner = true
      }
    }
  }

  private func selectDefaultBoard(_ id: Int) {
    Task {
      switchingBoard = true
      actionError = nil
      savedBanner = false
      defer { switchingBoard = false }

      do {
        try await app.queries.mutate(JiraService.defaultBoard(id))
        await app.queries[SettingsService.snapshot].refresh()
        if pickedBoardId == id { pickedBoardId = nil }
      } catch {
        actionError = "Couldn't change the default board: \(error.localizedDescription)"
      }
    }
  }

  private func readBoards(_ read: @MainActor () async -> Void) async {
    await connectionRead.load()

    if connected { await read() }
  }

  private func refreshBoards() {
    Task {
      refreshingBoards = true
      refreshFailed = nil
      actionError = nil
      defer { refreshingBoards = false }

      do {
        let listed = try await app.queries.mutate(JiraService.refreshBoards)
        refreshFailed = listed.failed
        await app.queries[SettingsService.snapshot].refresh()
      } catch {
        actionError = "Couldn't refresh the boards: \(error.localizedDescription)"
      }
    }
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
