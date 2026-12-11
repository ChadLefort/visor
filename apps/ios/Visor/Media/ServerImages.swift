import UIKit
import VisorKit

@MainActor
enum ServerImages {
  private static let cache: NSCache<NSString, UIImage> = {
    let cache = NSCache<NSString, UIImage>()

    cache.countLimit = 48
    cache.totalCostLimit = 12 * 1024 * 1024
    NotificationCenter.default.addObserver(
      forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: .main
    ) { _ in
      MainActor.assumeIsolated { ServerImages.cache.removeAllObjects() }
    }

    return cache
  }()

  private static func byteCost(_ image: UIImage) -> Int {
    if let cg = image.cgImage { return max(1, cg.bytesPerRow * cg.height) }

    let scale = image.scale

    return max(1, Int(image.size.width * scale * image.size.height * scale * 4))
  }

  static func load(_ path: String, from client: VisorClient) async -> UIImage? {
    let key = (client.server.origin.absoluteString + path) as NSString

    if let known = cache.object(forKey: key) { return known }

    guard let data = try? await client.download(path), let loaded = UIImage(data: data) else { return nil }

    cache.setObject(loaded, forKey: key, cost: byteCost(loaded))

    return loaded
  }
}
