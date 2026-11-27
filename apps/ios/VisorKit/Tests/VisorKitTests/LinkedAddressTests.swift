import Foundation
import Testing

@testable import VisorKit

@Test func aRelayedLinkFindsTheInstanceByHostAndPort() throws {
  let json = #"""
    {"linked":true,"self":"https://one.example:3142","members":[
      {"url":"https://one.example:3142","name":"Here"},
      {"url":"https://one.example:4142","name":"Beside"},
      {"url":"https://two.example","name":"Studio"}]}
    """#
  let link = try JSONDecoder().decode(LinkView.self, from: Data(json.utf8))

  #expect(link.member(at: try #require(URL(string: "https://one.example:3142/rex/s1/b1")))?.name == "Here")
  #expect(link.member(at: try #require(URL(string: "https://one.example:4142/chat/TEST-1")))?.name == "Beside")
  #expect(link.member(at: try #require(URL(string: "https://two.example:443/rex/s1/b1")))?.name == "Studio")
  #expect(link.member(at: try #require(URL(string: "https://two.example/chat/TEST-1")))?.name == "Studio")
  #expect(link.member(at: try #require(URL(string: "https://one.example:5142/chat/TEST-1"))) == nil)
  #expect(link.member(at: try #require(URL(string: "http://two.example:443/chat/TEST-1"))) == nil)
  #expect(link.member(at: try #require(URL(string: "http://two.example/chat/TEST-1"))) == nil)
  #expect(link.member(at: try #require(URL(string: "https://other.example/chat/TEST-1"))) == nil)
}
