import SwiftUI
import VisorKit

struct JiraSettingsView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.desktopLayout) private var desktopLayout
  let store: SettingsStore

  @State private var pickedBoardId: Int?
  @State private var switchingBoard = false
  @State private var refreshingBoards = false
  @State private var refreshFailed: [String]?
  @State private var boardError: String?

  private var connectionRead: Cached<JiraConnection> { app.queries[JiraService.connection] }
  private var boardListRead: Cached<JiraBoardList> { app.queries[JiraService.boardList] }

  var body: some View {
    ScrollViewReader { proxy in
      SettingsList {
        if store.restartRequired { RestartNotice() }

        JiraConnectionSection(connection: connectionRead.value, problem: connectionRead.problem)

        if let defaultBoard {
          JiraBoardSection(
            defaultBoard: defaultBoard,
            keys: linkedKeys(defaultBoard: defaultBoard),
            links: projectLinks,
            workflows: keyWorkflows,
            projects: app.dashboard?.projects,
            workflowChoices: WorkflowName.all(store.saved),
            boardList: boardListRead.value,
            boardListProblem: boardListRead.problem,
            unsaved: !store.pending.isEmpty,
            switchingBoard: switchingBoard,
            refreshing: refreshingBoards,
            refreshFailed: refreshFailed,
            onSelectDefaultBoard: selectDefaultBoard,
            onLinkChange: stageLinks,
            onWorkflowChange: stageWorkflows,
            onRefreshBoards: refreshBoards,
            onMapUnmapped: {
              pickedBoardId = nil
              withAnimation(DeskMotion.enter) { proxy.scrollTo("jira-workflow", anchor: .top) }
            }
          )

          JiraWorkflowMappingSection(
            defaultBoard: defaultBoard,
            otherBoards: otherBoards,
            mappedBoard: mappedBoard(defaultBoard: defaultBoard),
            pickedBoardId: $pickedBoardId,
            disabled: switchingBoard || refreshingBoards,
            onChangeBoard: { stageBoard($0, defaultBoard: defaultBoard) }
          )
          .id("jira-workflow")
        }
      }
    }
    .task {
      async let connectionLoad: Void = connectionRead.load()
      async let boardListLoad: Void = boardListRead.load()
      _ = await (connectionLoad, boardListLoad)
    }
    .onDisappear { store.discard() }
    .safeAreaInset(edge: .bottom, spacing: 0) {
      if !store.pending.isEmpty {
        SaveBar(count: store.pending.count, canSave: canSave, discard: store.discard) {
          await store.save(app.queries)
        }
        .padding(.bottom, Space.md)
        .frame(maxWidth: desktopLayout.pageWidth)
      }
    }
    .alert(
      "Jira settings",
      isPresented: Binding(get: { boardError != nil }, set: { if !$0 { boardError = nil } })
    ) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(boardError ?? "")
    }
  }

  private var defaultBoard: JiraBoard? {
    try? store.value(.jiraBoard)?.decode(JiraBoard.self)
  }

  private var otherBoards: [JiraBoard] {
    (try? store.value(.jiraBoards)?.decode([JiraBoard].self)) ?? []
  }

  private var canSave: Bool {
    guard let defaultBoard else { return true }
    return defaultBoard.hasShownStatus && otherBoards.allSatisfy(\.hasShownStatus)
  }

  private func mappedBoard(defaultBoard: JiraBoard) -> JiraBoard {
    guard let pickedBoardId else { return defaultBoard }
    return otherBoards.first { $0.id == pickedBoardId } ?? defaultBoard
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
    let encoded: JSONValue = next.isEmpty ? .null : .object(next.mapValues { .array($0.map(JSONValue.string)) })
    store.stage(.jiraProjects, encoded)
  }

  private func stageWorkflows(_ next: [String: String]) {
    let encoded: JSONValue = next.isEmpty ? .null : .object(next.mapValues(JSONValue.string))
    store.stage(.jiraWorkflows, encoded)
  }

  private func stageBoard(_ board: JiraBoard, defaultBoard: JiraBoard) {
    if board.id == defaultBoard.id && pickedBoardId == nil {
      store.stage(.jiraBoard, board.jsonValue)
    } else {
      let updated = otherBoards.map { $0.id == board.id ? board : $0 }
      store.stage(.jiraBoards, .array(updated.map(\.jsonValue)))
    }
  }

  private func selectDefaultBoard(_ id: Int) {
    Task {
      switchingBoard = true
      defer { switchingBoard = false }
      do {
        try await app.queries.mutate(JiraService.defaultBoard(id))
      } catch {
        boardError = "Couldn't change the default board: \(error.localizedDescription)"
      }
    }
  }

  private func refreshBoards() {
    Task {
      refreshingBoards = true
      refreshFailed = nil
      defer { refreshingBoards = false }
      do {
        let listed = try await app.queries.mutate(JiraService.refreshBoards)
        refreshFailed = listed.failed
      } catch {
        boardError = "Couldn't refresh the boards: \(error.localizedDescription)"
      }
    }
  }
}
