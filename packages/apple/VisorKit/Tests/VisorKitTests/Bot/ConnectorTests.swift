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

private func settings(_ saved: String) throws -> Connector.Settings {
  let json = #"{"connection":{"state":"on","text":"Connected"},"# + saved.dropFirst()

  return try JSONDecoder().decode(Connector.Settings.self, from: Data(json.utf8))
}

@Test func aSavedSecretIsNeitherShownNorSentUntilTyped() throws {
  let saved = try settings(#"{"url":"http://photos.test","keySet":true}"#)
  var draft = Connector.Draft(.immich, saved)

  #expect(draft.text == ["url": "http://photos.test", "key": ""])
  #expect(Connector.immich.changes(draft, from: saved) == 0)
  #expect(Connector.immich.update(draft) == ["url": .string("http://photos.test")])

  draft.text["key"] = " typed "

  #expect(Connector.immich.changes(draft, from: saved) == 1)
  #expect(Connector.immich.update(draft)["key"] == .string("typed"))
}

@Test func aVaultPasswordKeepsItsSpacesAndAClearedCollectionIsSent() throws {
  var draft = Connector.Draft(.vault, try settings(#"{"url":"http://vault.test","collection":"Agents"}"#))

  draft.text["password"] = " two words "
  draft.text["collection"] = ""

  let update = Connector.vault.update(draft)

  #expect(update["password"] == .string(" two words "))
  #expect(update["collection"] == .string(""))
  #expect(update["clientSecret"] == nil)
}

@Test func disconnectingDropsOnlyWhatThatServiceKeeps() throws {
  var discord = Connector.Draft(.discord, try settings(#"{"tokenSet":true,"homeChannel":"general"}"#))
  var immich = Connector.Draft(.immich, try settings(#"{"url":"http://photos.test","keySet":true}"#))

  discord.text["token"] = "typed"
  discord.removing = true
  immich.removing = true

  #expect(Connector.discord.update(discord) == ["homeChannel": .string("general"), "removeToken": .bool(true)])
  #expect(Connector.immich.update(immich) == ["remove": .bool(true)])
}

@Test(arguments: Connector.allCases)
func everyConnectorAndItsFieldsHaveWords(_ connector: Connector) {
  #expect(!connector.about.isEmpty && !connector.about.contains("{"))

  for field in connector.fields { #expect(!connector.words(field).note.isEmpty, "\(field.key)") }
}
