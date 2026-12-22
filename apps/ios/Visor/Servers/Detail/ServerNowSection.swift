import SwiftUI
import VisorKit

struct ServerNowSection: View {
  let system: ServersOverview.System

  var body: some View {
    Section("Now") {
      VStack(alignment: .leading, spacing: 12) {
        ServerNowMeters(system: system)
      }
      .padding(.vertical, 4)
    }
    .listRowBackground(Palette.panel)
  }
}

struct ServerContainersSection<Row: View>: View {
  let detail: ServerDetail
  @ViewBuilder let row: (ContainerItem, Double) -> Row
  @State private var narrowing = ContainerNarrowing()
  @State private var showsAll = false

  var body: some View {
    if !detail.containers.isEmpty {
      let allItems = detail.containers.map {
        ContainerItem(systemId: detail.system.id, systemName: detail.system.name, container: $0)
      }
      let filtered = narrowing.apply(allItems)
      let limit = ServerText.busyContainerLimit
      let shown = (showsAll || narrowing.narrows) ? filtered : Array(filtered.prefix(limit))
      let busiest = filtered.map(\.cpu).max() ?? 1

      Section {
        ContainerFilterBar(narrowing: $narrowing, items: allItems)

        if shown.isEmpty {
          Text("No matching containers.")
            .font(.footnote)
            .foregroundStyle(Palette.dim)
        } else {
          ForEach(shown) { row($0, busiest) }
        }

        if !narrowing.narrows && filtered.count > limit {
          Button(showsAll ? "Show fewer" : "Show all \(filtered.count)") {
            withAnimation(.snappy) { showsAll.toggle() }
          }
          .font(.subheadline.weight(.medium))
          .foregroundStyle(Palette.accent)
        }
      } header: {
        HStack {
          Text("Containers")
          Spacer()
          Text("\(allItems.count) running")
            .font(.caption)
            .foregroundStyle(Palette.dim)
            .textCase(nil)
        }
      }
      .listRowBackground(Palette.panel)
    }
  }
}
