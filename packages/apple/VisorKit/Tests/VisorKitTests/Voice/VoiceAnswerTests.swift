import Foundation
import Testing

@testable import VisorKit

extension StubbedNetworkTests {
  @Test func aSpokenQuestionWaitsForAsLongAsTheServerWorksOnIt() async throws {
    let (heard, hearing) = AsyncStream<TimeInterval>.makeStream()

    StubProtocol.handler = { request in
      hearing.yield(request.timeoutInterval)

      return (200, ["Content-Type": "application/json"], #"{"speech":"The cake is a lie.","listen":false}"#)
    }
    defer { StubProtocol.handler = nil }

    let client = VisorClient(
      server: Server(origin: try #require(URL(string: "https://glados.aperture.example"))), cookie: nil,
      configuration: stubConfiguration())
    let answer = try await client.answerVoice("Is the cake real?")
    var iterator = heard.makeAsyncIterator()

    #expect(try #require(await iterator.next()) > Contract.shared.voiceReplyMs / 1000)
    #expect(answer.speech == "The cake is a lie.")
  }
}
