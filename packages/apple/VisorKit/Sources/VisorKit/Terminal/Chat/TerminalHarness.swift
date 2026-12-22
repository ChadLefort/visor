import Foundation

public struct TerminalHarness: Decodable, Sendable, Equatable, Identifiable {
  public let id: String
  public let mark: String
  public let name: String

  private enum CodingKeys: String, CodingKey {
    case id = "harness"
    case mark, name
  }
}

extension TerminalHarness {
  public init?(_ pane: RexSessions.Pane) {
    guard let harness = pane.chatHarness else { return nil }

    let terminal = Contract.shared.terminal
    let name = zip(terminal.chatHarnesses, terminal.chatHarnessNames).first { $0.0 == harness }?.1

    self.init(id: harness, mark: AgentCLI.mark(of: pane.program) ?? harness, name: name ?? harness)
  }
}

public struct TerminalHarnessNotice: Decodable, Sendable, Equatable {
  public let terminalId: String
  public let harness: TerminalHarness?

  private enum CodingKeys: String, CodingKey { case terminalId, status }
  private enum StatusKeys: String, CodingKey { case harness }

  public init?(_ event: ServerSentEvent) {
    guard event.kind == .terminalHarness,
      let notice = try? VisorClient.decoder.decode(Self.self, from: Data(event.data.utf8))
    else { return nil }

    self = notice
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    let status = try container.nestedContainer(keyedBy: StatusKeys.self, forKey: .status)

    terminalId = try container.decode(String.self, forKey: .terminalId)
    harness =
      try status.decodeNil(forKey: .harness) ? nil : container.decode(TerminalHarness.self, forKey: .status)
  }
}
