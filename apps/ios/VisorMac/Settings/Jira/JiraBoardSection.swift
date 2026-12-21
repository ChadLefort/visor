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
          .font(.system(size: 14.5, weight: .medium))
          .foregroundStyle(Palette.text)
        Text(
          unsaved
            ? "Save or discard your changes first."
            : "The board the Jira view opens on a device that hasn't picked one. Its columns set the workflow below."
        )
        .font(.system(size: 13))
        .foregroundStyle(Palette.dim)
        .fixedSize(horizontal: false, vertical: true)
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      JiraDefaultBoardPicker(
        defaultBoard: defaultBoard,
        boardList: boardList,
        switching: switchingBoard,
        disabled: disabled || unsaved || switchingBoard || boardList == nil,
        onSelect: onSelectDefaultBoard
      )
    }
  }

  private var refreshRow: some View {
    HStack(alignment: .center, spacing: Space.md) {
      VStack(alignment: .leading, spacing: 3) {
        HStack(spacing: 0) {
          if let readDate = boardList?.readDate {
            Text("Boards and columns read \(Self.relativeTime(for: readDate)).")
              .font(.system(size: 13.5))
              .foregroundStyle(Palette.muted)
          } else if boardList != nil {
            Text("Boards and columns read Unknown time.")
              .font(.system(size: 13.5))
              .foregroundStyle(Palette.muted)
          } else {
            Text("Boards and columns read ")
              .font(.system(size: 13.5))
              .foregroundStyle(Palette.muted)
            Text("several min. ago")
              .font(.system(size: 13.5))
              .ghost(label: "Loading boards")
            Text(".")
              .font(.system(size: 13.5))
              .foregroundStyle(Palette.muted)
          }
        }

        if unsaved {
          Text("Save or discard your changes to refresh the boards.")
            .font(.system(size: 13))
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
      .disabled(disabled || refreshing || unsaved)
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
}

private struct JiraDefaultBoardPicker: View {
  let defaultBoard: JiraBoard
  let boardList: JiraBoardList?
  let switching: Bool
  let disabled: Bool
  let onSelect: (Int) -> Void

  @State private var open = false
  @State private var keyed: Int?

  private var boards: [JiraBoardSummary] { boardList?.boards ?? [] }

  private var selectedSummary: JiraBoardSummary? {
    guard let id = defaultBoard.id else { return nil }
    return boards.first { $0.id == id }
  }

  var body: some View {
    Button {
      open.toggle()
    } label: {
      ViewThatFits(in: .horizontal) {
        triggerLabel(compact: true)
        triggerLabel(compact: false)
      }
      .frame(maxWidth: 340, alignment: .trailing)
    }
    .buttonStyle(.plain)
    .disabled(disabled)
    .opacity(disabled ? 0.55 : 1)
    .accessibilityLabel("Default board")
    .accessibilityValue(defaultBoard.id == nil ? "Pick a board" : defaultBoard.name)
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      PopoverPanel(width: PopoverWidth.short) {
        if boards.isEmpty {
          PopoverNote("Jira has no boards you can see.")
        } else {
          ForEach(boards) { board in
            PopoverRow(
              board.name,
              selected: board.id == defaultBoard.id,
              highlighted: keyed == board.id
            ) {
              open = false
              if board.id != defaultBoard.id { onSelect(board.id) }
            } lead: {
              EmptyView()
            } trailing: {
              if let key = board.project?.key {
                Text(key)
                  .font(.system(size: 12))
                  .foregroundStyle(Palette.dim)
                  .fixedSize()
              }
            }
          }
        }
      }
      .popoverKeys(
        boards.map(\.id),
        highlighted: $keyed,
        close: { open = false },
        choose: { id in
          open = false
          if id != defaultBoard.id { onSelect(id) }
        }
      )
    }
  }

  private func triggerLabel(compact: Bool) -> some View {
    HStack(spacing: Space.sm) {
      if boardList == nil {
        Text("TEST Sprint board")
          .ghost(label: "Loading boards")
          .fixedSize(horizontal: compact, vertical: false)
      } else if defaultBoard.id == nil {
        Text("Pick a board")
          .foregroundStyle(Palette.dim)
          .fixedSize(horizontal: compact, vertical: false)
      } else {
        Text(selectedSummary?.name ?? defaultBoard.name)
          .foregroundStyle(Palette.text)
          .lineLimit(1)
          .truncationMode(.tail)
          .fixedSize(horizontal: compact, vertical: false)
      }

      Spacer(minLength: Space.xs)

      if let key = selectedSummary?.project?.key, boardList != nil, defaultBoard.id != nil {
        Text(key)
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.dim)
          .fixedSize()
      }

      if switching {
        ProgressView()
          .controlSize(.mini)
          .frame(width: 12, height: 12)
      } else {
        Image(systemName: "chevron.down")
          .font(.system(size: 10.5, weight: .semibold))
          .foregroundStyle(Palette.dim)
      }
    }
    .font(.system(size: 13.5, weight: .medium))
    .padding(.horizontal, 14)
    .frame(minWidth: 220, minHeight: 34, maxHeight: 34)
    .fixedSize(horizontal: compact, vertical: false)
    .boardCapsule(prominent: false, pressed: false)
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
