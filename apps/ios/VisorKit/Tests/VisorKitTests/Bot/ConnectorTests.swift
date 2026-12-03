import Foundation
import Testing

@testable import VisorKit

@Test func aConnectorShowsWhatTheServerSaysOfIt() throws {
  let json =
    #"{"status":{"connected":false,"error":"Expired"},"connection":{"state":"error","text":"Can't sign in"},"#
    + #""facts":["gmail, calendar"]}"#
  let state = Connector.state(try JSONDecoder().decode(Connector.Settings.self, from: Data(json.utf8)))

  #expect(state == Connector.State(text: "Can't sign in", fact: "gmail, calendar", problem: "Expired"))
}
