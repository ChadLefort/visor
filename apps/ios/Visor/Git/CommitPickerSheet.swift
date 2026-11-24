import SwiftUI
import VisorKit

/// This branch's commits, newest first, to compare the working tree against. The server searches them by
/// SHA, message or author and the sheet only reads pages until every match it named has come. It reads
/// its own history, so the History tab's search and filters stay as they were.
struct CommitPickerSheet: View {
  @Environment(\.dismiss) private var dismiss
  let client: VisorClient?
  let pick: (GitGraphRow) -> Void
  @State private var git: GitModel
  @State private var text = ""

  init(target: GitTarget, branch: String?, client: VisorClient?, pick: @escaping (GitGraphRow) -> Void) {
    var filters = GitHistoryFilters()

    filters.focus = branch.map { [$0] } ?? []
    filters.hideOthers = true
    self.client = client
    self.pick = pick
    _git = State(initialValue: GitModel(target: target, filters: filters))
  }

  /// A search shows the commits the server matched, which a page may not hold yet.
  private var rows: [GitGraphRow] {
    guard let found = git.found else { return git.history }

    let matched = Set(found.matches.map(\.id))

    return git.history.filter { matched.contains($0.id) }
  }

  var body: some View {
    NavigationStack {
      List {
        ForEach(rows) { row in
          Button {
            pick(row)
            dismiss()
          } label: {
            CommitPickerRow(row: row)
          }
          .buttonStyle(.plain)
          .listRowBackground(Palette.panel)
          .onAppear { if row == rows.last { Task { await read(rows: rows.count + 1) } } }
          .accessibilityIdentifier("compare-commit:\(row.short)")
        }
      }
      .listScreen()
      .navigationTitle("Against a commit")
      .navigationBarTitleDisplayMode(.inline)
      .searchable(
        text: $text, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search by SHA, message or author"
      )
      .textInputAutocapitalization(.never)
      .autocorrectionDisabled()
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
      .overlay { placeholder }
      // Waits for typing to stop before asking the server.
      .task(id: text) {
        try? await Task.sleep(for: .milliseconds(300))

        if !Task.isCancelled { await git.search(text, client) }
      }
      // A screenful to start with; scrolling to the last row reads more.
      .task(id: git.history.count) { await read(rows: Self.screenful) }
    }
    .presentationDetents([.medium, .large])
  }

  private static let screenful = 20

  /// Reads pages until `wanted` commits are listed, or the history or the search's matches run out. A
  /// search's pages can hold none of its matches, so one read may not add a row.
  private func read(rows wanted: Int) async {
    while rows.count < wanted, !git.historyEnded, git.historyProblem == nil, !Task.isCancelled {
      if let found = git.found, rows.count >= found.matches.count { return }

      let before = git.history.count

      await git.readHistory(client)

      if git.history.count == before { return }
    }
  }

  @ViewBuilder private var placeholder: some View {
    if rows.isEmpty {
      if let problem = git.historyProblem {
        ContentUnavailableView(
          "Can't read the commits", systemImage: "exclamationmark.triangle", description: Text(problem))
      } else if git.historyEnded || git.found?.total == 0 {
        ContentUnavailableView.search(text: text)
      } else {
        ProgressView()
      }
    }
  }
}

/// A commit to pick: its short SHA, subject and author, with HEAD marked as the current commit.
private struct CommitPickerRow: View {
  let row: GitGraphRow

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(row.subject).font(.subheadline).foregroundStyle(Palette.text).lineLimit(1)

      HStack(spacing: 8) {
        Text(row.short).font(.mono(11)).foregroundStyle(Palette.muted)
        Text(row.author.name).font(.caption).foregroundStyle(Palette.muted).lineLimit(1)

        if row.pills.contains(where: { $0.kind == "head" }) {
          Label("Current", systemImage: "checkmark").font(.caption.bold()).foregroundStyle(Palette.accent)
        }
      }
    }
    .padding(.vertical, 6)
    .frame(maxWidth: .infinity, alignment: .leading)
    .contentShape(.rect)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      [row.subject, row.short, row.author.name, row.pills.contains { $0.kind == "head" } ? "current" : ""].filter {
        !$0.isEmpty
      }.joined(separator: ", ")
    )
    .accessibilityAddTraits(.isButton)
  }
}
