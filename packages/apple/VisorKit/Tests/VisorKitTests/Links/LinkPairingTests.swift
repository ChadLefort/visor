import Foundation
import Testing

@testable import VisorKit

private struct PairingCases: Decodable {
  struct Side: Decodable {
    let name: String
    let url: String
  }

  struct Said: Decodable {
    let name: String
    let asked: Bool
    let toJoin: Bool?
    let state: String
    let title: String
    let body: String
    let code: String
  }

  struct Poll: Decodable {
    let name: String
    let outgoing: String?
    let incoming: [String]
    let every: Int
  }

  let side: Side
  let messages: [Said]
  let polls: [Poll]
}

private func cases() throws -> PairingCases {
  try sharedFixture("packages/shared/src/link/pairing.fixtures.json", as: PairingCases.self)
}

private func side(_ state: String, _ cases: PairingCases, toJoin: Bool = false) throws -> PairingSide {
  let json = """
    {"id": "a", "name": "\(cases.side.name)", "url": "\(cases.side.url)", "code": "482913", "state": "\(state)"\(
      toJoin ? #", "toJoin": true"# : "")}
    """

  return try JSONDecoder().decode(PairingSide.self, from: Data(json.utf8))
}

@Test func saysWhatTheWebSaysWhileLinking() throws {
  let cases = try cases()

  for item in cases.messages {
    let said = Pairing.message(
      try side(item.state, cases, toJoin: item.toJoin == true), asked: item.asked)

    #expect(said == Pairing.Message(title: item.title, body: item.body, code: item.code), "\(item.name)")
  }
}

@Test func asksMoreOftenWhileALinkIsGoing() throws {
  let cases = try cases()

  for item in cases.polls {
    let view = PairingView(
      outgoing: try item.outgoing.map { try side($0, cases) }, incoming: try item.incoming.map { try side($0, cases) })

    #expect(view.pollEvery == .milliseconds(item.every), "\(item.name)")
  }
}

@Test func showsAPairingCodeInTwoHalves() throws {
  #expect(try side("confirm", cases()).spacedCode == "482 913")
}
