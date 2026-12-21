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

  @Test func resolveInputDistinguishesDirectURLsAndSearches() {
    #expect(BrowserAddressFormatting.resolveInput("chadlefort.com")?.absoluteString == "https://chadlefort.com")
    #expect(BrowserAddressFormatting.resolveInput("localhost:3000")?.absoluteString == "http://localhost:3000")
    #expect(BrowserAddressFormatting.resolveInput("http://127.0.0.1:45000")?.absoluteString == "http://127.0.0.1:45000")
    #expect(
      BrowserAddressFormatting.resolveInput("chat gpt")?.absoluteString
        == "https://duckduckgo.com/?q=chat%20gpt")
    #expect(
      BrowserAddressFormatting.resolveInput("calculator")?.absoluteString
        == "https://duckduckgo.com/?q=calculator")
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
