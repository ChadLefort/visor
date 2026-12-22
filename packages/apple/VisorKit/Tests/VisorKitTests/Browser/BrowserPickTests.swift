import Foundation
import Testing

@testable import VisorKit

private struct BrowserPickCases: Decodable {
  struct SelectorName: Decodable {
    let selector: String
    let name: String
  }

  struct Pick: Decodable, Equatable {
    let kind: MessagePick.Kind
    let page: String
    let title: String
    let selector: String?
    let source: String?
    let details: String
  }

  struct Read: Decodable {
    let name: String
    let message: String
    let text: String
    let picks: [Pick]
  }

  struct Split: Decodable {
    let name: String
    let message: String
    let images: [String]
    let text: String
    let plainImages: [String]
    let pickImages: [String?]
  }

  struct Host: Decodable {
    let page: String
    let host: String
  }

  struct FileName: Decodable {
    let source: String?
    let fileName: String?
  }

  struct DetailRow: Decodable, Equatable {
    let label: String
    let displayLabel: String
    let value: String
  }

  struct Detail: Decodable {
    let name: String
    let details: String
    let framework: String?
    let visibleRows: [DetailRow]
    let html: String?
  }

  let selectorNames: [SelectorName]
  let reads: [Read]
  let splits: [Split]
  let hosts: [Host]
  let fileNames: [FileName]
  let details: [Detail]
}

struct BrowserPickTests {
  private let cases: BrowserPickCases

  init() throws { cases = try sharedFixture("packages/shared/src/browser/browser-pick.fixtures.json") }

  @Test func namesSelectorsLikeTypeScript() throws {
    try #require(!cases.selectorNames.isEmpty)

    for item in cases.selectorNames {
      #expect(MessagePick.selectorName(item.selector) == item.name, "\(item.selector)")
    }
  }

  @Test func readsMessagePicksLikeTypeScript() throws {
    try #require(!cases.reads.isEmpty)

    for item in cases.reads {
      let read = MessagePick.messagePicks(item.message)
      let picks = read.picks.map {
        BrowserPickCases.Pick(
          kind: $0.kind,
          page: $0.page,
          title: $0.title,
          selector: $0.selector,
          source: $0.source,
          details: $0.details
        )
      }

      #expect(read.text == item.text, "\(item.name)")
      #expect(picks == item.picks, "\(item.name)")
    }
  }

  @Test func splitsImagesLikeTypeScript() throws {
    try #require(!cases.splits.isEmpty)

    for item in cases.splits {
      let images = item.images.map { ImageAttachment(mimeType: "image/png", data: $0) }
      let split = MessagePick.split(text: item.message, images: images)

      #expect(split.text == item.text, "\(item.name)")
      #expect(split.images.map(\.data) == item.plainImages, "\(item.name)")
      #expect(split.picks.map { $0.image?.data } == item.pickImages, "\(item.name)")
    }
  }

  @Test func formatsHostsLikeTypeScript() throws {
    try #require(!cases.hosts.isEmpty)

    for item in cases.hosts {
      let pick = MessagePick(kind: .view, page: item.page, title: "", selector: nil, source: nil, details: "")

      #expect(pick.displayPage == item.host, "\(item.page)")
    }
  }

  @Test func extractsFileNamesLikeTypeScript() throws {
    try #require(!cases.fileNames.isEmpty)

    for item in cases.fileNames {
      let pick = MessagePick(kind: .element, page: "", title: "", selector: "div", source: item.source, details: "")

      #expect(pick.fileName == item.fileName, "\(String(describing: item.source))")
    }
  }

  @Test func parsesDetailsLikeTypeScript() throws {
    try #require(!cases.details.isEmpty)

    for item in cases.details {
      let pick = MessagePick(kind: .element, page: "", title: "", selector: "div", source: nil, details: item.details)
      let parsed = pick.parsedDetails
      let rows = parsed.visibleRows.map {
        BrowserPickCases.DetailRow(label: $0.label, displayLabel: $0.displayLabel, value: $0.value)
      }

      #expect(parsed.framework == item.framework, "\(item.name)")
      #expect(parsed.html == item.html, "\(item.name)")
      #expect(rows == item.visibleRows, "\(item.name)")
    }
  }

  @Test func formatsElementTitlesAndStyleRows() {
    let element = MessagePick(
      kind: .element,
      page: "http://localhost:5173/settings",
      title: "Settings",
      selector: "main > button.primary:nth-of-type(2)",
      source: nil,
      details: "Selector: button\nText: Save\nStyles: display: inline-flex; color: rgb(0, 0, 0)"
    )
    let view = MessagePick(kind: .view, page: "", title: "", selector: nil, source: nil, details: "")
    let namedView = MessagePick(kind: .view, page: "", title: "Docs", selector: nil, source: nil, details: "")
    let missingSelector = MessagePick(kind: .element, page: "", title: "App", selector: "", source: nil, details: "")
    let rows = element.parsedDetails.visibleRows

    #expect(element.isElement)
    #expect(element.displayTitle == "button.primary")
    #expect(rows[0].isMonospaced)
    #expect(!rows[1].isMonospaced)
    #expect(rows[2].isMonospaced)
    #expect(rows[2].styleLines == ["display: inline-flex", "color: rgb(0, 0, 0)"])
    #expect(!view.isElement)
    #expect(view.displayTitle == "Page")
    #expect(namedView.displayTitle == "Docs")
    #expect(!missingSelector.isElement)
    #expect(missingSelector.displayTitle == "App")
  }
}
