import AppKit
import SwiftUI
import VisorKit

enum BrowserSuggestionItem: Identifiable, Hashable {
  case local(BrowserSuggestionRanker.LocalCandidate, isTopHit: Bool)
  case search(String)

  var id: String {
    switch self {
    case .local(let candidate, let isTopHit):
      return "\(isTopHit ? "top" : "local"):\(candidate.url)"
    case .search(let query):
      return "search:\(query.lowercased())"
    }
  }
}

struct BrowserSuggestionsList: View {
  @Environment(AppModel.self) private var app
  let suggestions: BrowserSuggestions
  let suggester: BrowserSuggester
  let session: BrowserSession
  let choose: (BrowserSuggestionItem) -> Void

  var body: some View {
    let (topHit, others, searches) = (suggestions.topHit, suggestions.others, suggestions.searches)

    VStack(alignment: .leading, spacing: 2) {
      if let topHit { topHitRow(topHit) }

      if !others.isEmpty {
        if topHit != nil { DeskDivider() }

        PopoverHeading(suggestions.query.isEmpty ? "Recent and open tabs" : "Tabs and history")

        ForEach(others, id: \.url) { localRow($0) }
      }

      if !searches.isEmpty {
        if topHit != nil || !others.isEmpty { DeskDivider() }

        PopoverHeading("\((app.dashboard?.searchEngine ?? .saved(nil)).name) suggestions")

        ForEach(searches, id: \.self) { searchRow($0) }
      }
    }
  }

  private func favicon(for url: String) -> NSImage? {
    session.tabs.first { $0.address?.absoluteString == url }?.favicon
  }

  private func names(of candidate: BrowserSuggestionRanker.LocalCandidate) -> (host: String, title: String) {
    let host = URL(string: candidate.url).map(BrowserAddressFormatting.compactHost(for:)) ?? candidate.url

    return (host, candidate.title.isEmpty ? host : candidate.title)
  }

  private func topHitRow(_ candidate: BrowserSuggestionRanker.LocalCandidate) -> some View {
    let (host, title) = names(of: candidate)

    return row(.local(candidate, isTopHit: true), height: 48) {
      BrowserFavicon(image: favicon(for: candidate.url), size: 16)
    } content: {
      VStack(alignment: .leading, spacing: 2) {
        Text(title)
          .font(.desk(.row, weight: .semibold))
          .foregroundStyle(Palette.text)
          .lineLimit(1)

        HStack(spacing: 4) {
          if case .openTab = candidate.source {
            Text("Switch to tab")
              .font(.desk(.caption, weight: .medium))
              .foregroundStyle(Palette.accent)
            Text("·")
              .font(.desk(.caption))
              .foregroundStyle(Palette.dim)
          }

          Text(host)
            .font(.desk(.caption))
            .foregroundStyle(Palette.dim)
            .lineLimit(1)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }

  private func localRow(_ candidate: BrowserSuggestionRanker.LocalCandidate) -> some View {
    let (host, title) = names(of: candidate)

    return row(.local(candidate, isTopHit: false), height: 42) {
      BrowserFavicon(image: favicon(for: candidate.url), size: 14)
    } content: {
      VStack(alignment: .leading, spacing: 1) {
        Text(title)
          .font(.desk(.row, weight: .medium))
          .foregroundStyle(Palette.text)
          .lineLimit(1)

        Text(host)
          .font(.desk(.caption))
          .foregroundStyle(Palette.dim)
          .lineLimit(1)
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      if case .openTab = candidate.source {
        Text("Open tab")
          .font(.desk(.tag, weight: .medium))
          .foregroundStyle(Palette.dim)
      }
    }
  }

  private func searchRow(_ suggestion: String) -> some View {
    let split = BrowserAddressFormatting.splitPrefix(suggestion, query: suggestions.query)

    return row(.search(suggestion), height: 36) {
      Image(systemName: "magnifyingglass")
        .font(.system(size: 12, weight: .medium))
        .foregroundStyle(Palette.muted)
    } content: {
      searchLabel(prefix: split.prefix, rest: split.rest)
        .font(.desk(.row))
        .foregroundStyle(Palette.text)
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
  }

  private func row<Icon: View, Content: View>(
    _ item: BrowserSuggestionItem, height: CGFloat, @ViewBuilder icon: () -> Icon,
    @ViewBuilder content: () -> Content
  ) -> some View {
    Button {
      choose(item)
    } label: {
      HStack(spacing: Space.sm) {
        icon()
          .frame(width: 24, height: 24)
          .background(Palette.text.opacity(0.08), in: .rect(cornerRadius: 6))

        content()
      }
      .padding(.horizontal, Space.sm)
      .frame(minHeight: height)
      .rowHighlight(chosen: suggester.highlighted == item.id, focused: false, radius: Space.rowRadius)
    }
    .buttonStyle(.plain)
    .focusable(false)
    .onHover { suggester.highlighted = $0 ? item.id : nil }
  }

  private func searchLabel(prefix: String, rest: String) -> Text {
    if prefix.isEmpty {
      return Text(rest).fontWeight(.semibold)
    }

    return Text("\(Text(prefix).fontWeight(.regular))\(Text(rest).fontWeight(.semibold))")
  }
}
