import SwiftUI
import VisorKit

/// Customize Home as a phone shows it: Home's cards one per row in reading order. Drag a row to move
/// its card, which repacks the desktop's wide grid to read the same way; its switch takes a card off
/// Home or puts it back. Each change saves at once, as the web's editor does.
struct CustomizeHomeView: View {
  @Environment(AppModel.self) private var app
  // Cards turned off here, kept as rows until the page closes so a switch turns one back on.
  @State private var off: [HomeCard] = []

  private struct Row: Identifiable {
    let card: HomeCard
    let on: Bool

    var id: String { card.id }
  }

  var body: some View {
    let cards = HomeGrid.phoneOrder(app.homeCards)
    let ids = Set(cards.map(\.id))
    let rows =
      cards.map { Row(card: $0, on: true) } + off.filter { !ids.contains($0.id) }.map { Row(card: $0, on: false) }

    List {
      Section {
        ForEach(rows) { row in
          CardRow(card: row.card, on: row.on, systems: app.homeSources.servers?.systems ?? []) { on in
            toggle(row.card, on: on, cards: cards)
          } change: { changed in
            save(changed(cards))
          }
          .moveDisabled(!row.on)
        }
        .onMove { from, to in
          guard let index = from.first, index < cards.count else { return }

          save(HomeGrid.move(cards, id: cards[index].id, to: min(to > index ? to - 1 : to, cards.count - 1)))
        }
      } header: {
        Text("On Home")
      } footer: {
        Text(
          "Drag a card to change its order. A phone shows one card per row; the desktop's wide layout follows the same order."
        )
      }
      .listRowBackground(Palette.panel)

      Section("Add a card") {
        ForEach(HomeCard.Kind.allCases, id: \.self) { kind in
          let missing = missing(kind)

          Button {
            if let added = HomeGrid.add(cards, kind: kind, system: nextSystem(cards, kind)) { save(added) }
          } label: {
            HStack(spacing: 12) {
              TintedIcon(symbol: kind.symbol, tint: kind.tint)

              VStack(alignment: .leading, spacing: 1) {
                Text(kind.title).foregroundStyle(missing == nil ? Palette.text : Palette.dim)
                Text(missing.map { "Needs \($0). Connect it in Settings, Connectors." } ?? kind.hint)
                  .font(.caption).foregroundStyle(Palette.dim)
              }

              Spacer()

              Image(systemName: "plus.circle.fill").foregroundStyle(missing == nil ? Palette.accent : Palette.dim)
            }
          }
          .disabled(missing != nil || cards.count >= HomeGrid.most)
          .accessibilityIdentifier("add-\(kind.rawValue)")
        }
      }
      .listRowBackground(Palette.panel)

      Section {
        Button("Put back the default cards", role: .destructive) {
          off = []
          save(nil)
        }
      }
      .listRowBackground(Palette.panel)
    }
    .environment(\.editMode, .constant(.active))
    .scrollContentBackground(.hidden)
    .background(Palette.bg)
    .navigationTitle("Customize Home")
    .toolbarTitleDisplayMode(.large)
    .task { await app.homeSources.loadServers() }
  }

  private func save(_ cards: [HomeCard]?) {
    Task { await app.attempt("Couldn't save Home") { _ in try await app.homeSources.save(cards) } }
  }

  private func toggle(_ card: HomeCard, on: Bool, cards: [HomeCard]) {
    if on {
      if let restored = HomeGrid.restore(cards, card) { save(restored) }
    } else {
      off.removeAll { $0.id == card.id }
      off.append(card)
      save(HomeGrid.remove(cards, id: card.id))
    }
  }

  // What a kind's card reads that isn't set up, which the list says rather than add it.
  private func missing(_ kind: HomeCard.Kind) -> String? {
    switch kind {
    case .weather: app.dashboard?.homeAssistant?.connected == true ? nil : "Home Assistant"
    case .server, .containers: app.homeSources.servers?.connected == false ? "Beszel" : nil
    default: nil
    }
  }

  // The first server card shows Beszel's first system; later ones the first no card shows yet.
  private func nextSystem(_ cards: [HomeCard], _ kind: HomeCard.Kind) -> String? {
    let shown = cards.filter { $0.kind == .server }

    guard kind == .server, !shown.isEmpty, let systems = app.homeSources.servers?.systems else { return nil }

    let ids = Set(shown.map { $0.system ?? systems.first?.id ?? "" })

    return systems.first { !ids.contains($0.id) }?.id
  }
}

/// A card's row: its icon and name, what a weather or server card shows, and the switch that keeps
/// it on Home.
private struct CardRow: View {
  let card: HomeCard
  let on: Bool
  let systems: [ServersOverview.System]
  let toggle: (Bool) -> Void
  let change: (@escaping ([HomeCard]) -> [HomeCard]) -> Void

  var body: some View {
    HStack(spacing: 12) {
      TintedIcon(symbol: card.kind.symbol, tint: on ? card.kind.tint : Palette.dim)
      Text(card.kind.title).foregroundStyle(on ? Palette.text : Palette.dim).lineLimit(1)

      Spacer(minLength: 4)

      if on, card.kind == .weather {
        Menu {
          Picker(
            "Shows",
            selection: Binding(get: { card.shows }, set: { shows in change { HomeGrid.show($0, id: card.id, shows) } })
          ) {
            ForEach(HomeCard.Shows.allCases, id: \.self) { Text($0.title).tag($0) }
          }
        } label: {
          MenuValue(text: card.shows.title)
        }
        .accessibilityIdentifier("weather-shows")
      }

      if on, card.kind == .server, !systems.isEmpty {
        Menu {
          Picker(
            "System",
            selection: Binding(
              get: { card.system ?? systems[0].id }, set: { id in change { HomeGrid.showSystem($0, id: card.id, id) } })
          ) {
            ForEach(systems) { Text($0.name).tag($0.id) }
          }
        } label: {
          MenuValue(text: systems.first { $0.id == card.system }?.name ?? systems[0].name)
        }
      }

      Toggle("Show \(card.kind.title) on Home", isOn: Binding(get: { on }, set: toggle)).labelsHidden()
    }
  }
}

private struct MenuValue: View {
  let text: String

  var body: some View {
    HStack(spacing: 3) {
      Text(text).lineLimit(1)
      Image(systemName: "chevron.up.chevron.down").font(.caption2)
    }
    .font(.subheadline)
    .foregroundStyle(Palette.accent)
  }
}
