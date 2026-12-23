import SwiftUI
import VisorKit

struct FloatingNewTab: View {
  @Environment(AppModel.self) private var app
  let session: BrowserSession
  let reach: BrowserReach
  @State private var typed = ""
  @State private var typing = false
  @State private var selectToken = 0
  @State private var says: String?
  @State private var suggester = BrowserSuggester()
  private static let width: CGFloat = 640
  private static let radius = Space.xl

  var body: some View {
    let suggestions = suggestions

    ZStack(alignment: .top) {
      ModalScrim(label: "Close new tab", close: close)

      VStack(spacing: 0) {
        field(alone: suggestions.items.isEmpty && says == nil)

        if let says {
          Text(says).font(.system(size: 13)).foregroundStyle(Palette.muted)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding([.horizontal, .bottom], Space.md)
            .accessibilityAddTraits(.updatesFrequently)
        }

        if !suggestions.items.isEmpty {
          Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1)

          ScrollView {
            BrowserSuggestionsList(suggestions: suggestions, suggester: suggester, session: session, choose: choose)
              .padding(Space.xs)
          }
          .scrollBounceBehavior(.basedOnSize)
          .scrollEdgeFades()
          .frame(maxHeight: 420)
          .fixedSize(horizontal: false, vertical: true)
        }
      }
      .frame(maxWidth: Self.width)
      .glassPanel(radius: Self.radius)
      .shadow(color: .black.opacity(0.2), radius: 16, y: 6)
      .padding(.horizontal, Space.md)
      .padding(.top, 96)
      .accessibilityElement(children: .contain)
      .accessibilityLabel("New tab")
    }
    .onAppear {
      typing = true
      selectToken += 1
    }
    .onChange(of: query) { _, query in
      says = nil
      suggester.ask(for: query, from: app.client)
    }
    .onDisappear { suggester.clear() }
  }

  private func field(alone: Bool) -> some View {
    let foot = alone ? Self.radius : 0
    let shape = UnevenRoundedRectangle(
      topLeadingRadius: Self.radius, bottomLeadingRadius: foot, bottomTrailingRadius: foot,
      topTrailingRadius: Self.radius, style: .continuous)

    return HStack(spacing: Space.sm) {
      Image(systemName: "magnifyingglass").font(.system(size: 17)).foregroundStyle(Palette.muted)
        .frame(width: 20, height: 20)
        .accessibilityHidden(true)

      BrowserAddressTextField(
        text: $typed, focused: $typing, placeholder: "Search or enter an address", size: 18,
        selectAllToken: selectToken, keepFocusToken: 0,
        onEdit: { suggester.highlighted = nil },
        onMoveUp: { step(-1) },
        onMoveDown: { step(1) },
        onSubmit: submit,
        onCancel: close,
        onTabComplete: complete)
    }
    .padding(.horizontal, Space.md)
    .frame(height: 56)
    .vimFieldChrome(focused: typing, in: shape, badge: nil, onLeave: close)
  }

  private var query: String { typed.trimmingCharacters(in: .whitespaces) }

  private var engine: SearchEngine { app.dashboard?.searchEngine ?? .saved(nil) }

  private var suggestions: BrowserSuggestions {
    BrowserSuggestions(
      query, in: session, sites: app.sites.running, found: suggester.found,
      leavingOut: session.shown?.address?.absoluteString)
  }

  private func step(_ by: Int) -> Bool {
    suggester.step(by, in: suggestions.items)

    return true
  }

  private func complete() -> Bool {
    guard let completed = suggester.complete(suggestions) else { return false }

    typed = completed

    return true
  }

  private func submit() {
    guard !query.isEmpty || suggester.highlighted != nil else { return }

    if let choice = suggester.choice(typed: typed, from: suggestions.items, in: session, engine: engine) {
      go(to: choice)
    } else {
      says = "That isn't a web address."
    }
  }

  private func choose(_ item: BrowserSuggestionItem) {
    if let choice = BrowserSuggester.choice(item, in: session, engine: engine) { go(to: choice) }
  }

  private func go(to choice: BrowserSuggester.Choice) {
    switch choice {
    case .tab(let id): session.select(id)
    case .page(let url): session.add(reach, url: url)
    }

    close()
  }

  private func close() {
    let window = session.shown?.hosts.page.window

    session.choosingTab = false

    DispatchQueue.main.async { BrowserFocus.follow(session.shown?.hosts, in: window) }
  }
}
