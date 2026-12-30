import SwiftUI
import VisorKit

struct JiraBoardsSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let current: Int?
  let saved: JiraBoards?
  let onPick: (JiraBoardSummary, JiraBoardSearch) async -> Bool
  var onChange: (() async -> Void)?
  @State private var boards = JiraBoardSearch()

  private var defaultId: Int? { saved?.defaultId }
  private var opened: [JiraBoardSummary] { boards.opened(saved) }

  private static let rowInset: CGFloat = 42

  var body: some View {
    NavigationStack {
      CardList {
        if !boards.failed.isEmpty {
          SwipeCard(inset: 16) {
            Label(
              "Couldn't read \(boards.failed.joined(separator: ", ")) again.",
              systemImage: "exclamationmark.triangle.fill"
            )
            .font(.footnote)
            .foregroundStyle(Palette.red)
            .cardRowSurface()
          }
        }

        if !opened.isEmpty {
          Text("Saved").cardTitle()

          SwipeCard(inset: Self.rowInset) {
            ForEach(opened) { row($0) }
          }
        }

        ForEach(JiraBoardList.grouped(boards.shown)) { group in
          HStack(spacing: 6) {
            Text(group.name)
            Text(group.key).font(.mono(12)).foregroundStyle(Palette.dim)
          }
          .cardTitle()

          SwipeCard(inset: Self.rowInset) {
            ForEach(group.boards) { row($0) }
          }
        }
      }
      .disabled(boards.busy)
      .navigationTitle("Boards")
      .inlineBarTitle()
      .searchBar { SearchField("Find a board", text: $boards.query) }
      .toolbar { toolbar }
      .overlay { overlay }
      .task { await boards.load(app) }
      .task(id: boards.searches ? boards.typed : "") { await boards.search(app) }
    }
    .drawer()
    .failureAlert()
  }

  private func row(_ board: JiraBoardSummary) -> some View {
    Button {
      Task { await pick(board) }
    } label: {
      HStack(spacing: 10) {
        Image(systemName: "checkmark")
          .font(.footnote.weight(.semibold))
          .foregroundStyle(Palette.accent)
          .frame(width: 16)
          .opacity(board.id == current ? 1 : 0)
          .accessibilityHidden(true)

        VStack(alignment: .leading, spacing: 2) {
          Text(board.name).foregroundStyle(Palette.text)
          Text(board.typeLabel).font(.caption).foregroundStyle(Palette.dim)
        }

        Spacer(minLength: 8)

        if board.id == defaultId {
          Text("Default").font(.subheadline).foregroundStyle(Palette.dim)
        }
      }
    }
    .buttonStyle(CardRowStyle())
    .iconSwipeActions(edge: .trailing) {
      if let onChange, board.id != defaultId {
        Button("Set as default", systemImage: "star") {
          Task { await boards.makeDefault(board, app, changed: onChange) }
        }.swipe(.pin)
      }
    }
    .pointerMenu {
      if let onChange, board.id != defaultId {
        Button("Set as default", systemImage: "star") {
          Task { await boards.makeDefault(board, app, changed: onChange) }
        }
      }
    }
    .accessibilityAddTraits(board.id == current ? .isSelected : [])
  }

  @ToolbarContentBuilder
  private var toolbar: some ToolbarContent {
    ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { dismiss() } }
    ToolbarItem(placement: .barTrailing) {
      Button("Refresh", systemImage: "arrow.clockwise") { Task { await boards.refresh(app, changed: onChange ?? {}) } }
        .disabled(boards.busy)
    }
  }

  @ViewBuilder
  private var overlay: some View {
    if boards.list.value?.boards.isEmpty == true {
      ContentUnavailableView(
        "No boards", systemImage: "rectangle.stack",
        description: Text("Jira has no boards you can see. Check your Jira access, or make one in Jira."))
    } else if boards.searches, boards.found.value == nil {
      ResourceStatus(resource: boards.found, failure: "Can't search boards")
    } else if boards.list.value == nil {
      ResourceStatus(resource: boards.list, failure: "Can't read boards")
    } else if boards.shown.isEmpty {
      ContentUnavailableView.search(text: boards.typed)
    }
  }

  private func pick(_ board: JiraBoardSummary) async {
    if await onPick(board, boards) { dismiss() }
  }
}
