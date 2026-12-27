import SwiftUI
import VisorKit

enum DockIcon {
  private static let saved = SavedDockIcon(app: Bundle.main.bundleIdentifier ?? "")

  static func start() {
    if saved.picture == nil { Appearance.updateIcon(ThemeStore.shared.choice) } else { wearSaved() }
  }

  static func wear(_ theme: VisorTheme?) {
    saved.save(theme.flatMap(picture))
    wearSaved()
  }

  private static func wearSaved() { NSApp.applicationIconImage = saved.picture.flatMap(NSImage.init(data:)) }

  private static func picture(of theme: VisorTheme) -> Data? {
    let renderer = ImageRenderer(content: ThemedIcon(theme: theme))

    renderer.scale = 2

    return renderer.cgImage.flatMap { NSBitmapImageRep(cgImage: $0).representation(using: .png, properties: [:]) }
  }
}

private struct ThemedIcon: View {
  let theme: VisorTheme

  var body: some View {
    ZStack {
      Image(.iconTile).foregroundStyle(Color("bg", in: theme))
      Image(.iconAccent).foregroundStyle(Color("accent", in: theme))
      Image(.iconInk)
    }
  }
}
