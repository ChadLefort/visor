import SwiftUI
import VisorKit

/// Swipe a file to stage, unstage or discard it; discarding asks first.
struct GitChangesList: View {
  let git: GitModel
  let client: VisorClient?
  let open: (GitFileChange, _ staged: Bool) -> Void
  @State private var staged = Side()
  @State private var unstaged = Side()

  struct Side {
    var tree = FileTree(changed: [GitFileChange]())
    var files: [String: GitFileChange] = [:]
    var browsing = FileTree.Browsing()

    mutating func show(_ changes: [GitFileChange]) {
      let next = FileTree(changed: changes)

      browsing.open.formUnion(next.allFolders.subtracting(tree.allFolders))
      tree = next
      files = Dictionary(changes.map { ($0.path, $0) }, uniquingKeysWith: { first, _ in first })
    }
  }

  var body: some View {
    let status = git.status.value

    List {
      if let status {
        GitBranchRow(git: git, status: status, client: client).listRowBackground(Palette.panel)

        if let operation = status.operation {
          GitOperationBanner(git: git, operation: operation, client: client).listRowBackground(Palette.panel)
        }

        if !status.agents.isEmpty {
          Label("Visor is working here. A commit can include its unfinished edits.", systemImage: "sparkles")
            .font(.subheadline).foregroundStyle(Palette.muted).listRowBackground(Palette.panel)
        }

        if !status.staged.isEmpty {
          section("Staged", status.staged, side: $staged, isStaged: true)
        }

        if !status.unstaged.isEmpty {
          section("Unstaged", status.unstaged, side: $unstaged, isStaged: false)
        }
      }
    }
    .listScreen()
    .overlay {
      if let status, status.staged.isEmpty, status.unstaged.isEmpty, status.operation == nil {
        ContentUnavailableView(
          "No changes", systemImage: "checkmark.circle",
          description: Text("This checkout matches its last commit."))
      } else {
        ResourceStatus(resource: git.status, failure: "Can't read Git")
      }
    }
    .onChange(of: status?.staged, initial: true) { staged.show(status?.staged ?? []) }
    .onChange(of: status?.unstaged, initial: true) { unstaged.show(status?.unstaged ?? []) }
    .refreshable { await git.refresh(client) }
  }

  private func section(
    _ title: String, _ changes: [GitFileChange], side: Binding<Side>, isStaged: Bool
  )
    -> some View
  {
    Section {
      FileTreeRows(rows: side.wrappedValue.tree.rows(side.wrappedValue.browsing), browsing: side.browsing) { row in
        if let file = side.wrappedValue.files[row.path] { fileRow(row, file, isStaged: isStaged) }
      }
    } header: {
      HStack {
        Text(title)
        Text("\(changes.count)").font(.mono(12)).foregroundStyle(Palette.dim)
        Spacer()
        Button(isStaged ? "Unstage all" : "Stage all") {
          let paths = changes.map(\.path)

          Task { await git.run(isStaged ? .unstage(paths) : .stage(paths), client) }
        }
        .font(.subheadline.weight(.medium))
        .textCase(nil)
        .frame(minHeight: 44)
        .contentShape(.rect)
        .disabled(git.working)
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func fileRow(_ row: FileTree.Row, _ file: GitFileChange, isStaged: Bool) -> some View {
    Button {
      open(file, isStaged)
    } label: {
      FileTreeLabel(row: row, detail: file.from.map { "from \($0)" }) { GitChangeCounts(file: file) }
    }
    .buttonStyle(.plain)
    .swipeActions(edge: .leading, allowsFullSwipe: true) {
      Button(isStaged ? "Unstage" : "Stage", systemImage: isStaged ? "minus.circle" : "plus.circle") {
        Task { await git.run(isStaged ? .unstage([file.path]) : .stage([file.path]), client) }
      }
      .tint(isStaged ? Palette.orange : Palette.green)
    }
    .swipeActions(edge: .trailing) {
      if !isStaged {
        Button("Discard", systemImage: "arrow.uturn.backward", role: .destructive) {
          Task { await git.ask(.discard([file.path]), client) }
        }
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(GitChangeCounts.spoken(row.name, file))
    .accessibilityAddTraits(.isButton)
    .accessibilityAction(named: isStaged ? "Unstage" : "Stage") {
      Task { await git.run(isStaged ? .unstage([file.path]) : .stage([file.path]), client) }
    }
    .accessibilityIdentifier("\(isStaged ? "staged" : "unstaged"):\(file.path)")
  }
}

struct GitChangeCounts: View {
  let change: String
  let counts: (added: Int, removed: Int)?
  var selected = false

  init(file: some ChangedFile, selected: Bool = false) {
    change = file.change
    counts = file.counts
    self.selected = selected
  }

  var body: some View {
    HStack(spacing: 6) {
      // As the web shows them: a side with no lines leaves its count out.
      if let counts {
        if counts.added > 0 { Text("+\(counts.added)").foregroundStyle(Palette.green) }
        if counts.removed > 0 { Text("−\(counts.removed)").foregroundStyle(Palette.red) }
      }
      Text(FileIcon.letter(change)).fontWeight(.bold).foregroundStyle(FileIcon.tint(change))
      if selected { Image(systemName: "checkmark").foregroundStyle(Palette.accent) }
    }
    .font(.mono(12))
  }

  static func spoken(_ name: String, _ file: some ChangedFile) -> String {
    [
      name, file.change, file.from.map { "from \($0)" }, file.counts.map { "\($0.added) added" },
      file.counts.map { "\($0.removed) removed" },
    ]
    .compactMap { $0 }.joined(separator: ", ")
  }
}
