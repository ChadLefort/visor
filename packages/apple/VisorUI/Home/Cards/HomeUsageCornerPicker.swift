import SwiftUI
import VisorKit

struct HomeUsageCornerPicker: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    Picker(
      "Usage ring on Home",
      selection: Binding {
        app.homeSources.usageCorner(app.dashboard)
      } set: { corner in
        Task { await app.attempt("Couldn't move the usage ring") { _ in try await app.homeSources.save(corner) } }
      }
    ) {
      ForEach(HomeUsageCorner.allCases) { Text($0.label).tag($0) }
    }
    .pickerStyle(.inline)
  }
}
