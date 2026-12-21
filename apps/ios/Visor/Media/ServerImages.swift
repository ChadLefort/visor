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

  private static var inFlight: [NSString: Task<PlatformImage?, Never>] = [:]

  static func cached(_ path: String, from client: VisorClient) -> PlatformImage? {
    cache.object(forKey: key(path, from: client))
  }

  static func load(_ path: String, from client: VisorClient) async -> PlatformImage? {
    let key = key(path, from: client)

    if let known = cache.object(forKey: key) { return known }

    if let running = inFlight[key] { return await running.value }

    let task = Task<PlatformImage?, Never> {
      guard let data = try? await client.download(path), let loaded = PlatformImage(data: data) else { return nil }

      cache.setObject(loaded, forKey: key, cost: loaded.byteCost)

      return loaded
    }

    inFlight[key] = task

    let loaded = await task.value

    if inFlight[key] == task { inFlight.removeValue(forKey: key) }

    return loaded
  }

  private static func key(_ path: String, from client: VisorClient) -> NSString {
    (client.server.origin.absoluteString + path) as NSString
  }
}
