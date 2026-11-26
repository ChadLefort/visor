import SwiftUI
import VisorKit

struct NeedRowView: View {
  @Environment(AppModel.self) private var app
  let row: NeedRow

  var body: some View {
    HStack(spacing: 12) {
      Button {
        app.openNeed(row)
      } label: {
        HStack(spacing: 12) {
          NeedIcon(kind: row.need)

          VStack(alignment: .leading, spacing: 2) {
            Text(row.title).font(.body).foregroundStyle(Palette.text).lineLimit(2)
            Text(row.subtitle)
              .font(.footnote).foregroundStyle(Palette.dim).lineLimit(2)
          }

          Spacer(minLength: 0)

          // A linked instance's row ends with its badge, as the web's does.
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
      }
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 11)
    .contextMenu {
      ForEach(row.actions.filter { $0.id != NeedRow.Action.done }, id: \.id) { action in
        Button(action.label) { app.act(action, on: row) }
      }
    }
  }
}

struct NeedIcon: View {
  let kind: NeedKind

  var body: some View {
    Image(systemName: kind.symbol).font(.system(size: 15, weight: .medium))
      .foregroundStyle(SurfaceColors.theme(kind.role)).frame(width: 20, height: 20)
  }
}
