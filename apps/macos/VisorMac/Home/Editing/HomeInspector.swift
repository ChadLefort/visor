import SwiftUI
import VisorKit

struct HomeInspector: View {
  static let width: CGFloat = 300

  @Environment(AppModel.self) private var app
  let cards: [HomeCard]
  let picked: HomeCard?
  let place: (String, HomeBox) -> Void
  let change: ([HomeCard]) -> Void
  let remove: (String) -> Void
  let add: (HomeCard.Kind) -> Void
  let moveRing: (HomeUsageCorner) -> Void

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Space.xl) {
        VStack(alignment: .leading, spacing: Space.lg) {
          if let picked, let box = picked.box {
            settings(picked, box)
          } else {
            Text(
              cards.isEmpty
                ? "Home has no cards yet. Add the ones you want below."
                : "Pick a card to change its size or remove it. Drag a card to move it, or its corner to resize it."
            )
            .font(.desk(.note))
            .foregroundStyle(Palette.muted)
          }
        }

        Divider().overlay(Palette.borderSubtle)

        VStack(alignment: .leading, spacing: Space.xxs) { library }

        Divider().overlay(Palette.borderSubtle)

        HomeUsageCornerSetting(move: moveRing)
      }
      .padding(Space.xl)
    }
    .scrollIndicators(.never)
    .scrollEdgeFades()
    .controlGlass(in: .rect(cornerRadius: 22))
  }

  @ViewBuilder private func settings(_ card: HomeCard, _ box: HomeBox) -> some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      Text(card.kind.title).font(.desk(.body, weight: .semibold)).foregroundStyle(Palette.text)
      Text("Column \(box.x + 1), row \(box.y + 1)").font(.desk(.note)).foregroundStyle(Palette.muted)
    }

    Grid(horizontalSpacing: Space.sm, verticalSpacing: Space.sm) {
      GridRow {
        round("Narrower", "minus") { place(card.id, box.sized(-1, 0)) }.disabled(box.w <= 1)
        Text("Width **\(box.w)** of \(HomeGrid.columns)").monospacedDigit().frame(maxWidth: .infinity)
        round("Wider", "plus") { place(card.id, box.sized(1, 0)) }.disabled(box.x + box.w >= HomeGrid.columns)
      }

      GridRow {
        round("Shorter", "minus") { place(card.id, box.sized(0, -1)) }.disabled(box.h <= 1)
        Text("Height **\(box.h)** rows").monospacedDigit().frame(maxWidth: .infinity)
        round("Taller", "plus") { place(card.id, box.sized(0, 1)) }.disabled(box.h >= HomeGrid.cardRows)
      }
    }
    .font(.desk(.note))
    .foregroundStyle(Palette.text)

    HStack(spacing: Space.xs) {
      Text("Move").font(.desk(.note)).foregroundStyle(Palette.muted)
      Spacer()
      move("Left", "chevron.left", card, box.moved(-1, 0)).disabled(box.x == 0)
      move("Up", "chevron.up", card, box.moved(0, -1)).disabled(box.y == 0)
      move("Down", "chevron.down", card, box.moved(0, 1))
      move("Right", "chevron.right", card, box.moved(1, 0)).disabled(box.x + box.w >= HomeGrid.columns)
    }

    sizes(card, box)

    if card.kind == .weather {
      Picker(
        "Shows", selection: Binding(get: { card.shows }, set: { change(HomeGrid.show(cards, id: card.id, $0)) })
      ) {
        ForEach(HomeCard.Shows.allCases, id: \.self) { Text($0.title).tag($0) }
      }
    }

    if card.kind == .server {
      let systems = app.homeSources.servers?.systems ?? []

      Picker(
        "System",
        selection: Binding(get: { card.system }, set: { change(HomeGrid.showSystem(cards, id: card.id, $0)) })
      ) {
        Text("First listed").tag(String?.none)
        ForEach(systems) { Text($0.name).tag(Optional($0.id)) }

        if let gone = card.system, !systems.contains(where: { $0.id == gone }) {
          Text("Not in Beszel now").tag(Optional(gone))
        }
      }
    }

    Button(role: .destructive) {
      remove(card.id)
    } label: {
      Text("Remove card").frame(maxWidth: .infinity)
    }
    .buttonStyle(BoardButtonStyle())
  }

  private func move(_ name: String, _ symbol: String, _ card: HomeCard, _ box: HomeBox) -> some View {
    round("Move \(name.lowercased())", symbol) { place(card.id, box) }
  }

  private func round(_ name: String, _ symbol: String, action: @escaping () -> Void) -> some View {
    Button(name, systemImage: symbol, action: action)
      .buttonStyle(ToolbarButtonStyle(iconOnly: true))
      .hint(name)
  }

  private func sizes(_ card: HomeCard, _ box: HomeBox) -> some View {
    let presets = HomeGrid.presets(card.kind, shows: card.shows)
    let current = presets.first { $0.value.w == box.w && $0.value.h == box.h }?.key

    return DeskSegments(
      label: "Size",
      selection: Binding(
        get: { current },
        set: { preset in
          guard let size = preset.flatMap({ presets[$0] }) else { return }

          place(card.id, HomeBox(x: box.x, y: box.y, w: size.w, h: size.h))
        }),
      choices: HomeGrid.Preset.allCases.map { (Optional($0), $0.rawValue.capitalized) })
  }

  @ViewBuilder private var library: some View {
    let full = cards.count >= HomeGrid.most

    Text("Add a card").heading().padding(.bottom, Space.xs)

    if full {
      Text("Home holds \(HomeGrid.most) cards. Remove one to add another.").font(.desk(.note))
        .foregroundStyle(Palette.dim)
    }

    VStack(spacing: Space.xxs) {
      ForEach(HomeCard.Kind.allCases, id: \.self) { kind in
        let missing = kind.needs(
          homeAssistant: app.dashboard?.homeAssistant?.connected == true, servers: app.homeSources.servers?.connected)

        Button {
          add(kind)
        } label: {
          HStack(spacing: Space.sm) {
            Image(systemName: kind.symbol).foregroundStyle(Palette.accent)
              .frame(width: 32, height: 32)
              .background(Palette.accentSoft, in: .rect(cornerRadius: 9))

            VStack(alignment: .leading, spacing: 2) {
              Text(kind.title).font(.desk(.note)).foregroundStyle(Palette.text)
              Text(
                missing.map {
                  "Needs \($0). Connect it in \((kind == .weather ? Connector.homeAssistant : .beszel).settingsPlace)."
                } ?? kind.hint
              )
              .font(.desk(.note)).foregroundStyle(Palette.muted)
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            Image(systemName: "plus").font(.system(size: 12, weight: .semibold)).foregroundStyle(Palette.text)
              .frame(width: 28, height: 28)
              .background(Palette.text.opacity(0.1), in: .circle)
              .accessibilityHidden(true)
          }
          .padding(.vertical, Space.xs)
          .padding(.horizontal, Space.xs)
        }
        .buttonStyle(HoverRowStyle(radius: Space.xs))
        .disabled(missing != nil || full)
        .opacity(missing != nil || full ? 0.5 : 1)
      }
    }
    .padding(.horizontal, -Space.xs)
  }
}
