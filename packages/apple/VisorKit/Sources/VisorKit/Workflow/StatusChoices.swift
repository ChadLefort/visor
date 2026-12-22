import Foundation

public struct StatusChoices: Sendable, Equatable {
  public let board: [String]
  public let names: [String]
  private let saved: [String]

  public init(board: JiraBoard?, saved: [String]) {
    let read = board.flatMap { $0.id == nil ? nil : $0.columns.flatMap { $0.statuses.map(\.name) } } ?? []
    let once = Self.once(read)

    self.board = once
    self.saved = saved
    names = Self.once(once.map { name in saved.first { Self.same($0, name) } ?? name } + saved)
  }

  public func picks(_ name: String) -> Bool { saved.contains(name) }

  public func missing(_ name: String) -> Bool { !board.isEmpty && !board.contains { Self.same($0, name) } }

  public func setting(_ name: String, _ on: Bool) -> [String] {
    names.filter { $0 == name ? on : picks($0) }
  }

  public func adding(_ typed: String) -> [String] {
    let added = typed.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    let spelled = added.map { name in names.first { Self.same($0, name) } ?? name }

    return Self.once(names.filter { picks($0) || spelled.contains($0) } + spelled)
  }

  private static func same(_ one: String, _ other: String) -> Bool { one.lowercased() == other.lowercased() }

  private static func once(_ names: [String]) -> [String] {
    names.reduce(into: []) { kept, name in
      if !kept.contains(where: { same($0, name) }) { kept.append(name) }
    }
  }
}
