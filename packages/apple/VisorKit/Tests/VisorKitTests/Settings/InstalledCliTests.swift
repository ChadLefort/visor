import Foundation
import Testing

@testable import VisorKit

private func cli(_ capabilities: String) throws -> InstalledCli {
  let json = #"{"inUse":{"source":"bundled"},"capabilities":\#(capabilities)}"#

  return try JSONDecoder().decode(InstalledCli.self, from: Data(json.utf8))
}

@Test func saysWhyTheCliOffersNothing() throws {
  #expect(
    try cli(#"{"status":"missing"}"#).problem
      == "It didn't answer visor capabilities, so none of its extras appear.")
  #expect(
    try cli(#"{"status":"unsupported","version":7}"#).problem
      == "It answers capabilities version 7, and this Visor reads version 1, so none of its extras appear until one of them is updated."
  )
  #expect(try cli(#"{"status":"ready","cli":{"id":"default","version":"1.2.0"},"capabilities":[]}"#).problem == nil)
}

@Test func namesTheCli() throws {
  #expect(try cli(#"{"status":"missing"}"#).name == "Visor CLI")
  #expect(try cli(#"{"status":"ready","cli":{"id":"default","version":"1.2.0"}}"#).name == "Visor")
  #expect(try cli(#"{"status":"ready","cli":{"id":"aperture","version":"1.2.0"}}"#).name == "Aperture")
}
