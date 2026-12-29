import SwiftUI
import VisorKit

struct JiraBoardSection: View {
  let defaultBoard: JiraBoard
  let keys: [String]
  let links: [String: [String]]
  let workflows: [String: String]
  let projects: [Project]?
  let workflowChoices: [WorkflowName]
  let connected: Bool
  let boardList: JiraBoardList?
  let boardListProblem: String?
  let actionError: String?
  let unsaved: Bool
  let disabled: Bool
  let switchingBoard: Bool
  let refreshing: Bool
  let refreshFailed: [String]?
  let onSelectDefaultBoard: (Int) -> Void
  let onLinkChange: ([String: [String]]) -> Void
  let onWorkflowChange: ([String: String]) -> Void
  let onRefreshBoards: () -> Void
  let onRetryBoardList: () -> Void
  let onDismissError: () -> Void
  let onMapUnmapped: () -> Void

  private static let relativeFormatter: RelativeDateTimeFormatter = {
    let formatter = RelativeDateTimeFormatter()

    formatter.unitsStyle = .short
    formatter.dateTimeStyle = .named
    return formatter
  }()

  var body: some View {
    Section {
      VStack(alignment: .leading, spacing: Space.sm) {
        defaultBoardRow

        if let boardListProblem {
          JiraSettingsNotice(
            text: boardListProblem,
            isError: true,
            actionTitle: "Try again",
            action: onRetryBoardList
          )
        }

        if let actionError {
          JiraSettingsNotice(text: actionError, isError: true, onDismiss: onDismissError)
        }
      }
      .padding(.vertical, Space.xxs)
      .settingsRowHeight(0)

      JiraKeyProjectsView(
        keys: keys,
        links: links,
        workflows: workflows,
        projects: projects,
        workflowChoices: workflowChoices,
        disabled: disabled || switchingBoard,
        onLinkChange: onLinkChange,
        onWorkflowChange: onWorkflowChange
      )
      .settingsRowHeight(0)

      VStack(alignment: .leading, spacing: Space.sm) {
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
      }
      .padding(.vertical, Space.xxs)
      .settingsRowHeight(0)
    } header: {
      Text("Board")
    } footer: {
      Text("A ticket follows its key's workflow, even when its project has its own.")
    }
  }

  private var defaultBoardRow: some View {
    HStack(alignment: .center, spacing: Space.xl) {
      VStack(alignment: .leading, spacing: 3) {
        Text("Default board")
          .font(.desk(.row, weight: .medium))
          .foregroundStyle(Palette.text)
        Text(
          unsaved
            ? "Save or discard your changes first."
            : "The board the Jira view opens on a device that hasn't picked one. Its columns set the workflow below."
        )
        .font(.desk(.caption))
        .foregroundStyle(Palette.dim)
        .fixedSize(horizontal: false, vertical: true)
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      defaultBoardMenu
        .disabled(disabled || unsaved || switchingBoard || boardList == nil)
    }
  }

  private var refreshRow: some View {
    HStack(alignment: .center, spacing: Space.md) {
      VStack(alignment: .leading, spacing: 3) {
        HStack(spacing: 0) {
          if !connected {
            Text("Connect Jira to read its boards.")
              .font(.desk(.row))
              .foregroundStyle(Palette.muted)
          } else if let readDate = boardList?.readDate {
            Text("Boards and columns read \(Self.relativeTime(for: readDate)).")
              .font(.desk(.row))
              .foregroundStyle(Palette.muted)
          } else if boardList != nil {
            Text("Boards and columns read Unknown time.")
              .font(.desk(.row))
              .foregroundStyle(Palette.muted)
          } else {
            Text("Boards and columns read ")
              .font(.desk(.row))
              .foregroundStyle(Palette.muted)
            Text("several min. ago")
              .font(.desk(.row))
              .ghost(label: "Loading boards")
            Text(".")
              .font(.desk(.row))
              .foregroundStyle(Palette.muted)
          }
        }

        if unsaved {
          Text("Save or discard your changes to refresh the boards.")
            .font(.desk(.body))
            .foregroundStyle(Palette.dim)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      Button(action: onRefreshBoards) {
        HStack(spacing: Space.xs) {
          SpinningRefreshIcon(spinning: refreshing)
          Text("Refresh boards")
        }
      }
      .buttonStyle(BoardButtonStyle())
      .disabled(disabled || refreshing || unsaved || !connected)
    }
  }

  private var unmappedWarnings: [JiraBoardWarning] {
    defaultBoard.warnings.filter {
      if case .unmapped = $0 { return true }
      return false
    }
  }

  private static func relativeTime(for date: Date) -> String {
    if abs(date.timeIntervalSinceNow) < 60 { return "just now" }
    return relativeFormatter.localizedString(for: date, relativeTo: .now)
  }
  private var defaultBoardMenu: some View {
    let boards = boardList?.boards ?? []
    let selectedSummary = defaultBoard.id.flatMap { id in boards.first { $0.id == id } }

    return Menu {
      if boards.isEmpty {
        Text("Jira has no boards you can see.")
      } else {
        Picker(
          "Default board",
          selection: Binding<Int?>(
            get: { defaultBoard.id },
            set: { id in
              if let id, id != defaultBoard.id { onSelectDefaultBoard(id) }
            }
          )
        ) {
          ForEach(boards) { board in
            let title = if let key = board.project?.key { "\(board.name) (\(key))" } else { board.name }
            Text(title).tag(Optional(board.id))
          }
        }
        .pickerStyle(.inline)
        .labelsHidden()
      }
    } label: {
      PopUpLabel {
        HStack(spacing: Space.xs) {
          if connected && boardList == nil {
            Text("TEST Sprint board").ghost(label: "Loading boards")
          } else if defaultBoard.id == nil {
            Text("Pick a board").foregroundStyle(Palette.dim)
          } else {
            Text(selectedSummary?.name ?? defaultBoard.name)
            if let key = selectedSummary?.project?.key {
              Text(key).font(.desk(.caption)).foregroundStyle(Palette.dim)
            }
          }

          if switchingBoard {
            LoadingRing(size: .mini)
          }
        }
      }
    }
    .boardPopUp()
    .accessibilityLabel("Default board")
  }
}

private struct SpinningRefreshIcon: View {
  let spinning: Bool
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var angle: Double = 0

  var body: some View {
    Image(systemName: "arrow.clockwise")
      .font(.system(size: 12.5, weight: .medium))
      .rotationEffect(.degrees(spinning && !still ? angle : 0))
      .onChange(of: spinning, initial: true) { _, active in
        if active, !still {
          angle = 0
          withAnimation(.linear(duration: 0.9).repeatForever(autoreverses: false)) {
            angle = 360
          }
        } else {
          withAnimation(.default) { angle = 0 }
        }
      }
  }
}
