import SwiftUI
import VisorKit

struct JiraBoardSection: View {
  let defaultBoard: JiraBoard
  let keys: [String]
  let links: [String: [String]]
  let workflows: [String: String]
  let projects: [Project]?
  let workflowChoices: [WorkflowName]
  let boardList: JiraBoardList?
  let boardListProblem: String?
  let unsaved: Bool
  let switchingBoard: Bool
  let refreshing: Bool
  let refreshFailed: [String]?
  let onSelectDefaultBoard: (Int) -> Void
  let onLinkChange: ([String: [String]]) -> Void
  let onWorkflowChange: ([String: String]) -> Void
  let onRefreshBoards: () -> Void
  let onMapUnmapped: () -> Void

  private static let relativeFormatter: RelativeDateTimeFormatter = {
    let formatter = RelativeDateTimeFormatter()

    formatter.unitsStyle = .full
    return formatter
  }()

  var body: some View {
    Section {
      defaultBoardRow

      if let boardListProblem, boardList == nil {
        JiraSettingsNotice(text: boardListProblem, isError: true)
      }

      if !keys.isEmpty {
        JiraKeyProjectsView(
          keys: keys,
          links: links,
          workflows: workflows,
          projects: projects,
          workflowChoices: workflowChoices,
          disabled: switchingBoard,
          onLinkChange: onLinkChange,
          onWorkflowChange: onWorkflowChange
        )
        .settingsSpan()
      }

      refreshRow

      if let failed = refreshFailed, !failed.isEmpty {
        let names = failed.formatted(.list(type: .or).locale(Locale(identifier: "en_US")))
        let verb = failed.count == 1 ? "it keeps" : "they keep"

        JiraSettingsNotice(
          text: "Jira didn't answer for \(names), so \(verb) the columns read before. Try again in a moment."
        )
      }

      ForEach(unmappedWarnings) { warning in
        if case .unmapped(let column, _) = warning {
          JiraSettingsNotice(
            text: "\(defaultBoard.name) has a new column, \(column), with no Visor stage.",
            actionTitle: "Map it",
            action: onMapUnmapped
          )
        }
      }
    } header: {
      Text("Board")
    } footer: {
      Text("A ticket follows its key's workflow, even when its project has its own.")
    }
  }

  private var defaultBoardRow: some View {
    LabeledContent {
      if let boards = boardList?.boards {
        Picker("Default board", selection: defaultBoardSelection) {
          if defaultBoard.id == nil {
            Text(defaultBoard.name).tag(Int?.none)
          }
          ForEach(boards) { board in
            if let key = board.project?.key {
              Text("\(board.name) (\(key))").tag(Optional(board.id))
            } else {
              Text(board.name).tag(Optional(board.id))
            }
          }
        }
        .labelsHidden()
        .frame(minWidth: 220)
        .disabled(unsaved || switchingBoard)
      } else {
        Text(defaultBoard.name)
          .ghost(label: "Loading boards")
      }
    } label: {
      Text("Default board")
      Text(
        unsaved
          ? "Save or discard your changes first."
          : "The board the Jira view opens on a device that hasn't picked one. Its columns set the workflow below."
      )
    }
  }

  private var refreshRow: some View {
    LabeledContent {
      Button {
        onRefreshBoards()
      } label: {
        Label("Refresh boards", systemImage: "arrow.clockwise")
      }
      .buttonStyle(.bordered)
      .disabled(refreshing || unsaved)
    } label: {
      if let readDate = boardList?.readDate {
        Text("Boards and columns read \(relativeTime(for: readDate)).")
          .foregroundStyle(Palette.muted)
      } else if boardList != nil {
        Text("Boards and columns loaded.")
          .foregroundStyle(Palette.muted)
      } else {
        Text("Boards and columns read just now.")
          .ghost(label: "Loading boards")
      }
      if unsaved {
        Text("Save or discard your changes to refresh the boards.")
      }
    }
  }

  private var defaultBoardSelection: Binding<Int?> {
    Binding(
      get: { defaultBoard.id },
      set: { id in
        if let id, id != defaultBoard.id { onSelectDefaultBoard(id) }
      }
    )
  }

  private var unmappedWarnings: [JiraBoardWarning] {
    defaultBoard.warnings.filter {
      if case .unmapped = $0 { return true }
      return false
    }
  }

  private func relativeTime(for date: Date) -> String {
    if abs(date.timeIntervalSinceNow) < 45 { return "just now" }
    return Self.relativeFormatter.localizedString(for: date, relativeTo: .now)
  }
}
