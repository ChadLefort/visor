import Combine
import SwiftUI
import VisorKit

struct HomeEye: View {
  let covered: Bool
  @Environment(AppModel.self) private var app
  @Environment(\.scenePhase) private var scene
  @State private var onScreen = true
  @State private var saving = ProcessInfo.processInfo.isLowPowerModeEnabled

  static let size = DesktopLayout.shared.home.eye.phone
  static let gap: CGFloat = 8

  var body: some View {
    LivingEye(
      eye: app.homeEye, perked: !app.live.needs.rows.isEmpty,
      playing: onScreen && !covered && !saving && scene == .active, size: Self.size
    )
    .setsOff(from: app.start.eye)
    .onScrollVisibilityChange(threshold: 0.05) { onScreen = $0 }
    .onReceive(
      NotificationCenter.default.publisher(for: .NSProcessInfoPowerStateDidChange).receive(on: DispatchQueue.main)
    ) { _ in saving = ProcessInfo.processInfo.isLowPowerModeEnabled }
  }
}

struct HomeBackground: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    Palette.bg.ignoresSafeArea().overlay { if app.dots { LooseDots() } }
  }
}
