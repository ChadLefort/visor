import SwiftUI
import VisorKit

@main
struct VisorApp: App {
  // swiftlint:disable:next unused_declaration - SwiftUI makes the delegate and calls it through the adaptor
  @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
  @State private var app = AppModel.shared
  @Environment(\.scenePhase) private var scenePhase

  init() {
    Fonts.register()
    Fonts.styleTitles()
    Chrome.styleSegments()
    VisorIntents.handler = IntentHandler()
    ErrorReporting.resume()
  }

  var body: some Scene {
    WindowGroup {
      RootView()
        .environment(app)
        .tint(Palette.accent)
        .onChange(of: scenePhase) { _, phase in
          if phase == .active { app.wake() }
        }
        .task(id: app.signedOut) {
          guard !app.signedOut else { return }

          #if DEBUG
            if DemoMode.server != nil { return }
          #endif

          if let status = try? await app.client?.errorReports() { ErrorReporting.apply(status) }

          await Notifications.requestPermission()
          Notifications.watchActivityTokens(app)
        }
    }
  }
}
