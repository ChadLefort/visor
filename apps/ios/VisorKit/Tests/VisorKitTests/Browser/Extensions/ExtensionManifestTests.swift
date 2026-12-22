import Foundation
import Testing

@testable import VisorKit

struct ExtensionManifestTests {
  private func manifest(_ json: String) throws -> ExtensionManifest {
    try JSONDecoder().decode(ExtensionManifest.self, from: Data(json.utf8))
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
       "fill":{"suggested_key":{"default":"Ctrl+Shift+L","mac":"MacCtrl+Alt+Period"}},
       "lock":{"description":"No key"},"plain":{"suggested_key":"Alt+N"}}}
      """)

    #expect(
      read.shortcuts == [
        ExtensionShortcut(command: "_execute_action", chord: KeyChord(mod: true, shift: true, key: "y")),
        ExtensionShortcut(command: "fill", chord: KeyChord(ctrl: true, alt: true, key: ".")),
        ExtensionShortcut(command: "plain", chord: KeyChord(alt: true, key: "n")),
      ])
    #expect(read.shortcuts.first?.pressesButton == true)
  }
}
