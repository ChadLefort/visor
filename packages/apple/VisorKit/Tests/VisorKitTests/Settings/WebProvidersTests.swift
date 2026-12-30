import Foundation
import Testing

@testable import VisorKit

@Test func saysWhichWebKeysTheMacHas() throws {
  let found = try decoded(#"{"tools":[],"webKeys":{"brave":true,"firecrawl":false}}"#, as: WebKeys.self)

  #expect(found.status == "Brave key found. Firecrawl key missing.")
}

@Test func namesAnUnsetProviderAutomatic() {
  #expect(WebProviders.search.label(nil) == WebProviders.automatic)
  #expect(WebProviders.fetch.label("direct") == "Direct")
}
