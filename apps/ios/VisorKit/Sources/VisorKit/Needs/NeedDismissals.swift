import Foundation

public struct NeedDismissal: Decodable, Sendable, Hashable, Identifiable {
  public let key: String
  public let mode: String
  public let kind: String
  public let label: String
  public let title: String
  public let action: String
  public let until: String?

  public var id: String { key }

  public var need: NeedKind { NeedKind(rawValue: kind) ?? .other }

  private var isTimely: Bool { need == .event || need == .todo }

  public var lead: String { isTimely ? label : action }

  public var reference: String? { isTimely ? nil : label }

  public var status: String {
    if mode == "mute" { return "Not suggesting" }

    guard let until, let date = ISO8601.date(until) else { return "Dismissed until it changes" }

    return "Dismissed until \(date.formatted(.dateTime.month(.abbreviated).day()))"
  }
}
