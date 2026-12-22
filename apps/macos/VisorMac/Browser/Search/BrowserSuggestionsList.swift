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
        if topHit != nil { PopoverSeparator() }

        PopoverHeading(suggestions.query.isEmpty ? "Recent and open tabs" : "Tabs and history")

        ForEach(others, id: \.url) { localRow($0) }
      }

      if !searches.isEmpty {
        if topHit != nil || !others.isEmpty { PopoverSeparator() }

        PopoverHeading("\((app.dashboard?.searchEngine ?? .saved(nil)).name) suggestions")

        ForEach(searches, id: \.self) { searchRow($0) }
      }
    }
  }

  private func isHighlighted(_ item: BrowserSuggestionItem) -> Bool { suggester.highlighted == item.id }

  private func favicon(for url: String) -> NSImage? {
    session.tabs.first { $0.address?.absoluteString == url }?.favicon
  }

  private func topHitRow(_ candidate: BrowserSuggestionRanker.LocalCandidate) -> some View {
    let item = BrowserSuggestionItem.local(candidate, isTopHit: true)
    let isHighlighted = isHighlighted(item)
    let host = URL(string: candidate.url).map(BrowserAddressFormatting.compactHost(for:)) ?? candidate.url
    let title = candidate.title.isEmpty ? host : candidate.title

    return Button {
      choose(item)
    } label: {
      HStack(spacing: Space.sm) {
        iconSlot {
          BrowserFavicon(image: favicon(for: candidate.url), size: 16)
        }

        VStack(alignment: .leading, spacing: 2) {
          Text(title)
            .font(.system(size: 14, weight: .semibold))
            .foregroundStyle(Palette.text)
            .lineLimit(1)

          HStack(spacing: 4) {
            if case .openTab = candidate.source {
              Text("Switch to tab")
                .font(.system(size: 11.5, weight: .medium))
                .foregroundStyle(Palette.accent)
              Text("·")
                .font(.system(size: 11.5))
                .foregroundStyle(Palette.dim)
            }

            Text(host)
              .font(.system(size: 12))
              .foregroundStyle(Palette.dim)
              .lineLimit(1)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      }
      .padding(.horizontal, Space.sm)
      .frame(minHeight: 48)
      .rowHighlight(chosen: isHighlighted, focused: false, radius: Space.rowRadius)
    }
    .buttonStyle(.plain)
    .focusable(false)
    .onHover { suggester.highlighted = $0 ? item.id : nil }
  }

  private func localRow(_ candidate: BrowserSuggestionRanker.LocalCandidate) -> some View {
    let item = BrowserSuggestionItem.local(candidate, isTopHit: false)
    let isHighlighted = isHighlighted(item)
    let host = URL(string: candidate.url).map(BrowserAddressFormatting.compactHost(for:)) ?? candidate.url
    let title = candidate.title.isEmpty ? host : candidate.title

    return Button {
      choose(item)
    } label: {
      HStack(spacing: Space.sm) {
        iconSlot {
          BrowserFavicon(image: favicon(for: candidate.url), size: 14)
        }

        VStack(alignment: .leading, spacing: 1) {
          Text(title)
            .font(.system(size: 13.5, weight: .medium))
            .foregroundStyle(Palette.text)
            .lineLimit(1)

          Text(host)
            .font(.system(size: 11.5))
            .foregroundStyle(Palette.dim)
            .lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)

        if case .openTab = candidate.source {
          Text("Open tab")
            .font(.system(size: 11, weight: .medium))
            .foregroundStyle(Palette.dim)
        }
      }
      .padding(.horizontal, Space.sm)
      .frame(minHeight: 42)
      .rowHighlight(chosen: isHighlighted, focused: false, radius: Space.rowRadius)
    }
    .buttonStyle(.plain)
    .focusable(false)
    .onHover { suggester.highlighted = $0 ? item.id : nil }
  }

  private func searchRow(_ suggestion: String) -> some View {
    let item = BrowserSuggestionItem.search(suggestion)
    let isHighlighted = isHighlighted(item)
    let split = BrowserAddressFormatting.splitPrefix(suggestion, query: suggestions.query)

    return Button {
      choose(item)
    } label: {
      HStack(spacing: Space.sm) {
        iconSlot {
          Image(systemName: "magnifyingglass")
            .font(.system(size: 12, weight: .medium))
            .foregroundStyle(Palette.muted)
        }

        searchLabel(prefix: split.prefix, rest: split.rest)
          .font(.system(size: 13.5))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
          .frame(maxWidth: .infinity, alignment: .leading)
      }
      .padding(.horizontal, Space.sm)
      .frame(minHeight: 36)
      .rowHighlight(chosen: isHighlighted, focused: false, radius: Space.rowRadius)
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

  private func iconSlot<Content: View>(@ViewBuilder content: () -> Content) -> some View {
    content()
      .frame(width: 24, height: 24)
      .background(Palette.text.opacity(0.08), in: .rect(cornerRadius: 6))
  }
}
