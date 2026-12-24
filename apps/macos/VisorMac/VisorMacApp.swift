import SwiftUI
import VisorKit

@main
enum VisorMacMain {
  static func main() {
    // oxlint-disable-next-line visor/comments -- macOS gives only a bundle's main executable the app's identity
    // Started with --backend, this process keeps the backend and never becomes an app.
    let kept = visor_keep_backend(CommandLine.argc, CommandLine.unsafeArgv)

    if kept >= 0 { exit(kept) }

    VisorMacApp.main()
  }
}

struct VisorMacApp: App {
  // swiftlint:disable:next unused_declaration - SwiftUI makes the delegate and calls it through the adaptor
  @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate
  @State private var app: AppModel

  init() {
    ExtensionPipe.shared.reserve()
    ErrorReporting.install()
    StartupTimeline.begin()
    ContractPreload.start()
    Fonts.register()
    _app = State(initialValue: AppModel.shared)
    StartupTimeline.mark("model")
    #if DEBUG
      // oxlint-disable-next-line visor/comments -- -captureFrame is passed by the bench and editor check
      // Bench runs launch with -captureFrame and leave the owner's ⌥Space to the Visor they use.
      if UserDefaults.standard.string(forKey: "captureFrame") == nil { TalkHotKey.register() }
      MacBench.start()
      HitchSurvey.start()
    #else
      TalkHotKey.register()
    #endif
  }

  var body: some Scene {
    Window("Visor", id: VisorWindow.main) {
      WorkspaceView()
        .prewarmsCode()
        .windowBackdrop()
        .followsWindowVisibility()
        .holdsFrameAutosaveWhileResizing()
        .sceneRoot(app)
    }
    .defaultSize(width: 1440, height: 900)
    .commands { VisorCommands(app: app) }

    MenuBarExtra {
      MenuBarContent().sceneRoot(app)
    } label: {
      MenuBarLabel(app: app)
    }
    .menuBarExtraStyle(.window)
  }
}

enum VisorWindow {
  static let main = "main"
}
