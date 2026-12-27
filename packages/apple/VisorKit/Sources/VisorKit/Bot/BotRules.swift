struct BotRules: Decodable, Sendable {
  let places: [String: String]
  let connectors: [Connector.Group]
  let homeLab: [Connector]
  let settings: [String: String]
  let noConnectors: NoConnectorWords
  let connectingPollMs: Int
  let marks: [BotMark.Words]
  let slotMinutes: Int
  let heartbeatRow: String
}
