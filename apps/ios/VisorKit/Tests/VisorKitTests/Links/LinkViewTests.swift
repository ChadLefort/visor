import Foundation
import Testing

@testable import VisorKit

private let group = #"""
  {"linked":true,"self":"https://cake.example.com","members":[
  {"url":"https://cake.example.com","name":"Cake"},
  {"url":"https://m3.example.com","name":"Mac M3"},
  {"url":"https://m1.example.com","name":"Mac M1"}]}
  """#

@Test func theOtherVisorsKeepTheGroupsOrderAndTakeInHomeWhileALinkedOneShows() throws {
  let link = try JSONDecoder().decode(LinkView.self, from: Data(group.utf8))

  #expect(link.others(besides: nil).map(\.name) == ["Mac M3", "Mac M1"])
  #expect(link.others(besides: "https://m1.example.com").map(\.name) == ["Cake", "Mac M3"])
  #expect(link.others.map(\.name) == ["Mac M3", "Mac M1"])
}
