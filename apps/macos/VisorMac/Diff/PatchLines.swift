import SwiftUI
import VisorKit

struct PatchLines: View {
  let patch: PatchReview
  let file: PatchFile
  let layout: DiffLayout

  var body: some View {
    let rows = patch.rows(file)
    let colors = patch.colors[file.path]
    let words = patch.wordDiffs(file)

    switch layout {
    case .unified:
      ForEach(rows, id: \.id) { row in
        Group {
          switch row.part {
          case .hunk(let header):
            DiffHunkHeader(header: header).id(row.id)
          case .line(let line, let index):
            DiffLineCell(
              line: line,
              highlighted: colors?.attributed(line: index, text: line.text, fontSize: DiffLineCell.fontSize),
              changed: words[row.id]
            )
          case .note:
            EmptyView()
          }
        }
        .background(Palette.panel)
      }
    case .split:
      ForEach(patch.splitRows(file)) { row in
        Group {
          switch row {
          case .hunk(let id, let header):
            DiffHunkHeader(header: header).id(id)
          case .pair(let old, let new):
            HStack(spacing: 0) {
              DiffLineCell(
                line: old?.line, old: true, new: false,
                highlighted: old.flatMap {
                  colors?.attributed(line: $0.index, text: $0.line.text, fontSize: DiffLineCell.fontSize)
                },
                changed: old.flatMap { words[$0.id] }
              )
              Rectangle().fill(Palette.borderSubtle).frame(width: 1)
              DiffLineCell(
                line: new?.line, old: false, new: true,
                highlighted: new.flatMap {
                  colors?.attributed(line: $0.index, text: $0.line.text, fontSize: DiffLineCell.fontSize)
                },
                changed: new.flatMap { words[$0.id] }
              )
            }
            .fixedSize(horizontal: false, vertical: true)
          case .note:
            EmptyView()
          }
        }
        .background(Palette.panel)
      }
    }
  }
}
