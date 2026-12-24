import Testing

@testable import VisorKit

struct DownloadNameTests {
  @Test(arguments: [
    ("report.pdf", "report.pdf"),
    ("../../Library/LaunchAgents/evil.plist", "evil.plist"),
    ("..\\..\\evil.exe", "evil.exe"),
    ("disk:name.txt", "name.txt"),
    (".zshrc", "zshrc"),
    ("  .. ", "download"),
    ("/", "download"),
    ("", "download"),
    ("invoice\u{202E}fdp.app", "invoicefdp.app"),
    ("two\nlines\0.txt", "twolines.txt"),
    ("Überblick 2.pdf", "Überblick 2.pdf"),
  ])
  func aSuggestedNameBecomesOneSafeName(suggested: String, name: String) {
    #expect(DownloadName(suggested: suggested).text == name)
  }

  @Test func copiesAreNumberedBeforeTheEnding() {
    #expect(DownloadName(suggested: "report.pdf").copy(0) == "report.pdf")
    #expect(DownloadName(suggested: "report.pdf").copy(2) == "report (2).pdf")
    #expect(DownloadName(suggested: "README").copy(1) == "README (1)")
  }

  @Test func aLongNameKeepsItsEndingAndFitsOnDisk() {
    let name = DownloadName(suggested: String(repeating: "é", count: 300) + ".pdf")

    #expect(name.text.hasSuffix("é.pdf"))
    #expect(name.text.utf8.count <= 255)
    #expect(name.copy(12).hasSuffix("é (12).pdf"))
    #expect(name.copy(12).utf8.count <= 255)
    #expect(DownloadName(suggested: "a." + String(repeating: "b", count: 400)).text.utf8.count <= 255)
  }
}
