import Foundation
import Testing

@testable import VisorKit

private let group = #"""
  {"linked":true,"self":"https://cake.example.com","members":[
  {"url":"https://cake.example.com","name":"Cake"},
  {"url":"https://m3.example.com","name":"Mac M3"},
  {"url":"https://m1.example.com","name":"Mac M1"}]}
  """#

@Test func readsTheLinkedGroupAndWhatsOnThere() throws {
  let view = try JSONDecoder().decode(
    LinkView.self,
    from: Data(
      ##"{"linked":true,"self":"https://chell.aperture.example","master":"https://chell.aperture.example","members":[{"url":"https://chell.aperture.example","name":"Visor"},{"url":"https://glados.aperture.example","name":"GLaDOS","color":"#ff8800"}],"sync":{"todos":false,"calendar":false}}"##
        .utf8))

  #expect(view.others.map(\.name) == ["GLaDOS"])

  let now = try JSONDecoder().decode(
    [LinkedNow].self,
    from: Data(
      #"[{"instance":{"url":"https://glados.aperture.example","name":"GLaDOS"},"items":[{"key":"TEST-9","summary":"Audit the migrations","status":"approval","updatedAt":"2026-11-20T10:00:00Z","origin":"someday"}]},{"instance":{"url":"https://wheatley.aperture.example","name":"Wheatley"},"items":[],"error":"Wheatley is busy."}]"#
        .utf8))

  #expect(now.first?.items.first?.status == .approval)
  #expect(now.last?.error == "Wheatley is busy.")
  #expect(try JSONDecoder().decode(LinkView.self, from: Data(#"{"linked":false}"#.utf8)).members.isEmpty)
}

@Test func theOtherVisorsKeepTheGroupsOrderAndTakeInHomeWhileALinkedOneShows() throws {
  let link = try JSONDecoder().decode(LinkView.self, from: Data(group.utf8))

  #expect(link.others(besides: nil).map(\.name) == ["Mac M3", "Mac M1"])
  #expect(link.others(besides: "https://m1.example.com").map(\.name) == ["Cake", "Mac M3"])
  #expect(link.others.map(\.name) == ["Mac M3", "Mac M1"])
}

@Test func theShownVisorIsNamedOnlyWhenThereIsAnotherToTellItFrom() throws {
  let link = try JSONDecoder().decode(LinkView.self, from: Data(group.utf8))
  let alone = try JSONDecoder().decode(
    LinkView.self,
    from: Data(
      #"{"linked":true,"self":"https://cake.example.com","members":[{"url":"https://cake.example.com","name":"Cake"}]}"#
        .utf8))

  #expect(link.shown(viewing: nil)?.name == "Cake")
  #expect(link.shown(viewing: LinkMember(url: "https://m3.example.com", name: "Old M3"))?.name == "Mac M3")
  #expect(try JSONDecoder().decode(LinkView.self, from: Data(#"{"linked":false}"#.utf8)).shown(viewing: nil) == nil)
  #expect(alone.shown(viewing: nil) == nil)
}

private struct OfferedMentions: Decodable {
  struct Offered: Decodable, Equatable {
    let name: String
    let place: String
  }

  let view: LinkView
  let inVm: Bool
  let offered: [Offered]
}

@Test func mentionsOfferLinkedMachinesAndVmsButNothingInsideOne() throws {
  let cases = try sharedFixture(
    "packages/shared/src/composer/mention-instances.fixtures.json", as: [OfferedMentions].self)

  for each in cases {
    #expect(
      each.view.mentioned(inVm: each.inVm).map { OfferedMentions.Offered(name: $0.name, place: $0.place) }
        == each.offered)
  }
}
