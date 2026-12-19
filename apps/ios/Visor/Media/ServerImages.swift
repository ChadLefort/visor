import Foundation
import VisorKit

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

@MainActor
enum ServerImages {
  private static let cache: NSCache<NSString, PlatformImage> = {
    let cache = NSCache<NSString, PlatformImage>()

    cache.countLimit = 48
    cache.totalCostLimit = 12 * 1024 * 1024
    LowMemory.clears { ServerImages.cache.removeAllObjects() }

    return cache
  }()

  static func load(_ path: String, from client: VisorClient) async -> PlatformImage? {
    let key = (client.server.origin.absoluteString + path) as NSString

    if let known = cache.object(forKey: key) { return known }

    guard let data = try? await client.download(path), let loaded = PlatformImage(data: data) else { return nil }

    cache.setObject(loaded, forKey: key, cost: loaded.byteCost)

    return loaded
  }
}
