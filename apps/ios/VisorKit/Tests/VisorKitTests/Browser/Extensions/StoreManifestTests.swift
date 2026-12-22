import Foundation
import Testing

@testable import VisorKit

struct StoreManifestTests {
  private func ours(_ store: String) throws -> JSONValue {
    let manifest = #"{"name":"Fixture","version":"1",\#(store)}"#

    return try JSONDecoder().decode(
      JSONValue.self, from: try StoreManifest.ours(Data(manifest.utf8), key: Data("key".utf8)))
  }

  @Test func theKeyKeepsItsID() throws { #expect(try ours(#""icons":{}"#)["key"]?.string == "a2V5") }

  @Test func oneThatReadsPagesOnAClickCanReadThemAll() throws {
    let read = try ours(#""permissions":["activeTab"],"host_permissions":["https://a.test/*"]"#)

    #expect(read["host_permissions"]?.array?.compactMap(\.string) == ["https://a.test/*", "<all_urls>"])
  }

  @Test(arguments: [#"["activeTab"],"host_permissions":["*://*/*"]"#, #"["storage"]"#])
  func othersGetNoMoreThanTheyAsk(permissions: String) throws {
    let read = try ours(#""permissions":"# + permissions)

    #expect(read["host_permissions"]?.array?.contains { $0.string == "<all_urls>" } != true)
  }

  @Test func oneThatNamesWhoMayMessageItHearsVisor() throws {
    let read = try ours(#""externally_connectable":{"ids":["aaaa"],"matches":["https://a.test/*"]}"#)
    let open = try ours(#""externally_connectable":{"ids":["*"]}"#)
    let onlySites = try ours(#""externally_connectable":{"matches":["https://a.test/*"]}"#)

    #expect(read["externally_connectable"]?["ids"]?.array?.compactMap(\.string) == ["aaaa", ExtensionScript.helperID])
    #expect(read["externally_connectable"]?["matches"]?.array?.count == 1)
    #expect(open["externally_connectable"]?["ids"]?.array?.count == 1)
    #expect(onlySites["externally_connectable"]?["ids"]?.array?.compactMap(\.string) == [ExtensionScript.helperID])
    #expect(try ours(#""icons":{}"#)["externally_connectable"] == nil)
  }

  @Test(arguments: [("split", "spanning"), ("not_allowed", "not_allowed")])
  func oneCopyServesTicketChatsToo(store: String, kept: String) throws {
    #expect(try ours(#""incognito":""# + store + #"""#)["incognito"]?.string == kept)
  }

  @Test func aManifestWithCommentsIsRead() throws {
    #expect(try ours("// from the maker\n\"icons\":{}")["version"]?.string == "1")
  }
}
