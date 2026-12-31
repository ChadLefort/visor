import SwiftUI
import VisorKit

struct BrowserTabMenu: View {
  let session: BrowserSession
  let shown: BrowserTab
  let client: VisorClient
  @State private var open = false
  @State private var width = PopoverWidth.short

  var body: some View {
    Button {
      open.toggle()
    } label: {
      HStack(spacing: Space.xs) {
        BrowserFavicon(image: shown.favicon)

        Text(shown.label)
          .font(.desk(.body, weight: .medium))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
          .frame(maxWidth: .infinity, alignment: .leading)

        if session.tabs.count > 1 {
          Text(session.tabs.count, format: .number)
            .font(.desk(.tag, weight: .semibold))
            .foregroundStyle(Palette.muted)
            .monospacedDigit()
            .padding(.horizontal, 6)
            .frame(minWidth: 18, minHeight: 16)
            .background(Palette.text.opacity(0.1), in: .capsule)
        }

        Image(systemName: open ? "chevron.up" : "chevron.down")
          .font(.system(size: 10, weight: .semibold))
          .foregroundStyle(Palette.muted)
      }
      .padding(.horizontal, Space.sm)
      .frame(height: ControlHeight.small)
      .controlGlass(in: .capsule, tint: open ? Palette.accent.opacity(0.3) : nil)
      .contentShape(.capsule)
    }
    .buttonStyle(.plain)
    .onGeometryChange(for: CGFloat.self, of: \.size.width) { width = $0 }
    .accessibilityLabel("Tabs")
    .accessibilityValue("\(shown.label), \(session.tabs.count) open")
    .hint("Tabs")
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      BrowserTabList(
        session: session, client: client, width: min(max(width, PopoverWidth.short), PopoverWidth.rich)
      ) {
        open = false
      }
    }
  }
}

private struct BrowserTabList: View {
  private enum Row: Hashable {
    case tab(BrowserTab.ID)
    case add
  }

  let session: BrowserSession
  let client: VisorClient
  let width: CGFloat
  let dismiss: () -> Void
  @State private var highlighted: Row?

  var body: some View {
    PopoverListFrame(
      title: "Tabs", count: session.tabs.count, width: width, maxHeight: 420, highlighted: highlighted
    ) {
      VStack(spacing: 2) {
        ForEach(session.tabs) { tab in
          BrowserTabRow(
            tab: tab, chosen: tab.id == session.shown?.id, highlighted: highlighted == .tab(tab.id)
          ) {
            choose(.tab(tab.id))
          } close: {
            DeskMotion.panel { session.close(tab.id, client: client) }
          }
          .id(Row.tab(tab.id))
        }
      }
      .padding(Space.xs)
    } footer: {
      PopoverFooterRow(symbol: "plus", title: "New tab", chosen: highlighted == .add) { choose(.add) }
    }
    .popoverKeys(
      session.tabs.map { .tab($0.id) } + [.add], highlighted: $highlighted, close: dismiss, choose: choose)
  }

  private func choose(_ row: Row) {
    dismiss()

    switch row {
    case .tab(let id): session.select(id)
    case .add: session.newTab()
    }
  }
}

private struct BrowserTabRow: View {
  let tab: BrowserTab
  let chosen: Bool
  let highlighted: Bool
  let select: () -> Void
  let close: () -> Void
  @Environment(VimFocus.self) private var vimFocus

  var body: some View {
    let tile = RoundedRectangle(cornerRadius: 9, style: .continuous)

    Button(action: select) {
      HStack(spacing: Space.sm) {
        BrowserFavicon(image: tab.favicon, size: 18)
          .frame(width: 34, height: 34)
          .background(chosen ? Palette.accent.opacity(0.18) : Palette.text.opacity(0.06), in: tile)

        VStack(alignment: .leading, spacing: 3) {
          Text(tab.label)
            .font(.desk(.row, weight: chosen ? .semibold : .medium))
            .foregroundStyle(Palette.text)

          if let address = tab.address {
            Text(BrowserAddressFormatting.compactHost(for: address) + (address.path == "/" ? "" : address.path))
              .font(.desk(.caption))
              .foregroundStyle(Palette.dim)
          }
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)

        MediaUseBadge(media: tab.media)
      }
      .padding(.leading, Space.xs)
      .padding(.trailing, PaneHeaderButton.side + Space.sm)
      .frame(height: 54)
      .rowHighlight(chosen: chosen || highlighted, focused: highlighted && vimFocus.showsRing, radius: Space.rowRadius)
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(chosen ? .isSelected : [])
    .help(tab.address?.absoluteString ?? tab.label)
    .overlay(alignment: .trailing) {
      PaneHeaderButton(symbol: "xmark", label: "Close tab", key: nil, run: close).padding(.trailing, Space.xs)
    }
  }
}

extension BrowserSession {
  func close(_ tab: BrowserTab.ID, client: VisorClient) {
    close(tab)
    start(client)
  }
}
