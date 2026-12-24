import Foundation
import Testing

@testable import VisorKit

struct MediaQuestionsTests {
  private let site = "https://meet.example/"

  private func request(
    _ id: UInt32 = 1, _ origin: String = "https://meet.example/", page: String? = nil, permissions: UInt32 = 1
  ) throws -> MediaRequest {
    try #require(MediaRequest(id: id, origin: origin, page: page ?? origin, permissions: permissions))
  }

  @Test(arguments: [
    ("https://meet.example/room?a=1", "meet.example"), ("https://meet.example:443/", "meet.example"),
    ("https://meet.example:8443/", "meet.example:8443"), ("http://localhost:3000/", "localhost:3000"),
    ("http://app.localhost/", "app.localhost"), ("http://127.0.0.1:5173/", "127.0.0.1:5173"),
    ("http://[::1]:5173/", "[::1]:5173"), ("https://xn--pple-43d.example/", "xn--pple-43d.example"),
  ])
  func secureSitesAndThisComputerMayAsk(address: String, name: String) {
    #expect(PageOrigin(address)?.name == name)
  }

  @Test(arguments: [
    "http://meet.example/", "http://192.168.1.4:3000/", "http://localhost.example/", "http://notlocalhost/",
    "file:///tmp/a.html", "chrome-extension://abc/", "data:text/html,hi", "about:blank", "null", "",
  ])
  func everythingElseIsRefusedWithoutAsking(address: String) {
    #expect(PageOrigin(address) == nil)
    #expect(MediaRequest(id: 1, origin: address, page: site, permissions: 1) == nil)
    #expect(MediaRequest(id: 1, origin: site, page: address, permissions: 1) == nil)
  }

  @Test(arguments: [0, 4, 5, 8, 11] as [UInt32]) func recordingTheScreenIsRefused(permissions: UInt32) {
    #expect(MediaRequest(id: 1, origin: site, page: site, permissions: permissions) == nil)
  }

  @Test func theQuestionNamesTheSiteThatAsks() throws {
    let both = try request(permissions: 3)
    let framed = try request(1, "https://video.example/", page: site)

    #expect(both.line(for: both.devices) == "meet.example wants to use your camera and microphone.")
    #expect(
      framed.line(for: framed.devices) == "video.example, shown inside meet.example, wants to use your microphone.")
  }

  @Test func anAnswerIsForOneSchemeHostAndPort() throws {
    var answers = MediaAnswers()
    var questions = MediaQuestions()

    answers.remember(true, [.microphone], for: try request().origin)

    #expect(questions.ask(try request(), by: answers) == true)
    #expect(questions.ask(try request(2, "https://meet.example:8443/"), by: answers) == nil)
    #expect(questions.ask(try request(3, "https://other.meet.example/"), by: answers) == nil)
    #expect(questions.ask(try request(4, "https://video.example/", page: site), by: answers) == nil)
  }

  @Test func onlyWhatHasNoAnswerIsAsked() throws {
    var answers = MediaAnswers()
    var questions = MediaQuestions()

    answers.remember(true, [.microphone], for: try request().origin)

    #expect(questions.ask(try request(permissions: 3), by: answers) == nil)
    #expect(questions.shown(by: answers)?.devices == [.camera])

    answers.remember(false, [.camera], for: try request().origin)

    #expect(questions.settle(by: answers).map(\.allowed) == [false])
    #expect(questions.shown(by: answers) == nil)
  }

  @Test func oneAnswerSettlesEveryRequestOfThatSite() throws {
    var answers = MediaAnswers()
    var questions = MediaQuestions()

    #expect(questions.ask(try request(1), by: answers) == nil)
    #expect(questions.ask(try request(2, "https://video.example/", page: site), by: answers) == nil)
    #expect(questions.ask(try request(3), by: answers) == nil)

    answers.remember(true, [.microphone], for: try request().origin)

    #expect(questions.settle(by: answers).map(\.request.id) == [1, 3])
    #expect(questions.shown(by: answers)?.request.id == 2)
  }

  @Test func notNowLastsUntilTheNextVisit() throws {
    let answers = MediaAnswers()
    var questions = MediaQuestions()

    #expect(questions.ask(try request(1), by: answers) == nil)
    #expect(questions.notNow().map(\.id) == [1])
    #expect(questions.ask(try request(2), by: answers) == false)

    questions = MediaQuestions()

    #expect(questions.ask(try request(3), by: answers) == nil)
  }

  @Test func aRequestThePageGaveUpIsNoLongerAsked() throws {
    let answers = MediaAnswers()
    var questions = MediaQuestions()

    #expect(questions.ask(try request(1), by: answers) == nil)
    questions.over(1)

    #expect(questions.shown(by: answers) == nil)
  }

  @Test func answersOutliveARestartUntilForgotten() throws {
    var answers = MediaAnswers()
    let origin = try request().origin

    answers.remember(true, [.microphone], for: origin)
    answers.remember(false, [.camera], for: origin)

    var kept = try JSONDecoder().decode(MediaAnswers.self, from: JSONEncoder().encode(answers))

    #expect(kept[origin] == [.microphone: true, .camera: false])
    #expect(kept.allowed(origin) == [.microphone])

    kept.forget(origin)

    #expect(kept == MediaAnswers())
  }
}
