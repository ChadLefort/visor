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
  #expect(!Connector.immich.canSave(draft, over: saved))
  #expect(Connector.immich.update(draft) == ["url": .string("http://photos.test")])

  draft.text["key"] = " typed "

  #expect(Connector.immich.canSave(draft, over: saved))
  #expect(Connector.immich.update(draft)["key"] == .string("typed"))
}

@Test func aNewAddressAsksForTheSecretAgain() throws {
  let saved = try settings(#"{"url":"http://photos.test","keySet":true}"#)
  var draft = Connector.Draft(.immich, saved)

  draft.text["url"] = "http://photos.test/albums"

  #expect(Connector.immich.canSave(draft, over: saved))

  draft.text["url"] = "http://pictures.test"

  #expect(Connector.immich.missing(draft, from: saved)?.key == "key")

  draft.text["key"] = "typed"

  #expect(Connector.immich.canSave(draft, over: saved))
}

@Test func aFailedConnectionCanBeTriedAgainAsItIs() throws {
  let failed = { (saved: String) in
    let json = #"{"connection":{"state":"error","text":"Didn't connect"},"# + saved

    return try JSONDecoder().decode(Connector.Settings.self, from: Data(json.utf8))
  }
  let discord = try failed(#""tokenSet":true}"#)
  let google = try failed(#""credentialsSet":true}"#)

  #expect(Connector.discord.canSave(Connector.Draft(.discord, discord), over: discord))
  #expect(!Connector.google.canSave(Connector.Draft(.google, google), over: google))
}

@Test func aLoginSavesOnceEverythingItNeedsIsTyped() throws {
  let unset = try settings(#"{"tokenSet":false}"#)
  var draft = Connector.Draft(.discord, unset)

  draft.text["homeChannel"] = "general"

  #expect(Connector.discord.missing(draft, from: unset)?.key == "token")
  #expect(!Connector.discord.canSave(draft, over: unset))

  draft.text["token"] = "typed"

  #expect(Connector.discord.canSave(draft, over: unset))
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

@Test func disconnectingHomeAssistantKeepsItsAddress() throws {
  let saved = try settings(#"{"url":"http://home.test","tokenSet":true}"#)

  #expect(
    Connector.homeAssistant.removal(saved) == ["url": .string("http://home.test"), "removeToken": .bool(true)])
}

@Test func aRowShowsItsAccountOnlyWhileItWorks() throws {
  let row = { (state: String) in
    let json = #"{"connection":{"state":"\#(state)","text":"Said","account":"rat@example.com"},"facts":["gmail"]}"#

    return Connector.google.line(try JSONDecoder().decode(Connector.Settings.self, from: Data(json.utf8)))
  }

  #expect(try row("on") == "rat@example.com · gmail")
  #expect(try row("error") == Connector.google.pitch)
}

@Test(arguments: Connector.allCases)
func everyConnectorAndItsFieldsHaveWords(_ connector: Connector) {
  #expect(!connector.name.isEmpty && !connector.pitch.isEmpty)
  #expect(!connector.about.isEmpty && !connector.about.contains("{"))

  for field in connector.fields { #expect(!connector.words(field).note.isEmpty, "\(field.key)") }
}
