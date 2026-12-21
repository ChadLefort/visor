import SwiftUI
import VisorKit

extension View {
  // oxlint-disable-next-line visor/comments -- SwiftUI scenes each start with an empty environment
  /// What every one of the app's scenes reads, since each starts with an empty environment.
  func sceneRoot(_ app: AppModel) -> some View {
    modifier(SceneRoot(app: app))
  }
}

private struct SceneRoot: ViewModifier {
  let app: AppModel

  func body(content: Content) -> some View {
    let drawers = DrawerWidths.shared
    let keyboard = Keyboard.shared

    content
      .environment(app)
      .environment(drawers)
      .environment(\.drawerSlide, drawers.slideState)
      .environment(\.desktopLayout, DesktopLayout.shared)
      .environment(keyboard)
      .environment(VimFocus.shared)
      .environment(MarkdownFocus.shared)
      .environment(PaneStore.shared)
      .environment(TalkPanel.shared)
      .tint(Palette.accent)
      .preferredColorScheme(ThemeStore.shared.theme.light ? .light : .dark)
      .onChange(of: app.dashboard?.keyPreferences, initial: true) { keyboard.load(app.dashboard) }
  }
}
