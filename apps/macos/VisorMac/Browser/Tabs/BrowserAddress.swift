import AppKit
import SwiftUI
import VisorKit

struct BrowserAddress: View {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  let session: BrowserSession
  let tab: BrowserTab

  @State private var typed = ""
  @State private var editing = false
  @State private var hasTyped = false
  @State private var openedByArrow = false
  @State private var selectAllToken = 0
  @State private var keepFocusToken = 0
  @State private var barWidth: CGFloat = PopoverWidth.rich
  @State private var suggester = BrowserSuggester()

  var body: some View {
    let suggestions = suggestions
    let showPopover = editing && (hasTyped || openedByArrow) && !suggestions.items.isEmpty

    ZStack {
      if editing {
        editingContent
      } else {
        compactDisplay
      }
    }
    .padding(.horizontal, Space.sm)
    .frame(maxWidth: .infinity, minHeight: ControlHeight.regular, maxHeight: ControlHeight.regular)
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
      arrowEdge: .bottom
    ) {
      PopoverPanel(width: barWidth, maxHeight: 420) {
        BrowserSuggestionsList(suggestions: suggestions, suggester: suggester, session: session, choose: select)
          .padding(Space.xs)
      }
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
        suggester.clear()
        typed = tab.address?.absoluteString ?? ""
      }
    }
    .onChange(of: engine) {
      suggester.clear()
      if editing { suggester.ask(for: activeQuery, from: app.client) }
    }
    .onChange(of: activeQuery) { _, query in suggester.ask(for: query, from: app.client) }
    .onDisappear { suggester.clear() }
    .background {
      Button("Go to address") { beginEditing() }.shortcut("app.address", in: keyboard.preferences.keys).hidden()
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
          suggester.highlighted = nil
        },
        onMoveUp: { stepHighlight(-1) },
        onMoveDown: { stepHighlight(1) },
        onSubmit: submit,
        onCancel: cancelEditing,
        onTabComplete: completeTopHit
      )

      if !typed.isEmpty {
        Button("Clear address", systemImage: "xmark.circle.fill") {
          typed = ""
          hasTyped = true
          suggester.highlighted = nil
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

  private var suggestions: BrowserSuggestions {
    BrowserSuggestions(
      activeQuery, in: session, sites: app.sites.running, found: suggester.found,
      leavingOut: tab.address?.absoluteString)
  }

  private func beginEditing() {
    typed = tab.address?.absoluteString ?? ""
    hasTyped = false
    openedByArrow = false
    suggester.highlighted = nil
    editing = true
    selectAllToken += 1
  }

  private func cancelEditing() {
    editing = false
    typed = tab.address?.absoluteString ?? ""

    if Keyboard.shared.preferences.vim, let window = tab.hosts.page.window {
      DispatchQueue.main.async { BrowserFocus.landOnBar(address: true, in: window) }
    }
  }

  private func stepHighlight(_ delta: Int) -> Bool {
    let items = suggestions.items

    guard !items.isEmpty else { return false }

    if !hasTyped { openedByArrow = true }

    suggester.step(delta, in: items)

    return true
  }

  private func completeTopHit() -> Bool {
    guard let completed = suggester.complete(suggestions) else { return false }

    typed = completed
    hasTyped = true

    return true
  }

  private func submit() {
    if let choice = suggester.choice(typed: typed, from: suggestions.items, in: session, engine: engine) {
      go(to: choice)
    } else {
      tab.notice = "That isn't a web address."
    }
  }

  private func select(_ item: BrowserSuggestionItem) {
    if let choice = BrowserSuggester.choice(item, in: session, engine: engine) { go(to: choice) }
  }

  private func go(to choice: BrowserSuggester.Choice) {
    switch choice {
    case .tab(let id): session.select(id)
    case .page(let url): tab.open(url)
    }

    finishEditing()
  }

  private func finishEditing() {
    let window = tab.hosts.page.window

    editing = false

    DispatchQueue.main.async { BrowserFocus.follow(session.shown?.hosts, in: window) }
  }

  private var engine: SearchEngine { app.dashboard?.searchEngine ?? .saved(nil) }
}
