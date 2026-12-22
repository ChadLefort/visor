import AppKit
import SwiftUI
import VisorKit

struct BrowserAddress: View {
  @Environment(AppModel.self) private var app
  let session: BrowserSession
  let tab: BrowserTab

  @State private var typed = ""
  @State private var editing = false
  @State private var hasTyped = false
  @State private var openedByArrow = false
  @State private var selectAllToken = 0
  @State private var keepFocusToken = 0
  @State private var highlightedID: String?
  @State private var barWidth: CGFloat = PopoverWidth.rich
  @State private var remoteSuggestions: [String] = []
  @State private var suggestTask: Task<Void, Never>?

  var body: some View {
    let ranked = rankedLocal
    let searchRows = displayedSearchSuggestions
    let items = orderedItems(ranked: ranked, searchRows: searchRows)
    let showPopover = editing && (hasTyped || openedByArrow) && !items.isEmpty

    ZStack {
      if editing {
        editingContent
      } else {
        compactDisplay
      }
    }
    .padding(.horizontal, Space.sm)
    .frame(maxWidth: .infinity, minHeight: 34, maxHeight: 34)
    .background { loadingFill }
    .overlay(alignment: .bottom) { loadingLine }
    .clipShape(.capsule)
    .controlGlass(in: .capsule)
    .vimControls(.browserAddress)
    .vimFieldChrome(focused: editing, in: Capsule(), badge: nil, onLeave: cancelEditing)
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      barWidth = $0
    }
    .anchoredPopover(
      isPresented: Binding(
        get: { showPopover },
        set: { open in
          if !open {
            openedByArrow = false
            hasTyped = false
          }
        }
      ),
      attachmentAnchor: .rect(.bounds),
      arrowEdge: .top
    ) {
      BrowserSuggestionsPopover(
        query: activeQuery,
        topHit: ranked.topHit,
        localMatches: ranked.others,
        searchEngineName: engine.name,
        searchSuggestions: searchRows,
        highlightedID: highlightedID,
        width: barWidth,
        faviconForURL: favicon(for:),
        onSelect: { select($0) },
        onHover: { highlightedID = $0 }
      )
    }
    .onChange(of: showPopover) { _, open in
      if open { keepFocusToken += 1 }
    }
    .onChange(of: tab.address, initial: true) { _, address in
      if !editing { typed = address?.absoluteString ?? "" }
    }
    .onChange(of: editing) { _, now in
      if !now {
        hasTyped = false
        openedByArrow = false
        highlightedID = nil
        suggestTask?.cancel()
        typed = tab.address?.absoluteString ?? ""
      }
    }
    .onChange(of: engine) {
      remoteSuggestions = []
      if editing { scheduleSuggestions(for: activeQuery) }
    }
    .onChange(of: activeQuery) { _, query in
      scheduleSuggestions(for: query)
    }
    .task(id: tab.id) {
      if tab.awaitsAddress { beginEditing() }
    }
    .onDisappear { suggestTask?.cancel() }
    .background {
      Button("Go to Address") { beginEditing() }.keyboardShortcut("l", modifiers: .command).hidden()
    }
    .accessibilityLabel("Browser address")
  }

  private var compactDisplay: some View {
    Button(action: beginEditing) {
      HStack(spacing: 6) {
        if let address = tab.address {
          if let favicon = tab.favicon {
            BrowserFavicon(image: favicon, size: 13)
          }

          if BrowserAddressFormatting.isSecure(address) {
            Image(systemName: "lock.fill")
              .font(.system(size: 10.5, weight: .semibold))
              .foregroundStyle(Palette.dim)
          } else if tab.favicon == nil {
            Image(systemName: "globe")
              .font(.system(size: 12))
              .foregroundStyle(Palette.dim)
          }

          Text(BrowserAddressFormatting.compactHost(for: address))
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(Palette.text)
            .lineLimit(1)
            .truncationMode(.tail)
        } else {
          Image(systemName: "magnifyingglass")
            .font(.system(size: 12))
            .foregroundStyle(Palette.dim)

          Text("Search or enter website name")
            .font(.system(size: 13))
            .foregroundStyle(Palette.dim)
            .lineLimit(1)
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .contentShape(.capsule)
    }
    .buttonStyle(.plain)
    .overlay(alignment: .trailing) { BrowserModeBadge(tab: tab) }
    .accessibilityIdentifier(VimControls.field)
    .help(tab.address?.absoluteString ?? "Search or enter website name")
  }

  private var editingContent: some View {
    HStack(spacing: Space.xs) {
      editingLeadingIcon

      BrowserAddressTextField(
        text: $typed,
        focused: $editing,
        placeholder: "Search or enter website name",
        selectAllToken: selectAllToken,
        keepFocusToken: keepFocusToken,
        onEdit: {
          hasTyped = true
          highlightedID = nil
        },
        onMoveUp: { stepHighlight(-1) },
        onMoveDown: { stepHighlight(1) },
        onSubmit: submit,
        onCancel: cancelEditing,
        onTabComplete: completeTopHit
      )

      if !typed.isEmpty {
        Button("Clear Address", systemImage: "xmark.circle.fill") {
          typed = ""
          hasTyped = true
          highlightedID = nil
          keepFocusToken += 1
        }
        .labelStyle(.iconOnly)
        .buttonStyle(.plain)
        .font(.system(size: 12))
        .foregroundStyle(Palette.dim)
        .hint("Clear address")
      }
    }
  }

  @ViewBuilder
  private var editingLeadingIcon: some View {
    if !activeQuery.isEmpty, BrowserAddressFormatting.directURL(activeQuery) == nil {
      Image(systemName: "magnifyingglass")
        .font(.system(size: 12))
        .foregroundStyle(Palette.dim)
        .frame(width: 14, height: 14)
    } else if let address = tab.address, typed == address.absoluteString {
      if let favicon = tab.favicon {
        BrowserFavicon(image: favicon, size: 14)
      } else if BrowserAddressFormatting.isSecure(address) {
        Image(systemName: "lock.fill")
          .font(.system(size: 11, weight: .semibold))
          .foregroundStyle(Palette.dim)
          .frame(width: 14, height: 14)
      } else {
        BrowserFavicon(image: nil, size: 14)
      }
    } else {
      Image(systemName: "globe")
        .font(.system(size: 12))
        .foregroundStyle(Palette.dim)
        .frame(width: 14, height: 14)
    }
  }

  @ViewBuilder
  private var loadingFill: some View {
    if tab.loading, tab.address != nil {
      GeometryReader { space in
        Rectangle()
          .fill(Palette.accent.opacity(0.09))
          .frame(width: space.size.width * max(0.08, tab.progress))
          .animation(.easeOut(duration: 0.16), value: tab.progress)
      }
      .allowsHitTesting(false)
    }
  }

  @ViewBuilder
  private var loadingLine: some View {
    if tab.loading, tab.address != nil {
      GeometryReader { space in
        Capsule()
          .fill(Palette.accent)
          .frame(width: space.size.width * max(0.08, tab.progress), height: 2)
          .animation(.easeOut(duration: 0.16), value: tab.progress)
      }
      .frame(height: 2)
      .allowsHitTesting(false)
    }
  }

  private var activeQuery: String {
    guard editing else { return "" }

    if !hasTyped, typed == (tab.address?.absoluteString ?? "") { return "" }

    return typed.trimmingCharacters(in: .whitespaces)
  }

  private var rankedLocal: BrowserSuggestionRanker.RankedLocal {
    var candidates: [BrowserSuggestionRanker.LocalCandidate] = []

    for openTab in session.tabs {
      guard let url = openTab.address?.absoluteString else { continue }

      candidates.append(.init(source: .openTab(openTab.id), title: openTab.label, url: url))
    }

    for visit in BrowserHistory.visits() {
      candidates.append(.init(source: .history, title: visit.title, url: visit.url))
    }

    for site in app.sites.running {
      candidates.append(.init(source: .runningSite, title: site.shownTitle, url: site.localUrl))
    }

    return BrowserSuggestionRanker.rank(
      query: activeQuery,
      candidates: candidates,
      currentURL: tab.address?.absoluteString,
      limit: activeQuery.isEmpty ? 6 : 4
    )
  }

  private var displayedSearchSuggestions: [String] {
    let query = activeQuery

    guard !query.isEmpty else { return [] }

    var rows: [String] = [query]
    let lower = query.lowercased()

    for suggestion in remoteSuggestions {
      if suggestion.lowercased() == lower { continue }

      rows.append(suggestion)

      if rows.count >= 6 { break }
    }

    return rows
  }

  private func orderedItems(
    ranked: BrowserSuggestionRanker.RankedLocal, searchRows: [String]
  ) -> [BrowserSuggestionItem] {
    var items: [BrowserSuggestionItem] = []

    if let topHit = ranked.topHit {
      items.append(.local(topHit, isTopHit: true))
    }

    for other in ranked.others {
      items.append(.local(other, isTopHit: false))
    }

    for suggestion in searchRows {
      items.append(.search(suggestion))
    }

    return items
  }

  private func favicon(for url: String) -> NSImage? {
    session.tabs.first { $0.address?.absoluteString == url }?.favicon
  }

  private func beginEditing() {
    typed = tab.address?.absoluteString ?? ""
    hasTyped = false
    openedByArrow = false
    highlightedID = nil
    editing = true
    selectAllToken += 1
  }

  private func cancelEditing() {
    suggestTask?.cancel()
    hasTyped = false
    openedByArrow = false
    highlightedID = nil
    editing = false
    typed = tab.address?.absoluteString ?? ""

    if Keyboard.shared.preferences.vim, let window = tab.hosts.page.window {
      DispatchQueue.main.async { BrowserFocus.landOnBar(address: true, in: window) }
    }
  }

  private func stepHighlight(_ delta: Int) -> Bool {
    let items = orderedItems(ranked: rankedLocal, searchRows: displayedSearchSuggestions)

    guard !items.isEmpty else { return false }

    if !hasTyped && !openedByArrow {
      openedByArrow = true
      highlightedID = delta > 0 ? items.first?.id : items.last?.id

      return true
    }

    let ids = items.map(\.id)

    if let current = highlightedID, let index = ids.firstIndex(of: current) {
      let next = index + delta

      if ids.indices.contains(next) {
        highlightedID = ids[next]
      } else {
        highlightedID = nil
      }
    } else {
      highlightedID = delta > 0 ? ids.first : ids.last
    }

    return true
  }

  private func completeTopHit() -> Bool {
    let ranked = rankedLocal

    if let topHit = ranked.topHit {
      let host = URL(string: topHit.url).map(BrowserAddressFormatting.compactHost(for:)) ?? topHit.url
      typed = host.lowercased().hasPrefix(activeQuery.lowercased()) ? host : topHit.url
      hasTyped = true
      highlightedID = BrowserSuggestionItem.local(topHit, isTopHit: true).id

      return true
    }

    if let firstRemote = remoteSuggestions.first {
      typed = firstRemote
      hasTyped = true
      highlightedID = BrowserSuggestionItem.search(firstRemote).id

      return true
    }

    return false
  }

  private func submit() {
    let items = orderedItems(ranked: rankedLocal, searchRows: displayedSearchSuggestions)

    if let highlightedID, let chosen = items.first(where: { $0.id == highlightedID }) {
      select(chosen)

      return
    }

    if let url = BrowserAddressFormatting.resolveInput(typed, engine: engine) {
      tab.open(url)
      finishEditing()
    } else {
      tab.notice = "That isn't a web address."
    }
  }

  private func select(_ item: BrowserSuggestionItem) {
    switch item {
    case .local(let candidate, _):
      if case .openTab(let tabID) = candidate.source, session.tabs.contains(where: { $0.id == tabID }) {
        session.select(tabID)
      } else if let url = URL(string: candidate.url) {
        tab.open(url)
      }
    case .search(let query):
      if let url = engine.url(for: query) {
        tab.open(url)
      }
    }

    finishEditing()
  }

  private func finishEditing() {
    let window = tab.hosts.page.window

    editing = false

    DispatchQueue.main.async { BrowserFocus.follow(session.shown?.hosts, in: window) }
  }

  private var engine: SearchEngine { app.dashboard?.searchEngine ?? .saved(nil) }

  private func scheduleSuggestions(for query: String) {
    suggestTask?.cancel()

    guard !query.isEmpty, let client = app.client else {
      remoteSuggestions = []

      return
    }

    suggestTask = Task {
      try? await Task.sleep(for: .milliseconds(120))

      guard !Task.isCancelled else { return }

      do {
        let response = try await client.browserSuggestions(for: query)

        guard !Task.isCancelled else { return }

        remoteSuggestions = response.suggestions
      } catch {
        if !Task.isCancelled { remoteSuggestions = [] }
      }
    }
  }
}
