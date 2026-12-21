import Foundation

extension VisorClient {
  func conditional(_ path: String, tag: String?) async throws -> (data: Data, tag: String?)? {
    let started = ContinuousClock.now
    let safe = Log.safePath(path)
    let request = try request(path, headers: tag.map { ["If-None-Match": $0] } ?? [:])
    let (data, response) = try await reaching { try await session.data(for: request) }

    if (response as? HTTPURLResponse)?.statusCode == 304 {
      let ms = Int(started.duration(to: .now).timeInterval * 1000)

      Log.network.debug("GET \(safe, privacy: .public) 304 \(ms)ms")

      return nil
    }

    let (body, answer) = try checked(data, response, method: "GET", path: safe, started: started)
    let ms = Int(started.duration(to: .now).timeInterval * 1000)

    Log.network.debug("GET \(safe, privacy: .public) \(answer.statusCode) \(ms)ms \(body.count)B")

    return (body, answer.value(forHTTPHeaderField: "ETag"))
  }
}
