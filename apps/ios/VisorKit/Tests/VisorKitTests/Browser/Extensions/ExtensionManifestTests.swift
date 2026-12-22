import Foundation
import Testing

@testable import VisorKit

struct ExtensionManifestTests {
  private func manifest(_ json: String) throws -> ExtensionManifest {
    let named = json.replacing("{", with: #"{"name":"Fixture","version":"1","#, maxReplacements: 1)

    return try ExtensionManifest(json: Data(named.replacing(",}", with: "}").utf8))
  }

  @Test func theButtonHasItsPopupAndLargestIcon() throws {
    let read = try manifest(
      """
      {"action":{"default_popup":"popup.html","default_icon":{"16":"16.png","128":"128.png","48":"48.png"}},
       "icons":{"256":"store.png"},"background":{"service_worker":"sw.js"}}
      """)

    #expect(read.hasButton)
    #expect(read.hasWorker)
    #expect(read.popup == "popup.html")
    #expect(read.icon == "128.png")
  }

  @Test func anEmptyPopupIsAClickAndTheStoreIconStandsIn() throws {
    let read = try manifest(#"{"action":{"default_popup":""},"icons":{"128":"store.png"}}"#)

    #expect(read.hasButton)
    #expect(read.popup == nil)
    #expect(read.icon == "store.png")
    #expect(!(try manifest("{}").hasButton))
  }

  @Test func ctrlMeansCommandOnAMac() throws {
    let read = try manifest(
      """
      {"commands":{"_execute_action":{"suggested_key":{"default":"Ctrl+Shift+Y"}},
       "fill":{"description":"Fill in","suggested_key":{"default":"Ctrl+Shift+L","mac":"MacCtrl+Alt+Period"}},
       "lock":{"description":"No key"},"plain":{"suggested_key":"Alt+N"}}}
      """)

    #expect(
      read.shortcuts == [
        ExtensionShortcut(command: "_execute_action", about: nil, chord: KeyChord(mod: true, shift: true, key: "y")),
        ExtensionShortcut(command: "fill", about: "Fill in", chord: KeyChord(ctrl: true, alt: true, key: ".")),
        ExtensionShortcut(command: "plain", about: nil, chord: KeyChord(alt: true, key: "n")),
      ])
    #expect(read.shortcuts.first?.pressesButton == true)
  }

  @Test func whatAPaneHasNoPlaceForIsNamed() throws {
    let read = try manifest(
      """
      {"side_panel":{},"chrome_url_overrides":{"newtab":"tab.html"},"omnibox":{"keyword":"x"},
       "permissions":["contextMenus","nativeMessaging","storage"]}
      """)

    #expect(
      read.missing == [
        "side panel", "new tab page", "right-click items", "connection to other apps", "address bar keyword",
      ])
    #expect(try manifest("{}").missing.isEmpty)
  }
}
