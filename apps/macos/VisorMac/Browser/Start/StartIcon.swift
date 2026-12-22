import SwiftUI
import VisorKit

enum PageIcons {
  private static let cache = NSCache<NSString, NSImage>()
  private static let largest = 262_144

  static func cached(_ icon: String, _ client: VisorClient?) -> NSImage? {
    icon.hasPrefix("/")
      ? client.flatMap { ServerImages.cached(icon, from: $0) } : cache.object(forKey: icon as NSString)
  }

  static func load(_ icon: String, _ client: VisorClient?) async -> NSImage? {
    if icon.hasPrefix("/") {
      guard let client else { return nil }

      return await ServerImages.load(icon, from: client)
    }

    guard let url = URL(string: icon),
      let (data, response) = try? await URLSession.shared.data(
        for: URLRequest(url: url, cachePolicy: .returnCacheDataElseLoad)),
      (response as? HTTPURLResponse)?.statusCode == 200, data.count <= largest, let image = NSImage(data: data)
    else { return nil }

    cache.setObject(image, forKey: icon as NSString)

    return image
  }
}

struct StartIcon: View {
  @Environment(AppModel.self) private var app
  let item: NewTabPage.Item
  let size: CGFloat
  @State private var loaded: NSImage?

  var body: some View {
    let image = item.icon.flatMap { PageIcons.cached($0, app.client) } ?? loaded

    Group {
      if let image {
        Image(nsImage: image).resizable().interpolation(.high).scaledToFit()
          .clipShape(.rect(cornerRadius: size / 7))
      } else {
        Text(item.title.prefix(1).uppercased())
          .font(.system(size: size * 0.8, weight: .semibold))
          .foregroundStyle(Palette.muted)
      }
    }
    .frame(width: size, height: size)
    .task(id: item.icon) {
      loaded = nil

      if let icon = item.icon { loaded = await PageIcons.load(icon, app.client) }
    }
    .accessibilityHidden(true)
  }
}
