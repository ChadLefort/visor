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

struct BrowserSuggestionsPopover: View {
  let query: String
  let topHit: BrowserSuggestionRanker.LocalCandidate?
  let localMatches: [BrowserSuggestionRanker.LocalCandidate]
  let searchEngineName: String
  let searchSuggestions: [String]
  let highlightedID: String?
  let width: CGFloat
  let faviconForURL: (String) -> NSImage?
  let onSelect: (BrowserSuggestionItem) -> Void
  let onHover: (String?) -> Void

  var body: some View {
    PopoverPanel(width: width, maxHeight: 420) {
      VStack(alignment: .leading, spacing: 2) {
        if let topHit {
          topHitRow(topHit)
        }

        if !localMatches.isEmpty {
          if topHit != nil { PopoverSeparator() }

          PopoverHeading(query.trimmingCharacters(in: .whitespaces).isEmpty ? "Recent & Open Tabs" : "Tabs & History")

          ForEach(localMatches, id: \.url) { candidate in
            localRow(candidate)
          }
        }

        if !searchSuggestions.isEmpty {
          if topHit != nil || !localMatches.isEmpty { PopoverSeparator() }

          PopoverHeading("\(searchEngineName) Suggestions")

          ForEach(searchSuggestions, id: \.self) { suggestion in
            searchRow(suggestion)
          }
        }
      }
      .padding(Space.xs)
    }
  }

  private func topHitRow(_ candidate: BrowserSuggestionRanker.LocalCandidate) -> some View {
    let item = BrowserSuggestionItem.local(candidate, isTopHit: true)
    let isHighlighted = highlightedID == item.id
    let host = URL(string: candidate.url).map(BrowserAddressFormatting.compactHost(for:)) ?? candidate.url
    let title = candidate.title.isEmpty ? host : candidate.title

    return Button {
      onSelect(item)
    } label: {
      HStack(spacing: Space.sm) {
        iconSlot {
          BrowserFavicon(image: faviconForURL(candidate.url), size: 16)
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
      .rowHighlight(chosen: isHighlighted, focused: false)
    }
    .buttonStyle(.plain)
    .focusable(false)
    .onHover { hovering in onHover(hovering ? item.id : nil) }
  }

  private func localRow(_ candidate: BrowserSuggestionRanker.LocalCandidate) -> some View {
    let item = BrowserSuggestionItem.local(candidate, isTopHit: false)
    let isHighlighted = highlightedID == item.id
    let host = URL(string: candidate.url).map(BrowserAddressFormatting.compactHost(for:)) ?? candidate.url
    let title = candidate.title.isEmpty ? host : candidate.title

    return Button {
      onSelect(item)
    } label: {
      HStack(spacing: Space.sm) {
        iconSlot {
          BrowserFavicon(image: faviconForURL(candidate.url), size: 14)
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
      .rowHighlight(chosen: isHighlighted, focused: false)
    }
    .buttonStyle(.plain)
    .focusable(false)
    .onHover { hovering in onHover(hovering ? item.id : nil) }
  }

  private func searchRow(_ suggestion: String) -> some View {
    let item = BrowserSuggestionItem.search(suggestion)
    let isHighlighted = highlightedID == item.id
    let split = BrowserAddressFormatting.splitPrefix(suggestion, query: query)

    return Button {
      onSelect(item)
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
      .rowHighlight(chosen: isHighlighted, focused: false)
    }
    .buttonStyle(.plain)
    .focusable(false)
    .onHover { hovering in onHover(hovering ? item.id : nil) }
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
