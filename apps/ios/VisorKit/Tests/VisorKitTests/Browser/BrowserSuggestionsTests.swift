import Foundation
import Testing

@testable import VisorKit

struct BrowserSuggestionsTests {
  @Test func compactHostStripsWwwAndKeepsNonDefaultPort() {
    #expect(BrowserAddressFormatting.compactHost(for: URL(string: "https://www.apple.com/mac")!) == "apple.com")
    #expect(BrowserAddressFormatting.compactHost(for: URL(string: "https://chadlefort.com/")!) == "chadlefort.com")
    #expect(BrowserAddressFormatting.compactHost(for: URL(string: "http://localhost:3000/app")!) == "localhost:3000")
    #expect(BrowserAddressFormatting.compactHost(for: URL(string: "https://example.com:443/x")!) == "example.com")
  }

  private struct SearchCases: Decodable {
    struct Typed: Decodable {
      let name, typed: String
      let address: String?
    }
    struct Search: Decodable { let engine, words, address: String }
    struct Saved: Decodable {
      let name: String
      let saved: String?
      let engine: String
    }

    let typed: [Typed]
    let searches: [Search]
    let engines: [Saved]
  }

  private let cases: SearchCases

  init() throws {
    cases = try sharedFixture("packages/shared/src/browser/search-engine.fixtures.json", as: SearchCases.self)
  }

  @Test func typedTextOpensAnAddressOrIsSearched() {
    for typed in cases.typed {
      #expect(BrowserAddressFormatting.directURL(typed.typed)?.absoluteString == typed.address, "\(typed.name)")
    }

    let google = SearchEngine.saved("google")
    #expect(
      BrowserAddressFormatting.resolveInput("localhost:3000", engine: google)?.absoluteString
        == "http://localhost:3000")
    #expect(
      BrowserAddressFormatting.resolveInput("portal gun", engine: google)?.absoluteString
        == "https://www.google.com/search?q=portal%20gun")
  }

  @Test func eachEngineEscapesTheWords() {
    for search in cases.searches {
      #expect(SearchEngine.saved(search.engine).url(for: search.words)?.absoluteString == search.address)
    }
  }

  @Test func theDashboardNamesTheEngineChosen() throws {
    for engine in cases.engines {
      let saved = engine.saved.map { "\"\($0)\"" } ?? "null"
      let sent = #"{"tickets":[],"archivedCount":0,"browser":{"searchEngine":\#(saved)}}"#
      let dashboard = try JSONDecoder().decode(Dashboard.self, from: Data(sent.utf8))

      #expect(dashboard.searchEngine.id == engine.engine, "\(engine.name)")
    }
  }

  @Test func splitPrefixPreservesTypedPrefixCaseInsensitively() {
    let matched = BrowserAddressFormatting.splitPrefix("chat gpt", query: "C")
    #expect(matched.prefix == "c")
    #expect(matched.rest == "hat gpt")

    let unmatched = BrowserAddressFormatting.splitPrefix("swiftui popover", query: "pop")
    #expect(unmatched.prefix.isEmpty)
    #expect(unmatched.rest == "swiftui popover")
  }

  @Test func rankPrefersHostPrefixAndOpenTabsAsTopHit() {
    let tabID = UUID()
    let candidates: [BrowserSuggestionRanker.LocalCandidate] = [
      .init(source: .history, title: "Apple", url: "https://apple.com/"),
      .init(source: .history, title: "Docs", url: "https://example.com/chad"),
      .init(source: .openTab(tabID), title: "Chad Lefort", url: "https://chadlefort.com/"),
      .init(source: .history, title: "Chad Lefort", url: "https://chadlefort.com"),
    ]

    let ranked = BrowserSuggestionRanker.rank(query: "c", candidates: candidates, currentURL: nil)

    #expect(ranked.topHit?.source == .openTab(tabID))
    #expect(ranked.others.isEmpty)

    let multi = BrowserSuggestionRanker.rank(query: "ch", candidates: candidates, currentURL: nil)
    #expect(multi.topHit?.source == .openTab(tabID))
    #expect(multi.others.count == 1)
    #expect(multi.others.first?.url == "https://example.com/chad")
  }
}
