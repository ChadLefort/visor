import SwiftUI
import VisorKit

@main
struct VisorApp: App {
  // swiftlint:disable:next unused_declaration - SwiftUI makes the delegate and calls it through the adaptor
  @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
  @State private var app = AppModel.shared
  @State private var wasBackground = false
  @Environment(\.scenePhase) private var scenePhase

  init() {
    ErrorReporting.install()
    Fonts.register()
    Fonts.styleTitles()
    Chrome.styleSegments()
    RingRefresh.hideSystemSpinner()
    VisorIntents.handler = IntentHandler()
  }

  var body: some Scene {
    WindowGroup {
      RootView()
        .environment(app)
        .tint(Palette.accent)
        .onChange(of: scenePhase) { _, phase in
          if phase == .background {
            wasBackground = true
            Diagnostics.breadcrumb(.lifecycle, "background")
            app.presence.background()
            app.panes.save()
            app.queries.paused = true
          }

          // oxlint-disable-next-line visor/comments -- when iOS shows an app
          // iOS shows the app while it's still inactive, so an old connection problem has to go by then.
          if phase != .background, wasBackground {
            wasBackground = false
            app.wake()
          }

          if phase == .active {
            Diagnostics.breadcrumb(.lifecycle, "foreground")
            app.presence.foreground()
            app.queries.paused = false
            app.queries.refetchStale()
            if !app.signedOut {
              Task { _ = await Notifications.renew(on: app.homeClient) }
              Task { await Notifications.syncCleared(on: app.homeClient) }
            }
            Task { await ErrorReporting.ask(app.homeClient) }
          }
        }
        // Keyed on the home Visor too, so switching to another one registers this phone there.
        .task(id: app.signedOut ? nil : app.homeClient?.server.origin) {
          guard !app.signedOut else { return ErrorReporting.stop() }

          #if DEBUG
            if DemoMode.server != nil { return }
          #endif

          await ErrorReporting.ask(app.homeClient)

          await Notifications.requestPermission()
          Notifications.watchActivityTokens(app)
        }
    }
  }
}
