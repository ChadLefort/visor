import Foundation

public struct NeedDismissal: Decodable, Sendable, Hashable, Identifiable {
  public let key: String
  public let kind: String
  public let title: String
  public let lead: String
  public let reference: String?
  public let status: String
  let until: String?
  let mark: String?

  public var id: String { key }

  public var need: NeedKind { NeedKind(rawValue: kind) ?? .other }

  public var needMark: NeedMark? { mark.flatMap(NeedMark.init) }

  public func shownStatus(in timeZone: TimeZone = .current) -> String {
    guard let until, let date = ISO8601.date(until) else { return status }

    var style = Date.FormatStyle(timeZone: timeZone).month(.abbreviated).day()

    style.locale = Locale(identifier: "en_US")

    return "\(status) \(date.formatted(style))"
  }
}
