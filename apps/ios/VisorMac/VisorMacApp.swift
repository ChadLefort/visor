import SwiftUI
import VisorKit

@main
struct VisorMacApp: App {
  // swiftlint:disable:next unused_declaration - SwiftUI makes the delegate and calls it through the adaptor
  @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate
  @State private var app: AppModel

  init() {
    ErrorReporting.install()
    StartupTimeline.begin()
    ContractPreload.start()
    Fonts.register()
    _app = State(initialValue: AppModel.shared)
    StartupTimeline.mark("model")
    #if DEBUG
      // oxlint-disable-next-line visor/comments -- -captureFrame is passed by the screenshot capture script
      // Screenshot runs launch with -captureFrame and leave the owner's ⌥Space to the Visor they use.
      if UserDefaults.standard.string(forKey: "captureFrame") == nil { TalkHotKey.register() }
      CaptureFrame.listen()
      TalkPanel.openForCapture()
      MacBench.start()
      HitchSurvey.start()
      EditorCheck.start()
    #else
      TalkHotKey.register()
    #endif
  }

  var body: some Scene {
    Window("Visor", id: VisorWindow.main) {
      WorkspaceView()
        .terminalAtLaunch()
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
