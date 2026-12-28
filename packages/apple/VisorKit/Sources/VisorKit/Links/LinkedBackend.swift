import Foundation

public struct BackendStatus: Decodable, Sendable, Hashable {
  public let bootId: String
  public let available: Bool
  public let restarting: Bool
  public let error: String?

  public init(bootId: String, available: Bool, restarting: Bool, error: String? = nil) {
    self.bootId = bootId
    self.available = available
    self.restarting = restarting
    self.error = error
  }
}

public struct LinkedBackend: Decodable, Sendable, Hashable, Identifiable {
  public let url: String
  public let backend: BackendStatus?

  public var id: String { url }
}

// oxlint-disable-next-line visor/comments -- ported from the shared TypeScript rule
/// A linked member's backend status and restart, ported from `packages/shared/src/link/backend-restart.ts`.
public enum BackendRestart {
  struct Rules: Decodable, Sendable {
    let requestMs: Int
    let reconnectWithinMs: Int
    let readEveryMs: Int
    let statusEveryMs: Int
    let words: Words
  }

  public struct Words: Decodable, Sendable {
    public let checking: String
    public let checkingConnection: String
    public let connected: String
    public let notReachable: String
    public let restarting: String
    public let reconnecting: String
    public let unavailable: String
    public let skippedUnavailable: String
    public let skippedUnreachable: String
    public let skippedRestarting: String
    public let failedPrefix: String
    public let timeout: String
    public let restartOne: String
    public let restartAll: String
    public let restartingAll: String
    let confirmOne: String
    public let confirmAll: String
    public let confirmBody: String
    public let confirmAllNote: String

    public func confirm(_ name: String) -> String { confirmOne.replacingOccurrences(of: "{name}", with: name) }
  }

  public enum Read: String, Decodable, Sendable {
    case loading, failed, read
  }

  public struct Update: Decodable, Sendable {
    let note: String
    let failed: Bool?
    let running: Bool
  }

  public enum Boot: Equatable, Sendable {
    case wait, back
    case failed(String)
  }

  public static var words: Words { Contract.shared.backendRestart.words }
  public static var reconnectWithin: Duration { .milliseconds(Contract.shared.backendRestart.reconnectWithinMs) }
  public static var readEvery: Duration { .milliseconds(Contract.shared.backendRestart.readEveryMs) }
  public static var statusEvery: Duration { .milliseconds(Contract.shared.backendRestart.statusEveryMs) }

  public static func note(
    progress: String?, pending: Bool, read: Read, backend: BackendStatus?, update: Update? = nil
  ) -> String {
    if let progress, progress != words.connected || pending { return progress }

    if let update, update.running || update.failed == true { return update.note }

    if read == .failed || (read == .read && backend == nil) { return words.notReachable }

    guard let backend else { return words.checkingConnection }

    if let error = backend.error, !error.isEmpty { return error }

    if backend.restarting { return words.restarting }

    return backend.available ? update?.note ?? words.connected : words.unavailable
  }

  public static func skip(_ backend: BackendStatus?) -> String? {
    guard let backend else { return words.skippedUnreachable }

    if !backend.available || backend.bootId.isEmpty { return words.skippedUnavailable }

    return backend.restarting ? words.skippedRestarting : nil
  }

  public static func canRestart(_ backend: BackendStatus?) -> Bool { skip(backend) == nil }

  public static func order(_ urls: [String], last selfURL: String?) -> [String] {
    var seen = Set<String>()
    let once = urls.filter { seen.insert($0).inserted }

    return once.filter { $0 != selfURL } + once.filter { $0 == selfURL }
  }

  public static func boot(_ boot: BackendStatus?, before: String) -> Boot {
    if let error = boot?.error, !error.isEmpty { return .failed(error) }

    guard let boot, boot.bootId != before, !boot.restarting else { return .wait }

    return .back
  }
}

extension VisorClient {
  public func linkedBackends(only url: String? = nil) async throws -> [LinkedBackend] {
    guard let url else { return try await get("/api/link/backends") }

    return try await restartCall(request(Self.path("/api/link/backends", ["url": url])))
  }

  public func restartBackend(url: String, bootId: String) async throws -> BackendStatus {
    try await restartCall(
      request("/api/link/restart", method: "POST", body: try Self.encoder.encode(["url": url, "bootId": bootId])))
  }

  private func restartCall<T: Decodable>(_ request: URLRequest) async throws -> T {
    var request = request

    request.timeoutInterval = Double(Contract.shared.backendRestart.requestMs) / 1000

    return try Self.decoder.decode(T.self, from: await data(for: request).0)
  }
}
