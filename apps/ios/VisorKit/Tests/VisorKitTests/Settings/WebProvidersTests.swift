import Foundation
import Testing

@testable import VisorKit

private func keys(_ json: String) throws -> WebKeys {
  try JSONDecoder().decode(WebKeysAnswer.self, from: Data(json.utf8)).keys
}

@Test func saysWhichWebKeysTheMacHas() throws {
  let found = try keys(#"{"tools":[],"webKeys":{"brave":true,"firecrawl":false}}"#)

  #expect(found.status == "Brave key found. Firecrawl key missing.")
}

@Test func saysNothingAboutKeysAnOlderVisorDoesNotSend() throws {
  #expect(try keys(#"{"tools":[]}"#).status.isEmpty)
}

@Test func namesAnUnsetProviderAutomatic() {
  #expect(WebProviders.search.label(nil) == WebProviders.automatic)
  #expect(WebProviders.fetch.label("direct") == "Direct")
}
