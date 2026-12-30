import Foundation

// oxlint-disable-next-line visor/comments -- URLSession keeps a 404 or a 410 too, and hands it back when the server says the app's copy is unchanged, so only successes are kept
final class AnswerCache: URLCache, @unchecked Sendable {
  private let kept: URLCache

  init(_ kept: URLCache) {
    self.kept = kept
    // oxlint-disable-next-line visor/comments -- URLSession offers a cache nothing to keep unless its own capacity allows it, though nothing is ever stored here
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
