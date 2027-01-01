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
  @Environment(\.paneModel) private var holder
  @Environment(PaneStore.self) private var store
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var room = BarRoom(width: 800, adding: false)

  private var session: BrowserSession { model.session }
  private var paneModel: PaneModel? { pane == nil ? nil : holder }

  var body: some View {
    VStack(spacing: 0) {
      if showsTabs, pane.map(store.floats) ?? true || session.shown == nil, let client = app.client {
        BrowserTabStrip(session: session, client: client, inPane: false).vimControls(.browserBar)
      }

      if let paneModel, let tab = session.shown {
        PaneBar(model: paneModel) { fit, _ in
          Group {
            if let client = app.client {
              if fit == .narrow {
                BrowserTabMenu(session: session, shown: tab, client: client)
              } else {
                BrowserTabStrip(session: session, client: client, inPane: true)
              }
            }
          }
          .padding(.trailing, PaneArrangeButtons.width)
          .vimControls(.browserBar)
        } content: { _ in
          BrowserBar(session: session, tab: tab, room: room, pane: paneModel.id).vimControls(.browserBar)
        }
      }

      if let conversation = model.conversation, let pane {
        LinkedConversationBanner(conversation: conversation, pane: pane, kind: "browser")
      }

      if app.client != nil {
        if let tab = session.shown {
          if pane == nil {
            BrowserBar(session: session, tab: tab, room: room)
              .vimControls(.browserBar)
              .padding(.top, showsTabs ? 0 : Space.xs)
              .padding(.horizontal, Space.floatInset)
              .padding(.bottom, Space.xs)
              .overlay(alignment: .bottom) {
                Rectangle().fill(Palette.borderSubtle).frame(height: 1).padding(.horizontal, Space.floatInset)
              }
          }

          MediaBar(tab: tab).id(tab.id)

          if let status = status(tab) { statusLine(status) }

          DownloadNotices(downloads: tab.downloads)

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
          FloatingNewTab(session: session, client: client)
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
      [inPane = pane != nil, adding = session.shown.flatMap { AddExtensionButton.offers(on: $0) } != nil] in
      inPane
        ? BarRoom(paneWidth: $0.size.width, adding: adding) : BarRoom(width: $0.size.width, adding: adding)
    } action: {
      room = $0
    }
    .onChange(of: focused && !covered, initial: true) { _, inUse in
      if inUse { ExtensionWindows.shared.use(session) }
    }
    .background {
      // oxlint-disable-next-line visor/comments -- SwiftUI can drop a window's first page when a task changes it before it was drawn
      Color.clear
        .task(id: app.client?.server.origin) {
          guard let client = app.client else { return }

          model.start(client)
        }
        .mounted(at: .sidebar)
    }
    .background {
      if showsTabs {
        Button("New tab") { session.newTab() }.keyboardShortcut("t", modifiers: [.command, .option]).hidden()
      }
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
      .browserStatusLine()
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
  let client: VisorClient
  let inPane: Bool

  var body: some View {
    if inPane {
      track
    } else {
      track
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Space.floatInset)
        .padding(.vertical, Space.xs)
    }
  }

  private var track: some View {
    HStack(spacing: 2) {
      ViewThatFits(in: .horizontal) {
        tabs
        ScrollView(.horizontal) { tabs }.scrollIndicators(.hidden).scrollEdgeFades(.horizontal)
      }

      TabAddButton(tip: "New tab", keys: "⌥⌘T") { session.newTab() }
    }
    .tabTrack()
  }

  private var tabs: some View {
    HStack(spacing: 2) {
      ForEach(session.tabs) { tab in
        BrowserTabButton(tab: tab, chosen: tab.id == session.shown?.id) {
          session.select(tab.id)
        } close: {
          DeskMotion.panel { session.close(tab.id, client: client) }
        }
      }
    }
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
            .font(.desk(.note, weight: .medium))
            .foregroundStyle(chosen || hovering ? Palette.text : Palette.muted)
            .lineLimit(1)
            .truncationMode(.tail)

          MediaUseBadge(media: tab.media)
        }
        .frame(minWidth: 56, maxWidth: 164, alignment: .leading)
        .contentShape(.capsule)
      }
      .buttonStyle(.plain)
      .accessibilityAddTraits(chosen ? .isSelected : [])
      .help(tab.address?.absoluteString ?? tab.label)

      TabCloseButton(name: tab.label, shown: chosen || hovering, close: close)
    }
    .padding(.leading, Space.sm)
    .padding(.trailing, Space.xxs)
    .frame(height: TabTrack.tab)
    .tabFill(shown: chosen, hovered: hovering)
    .animation(DeskMotion.hover, value: chosen)
    .animation(DeskMotion.hover, value: hovering)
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
