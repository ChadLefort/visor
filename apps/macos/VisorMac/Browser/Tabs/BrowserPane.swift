import AppKit
import SwiftUI
import VisorKit

struct BrowserPaneView: View {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  let model: BrowserPaneModel
  var pane: PaneID?
  var showsTabs = true
  @Environment(\.paneFocused) private var focused
  @Environment(\.vimCovered) private var covered
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var room = BarRoom(width: 800, adding: false)

  private var session: BrowserSession { model.session }

  var body: some View {
    VStack(spacing: 0) {
      if let conversation = model.conversation, let pane {
        LinkedConversationBanner(conversation: conversation, pane: pane, kind: "browser")
      }

      if let client = app.client {
        let reach = BrowserReach(client: client, linkedHosts: app.group.hosts)

        if showsTabs { BrowserTabStrip(session: session, reach: reach).vimControls(.browserBar) }

        if let tab = session.shown {
          BrowserBar(session: session, tab: tab, room: room)
            .vimControls(.browserBar)
            .padding(.top, showsTabs ? 0 : Space.xs)

          if let status = status(tab) { statusLine(status) }

          BrowserPage(tab: tab, picked: session.picker?.outline)
            .id(tab.id)
            .task(id: tab.browserReady && keyboard.preferences.vim) {
              if tab.browserReady { await tab.followKeys(keyboard.preferences.vim) }
            }
            .overlay(alignment: .top) { loading(tab) }
            .clipShape(PaneLook.shape)
            .overlay { PaneLook.shape.strokeBorder(Palette.borderSubtle) }
            .padding(.top, Space.xs)
            .padding([.horizontal, .bottom], Space.floatInset)
        }
      }
    }
    .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    .overlay {
      ZStack {
        if session.choosingTab, let client = app.client {
          FloatingNewTab(session: session, reach: BrowserReach(client: client, linkedHosts: app.group.hosts))
            .transition(DeskMotion.palette(still: still))
        }
      }
      .animation(DeskMotion.fade, value: session.choosingTab)
    }
    .clipped()
    .background {
      if session.tabs.count > 1 { Color.clear.vimTabs(step: step) }
    }
    .onGeometryChange(for: BarRoom.self) {
      [adding = session.shown.flatMap { AddExtensionButton.offers(on: $0) } != nil] in
      BarRoom(width: $0.size.width, adding: adding)
    } action: {
      room = $0
    }
    .onChange(of: focused && !covered, initial: true) { _, inUse in
      if inUse { ExtensionWindows.shared.use(session) }
    }
    .task(id: app.client?.server.origin) {
      guard let client = app.client else { return }

      model.start(BrowserReach(client: client, linkedHosts: app.group.hosts))
    }
    .paneValue(
      \.pageHistory,
      session.shown.map { tab in
        PageHistory(
          canGoBack: tab.canGoBack, canGoForward: tab.canGoForward, back: tab.back,
          forward: tab.forward, web: tab.hosts.page)
      }
    )
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Browser")
  }

  private func step(_ by: Int) {
    let tabs = session.tabs

    guard let shown = session.shown, let at = tabs.firstIndex(where: { $0.id == shown.id }) else { return }

    let window = shown.hosts.page.window
    let held = BrowserFocus.keys(window?.firstResponder) === shown.keys

    session.select(tabs[(at + by + tabs.count) % tabs.count].id)

    if held { DispatchQueue.main.async { BrowserFocus.follow(session.shown?.hosts, in: window) } }
  }

  private func status(_ tab: BrowserTab) -> String? {
    if session.picker?.mode == .element { return BrowserPicker.hint }

    return session.picker?.problem ?? tab.notice
  }

  private func statusLine(_ text: String) -> some View {
    Text(text)
      .font(.system(size: 12.5))
      .foregroundStyle(Palette.text)
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, Space.md)
      .padding(.vertical, Space.xs)
      .background(Palette.accentSoft, in: .rect(cornerRadius: Space.xs))
      .overlay { RoundedRectangle(cornerRadius: Space.xs).strokeBorder(Palette.borderSubtle) }
      .padding(.horizontal, Space.floatInset)
      .padding(.top, Space.xs)
      .accessibilityAddTraits(.updatesFrequently)
  }

  @ViewBuilder
  private func loading(_ tab: BrowserTab) -> some View {
    if tab.loading, tab.address != nil {
      GeometryReader { space in
        Capsule().fill(Palette.accent).frame(width: space.size.width * max(0.08, tab.progress), height: 2)
      }
      .frame(height: 2)
      .transition(.opacity)
      .allowsHitTesting(false)
    }
  }
}

private struct BrowserPage: View {
  let tab: BrowserTab
  let picked: CGRect?

  var body: some View {
    ZStack {
      if tab.address == nil {
        BrowserStartPage(tab: tab)
      } else {
        BrowserTabView(hosts: tab.hosts)
          // oxlint-disable-next-line visor/comments -- Chromium shows white until a page has painted, and its own setting for that color also fills pages without a background
          .overlay { if tab.drawing { Palette.bg.allowsHitTesting(false) } }
          .overlay(alignment: .topLeading) { if let picked { outline(picked) } }
          .overlay {
            if let problem = tab.problem {
              ContentUnavailableView {
                Label(problem.title, systemImage: "globe")
              } description: {
                Text(problem.line)
              } actions: {
                HStack(spacing: Space.sm) {
                  if problem == .hung {
                    Button("Wait") { tab.waitForPage() }
                  }

                  Button(problem.action) { tab.reload() }
                }
                .buttonStyle(BoardButtonStyle())
              }
              .frame(maxWidth: .infinity, maxHeight: .infinity)
              .background(Palette.bg)
            }
          }
      }
    }
    .task(id: "\(tab.address?.absoluteString ?? "") \(tab.loading) \(tab.iconURL ?? "")") {
      guard let address = tab.address, !tab.loading else { return }

      BrowserHistory.remember(address, title: tab.title, icon: tab.iconURL)
    }
  }

  private func outline(_ frame: CGRect) -> some View {
    let shape = RoundedRectangle(cornerRadius: 6, style: .continuous)

    return shape.fill(Palette.accent.opacity(0.12))
      .overlay { shape.strokeBorder(Palette.accent, lineWidth: 1.5) }
      .frame(width: frame.width + 4, height: frame.height + 4)
      .offset(x: frame.minX - 2, y: frame.minY - 2)
      .allowsHitTesting(false)
      .accessibilityHidden(true)
  }
}

private struct BrowserTabStrip: View {
  let session: BrowserSession
  let reach: BrowserReach

  var body: some View {
    HStack(spacing: Space.xxs) {
      ScrollView(.horizontal) {
        HStack(spacing: Space.xxs) {
          ForEach(session.tabs) { tab in
            BrowserTabButton(tab: tab, chosen: tab.id == session.shown?.id) {
              session.select(tab.id)
            } close: {
              DeskMotion.panel {
                session.close(tab.id)
                session.start(reach)
              }
            }
          }
        }
        .padding(.vertical, 2)
      }
      .scrollIndicators(.hidden)
      .scrollEdgeFades(.horizontal)

      Button("New tab", systemImage: "plus") { session.newTab() }
        .labelStyle(.iconOnly)
        .barCapsule()
        .hint("New tab")
        .keyboardShortcut("t", modifiers: [.command, .option])
    }
    .padding(.horizontal, Space.floatInset)
    .padding(.top, Space.xs)
    .padding(.bottom, Space.xs)
  }
}

private struct BrowserTabButton: View {
  let tab: BrowserTab
  let chosen: Bool
  let select: () -> Void
  let close: () -> Void
  @State private var hovering = false

  var body: some View {
    HStack(spacing: Space.xxs) {
      Button(action: select) {
        HStack(spacing: 6) {
          BrowserFavicon(image: tab.favicon).opacity(chosen ? 1 : 0.75)

          Text(tab.label)
            .font(.system(size: 12, weight: chosen ? .medium : .regular))
            .foregroundStyle(chosen || hovering ? Palette.text : Palette.muted)
            .lineLimit(1)
            .truncationMode(.tail)
        }
        .frame(minWidth: 56, maxWidth: 164, alignment: .leading)
        .contentShape(.capsule)
      }
      .buttonStyle(.plain)
      .accessibilityAddTraits(chosen ? .isSelected : [])
      .help(tab.address?.absoluteString ?? tab.label)

      Button("Close \(tab.label)", systemImage: "xmark", action: close)
        .labelStyle(.iconOnly)
        .font(.system(size: 9, weight: .bold))
        .foregroundStyle(Palette.dim)
        .frame(width: 18, height: 18)
        .contentShape(.circle)
        .buttonStyle(.plain)
        .opacity(chosen || hovering ? 1 : 0)
        .hint("Close tab")
    }
    .padding(.leading, Space.sm)
    .padding(.trailing, 6)
    .frame(height: 30)
    .background {
      if !chosen, hovering { Capsule().fill(Palette.text.opacity(0.06)) }
    }
    .controlGlass(in: .capsule, tint: chosen ? nil : .clear)
    .opacity(chosen ? 1 : 0.9)
    .onHover { hovering = $0 }
    .itemActions {
      Button("Close tab", systemImage: "xmark", action: close)

      if let address = tab.address {
        if let page = tab.page { FavoriteAction(page: page) }
        Button("Copy address", systemImage: "link") { Clipboard.copy(address.absoluteString) }
      }
    }
  }
}

struct BrowserFavicon: View {
  let image: NSImage?
  var size: CGFloat = 14

  var body: some View {
    if let image {
      Image(nsImage: image).resizable().interpolation(.high).scaledToFit()
        .frame(width: size, height: size)
        .clipShape(.rect(cornerRadius: 2))
    } else {
      Image(systemName: "globe").font(.system(size: size - 2)).foregroundStyle(Palette.dim).frame(
        width: size, height: size)
    }
  }
}
