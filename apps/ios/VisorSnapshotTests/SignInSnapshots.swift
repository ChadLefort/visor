import SwiftUI
import Testing
import VisorKit

@testable import Visor

extension Snapshots {
  @Test func signIn() throws {
    let app = try FixtureVisor.idleApp()
    let lab = try #require(
      NearbyVisor(
        service: "Lab Mac",
        txt: [
          "id": "4f1c2a9e7b3d5a60", "v": "1", "url": "https://visor-lab.local:3141", "name": "Lab Mac",
          "color": "#4ec9b0", "icon": "laptop",
        ]))

    try assertLook(SignInView(nearby: NearbyBrowser(showing: [lab])).environment(app), named: "sign-in")
  }
}
