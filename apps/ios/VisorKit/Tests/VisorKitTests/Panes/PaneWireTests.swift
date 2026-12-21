import CoreGraphics
import Foundation
import Testing

@testable import VisorKit

struct PaneWireTests {
  private struct Fixtures: Decodable {
    struct Sent: Decodable {
      let id: String
      let command: PaneCommand
    }

    let commands: [Sent]
    let layouts: [PanesAnswer]
    let refusals: [[String: String]]
  }

  private let fixtures: Fixtures

  init() throws { fixtures = try sharedFixture("packages/shared/src/panes/window-panes.fixtures.json") }

  @Test func theActionsAndContentsAreTheServers() {
    #expect(PaneCommand.Action.allCases.map(\.rawValue) == PaneHostRules.shared.actions)
    #expect(PaneCommand.Content.allCases.map(\.rawValue) == PaneHostRules.shared.contents)
    #expect(PanesAnswer.Pane.Kind.allCases.map(\.rawValue) == PaneHostRules.shared.kinds)
  }

  @Test func everyCommandTheServerSendsDecodes() throws {
    #expect(fixtures.commands.allSatisfy { UUID(uuidString: $0.id) != nil })
    #expect(Set(fixtures.commands.map(\.command.action)) == Set(PaneCommand.Action.allCases))
    #expect(Set(fixtures.commands.compactMap(\.command.content)) == Set(PaneCommand.Content.allCases))

    let opened = try #require(fixtures.commands.first { $0.command.content == .conversation }?.command)

    #expect(opened.conversation == "TEST-428")
    #expect(opened.direction == .replace)
    #expect(opened.focus == true)
  }

  @Test func aCommandIsReadFromItsStreamEvent() throws {
    let data =
      #"{"id":"4f0c6f4e-2b53-4f0e-9c56-3d0a5f0f7a11","expiresAt":2000,"command":{"action":"focus","pane":"1b2c3d4e"}}"#
    let sent = try #require(SentPaneCommand(ServerSentEvent(event: "command", data: data)))

    #expect(sent.id == "4f0c6f4e-2b53-4f0e-9c56-3d0a5f0f7a11")
    #expect(sent.command.action == .focus)
    #expect(sent.command.pane == PaneID("1b2c3d4e"))
    #expect(!sent.lapsed(at: Date(timeIntervalSince1970: 1)))
    #expect(sent.lapsed(at: Date(timeIntervalSince1970: 3)))
    #expect(SentPaneCommand(ServerSentEvent(event: "ping", data: data)) == nil)
    #expect(SentPaneCommand(ServerSentEvent(event: "command", data: #"{"id":"x","command":{"action":"tile"}}"#)) == nil)
  }

  @Test func aLayoutEncodesAsTheServerReadsIt() throws {
    for layout in fixtures.layouts {
      let sent = try JSONEncoder().encode(PaneOutcome.layout(layout))

      #expect(try JSONDecoder().decode(PanesAnswer.self, from: sent) == layout)
    }
  }

  @Test func aRefusalEncodesAsItsMessageAlone() throws {
    for refusal in fixtures.refusals {
      let sent = try JSONEncoder().encode(PaneOutcome.refused(try #require(refusal["error"])))

      #expect(try JSONDecoder().decode([String: String].self, from: sent) == refusal)
    }
  }

  @Test func framesAreSharesOfThePanesRoom() {
    let room = CGRect(x: 0, y: 0, width: 1348, height: 816)
    let frame = PanesAnswer.Frame(CGRect(x: 768, y: 368, width: 580, height: 448), in: room)

    #expect(
      frame
        == PanesAnswer.Frame(
          CGRect(x: 0.57, y: 0.451, width: 0.43, height: 0.549), in: CGRect(x: 0, y: 0, width: 1, height: 1)))
    #expect(PanesAnswer.Frame(CGRect(x: 0, y: 0, width: 10, height: 10), in: .zero).width == 0)
  }

  @Test func titlesAreCutAndAPagesAddressLosesItsQuery() throws {
    let long = String(repeating: "a", count: 500)
    let pane = PanesAnswer.Pane(
      id: PaneID("0a1b2c3d"), number: 1, kind: .page, title: long, detail: long,
      frame: PanesAnswer.Frame(.zero, in: .zero), focused: true, maximized: false, floating: false)

    #expect(pane.title.count == PaneHostRules.shared.textLength)
    #expect(pane.detail?.count == PaneHostRules.shared.textLength)

    let url = try #require(URL(string: "https://owner:secret@example.com/docs/page?token=abc#part"))

    #expect(PanesAnswer.address(url) == "https://example.com/docs/page")
  }
}
