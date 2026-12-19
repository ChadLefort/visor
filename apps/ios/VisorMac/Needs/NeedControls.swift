import SwiftUI
import VisorKit

extension NeedRow {
  var shownPrimary: Action? { primary.flatMap { $0.id == Action.done ? nil : $0 } }

  var quickReplies: [Action] { Array(actions.filter { $0.isReply && $0.primary != true }.prefix(3)) }

  func action(_ id: String) -> Action? { actions.first { $0.id == id } }
}

extension View {
  func needMenu(_ row: NeedRow) -> some View { modifier(NeedMenu(row: row)) }
}

private struct NeedMenu: ViewModifier {
  @Environment(AppModel.self) private var app
  let row: NeedRow

  func body(content: Content) -> some View {
    content.itemActions {
      Button("Open", systemImage: "arrow.up.forward.app") { app.openNeed(row) }
      Divider()
      ForEach(row.actions.filter { $0.id != NeedRow.Action.done }, id: \.id) { action in
        Button(action.label) { app.act(action, on: row) }
      }
    } preview: {
      NeedPreview(row: row)
    }
  }
}

private struct NeedPreview: View {
  let row: NeedRow

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
        NeedIcon(row: row)
        Text(row.title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text)
      }

      Text(row.subtitle).font(.system(size: 12)).foregroundStyle(Palette.dim)

      if !row.detail.isEmpty {
        Text(row.detail).font(.system(size: 13)).lineSpacing(3).foregroundStyle(Palette.muted).lineLimit(8)
      }
    }
  }
}
