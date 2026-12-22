import Foundation
import Testing

@testable import VisorKit

struct StoreExtensionTests {
  @Test(arguments: [
    "https://chromewebstore.google.com/detail/ublock-origin-lite/ddkjiahejlhfcafbddmgiahcphecmpfh",
    " https://chromewebstore.google.com/detail/ddkjiahejlhfcafbddmgiahcphecmpfh?hl=nl&pli=1 ",
    "chromewebstore.google.com/detail/ublock-origin-lite/ddkjiahejlhfcafbddmgiahcphecmpfh/reviews",
    "https://chrome.google.com/webstore/detail/ublock-origin-lite/ddkjiahejlhfcafbddmgiahcphecmpfh",
    "ddkjiahejlhfcafbddmgiahcphecmpfh",
  ])
  func aStorePageNamesItsExtension(text: String) { #expect(StoreExtension.id(typed: text) == StoreExtension.ublock) }

  @Test(arguments: [
    "", "ublock", "https://chromewebstore.google.com/category/extensions",
    "https://example.com/detail/ublock-origin-lite/ddkjiahejlhfcafbddmgiahcphecmpfh",
    "https://chrome.google.com/detail/ddkjiahejlhfcafbddmgiahcphecmpfh", "ddkjiahejlhfcafbddmgiahcphecmpfz",
  ])
  func otherTextNamesNone(text: String) { #expect(StoreExtension.id(typed: text) == nil) }

  @Test func visorsOwnExtensionHasTheIDItsKeyGives() throws {
    let manifest = try JSONDecoder().decode(JSONValue.self, from: Data(ExtensionScript.helperManifest.utf8))
    let key = try #require(manifest["key"]?.string.flatMap { Data(base64Encoded: $0) })

    #expect(StoreExtension.id(of: key) == ExtensionScript.helperID)
  }

  @Test func theStoreSaysTheNewestVersions() throws {
    let answer = """
      <?xml version="1.0" encoding="UTF-8"?><gupdate xmlns="http://www.google.com/update2/response" protocol="2.0">
      <app appid="aaaa" status="ok"><updatecheck codebase="https://x.test/a.crx" status="ok" version="1.2"/></app>
      <app appid="bbbb" status="ok"><updatecheck status="noupdate"/></app>
      <app appid="cccc" status="error-unknownApplication"/></gupdate>
      """
    let found = try #require(URL(string: "https://x.test/a.crx"))

    #expect(StoreRelease.read(Data(answer.utf8)) == [StoreRelease(id: "aaaa", version: "1.2", address: found)])
    #expect(StoreRelease.read(Data("not xml".utf8)).isEmpty)
  }
}
