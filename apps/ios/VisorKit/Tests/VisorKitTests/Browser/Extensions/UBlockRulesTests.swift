import Foundation
import Testing

@testable import VisorKit

struct UBlockRulesTests {
  @Test(arguments: [
    "http://localhost/", "https://localhost:5173/a", "http://shop.localhost:3000/", "http://studio.local/",
    "http://127.0.0.1:3141/", "http://127.8.0.1/", "http://[::1]:5173/", "http://10.0.0.5/", "http://172.16.0.1/",
    "http://172.31.255.1:8080/x", "http://192.168.1.10/", "HTTP://LOCALHOST/",
  ])
  func leavesLocalAddressesAlone(_ address: String) throws {
    #expect(UBlockRules.isLocal(try #require(URL(string: address))))
  }

  @Test(arguments: [
    "https://example.test/", "https://10.0.0.5.evil.test/", "https://localhost.evil.test/", "http://172.15.0.1/",
    "http://172.32.0.1/", "http://192.169.1.1/", "http://11.0.0.1/", "https://evil.test/http://localhost/",
    "https://evil.test/a.local/", "https://notlocalhost/", "https://127.0.0.1.evil.test:80/",
  ])
  func filtersEverythingElse(_ address: String) throws {
    #expect(!UBlockRules.isLocal(try #require(URL(string: address))))
  }

  @Test(arguments: [
    ("shop.test", true), ("www.shop.test", true), ("shop.test.evil", false), ("myshop.test", false), ("test", false),
  ])
  func aSiteTurnedOffTakesItsSubdomainsWithIt(_ host: String, _ off: Bool) throws {
    let sites = try JSONDecoder().decode(
      UBlockSites.self, from: Data(#"{"none":["shop.test"],"basic":[],"optimal":["all-urls"],"complete":[]}"#.utf8))

    #expect(sites.isOff(on: host) == off)
  }
}
