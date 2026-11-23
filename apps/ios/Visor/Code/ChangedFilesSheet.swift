import SwiftUI
import VisorKit

/// The files a diff changed, as Code's tree with its search, each with how it changed and how many
/// lines came and went, and the one showing checked. A pick shows it and closes the sheet.
struct ChangedFilesSheet<File: ChangedFile>: View {
  @Environment(\.dismiss) private var dismiss
  let current: String?
  let pick: (String) -> Void
  private let files: [String: File]
  private let tree: FileTree
  @State private var browsing: FileTree.Browsing

  init(files: [File], current: String?, pick: @escaping (String) -> Void) {
    let tree = FileTree(changed: files)

    self.current = current
    self.pick = pick
    self.files = Dictionary(files.map { ($0.path, $0) }, uniquingKeysWith: { first, _ in first })
    self.tree = tree
    _browsing = State(initialValue: FileTree.Browsing(open: tree.allFolders))
  }

  var body: some View {
    let rows = tree.rows(browsing)

    NavigationStack {
      List {
        Section {
          FileTreeRows(rows: rows, browsing: $browsing) { row in
            if let file = files[row.path] { fileRow(row, file) }
          }
        }
        .listRowBackground(Palette.panel)
      }
      .listScreen()
      .navigationTitle("Files")
      .navigationSubtitle("\(files.count) changed")
      .navigationBarTitleDisplayMode(.inline)
      .searchable(text: $browsing.query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Files")
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
      .overlay {
        if rows.isEmpty, browsing.searching { ContentUnavailableView.search(text: browsing.query) }
      }
    }
    .presentationDetents([.medium, .large])
  }

  private func fileRow(_ row: FileTree.Row, _ file: File) -> some View {
    let showing = row.path == current

    return Button {
      pick(row.path)
      dismiss()
    } label: {
      FileTreeLabel(row: row, detail: file.from.map { "from \($0)" }) {
        HStack(spacing: 6) {
          if let counts = file.counts {
            Text("+\(counts.added)").foregroundStyle(Palette.green)
            Text("−\(counts.removed)").foregroundStyle(Palette.red)
          }
          Text(FileIcon.letter(file.change)).fontWeight(.bold).foregroundStyle(FileIcon.tint(file.change))
          if showing { Image(systemName: "checkmark").foregroundStyle(Palette.accent) }
        }
        .font(.mono(12))
      }
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      [
        row.name, file.change, file.from.map { "from \($0)" }, file.counts.map { "\($0.added) added" },
        file.counts.map { "\($0.removed) removed" },
      ]
      .compactMap { $0 }.joined(separator: ", ")
    )
    .accessibilityAddTraits(showing ? [.isButton, .isSelected] : .isButton)
    .accessibilityIdentifier("file:\(row.path)")
  }
}
