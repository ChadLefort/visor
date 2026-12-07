import SwiftUI
import VisorKit

struct JiraBoardsSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let current: Int?
  let saved: JiraBoards?
  let onPick: (Int) async -> Void
  let onChange: () async -> Void
  @State private var list = Resource<JiraBoardList>()
  @State private var found = Resource<[JiraBoardSummary]>()
  @State private var query = ""
  @State private var busy = false
  @State private var failed: [String] = []

  private var typed: String { query.trimmingCharacters(in: .whitespaces) }
  private var searches: Bool { list.value?.complete == false && !typed.isEmpty }
  private var defaultId: Int? { saved?.defaultId }
  private var opened: [JiraBoardSummary] {
    let ids = Set(saved?.boards.compactMap(\.id) ?? [])

    return typed.isEmpty ? (list.value?.boards ?? []).filter { ids.contains($0.id) } : []
  }
  private var shown: [JiraBoardSummary] {
    ((searches ? found.value : list.value?.boards) ?? []).filter { $0.matches(typed) }
  }

  private static let rowInset: CGFloat = 42

  var body: some View {
    NavigationStack {
      CardList {
        if !failed.isEmpty {
          SwipeCard(inset: 16) {
            Label(
              "Couldn't read \(failed.joined(separator: ", ")) again.", systemImage: "exclamationmark.triangle.fill"
            )
            .font(.footnote)
            .foregroundStyle(Palette.red)
            .frame(maxWidth: .infinity, alignment: .leading)
            .cardRowSurface()
          }
        }

        if !opened.isEmpty {
          Text("Saved")
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Palette.muted)
            .cardHeader()

          SwipeCard(inset: Self.rowInset) {
            ForEach(opened) { row($0) }
          }
        }

        ForEach(JiraBoardList.grouped(shown)) { group in
          HStack(spacing: 6) {
            Text(group.name)
            Text(group.key).font(.mono(12)).foregroundStyle(Palette.dim)
          }
          .font(.subheadline.weight(.semibold))
          .foregroundStyle(Palette.muted)
          .cardHeader()

          SwipeCard(inset: Self.rowInset) {
            ForEach(group.boards) { row($0) }
          }
        }
      }
      .disabled(busy)
      .navigationTitle("Boards")
      .navigationBarTitleDisplayMode(.inline)
      .searchBar { SearchField("Find a board", text: $query) }
      .toolbar { toolbar }
      .overlay { overlay }
      .task { await list.load(app.client) { try await $0.jiraBoardList() } }
      .task(id: searches ? typed : "") {
        guard searches else { return }

        await found.load(after: LinkSearch.pause, app.client) { try await $0.searchJiraBoards(typed) }
      }
    }
    .presentationDetents([.medium, .large])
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
      if board.id != defaultId {
        Button("Set as default", systemImage: "star") { Task { await makeDefault(board) } }.swipe(.pin)
      }
    }
    .accessibilityAddTraits(board.id == current ? .isSelected : [])
  }

  @ToolbarContentBuilder
  private var toolbar: some ToolbarContent {
    ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } }
    ToolbarItem(placement: .topBarTrailing) {
      Button("Refresh", systemImage: "arrow.clockwise") { Task { await refresh() } }.disabled(busy)
    }
  }

  @ViewBuilder
  private var overlay: some View {
    if list.value?.boards.isEmpty == true {
      ContentUnavailableView(
        "No boards", systemImage: "rectangle.stack",
        description: Text("Jira has no boards you can see. Check your Jira access, or make one in Jira."))
    } else if searches, found.value == nil {
      ResourceStatus(resource: found, failure: "Can't search boards")
    } else if list.value == nil {
      ResourceStatus(resource: list, failure: "Can't read boards")
    } else if shown.isEmpty {
      ContentUnavailableView.search(text: typed)
    }
  }

  private func pick(_ board: JiraBoardSummary) async {
    busy = true

    defer { busy = false }

    let opened: Void? = await app.attempt("Couldn't open \(board.name)") { try await $0.openJiraBoard(board.id) }

    guard opened != nil else { return }

    dismiss()
    await onPick(board.id)
  }

  private func makeDefault(_ board: JiraBoardSummary) async {
    busy = true

    defer { busy = false }

    let made: Void? = await app.attempt("Couldn't make \(board.name) the default") {
      try await $0.defaultJiraBoard(board.id)
    }

    if made != nil { await onChange() }
  }

  private func refresh() async {
    busy = true

    defer { busy = false }

    guard let listed = await app.attempt("Couldn't refresh the boards", { try await $0.refreshJiraBoards() }) else {
      return
    }

    list.set(listed)
    failed = listed.failed ?? []
    await onChange()
  }
}
