import SwiftUI
import VisorKit

struct ChangedFilesSheet<File: ChangedFile>: View {
  @Environment(\.dismiss) private var dismiss
  let current: String?
  let pick: (String) -> Void
  private let files: [String: File]
  private let tree: FileTree
  @State private var browsing: FileTree.Browsing
  #if os(macOS)
    @State private var keyed: String?
  #endif

  init(files: [File], current: String?, pick: @escaping (String) -> Void) {
    let tree = FileTree(changed: files)

    self.current = current
    self.pick = pick
    self.files = Dictionary(files.map { ($0.path, $0) }, uniquingKeysWith: { first, _ in first })
    self.tree = tree
    _browsing = State(initialValue: FileTree.Browsing(open: tree.allDirectories))
  }

  #if os(macOS)
    var body: some View {
      let shown = tree.rows(browsing).compactMap { row in files[row.path].map { (row, $0) } }

      VStack(spacing: 0) {
        PopoverSearchField(prompt: "Files", text: $browsing.query)

        PopoverPanel(width: PopoverWidth.rich) {
          PopoverHeading("Files", note: "\(files.count) changed")

          if shown.isEmpty { PopoverNote("No file matches.") }

          ForEach(shown, id: \.0.path) { row, file in
            PopoverRow(
              row.name, detail: folder(row.path, file), selected: row.path == current, highlighted: keyed == row.path
            ) {
              choose(row.path)
            } lead: {
              Image(systemName: "doc").foregroundStyle(Palette.muted)
            } trailing: {
              GitChangeCounts(file: file)
            }
          }
        }
      }
      .popoverKeys(shown.map(\.0.path), highlighted: $keyed, choose: choose)
      .onAppear { keyed = current }
      .onChange(of: browsing.query) { keyed = shown.first?.0.path }
    }

    private func folder(_ path: String, _ file: File) -> String? {
      let folder = (path as NSString).deletingLastPathComponent
      let parts = [folder.isEmpty ? nil : folder, file.from.map { "from \($0)" }].compactMap(\.self)

      return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    private func choose(_ path: String) {
      pick(path)
      dismiss()
    }
  #else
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
        .inlineBarTitle()
        .searchBar { SearchField("Files", text: $browsing.query) }
        .toolbar { ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { dismiss() } } }
        .overlay {
          if rows.isEmpty, browsing.searching { ContentUnavailableView.search(text: browsing.query) }
        }
      }
      .drawer()
    }

    private func fileRow(_ row: FileTree.Row, _ file: File) -> some View {
      let showing = row.path == current

      return Button {
        pick(row.path)
        dismiss()
      } label: {
        FileTreeLabel(row: row, detail: file.from.map { "from \($0)" }) {
          GitChangeCounts(file: file, selected: showing)
        }
      }
      .buttonStyle(.plain)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(GitChangeCounts.spoken(row.name, file))
      .accessibilityAddTraits(showing ? [.isButton, .isSelected] : .isButton)
      .accessibilityIdentifier("file:\(row.path)")
    }
  #endif
}
