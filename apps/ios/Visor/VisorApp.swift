import SwiftUI
import VisorKit

@main
struct VisorApp: App {
  @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
  @State private var app = AppModel.shared
  @Environment(\.scenePhase) private var scenePhase

  init() {
    Fonts.register()
    Fonts.styleTitles()
    VisorIntents.handler = IntentHandler()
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
            // Screenshot runs sign in by themselves and don't stop for the permission prompt.
            if UserDefaults.standard.string(forKey: "VisorServer") != nil { return }
          #endif

          await Notifications.requestPermission()
          Notifications.watchActivityTokens()
        }
    }
  }
}
