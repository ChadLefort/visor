public struct CronTemplate: Decodable, Sendable, Hashable, Identifiable {
  public let name: String
  public let prompt: String
  public let summary: String
  let schedule: JSONValue

  public var id: String { name }

  public static var all: [CronTemplate] { Contract.shared.crons.templates }
}
