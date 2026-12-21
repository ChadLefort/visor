import SwiftUI
import VisorKit

struct HomeUsageCornerSetting: View {
  @Environment(AppModel.self) private var app
  let move: (HomeUsageCorner) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text("Usage ring").heading(.section).padding(.bottom, Space.xxs)

      DeskSegments(
        label: "Usage ring",
        selection: Binding {
          app.homeSources.usageCorner(app.dashboard)
        } set: {
          move($0)
        },
        choices: HomeUsageCorner.allCases.map { ($0, $0.label) })

      Text("Your tightest model limit, in a corner of Home.").font(.system(size: 12)).foregroundStyle(Palette.muted)
        .fixedSize(horizontal: false, vertical: true)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}
