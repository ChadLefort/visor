import Testing

@testable import VisorKit

private struct ServerTextCases: Decodable {
  struct Uptime: Decodable {
    let seconds: Double
    let text: String
  }

  struct Status: Decodable {
    let status: String
    let uptime: Double?
    let text: String
  }

  struct Tone: Decodable {
    let percent: Double
    let tone: String
  }

  let uptime: [Uptime]
  let status: [Status]
  let tone: [Tone]
}

@Test func readsServersLikeTypeScript() throws {
  let cases = try sharedFixture(
    "packages/shared/src/integrations/beszel-format.fixtures.json", as: ServerTextCases.self)

  try #require(!cases.uptime.isEmpty && !cases.status.isEmpty && !cases.tone.isEmpty)

  for item in cases.uptime { #expect(ServerText.uptime(item.seconds) == item.text, "\(item.seconds)") }

  for item in cases.status {
    let status = try #require(ServerStatus(rawValue: item.status))

    #expect(ServerText.status(status, uptime: item.uptime) == item.text, "\(item.status)")
  }

  for item in cases.tone { #expect(ServerText.tone(item.percent).rawValue == item.tone, "\(item.percent)") }
}
