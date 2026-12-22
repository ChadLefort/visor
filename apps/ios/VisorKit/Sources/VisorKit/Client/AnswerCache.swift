import Foundation

// oxlint-disable-next-line visor/comments -- URLSession answers a 304 with whatever answer it kept for the path
/// Keeps answers where `kept` does, but only successful ones. URLSession also keeps a 404 or a 410, and when the server
/// later says that the app's own copy is unchanged, it hands that failure back instead.
final class AnswerCache: URLCache, @unchecked Sendable {
  private let kept: URLCache

  init(_ kept: URLCache) {
    self.kept = kept
    // oxlint-disable-next-line visor/comments -- URLSession offers a cache nothing to keep unless its own capacity allows it
    // The same room as `kept`, though nothing is ever stored here.
    super.init(memoryCapacity: kept.memoryCapacity, diskCapacity: kept.diskCapacity, diskPath: nil)
  }

  override var memoryCapacity: Int {
    get { kept.memoryCapacity }
    set { kept.memoryCapacity = newValue }
  }

  override var diskCapacity: Int {
    get { kept.diskCapacity }
    set { kept.diskCapacity = newValue }
  }

  override func cachedResponse(for request: URLRequest) -> CachedURLResponse? {
    guard let found = kept.cachedResponse(for: request) else { return nil }

    if Self.succeeded(found) { return found }

    kept.removeCachedResponse(for: request)

    return nil
  }

  override func getCachedResponse(
    for dataTask: URLSessionDataTask, completionHandler: @escaping @Sendable (CachedURLResponse?) -> Void
  ) {
    completionHandler(dataTask.currentRequest.flatMap(cachedResponse))
  }

  override func storeCachedResponse(_ cachedResponse: CachedURLResponse, for request: URLRequest) {
    if Self.succeeded(cachedResponse) { kept.storeCachedResponse(cachedResponse, for: request) }
  }

  override func storeCachedResponse(_ cachedResponse: CachedURLResponse, for dataTask: URLSessionDataTask) {
    if Self.succeeded(cachedResponse) { kept.storeCachedResponse(cachedResponse, for: dataTask) }
  }

  override func removeCachedResponse(for request: URLRequest) { kept.removeCachedResponse(for: request) }

  override func removeCachedResponse(for dataTask: URLSessionDataTask) { kept.removeCachedResponse(for: dataTask) }

  override func removeAllCachedResponses() { kept.removeAllCachedResponses() }

  override func removeCachedResponses(since date: Date) { kept.removeCachedResponses(since: date) }

  private static func succeeded(_ answer: CachedURLResponse) -> Bool {
    guard let status = (answer.response as? HTTPURLResponse)?.statusCode else { return true }

    return (200..<300).contains(status)
  }
}
