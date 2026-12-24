import Foundation

public struct MediaQuestions: Sendable {
  public struct Question: Equatable, Sendable {
    public let request: MediaRequest
    public let devices: Set<PageDevice>

    public var line: String { request.line(for: devices) }
  }

  private var waiting: [MediaRequest] = []
  private var later: Set<PageOrigin> = []

  public init() {}

  public func shown(by answers: MediaAnswers) -> Question? {
    waiting.first.map { Question(request: $0, devices: answers.missing(for: $0)) }
  }

  public mutating func ask(_ request: MediaRequest, by answers: MediaAnswers) -> Bool? {
    if let known = answers.answer(request) { return known }

    if later.contains(request.origin) { return false }

    waiting.append(request)

    return nil
  }

  public mutating func settle(by answers: MediaAnswers) -> [(request: MediaRequest, allowed: Bool)] {
    let settled = waiting.compactMap { request in answers.answer(request).map { (request: request, allowed: $0) } }

    waiting.removeAll { answers.answer($0) != nil }

    return settled
  }

  public mutating func notNow() -> [MediaRequest] {
    guard let origin = waiting.first?.origin else { return [] }

    let refused = waiting.filter { $0.origin == origin }

    later.insert(origin)
    waiting.removeAll { $0.origin == origin }

    return refused
  }

  public mutating func over(_ id: UInt32) { waiting.removeAll { $0.id == id } }
}
