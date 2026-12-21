import SwiftUI
import VisorKit

struct NeedRowView: View {
  @Environment(AppModel.self) private var app
  let row: NeedRow

  private static let gap: CGFloat = 12

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      Button {
        app.openNeed(row)
      } label: {
        HStack(spacing: Self.gap) {
          NeedIcon(row: row)

          VStack(alignment: .leading, spacing: 2) {
            row.headline.font(.body).foregroundStyle(Palette.text).lineLimit(2)
            Text(row.needLine).font(.footnote).foregroundStyle(Palette.dim).lineLimit(2)
          }

          Spacer(minLength: 0)

          if let instance = row.instance { InstanceBadge(instance: instance, size: 20) }
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityIdentifier("need-row")

      if let action = row.primary, action.id != NeedRow.Action.done {
        Button(action.label) { app.act(action, on: row) }
          .font(.subheadline.weight(.semibold))
          .buttonStyle(.glass)
          .controlSize(.small)
          .tint(Palette.accent)
          .padding(.leading, NeedIcon.size + Self.gap)
      }
    }
    .cardRowSurface()
    .contextMenu {
      ForEach(row.actions.filter { $0.id != NeedRow.Action.done }, id: \.id) { action in
        Button(action.label) { app.act(action, on: row) }
      }
    }
  }
}
