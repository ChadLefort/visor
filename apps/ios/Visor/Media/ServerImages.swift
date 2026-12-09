import UIKit
import VisorKit

@MainActor
enum ServerImages {
  private static let cache = NSCache<NSString, UIImage>()

  static func load(_ path: String, from client: VisorClient) async -> UIImage? {
    let key = (client.server.origin.absoluteString + path) as NSString

    if let known = cache.object(forKey: key) { return known }

    guard let data = try? await client.download(path), let loaded = UIImage(data: data) else { return nil }

    cache.setObject(loaded, forKey: key)

    return loaded
  }
}
