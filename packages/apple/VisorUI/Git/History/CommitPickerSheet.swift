import SwiftUI
import VisorKit

/// Reads its own history, so the History tab's search and filters stay as they were.
struct CommitPickerSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let client: VisorClient?
  private var queries: QueryStore? { client.map { app.queries(for: $0) } }
  let pick: (GitGraphRow) -> Void
  @State private var git: GitModel
  @State private var text = ""
  #if os(macOS)
    @State private var keyed: String?
  #endif

  init(target: GitTarget, branch: String?, client: VisorClient?, pick: @escaping (GitGraphRow) -> Void) {
    var filters = GitHistoryFilters()

    filters.focus = [branch ?? "HEAD"]
    filters.hideOthers = true
    self.client = client
    self.pick = pick
    _git = State(initialValue: GitModel(target: target, filters: filters))
  }

  private var rows: [GitGraphRow] {
    guard let found = git.found else { return git.history }

    let matched = Set(found.matches.map(\.id))

    return git.history.filter { matched.contains($0.id) }
  }

  #if os(macOS)
    var body: some View {
      VStack(spacing: 0) {
        PopoverSearchField(prompt: "Search by SHA, message or author", text: $text)

        PopoverPanel(width: PopoverWidth.rich) {
          PopoverHeading("Against a commit")

          ForEach(rows) { row in
            PopoverRow(
              row.subject, detail: "\(row.short) · \(row.author.name)",
              selected: row.pills.contains { $0.kind == .head }, highlighted: keyed == row.id
            ) {
              choose(row)
            }
            .onAppear { if row == rows.last { Task { await read(rows: rows.count + 1) } } }
            .accessibilityIdentifier("compare-commit:\(row.short)")
          }

          if rows.isEmpty { empty }
        }
      }
      .popoverKeys(rows.map(\.id), highlighted: $keyed) { id in
        if let row = rows.first(where: { $0.id == id }) { choose(row) }
      }
      .task(id: text) { await search() }
      .task(id: git.history.count) { await read(rows: Self.screenful) }
    }

    @ViewBuilder private var empty: some View {
      if let problem = git.historyProblem {
        PopoverNote("Can't read the commits: \(problem)")
      } else if git.historyEnded || git.found?.total == 0 {
        PopoverNote("No commit matches.")
      } else {
        LoadingRing(tint: Palette.dim).frame(maxWidth: .infinity).padding(.vertical, Space.md)
      }
    }

    private func choose(_ row: GitGraphRow) {
      pick(row)
      dismiss()
    }
  #else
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
        .inlineBarTitle()
        .searchBar { SearchField("Search by SHA, message or author", text: $text) }
        .barItems { ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { dismiss() } } }
        .overlay { placeholder }
        .task(id: text) { await search() }
        .task(id: git.history.count) { await read(rows: Self.screenful) }
      }
      .drawer()
    }
  #endif

  private func search() async {
    try? await Task.sleep(for: .milliseconds(300))

    if !Task.isCancelled { await git.search(text, queries) }
  }

  private static let screenful = 20

  private func read(rows wanted: Int) async {
    while rows.count < wanted, !git.historyEnded, git.historyProblem == nil, !Task.isCancelled {
      if let found = git.found, rows.count >= found.matches.count { return }

      let before = git.history.count

      await git.readHistory(queries)

      if git.history.count == before { return }
    }
  }

  #if !os(macOS)
    @ViewBuilder private var placeholder: some View {
      if rows.isEmpty {
        if let problem = git.historyProblem {
          ContentUnavailableView(
            "Can't read the commits", systemImage: "exclamationmark.triangle", description: Text(problem))
        } else if git.historyEnded || git.found?.total == 0 {
          ContentUnavailableView.search(text: text)
        } else {
          LoadingRing()
        }
      }
    }
  #endif
}

#if !os(macOS)
  private struct CommitPickerRow: View {
    let row: GitGraphRow

    var body: some View {
      VStack(alignment: .leading, spacing: 4) {
        Text(row.subject).font(.subheadline).foregroundStyle(Palette.text).lineLimit(1)

        HStack(spacing: 8) {
          Text(row.short).font(.mono(11)).foregroundStyle(Palette.muted)
          Text(row.author.name).font(.caption).foregroundStyle(Palette.muted).lineLimit(1)

          if row.pills.contains(where: { $0.kind == .head }) {
            Label("Current", systemImage: "checkmark").font(.caption.bold()).foregroundStyle(Palette.accent)
          }
        }
      }
      .padding(.vertical, 6)
      .frame(maxWidth: .infinity, alignment: .leading)
      .contentShape(.rect)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(
        [row.subject, row.short, row.author.name, row.pills.contains { $0.kind == .head } ? "current" : ""].filter {
          !$0.isEmpty
        }.joined(separator: ", ")
      )
      .accessibilityAddTraits(.isButton)
    }
  }
#endif
