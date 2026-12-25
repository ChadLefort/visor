import AppKit
import SwiftUI
import VisorKit

enum MainWindowOpener {
  static var open: (() -> Void)?

  static func show() {
    NSApp.activate()

    if let main = PaneWindows.main {
      if main.isMiniaturized { main.deminiaturize(nil) }

      main.makeKeyAndOrderFront(nil)
    } else {
      open?()
    }
  }
}

extension View {
  // oxlint-disable-next-line visor/comments -- SwiftUI scenes each start with an empty environment
  /// What every one of the app's scenes reads, since each starts with an empty environment.
  func sceneRoot(_ app: AppModel) -> some View {
    modifier(SceneRoot(app: app))
  }

  // oxlint-disable-next-line visor/comments -- a hosting view loses what it inherits once it leaves the window
  /// What any of the app's views may read. A hosted view needs it handed over too: it only inherits these while it's in
  /// the window, and SwiftUI may still draw it after that.
  func sceneObjects(_ app: AppModel) -> some View {
    let drawers = DrawerWidths.shared

    return environment(app)
      .environment(drawers)
      .environment(\.drawerSlide, drawers.slideState)
      .environment(\.desktopLayout, DesktopLayout.shared)
      .environment(Keyboard.shared)
      .environment(VimFocus.shared)
      .environment(\.vimKeys, VimFocus.shared)
      .environment(MarkdownFocus.shared)
      .environment(PaneStore.shared)
      .environment(TalkPanel.shared)
      // oxlint-disable-next-line visor/comments -- macOS offers codes from Messages in any field without a content type
      .textContentType(NSTextContentType(rawValue: "visor.plain"))
  }
}

private struct SceneRoot: ViewModifier {
  let app: AppModel
  @Environment(\.openWindow) private var openWindow

  func body(content: Content) -> some View {
    content
      .sceneObjects(app)
      .tint(Palette.accent)
      .preferredColorScheme(ThemeStore.shared.theme.light ? .light : .dark)
      .onAppear { MainWindowOpener.open = { openWindow(id: VisorWindow.main) } }
      .onChange(of: app.dashboard?.keyPreferences, initial: true) { Keyboard.shared.load(app.dashboard) }
      .onChange(of: Keyboard.shared.preferences.vim) { VimFocus.shared.vimChanged($1) }
  }
}
