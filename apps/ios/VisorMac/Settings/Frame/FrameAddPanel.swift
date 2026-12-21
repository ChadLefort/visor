import SwiftUI
import VisorKit

struct FrameAddPanel: View {
  enum Source: String, CaseIterable {
    case cards = "Cards"
    case devices = "Devices"
  }

  let screen: String
  let title: String
  let placed: [FrameCard]
  let idle: Bool
  let hasServers: Bool
  let catalog: FrameEntityCatalog?
  let onAdd: (String, String?) -> Void
  let onPick: (String) -> Void
  @State private var source: Source = .cards
  @State private var query = ""
  @State private var roomFilter = ""
  @State private var kindFilter = ""

  private static let serverKinds: Set<String> = ["server", "containers"]

  var body: some View {
    let shown = idle ? .cards : source

    VStack(alignment: .leading, spacing: 12) {
      if screen == FrameEditor.nightScreen {
        Text("Nothing goes on the night screen.")
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.dim)
        Spacer(minLength: 0)
      } else {
        if !idle {
          DeskSegments(
            label: "Add",
            selection: $source,
            choices: Source.allCases.map { ($0, $0.rawValue) }
          )
        }

        if shown == .cards {
          cardsList
        } else {
          devicesList
        }
      }
    }
    .padding(14)
    .frame(maxHeight: .infinity, alignment: .topLeading)
    .boardCard()
  }

  private var cardsList: some View {
    let idleKinds = Set(FrameRules.server.idleKinds)
    let items = FrameRules.server.cardLibrary.filter { item in
      (!idle || idleKinds.contains(item.kind)) && (hasServers || !Self.serverKinds.contains(item.kind))
    }

    return VStack(alignment: .leading, spacing: 12) {
      ScrollView {
        VStack(alignment: .leading, spacing: 2) {
          ForEach(items, id: \.kind) { item in
            FrameLibraryRow(item: item) { onAdd(item.kind, nil) }
          }
        }
      }
      .scrollEdgeFades()
      .scrollIndicators(.automatic)

      Text("Drag one onto the frame, or press Enter to put it in the first free spot.")
        .font(.system(size: 12))
        .foregroundStyle(Palette.dim)
        .fixedSize(horizontal: false, vertical: true)
    }
    .frame(maxHeight: .infinity)
  }

  @ViewBuilder
  private var devicesList: some View {
    if catalog?.connected != true {
      Text("Connect Home Assistant under Bot, Connectors to add its devices.")
        .font(.system(size: 12.5))
        .foregroundStyle(Palette.dim)
        .fixedSize(horizontal: false, vertical: true)
      Spacer(minLength: 0)
    } else if let catalog {
      let placedMap = Dictionary(
        placed.compactMap { card -> (String, String)? in
          guard let entity = card.entity else { return nil }
          return (entity, card.id)
        },
        uniquingKeysWith: { first, _ in first }
      )
      let groups = deviceGroups(catalog: catalog, placed: Set(placedMap.keys))
      let kinds = Array(Set(catalog.entities.map(\.kind))).sorted()

      searchBox

      HStack(spacing: 8) {
        filterMenu(
          label: "Room",
          anyLabel: "Any room",
          selection: $roomFilter,
          choices: catalog.areas.map { ($0.id, $0.name) }
        )
        filterMenu(
          label: "Kind",
          anyLabel: "Any kind",
          selection: $kindFilter,
          choices: kinds.map { ($0, FrameRules.server.entityKindLabels[$0] ?? $0) }
        )
      }

      ScrollView {
        if groups.isEmpty {
          Text("No devices match.")
            .font(.system(size: 12.5))
            .foregroundStyle(Palette.dim)
            .padding(.top, 8)
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
          LazyVStack(alignment: .leading, spacing: 2) {
            ForEach(groups, id: \.id) { group in
              Text(group.name)
                .font(.system(size: 11.5, weight: .medium))
                .foregroundStyle(Palette.dim)
                .padding(.horizontal, 8)
                .padding(.top, 8)
                .padding(.bottom, 2)

              ForEach(group.options) { option in
                FrameDeviceRow(option: option, placed: placedMap[option.id] != nil) {
                  if let cardId = placedMap[option.id] {
                    onPick(cardId)
                  } else {
                    onAdd(option.kind == "camera" ? "camera" : "entity", option.id)
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  private var searchBox: some View {
    HStack(spacing: 8) {
      Image(systemName: "magnifyingglass").font(.system(size: 12.5)).foregroundStyle(Palette.dim)
      TextField("Search devices", text: $query)
        .labelsHidden()
        .textFieldStyle(.plain)
        .font(.system(size: 13))
      if !query.isEmpty {
        Button("Clear search", systemImage: "xmark.circle.fill") { query = "" }
          .labelStyle(.iconOnly)
          .buttonStyle(.plain)
          .foregroundStyle(Palette.dim)
      }
    }
    .padding(.horizontal, 10)
    .frame(height: 32)
    .windowSurface(Palette.bg, in: .rect(cornerRadius: 8))
    .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.border))
  }

  private func filterMenu(
    label: String,
    anyLabel: String,
    selection: Binding<String>,
    choices: [(id: String, name: String)]
  ) -> some View {
    let selectedName = choices.first { $0.id == selection.wrappedValue }?.name ?? anyLabel

    return Menu {
      Button {
        selection.wrappedValue = ""
      } label: {
        if selection.wrappedValue.isEmpty { Label(anyLabel, systemImage: "checkmark") } else { Text(anyLabel) }
      }
      ForEach(choices, id: \.id) { choice in
        Button {
          selection.wrappedValue = choice.id
        } label: {
          if selection.wrappedValue == choice.id {
            Label(choice.name, systemImage: "checkmark")
          } else {
            Text(choice.name)
          }
        }
      }
    } label: {
      HStack(spacing: 4) {
        Text(selectedName).font(.system(size: 12.5)).foregroundStyle(Palette.text).lineLimit(1)
        Spacer(minLength: 0)
        Image(systemName: "chevron.down").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.dim)
      }
      .padding(.horizontal, 8)
      .frame(maxWidth: .infinity, minHeight: 30)
      .windowSurface(Palette.bg, in: .rect(cornerRadius: 8))
      .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.border))
    }
    .menuStyle(.button)
    .buttonStyle(.plain)
    .menuIndicator(.hidden)
    .accessibilityLabel(label)
  }

  private struct DeviceGroup {
    let id: String
    let name: String
    let options: [FrameEntityOption]
  }

  private func deviceGroups(catalog: FrameEntityCatalog, placed: Set<String>) -> [DeviceGroup] {
    let needle = query.trimmingCharacters(in: .whitespacesAndNewlines)
    let filtered = catalog.entities.filter { option in
      (roomFilter.isEmpty || option.area == roomFilter)
        && (kindFilter.isEmpty || option.kind == kindFilter)
        && (needle.isEmpty
          || option.name.localizedCaseInsensitiveContains(needle)
          || (option.shortName?.localizedCaseInsensitiveContains(needle) == true)
          || option.id.localizedCaseInsensitiveContains(needle))
    }

    let rooms = catalog.areas.map { area in
      DeviceGroup(
        id: area.id,
        name: area.name,
        options: filtered.filter { !placed.contains($0.id) && $0.area == area.id }
      )
    }
    let known = Set(rooms.map(\.id))

    let all: [DeviceGroup] =
      [DeviceGroup(id: "placed", name: "On \(title)", options: filtered.filter { placed.contains($0.id) })]
      + rooms
      + [
        DeviceGroup(
          id: "none",
          name: "No room",
          options: filtered.filter { !placed.contains($0.id) && !known.contains($0.area ?? "") }
        )
      ]

    return all.filter { !$0.options.isEmpty }
  }
}

private struct FrameLibraryRow: View {
  let item: FrameLibraryEntry
  let onAdd: () -> Void
  @State private var hovering = false

  var body: some View {
    Button(action: onAdd) {
      HStack(spacing: 12) {
        FrameCardIconView(kind: item.kind, size: 15)
          .foregroundStyle(Palette.muted)
          .frame(width: 32, height: 32)
          .background(Palette.text.opacity(0.06), in: .rect(cornerRadius: 8))

        VStack(alignment: .leading, spacing: 1) {
          Text(item.label).font(.system(size: 13.5)).foregroundStyle(Palette.text).lineLimit(1)
          Text(item.hint).font(.system(size: 11.5)).foregroundStyle(Palette.dim).lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)

        Image(systemName: "plus")
          .font(.system(size: 13))
          .foregroundStyle(Palette.dim)
      }
      .padding(.horizontal, 8)
      .padding(.vertical, 6)
      .background(hovering ? Palette.text.opacity(0.06) : Color.clear, in: .rect(cornerRadius: 10))
      .contentShape(.rect(cornerRadius: 10))
    }
    .buttonStyle(.plain)
    .onHover { hovering = $0 }
    .draggable(item.kind)
  }
}

private struct FrameDeviceRow: View {
  let option: FrameEntityOption
  let placed: Bool
  let action: () -> Void
  @State private var hovering = false

  var body: some View {
    let subtitle: String =
      if option.kind == "camera" {
        "Camera"
      } else if let state = option.state {
        FrameCardMetrics.stateWords(kind: option.kind, state: state, unit: option.unit)
      } else {
        FrameRules.server.entityKindLabels[option.kind] ?? option.kind
      }

    Button(action: action) {
      HStack(spacing: 10) {
        FrameCardIconView(kind: option.kind == "camera" ? "camera" : "entity", entityKind: option.kind, size: 15)
          .foregroundStyle(Palette.muted)
          .frame(width: 32, height: 32)
          .background(Palette.text.opacity(0.06), in: .rect(cornerRadius: 8))

        VStack(alignment: .leading, spacing: 1) {
          Text(option.shortName ?? option.name)
            .font(.system(size: 13.5))
            .foregroundStyle(Palette.text)
            .lineLimit(1)
          Text(subtitle)
            .font(.system(size: 11.5))
            .foregroundStyle(Palette.dim)
            .lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)

        Image(systemName: placed ? "checkmark" : "plus")
          .font(.system(size: 13, weight: placed ? .semibold : .regular))
          .foregroundStyle(placed ? Palette.accent : Palette.dim)
      }
      .padding(.horizontal, 8)
      .padding(.vertical, 6)
      .background(hovering ? Palette.text.opacity(0.06) : Color.clear, in: .rect(cornerRadius: 10))
      .contentShape(.rect(cornerRadius: 10))
    }
    .buttonStyle(.plain)
    .help(option.name)
    .onHover { hovering = $0 }
  }
}
