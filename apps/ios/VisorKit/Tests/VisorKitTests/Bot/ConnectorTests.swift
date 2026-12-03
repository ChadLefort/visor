import Foundation
import Testing

@testable import VisorKit

private func state(_ connector: Connector, _ json: String) throws -> Connector.State {
  connector.state(try JSONDecoder().decode(Connector.Settings.self, from: Data(json.utf8)))
}

@Test func googleNamesTheAccountAndItsServices() throws {
  let signedIn = try state(
    .google,
    #"{"credentialsSet":true,"status":{"connected":true,"account":"agent@example.com","#
      + #""scopes":["gmail.modify","calendar","gmail.send","drive"]}}"#)

  #expect(signedIn.text == "Signed in as agent@example.com" && signedIn.fact == "gmail, calendar, drive")
  #expect(try state(.google, #"{"credentialsSet":false}"#).text == "Not set up")
  #expect(
    try state(.google, #"{"credentialsSet":true,"status":{"connected":false,"error":"Expired"}}"#).problem == "Expired")
}

@Test func immichIsSetUpOnlyWithItsKey() throws {
  #expect(try state(.immich, #"{"keySet":false,"status":{"connected":true}}"#).text == "Not set up")
  #expect(try state(.immich, #"{"keySet":true,"status":{"connected":true,"albums":1}}"#).fact == "1 album")
  #expect(try state(.immich, #"{"keySet":true,"status":{"connected":false}}"#).text == "Can't reach it")
}

@Test func vaultNeedsItsWholeKeyAndPasswordBeforeItCanUnlock() throws {
  let half = #"{"clientId":"user.1","secretSet":true,"passwordSet":false,"status":{"connected":false}}"#
  let whole = #"{"clientId":"user.1","secretSet":true,"passwordSet":true,"status":{"connected":false}}"#

  #expect(try state(.vault, half).text == "Not set up")
  #expect(try state(.vault, whole).text == "Can't unlock it")
}
