import Foundation

public struct GroupUpdate: Decodable, Sendable, Hashable {
  public enum State: String, Decodable, Sendable {
    case waiting, updating, updated, failed, behind, skipped
  }

  public struct Summary: Decodable, Sendable, Hashable {
    public let complete: Bool
    public let title: String
    public let detail: String
  }

  public struct Machine: Decodable, Sendable, Hashable {
    public let url: String
    public let state: State
    public let note: String
    public let progress: Double?
    public let command: String?
  }

  struct Rules: Decodable, Sendable {
    struct Every: Decodable, Sendable {
      let running: Int
      let idle: Int
    }

    let words: Words
    let everyMs: Every
  }

  public struct Words: Decodable, Sendable {
    public let one: String
    public let all: String
    public let running: String
    public let about: String
    public let failed: String
    public let copy: String

    public func start(_ offer: NewRelease.Offer) -> String { offer == .all ? all : one }
  }

  public let running: Bool
  public let summary: Summary
  public let machines: [Machine]

  public static var words: Words { Contract.shared.updates.words }

  public static func every(running: Bool) -> Duration {
    let every = Contract.shared.updates.everyMs

    return .milliseconds(running ? every.running : every.idle)
  }

  public func machine(_ url: String) -> Machine? { machines.first { $0.url == url } }

  public func note(for url: String) -> BackendRestart.Update? {
    machine(url).map { .init(note: $0.note, failed: $0.state == .failed, running: running) }
  }
}

extension VisorClient {
  public func updates() async throws -> GroupUpdate { try await get("/api/updates") }

  public func startUpdate() async throws -> GroupUpdate {
    try Self.decoder.decode(GroupUpdate.self, from: await data(for: request("/api/updates", method: "POST")).0)
  }
}
