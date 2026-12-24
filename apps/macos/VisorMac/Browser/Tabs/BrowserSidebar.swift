import AppKit
import SwiftUI
import VisorKit

struct BrowserSidebar: View {
  @Environment(AppModel.self) private var app
  @Environment(VimFocus.self) private var vimFocus
  let session: BrowserSession
  @State private var cursor: BrowserTab.ID?

  var body: some View {
    let ring = vimFocus.holdsCursor(in: .sidebar)
    let active = cursor ?? session.shown?.id

    List(
      selection: Binding {
        active
      } set: { id in
        cursor = id

        if !vimFocus.keyboardFocused { ListRowClick.handleOrRun { open(id) } }
      }
    ) {
      ForEach(session.tabs) { tab in
        BrowserTabRow(tab: tab, chosen: tab.id == session.shown?.id, focused: ring && tab.id == active) {
          close(tab.id)
        }
        .onTapGesture { ListRowClick.handleTap { open(tab.id) } }
        .itemActions { actions(tab) }
        .tag(tab.id)
      }
      .onMove { session.move(from: $0, to: $1) }

      newTab.selectionDisabled()
    }
    .listSelectionHidden()
    .listStyle(.sidebar)
    .scrollContentBackground(.hidden)
    .environment(\.defaultMinListRowHeight, SidebarRowLabel.height)
    .contentMargins(.vertical, Space.sm, for: .scrollContent)
    .scrollEdgeFades()
    .frame(maxHeight: .infinity)
    .focusSection()
    .onKeyPress(.return) {
      guard let active else { return .ignored }

      open(active)

      return .handled
    }
    .onChange(of: session.shown?.id) { cursor = nil }
    .onChange(of: ring) { if !ring { cursor = nil } }
    .accessibilityLabel("Browser tabs")
  }

  private var reach: BrowserReach? {
    app.client.map { BrowserReach(client: $0, linkedHosts: app.group.hosts) }
  }

  private var newTab: some View {
    Button {
      session.newTab()
    } label: {
      HStack(spacing: Space.xs) {
        Image(systemName: "plus").frame(width: 17, height: 17)
        Text("New tab")
      }
      .font(.system(size: 14))
      .foregroundStyle(Palette.muted)
      .frame(maxWidth: .infinity, minHeight: SidebarRowLabel.height - 2 * Space.xxs, alignment: .leading)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .keyboardShortcut("t", modifiers: [.command, .option])
    .disabled(reach == nil)
    .sidebarRow(chosen: false, focused: false)
  }

  @ViewBuilder
  private func actions(_ tab: BrowserTab) -> some View {
    if let address = tab.address {
      if let page = tab.page { FavoriteAction(page: page) }
      Button("Copy address", systemImage: "link") { Clipboard.copy(address.absoluteString) }
      Button("Open in your browser", systemImage: "safari") { NSWorkspace.shared.open(address) }

      Divider()
    }

    Button("Close tab", systemImage: "xmark") { close(tab.id) }

    if session.tabs.count > 1 {
      Button("Close other tabs") {
        DeskMotion.panel {
          session.select(tab.id)
          for other in session.tabs where other.id != tab.id { session.close(other.id) }
        }
      }
    }
  }

  private func open(_ id: BrowserTab.ID?) {
    guard let id else { return }

    session.choosingTab = false
    session.select(id)
  }

  private func close(_ id: BrowserTab.ID) {
    DeskMotion.panel {
      session.close(id)
      if let reach { session.start(reach) }
    }
  }
}

private struct BrowserTabRow: View {
  let tab: BrowserTab
  let chosen: Bool
  let focused: Bool
  let close: () -> Void
  @State private var hovering = false

  var body: some View {
    HStack(spacing: Space.xs) {
      BrowserFavicon(image: tab.favicon, size: 16).frame(width: 17, height: 17)

      Text(tab.label).font(.system(size: 14)).foregroundStyle(Palette.text).lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)

      MediaUseBadge(media: tab.media)

      Button("Close \(tab.label)", systemImage: "xmark", action: close)
        .labelStyle(.iconOnly)
        .font(.system(size: 10, weight: .bold))
        .foregroundStyle(Palette.dim)
        .frame(width: 20, height: 20)
        .contentShape(.circle)
        .buttonStyle(.plain)
        .opacity(chosen || hovering ? 1 : 0)
        .hint("Close tab")
    }
    .frame(minHeight: SidebarRowLabel.height - 2 * Space.xxs)
    .contentShape(.rect)
    .sidebarRow(chosen: chosen, focused: focused)
    .onHover { hovering = $0 }
    .help(tab.address?.absoluteString ?? tab.label)
    .accessibilityAddTraits(chosen ? .isSelected : [])
  }
}
