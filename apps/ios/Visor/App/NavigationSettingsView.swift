import SwiftUI
import VisorKit

/// Settings, Navigation: the three tabs beside Home, in order, and the other places, each a tap from
/// swapping into the tab bar. The slide-out's order is the web rail's.
struct NavigationSettingsView: View {
  @Environment(AppModel.self) private var app
  @State private var places = PlaceStore.shared

  var body: some View {
    let off = app.dashboard?.sidebar?.off ?? []

    List {
      Section {
        HStack(spacing: 12) {
          TintedIcon(symbol: Place.home.symbol, tint: Place.home.tint)
          Text(Place.home.title)
          Spacer()
          Image(systemName: "lock.fill").font(.footnote).foregroundStyle(Palette.dim)
            .accessibilityLabel("Always first")
        }
        .moveDisabled(true)
        .deleteDisabled(true)

        ForEach(places.tabs) { place in
          row(place, offOnWeb: place.isOff(off)) { EmptyView() }
        }
        .onMove { places.moveTabs(from: $0, to: $1) }
        .onDelete { places.removeTabs(at: $0) }
      } header: {
        Text("Tab bar · \(places.tabs.count + 1) of \(PlaceStore.tabLimit + 1)")
      } footer: {
        Text("Sentinel sits beside the tabs. Home stays first.")
      }
      .listRowBackground(Palette.panel)

      Section {
        ForEach(listed) { place in
          let offOnWeb = place.isOff(off)

          row(place, offOnWeb: offOnWeb) {
            Button("Add \(place.title) to the tab bar", systemImage: "plus.circle.fill") { places.addTab(place) }
              .labelStyle(.iconOnly)
              .font(.title3)
              .foregroundStyle(Palette.green)
              .buttonStyle(.borderless)
              .disabled(offOnWeb)
          }
          .deleteDisabled(true)
        }
        .onMove { places.moveSlideOut(listed, from: $0, to: $1) }
      } header: {
        Text("Slide-out")
      } footer: {
        Text(
          "Drag to change the slide-out's order, which starts as Visor's Settings, Sidebar has it. Add a place to the tab bar to swap it with the last tab. A view turned off on the web is off here too."
        )
      }
      .listRowBackground(Palette.panel)

      Section {
        Button("Put the navigation back", role: .destructive) { places.reset() }
      }
      .listRowBackground(Palette.panel)
    }
    .environment(\.editMode, .constant(.active))
    .listScreen()
    .navigationTitle("Navigation")
    .toolbarTitleDisplayMode(.large)
  }

  // Every place that isn't a tab, in the slide-out's order, with Needs you, which only the tab bar takes.
  private var listed: [Place] {
    let arranged = places.arranged(app.dashboard?.sidebar)

    return arranged + Place.allCases.filter { $0 != .home && !places.tabs.contains($0) && !arranged.contains($0) }
  }

  private func row(_ place: Place, offOnWeb: Bool, @ViewBuilder trailing: () -> some View) -> some View {
    HStack(spacing: 12) {
      TintedIcon(symbol: place.symbol, tint: offOnWeb ? Palette.dim : place.tint, mark: place.mark)

      VStack(alignment: .leading, spacing: 1) {
        Text(place.title).foregroundStyle(offOnWeb ? Palette.dim : Palette.text)
        if offOnWeb {
          Text("Off in Visor's settings").font(.caption).foregroundStyle(Palette.dim)
        }
      }

      Spacer()

      trailing()
    }
  }
}
