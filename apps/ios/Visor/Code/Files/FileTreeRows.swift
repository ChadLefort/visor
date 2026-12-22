import SwiftUI
import VisorKit

struct FileTreeRows<File: View>: View {
  let rows: [FileTree.Row]
  @Binding var browsing: FileTree.Browsing
  @ViewBuilder let file: (FileTree.Row) -> File

  var body: some View {
    ForEach(rows) { row in
      if row.kind == .directory {
        FileTreeDirectoryRow(row: row, browsing: $browsing).buttonStyle(.plain)
      } else {
        file(row)
      }
    }
  }
}
