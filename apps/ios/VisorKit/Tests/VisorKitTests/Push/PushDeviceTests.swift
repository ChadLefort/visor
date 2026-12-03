import Testing

@testable import VisorKit

struct PushDeviceTests {
  @Test func idMatchesTheServers() {
    #expect(
      PushDevice.id(token: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90") == "79175e70eb223687")
  }
}
