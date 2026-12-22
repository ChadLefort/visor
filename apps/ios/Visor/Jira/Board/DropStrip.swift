import SwiftUI
import VisorKit

struct DropStrip: View {
  let columns: [ShownJiraColumn]
  let board: JiraBoard
  let drag: BoardDrag
  let onDrop: (String, [String]) -> Void

  var body: some View {
    LazyVGrid(columns: [GridItem(.adaptive(minimum: 108), spacing: 8)], spacing: 8) {
      ForEach(columns, id: \.name) { column in
        Target(column: column, board: board, drag: drag) { onDrop(column.name, $0) }
      }
    }
    .padding(10)
    .controlGlass(in: .rect(cornerRadius: 24), tint: .clear, interactive: false)
    .padding(.horizontal, 16)
    .padding(.bottom, 12)
  }

  private struct Target: View {
    let column: ShownJiraColumn
    let board: JiraBoard
    let drag: BoardDrag
    let onDrop: ([String]) -> Void
    @State private var targeted = false

    var body: some View {
      let refuses = drag.refuses(column.name, on: board)
      let stage = column.stage(on: board)

      HStack(spacing: 6) {
        Image(systemName: refuses ? "nosign" : "circle.fill")
          .font(.system(size: refuses ? 11 : 7))
          .foregroundStyle(refuses ? Palette.dim : Palette.stage(stage))
        Text(column.name).lineLimit(1).minimumScaleFactor(0.8)
      }
      .font(.footnote.weight(.medium))
      .foregroundStyle(refuses ? Palette.dim : Palette.text)
      .frame(maxWidth: .infinity, minHeight: 44)
      .padding(.horizontal, 8)
      .background(targeted && !refuses ? Palette.accentSoft : Palette.panel.opacity(0.6), in: .capsule)
      .overlay { Capsule().strokeBorder(targeted && !refuses ? Palette.accent : Palette.borderSubtle) }
      .modifier(ColumnDrop(column: column.name, board: board, drag: drag, targeted: $targeted, onDrop: onDrop))
      .accessibilityElement(children: .combine)
      .accessibilityIdentifier("jira-drop-\(column.name)")
    }
  }
}
