import SwiftUI
import VisorKit

struct StartGroupView: View {
  let group: NewTabPage.Group
  let start: BrowserStart
  let open: (String) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      HStack(spacing: Space.sm) {
        Text(group.id.words.name)
          .font(.system(size: 14, weight: .semibold))
          .foregroundStyle(Palette.muted)
          .accessibilityAddTraits(.isHeader)

        Spacer(minLength: 0)

        if let dashboard = group.dashboard {
          Button("Proxy dashboard") { open(dashboard) }
            .buttonStyle(.plain)
            .font(.system(size: 14))
            .foregroundStyle(Palette.teal)
            .pointerStyle(.link)
            .padding(.horizontal, Space.xs)
            .padding(.vertical, Space.xxs)
            .startStop(group.id, dashboard, in: .rect(cornerRadius: 8), start: start)
            .padding(.trailing, -Space.xs)
        }
      }
      .frame(minHeight: 32)

      switch group.id {
      case .favorites:
        StartGrid(least: 92, gap: CGSize(width: Space.sm, height: Space.md)) {
          ForEach(group.items) { StartTile(item: $0, start: start, open: open) }
        }
      case .proxied:
        StartGrid(least: 280, gap: CGSize(width: Space.sm, height: Space.sm)) {
          ForEach(group.cards) { StartCard(card: $0, start: start, open: open) }
        }
      case .localhost, .recent:
        StartGrid(least: 280, gap: CGSize(width: Space.sm, height: Space.xxs)) {
          ForEach(group.items) { StartRow(section: group.id, item: $0, start: start, open: open) }
        }
        .padding(.horizontal, -Space.xs)
      }
    }
  }
}

private struct StartTile: View {
  @Environment(AppModel.self) private var app
  let item: NewTabPage.Item
  let start: BrowserStart
  let open: (String) -> Void
  @State private var hovering = false

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 16, style: .continuous)

    Button {
      open(item.url)
    } label: {
      VStack(spacing: Space.xs) {
        StartIcon(item: item, size: 28)
          .frame(width: 60, height: 60)
          .windowSurface(hovering ? Palette.active : WindowLayer.card, in: shape)
          .overlay { shape.strokeBorder(CardLook.edge) }
          .startStop(.favorites, item.url, in: shape, start: start)

        Text(item.title).font(.system(size: 13)).foregroundStyle(Palette.text).lineLimit(1)
      }
      .frame(maxWidth: .infinity)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .onHover { hovering = $0 }
    .overlay(alignment: .top) {
      if start.customizing {
        Button("Remove \(item.title) from Favorites", systemImage: "xmark") { remove() }
          .labelStyle(.iconOnly)
          .font(.system(size: 10, weight: .bold))
          .foregroundStyle(Palette.text)
          .frame(width: 22, height: 22)
          .background(Palette.active, in: .circle)
          .overlay { Circle().strokeBorder(Palette.borderStrong) }
          .contentShape(.circle)
          .buttonStyle(.plain)
          .offset(x: 30, y: -8)
      }
    }
    .itemActions { PageActions(item: item) }
    .hint(item.address, shown: !start.customizing)
  }

  private func remove() { NewTabChoices.shared.toggle(item.page, app: app) }
}

private struct StartCard: View {
  let card: NewTabPage.Card
  let start: BrowserStart
  let open: (String) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      VStack(alignment: .leading, spacing: 2) {
        if !card.key.isEmpty { Text(card.key).font(.mono(13)).foregroundStyle(Palette.dim) }

        if !card.title.isEmpty {
          Text(card.title).font(.system(size: 15, weight: .medium)).foregroundStyle(Palette.text).lineLimit(2)
        }
      }

      WrappingRow(spacing: Space.xs) {
        ForEach(card.items) { item in
          Button(item.title) { open(item.url) }
            .buttonStyle(BoardButtonStyle(small: true))
            .startStop(.proxied, item.url, in: .capsule, start: start)
            .itemActions {
              PageActions(item: NewTabPage.Item(url: item.url, title: named(item), icon: item.icon))
            }
            .hint(item.address)
        }
      }
    }
    .padding(.horizontal, Space.md)
    .padding(.top, 14)
    .padding(.bottom, Space.md)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .boardCard()
    .accessibilityElement(children: .contain)
    .accessibilityLabel([card.key, card.title].filter { !$0.isEmpty }.joined(separator: ", "))
  }

  private func named(_ item: NewTabPage.Item) -> String {
    let name = card.key.isEmpty ? card.title : card.key

    return name == item.title ? name : "\(name) \(item.title)"
  }
}

private struct StartRow: View {
  @Environment(AppModel.self) private var app
  let section: NewTab.SectionID
  let item: NewTabPage.Item
  let start: BrowserStart
  let open: (String) -> Void
  @State private var hovering = false

  var body: some View {
    let pinned = Favorite.holds(NewTabChoices.shared.favorites(app), item.url)
    let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)
    let reached = start.holdsKeys && start.cursor == StartStop.id(section, item.url)

    HStack(spacing: 0) {
      Button {
        open(item.url)
      } label: {
        HStack(spacing: Space.sm) {
          StartIcon(item: item, size: 20)
            .frame(width: 36, height: 36)
            .windowSurface(WindowLayer.card, in: .rect(cornerRadius: 8))

          VStack(alignment: .leading, spacing: 2) {
            Text(item.title).font(.system(size: 15)).foregroundStyle(Palette.text)
            Text(item.address).font(.mono(12)).foregroundStyle(Palette.dim)
          }
          .lineLimit(1)
          .frame(maxWidth: .infinity, alignment: .leading)
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)

      Button(
        pinned ? "Remove \(item.title) from Favorites" : "Add \(item.title) to Favorites",
        systemImage: pinned ? "star.fill" : "star"
      ) {
        NewTabChoices.shared.toggle(item.page, app: app)
      }
      .labelStyle(.iconOnly)
      .buttonStyle(.plain)
      .font(.system(size: 15))
      .foregroundStyle(pinned ? Palette.yellow : Palette.muted)
      .frame(width: 40, height: 40)
      .contentShape(.rect)
      .opacity(pinned || hovering || reached ? 1 : 0)
      .hint(pinned ? "Remove from Favorites" : "Add to Favorites")
    }
    .padding(.leading, 10)
    .padding(.trailing, Space.xxs)
    .frame(height: 56)
    .background(hovering ? Palette.text.opacity(0.06) : .clear, in: shape)
    .startStop(section, item.url, in: shape, start: start)
    .onHover { hovering = $0 }
    .itemActions { PageActions(item: item) }
  }
}

private struct PageActions: View {
  let item: NewTabPage.Item

  var body: some View {
    FavoriteAction(page: item.page)
    Button("Copy address", systemImage: "link") { Clipboard.copy(item.url) }
  }
}

struct FavoriteAction: View {
  @Environment(AppModel.self) private var app
  let page: Favorite

  var body: some View {
    let pinned = Favorite.holds(NewTabChoices.shared.favorites(app), page.url)

    Button(pinned ? "Remove from Favorites" : "Add to Favorites", systemImage: pinned ? "star.slash" : "star") {
      NewTabChoices.shared.toggle(page, app: app)
    }
  }
}
