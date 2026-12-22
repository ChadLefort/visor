import Foundation
import Testing

@testable import VisorKit

struct ExtensionQuestionTests {
  private func manifest(_ json: String) throws -> ExtensionManifest {
    try ExtensionManifest(json: Data(#"{"name":"Fixture","version":"1",\#(json)}"#.utf8))
  }

  private func access(_ permissions: [String], _ sites: [String] = []) -> ExtensionAccess {
    ExtensionAccess(permissions: permissions, sites: sites)
  }

  @Test func accessToEverySiteCoversBrowsingHistory() {
    #expect(
      access(["tabs", "webNavigation", "storage", "clipboardWrite"], ["<all_urls>"]).list == [
        "Read and change all your data on all websites", "Modify data you copy and paste",
      ])
    #expect(access(["tabs"]).list == ["Read your browsing history"])
    #expect(access(["debugger"]).list == ["Read and change all your data on all websites"])
  }

  @Test func afewSitesAreNamed() {
    #expect(
      access([], ["https://*.a.test/*", "https://a.test/x", "http://b.test/*"]).list == [
        "Read and change your data on a.test and b.test"
      ])
    #expect(access([], ["file:///*"]).list.isEmpty)
  }

  @Test func onlyWhatANewVersionAddsIsAskedAbout() {
    let old = access(["tabs"], ["https://*.a.test/*"])

    #expect(access(["tabs", "storage"], ["https://b.a.test/*"]).beyond(old).list.isEmpty)
    #expect(access(["tabs"], ["https://b.test/*"]).beyond(old).list == ["Read and change your data on b.test"])
    #expect(access(["history"], ["*://*/*"]).beyond(old).list.count == 2)
    #expect(access(["tabs"], ["https://b.test/*"]).beyond(access([], ["<all_urls>"])).list.isEmpty)
  }

  @Test func theQuestionSaysWhatIsDifferentHere() throws {
    let store = try manifest(#""permissions":["activeTab","contextMenus","nativeMessaging"]"#)
    let ours = try manifest(
      #""permissions":["activeTab","contextMenus","nativeMessaging"],"host_permissions":["<all_urls>"]"#)
    let question = ExtensionQuestion.adding(store, as: ours)

    #expect(question.contains("Read and change all your data on all websites"))
    #expect(question.contains("only when you click its button"))
    #expect(question.contains("Won't work in Visor: its right-click items and connection to other apps."))
  }

  @Test func aPlainExtensionGetsAPlainQuestion() throws {
    let plain = try manifest(#""permissions":["storage"]"#)

    #expect(ExtensionQuestion.adding(plain, as: plain) == "It asks for no access to your pages or data.")
  }
}
