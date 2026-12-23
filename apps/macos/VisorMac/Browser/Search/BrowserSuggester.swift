import SwiftUI
import VisorKit

struct BrowserSuggestions {
  let query: String
  let topHit: BrowserSuggestionRanker.LocalCandidate?
  let others: [BrowserSuggestionRanker.LocalCandidate]
  let searches: [String]

  init(_ query: String, in session: BrowserSession, sites: [Site], found: [String], leavingOut current: String? = nil) {
    let tabs = session.tabs.compactMap { tab in
      tab.address.map {
        BrowserSuggestionRanker.LocalCandidate(source: .openTab(tab.id), title: tab.label, url: $0.absoluteString)
      }
    }
    let visits = BrowserHistory.visits().map {
      BrowserSuggestionRanker.LocalCandidate(source: .history, title: $0.title, url: $0.url)
    }
    let running = sites.map {
      BrowserSuggestionRanker.LocalCandidate(source: .runningSite, title: $0.shownTitle, url: $0.localUrl)
    }
    let ranked = BrowserSuggestionRanker.rank(
      query: query, candidates: tabs + visits + running, currentURL: current, limit: query.isEmpty ? 6 : 4)

    self.query = query
    topHit = ranked.topHit
    others = ranked.others
    searches =
      query.isEmpty
      ? [] : [query] + found.filter { $0.lowercased() != query.lowercased() }.prefix(5)
  }

  var items: [BrowserSuggestionItem] {
    (topHit.map { [.local($0, isTopHit: true)] } ?? []) + others.map { .local($0, isTopHit: false) }
      + searches.map(BrowserSuggestionItem.search)
  }
}

@Observable
final class BrowserSuggester {
  enum Choice {
    case tab(BrowserTab.ID)
    case page(URL)
  }

  var highlighted: String?
  private(set) var found: [String] = []
  @ObservationIgnored private var asking: Task<Void, Never>?

  func clear() {
    asking?.cancel()
    found = []
    highlighted = nil
  }

  func ask(for query: String, from client: VisorClient?) {
    asking?.cancel()

    guard !query.isEmpty, let client else {
      found = []

      return
    }

    asking = Task {
      do {
        try await Task.sleep(for: .milliseconds(120))
        let answer = try await client.browserSuggestions(for: query)

        try Task.checkCancellation()
        found = answer.suggestions
      } catch {
        if !Task.isCancelled { found = [] }
      }
    }
  }

  func step(_ by: Int, in items: [BrowserSuggestionItem]) {
    let ids = items.map(\.id)
    let next = highlighted.flatMap(ids.firstIndex).map { $0 + by }

    guard let next else {
      highlighted = by > 0 ? ids.first : ids.last

      return
    }

    highlighted = ids.indices.contains(next) ? ids[next] : nil
  }

  func complete(_ shown: BrowserSuggestions) -> String? {
    if let top = shown.topHit {
      let host = URL(string: top.url).map(BrowserAddressFormatting.compactHost(for:)) ?? top.url

      highlighted = BrowserSuggestionItem.local(top, isTopHit: true).id

      return host.lowercased().hasPrefix(shown.query.lowercased()) ? host : top.url
    }

    guard let first = found.first else { return nil }

    highlighted = BrowserSuggestionItem.search(first).id

    return first
  }

  func choice(
    typed: String, from items: [BrowserSuggestionItem], in session: BrowserSession, engine: SearchEngine
  )
    -> Choice?
  {
    if let chosen = items.first(where: { $0.id == highlighted }) {
      return Self.choice(chosen, in: session, engine: engine)
    }

    return BrowserAddressFormatting.resolveInput(typed, engine: engine).map(Choice.page)
  }

  static func choice(_ item: BrowserSuggestionItem, in session: BrowserSession, engine: SearchEngine) -> Choice? {
    switch item {
    case .search(let query): return engine.url(for: query).map(Choice.page)
    case .local(let candidate, _):
      if case .openTab(let id) = candidate.source, session.tabs.contains(where: { $0.id == id }) { return .tab(id) }

      return URL(string: candidate.url).map(Choice.page)
    }
  }
}
