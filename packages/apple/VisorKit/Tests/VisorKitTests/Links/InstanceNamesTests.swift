import Foundation
import Testing

@testable import VisorKit

@Test func theStartNamesAnotherVisorAndLeavesThisMachinesAddressOut() throws {
  let suite = "InstanceNamesTests"
  let defaults = try #require(UserDefaults(suiteName: suite))

  defaults.removePersistentDomain(forName: suite)
  defer { defaults.removePersistentDomain(forName: suite) }

  let names = InstanceNames(defaults)
  let cake = try #require(Server.parse("https://cake.example.com"))
  let link = try JSONDecoder().decode(
    LinkView.self,
    from: Data(
      #"{"linked":true,"self":"https://visor.local:3141","members":[{"url":"https://visor.local:3141","name":"Cake"},{"url":"https://m3.example.com","name":"Mac M3"}]}"#
        .utf8))

  #expect(names.startCaption(for: cake) == "Connecting to cake.example.com")

  names.keep(link, from: cake)

  #expect(names.startCaption(for: cake) == "Connecting to Cake")
  #expect(names.startCaption(for: Server.parse("http://localhost:3141")) == "Starting Visor")
  #expect(names.startCaption(for: nil) == "Starting Visor")
}
