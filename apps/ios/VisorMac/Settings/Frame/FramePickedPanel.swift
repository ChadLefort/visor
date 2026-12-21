import SwiftUI
import VisorKit

struct FramePickedPanel: View {
  let layout: FrameLayout
  let screen: String
  let page: Int
  let card: FrameCard?
  let catalog: FrameEntityCatalog?
  let systems: [FrameServerSystem]
  let onPage: (Int) -> Void
  let onLayout: (FrameLayout, String) -> Void
  let onPicked: (String?) -> Void
  let onDraft: (FrameLayout?) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      ScrollView {
        VStack(alignment: .leading, spacing: 14) {
          if let card {
            FrameCardInspector(
              layout: layout,
              screen: screen,
              page: page,
              card: card,
              catalog: catalog,
              systems: systems,
              onPage: onPage,
              onLayout: onLayout
            )
          } else if screen == FrameEditor.idleScreen || screen == FrameEditor.nightScreen {
            FrameScreenNoteInspector(
              layout: layout,
              night: screen == FrameEditor.nightScreen,
              onLayout: onLayout,
              onDraft: onDraft
            )
          } else if let tabIndex = layout.tabs.firstIndex(where: { $0.id == screen }) {
            FrameTabInspector(
              layout: layout,
              tabIndex: tabIndex,
              page: page,
              catalog: catalog,
              onPage: onPage,
              onLayout: onLayout
            )
          }
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
      }
      .scrollEdgeFades()

      removeFooter
    }
    .padding(16)
    .frame(maxHeight: .infinity, alignment: .topLeading)
    .boardCard()
  }

  @ViewBuilder
  private var removeFooter: some View {
    if let card {
      let named = FrameEditor.cardName(card, catalog: catalog, systems: systems)
      let shown = card.title ?? named
      let whereName =
        screen == FrameEditor.idleScreen
        ? "Photos"
        : (layout.tabs.first { $0.id == screen }?.title ?? "the tab")

      Button {
        onPicked(nil)
        let remaining = FrameEditor.screenCards(layout, screen: screen, page: page).filter { $0.id != card.id }
        onLayout(
          FrameEditor.withCards(layout, screen: screen, cards: remaining, page: page),
          "Removed \(shown) from \(whereName)."
        )
      } label: {
        Label("Remove from \(whereName)", systemImage: "trash")
          .font(.system(size: 13.5, weight: .medium))
          .foregroundStyle(Palette.red)
      }
      .buttonStyle(.plain)
      .padding(.top, 12)
    } else if let tab = layout.tabs.first(where: { $0.id == screen }) {
      let only = layout.tabs.count <= 1

      Button {
        onLayout(FrameEditor.removeTab(layout, id: tab.id), "Removed the \(tab.title) tab.")
      } label: {
        Label("Remove this tab", systemImage: "trash")
          .font(.system(size: 13.5, weight: .medium))
          .foregroundStyle(Palette.red)
      }
      .buttonStyle(.plain)
      .opacity(only ? 0.4 : 1)
      .disabled(only)
      .padding(.top, 12)
    }
  }
}

private struct FrameCardInspector: View {
  let layout: FrameLayout
  let screen: String
  let page: Int
  let card: FrameCard
  let catalog: FrameEntityCatalog?
  let systems: [FrameServerSystem]
  let onPage: (Int) -> Void
  let onLayout: (FrameLayout, String) -> Void

  private static let weatherKinds: [(value: String, title: String)] = [
    ("weather-now", "Now"),
    ("weather-hourly", "Hours"),
    ("weather-daily", "Days"),
  ]

  private static let vacuumChoices: [(value: Bool, title: String)] = [
    (false, "Routines"),
    (true, "Buttons"),
  ]

  var body: some View {
    let entity = catalog?.entities.first { $0.id == card.entity }
    let named = FrameEditor.cardName(card, catalog: catalog, systems: systems)
    let shown = card.title ?? named
    let whereName =
      screen == FrameEditor.idleScreen
      ? "Photos"
      : (layout.tabs.first { $0.id == screen }?.title ?? "the tab")
    let tab = layout.tabs.first { $0.id == screen }

    VStack(alignment: .leading, spacing: 16) {
      VStack(alignment: .leading, spacing: 2) {
        Text(shown)
          .font(.system(size: 17, weight: .semibold))
          .foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
        if let entityId = card.entity {
          Text(entityId).font(.system(size: 12)).foregroundStyle(Palette.dim)
        }
      }

      titleSection(named: named, shown: shown, entityName: entity?.name)

      FrameIconPicker(
        value: card.icon,
        hint: "Type part of a name, like \"garage\" or \"car\"."
      ) { icon in
        var next = card
        next.icon = icon
        saveCard(next, text: "Changed \(shown)'s icon.")
      }
      .id(card.id)

      if FrameEditor.entityDomain(card.entity ?? "") == "light" {
        FrameStepsField(value: card.steps) { steps in
          var next = card
          next.steps = steps
          saveCard(next, text: "Changed \(shown)'s quick brightness.")
        }
      }

      sizeSection(shown: shown, whereName: whereName)

      cardSpecificOption(entityKind: entity?.kind, shown: shown)

      if card.kind == "server" {
        systemSection
      }

      if let tab, tab.pages.count > 1 {
        FrameMoveToPagePicker(
          layout: layout,
          tab: tab,
          card: card,
          page: page,
          name: shown,
          onPage: onPage,
          onLayout: onLayout
        )
      }
    }
  }

  private func titleSection(named: String, shown: String, entityName: String?) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      FrameNameField(
        label: "Title",
        value: shown,
        maxLength: FrameRules.server.limits.titleMax
      ) { nextTitle in
        var next = card
        next.title = nextTitle == named ? nil : nextTitle
        saveCard(next, text: "Renamed the card \(nextTitle).")
      }

      if let entityName, shown != entityName {
        HStack(spacing: 4) {
          Text("Home Assistant calls it \(entityName).")
            .font(.system(size: 12))
            .foregroundStyle(Palette.dim)
          Button("Use that") {
            var next = card
            next.title = entityName == named ? nil : String(entityName.prefix(FrameRules.server.limits.titleMax))
            saveCard(next, text: "Renamed the card \(entityName).")
          }
          .buttonStyle(.plain)
          .font(.system(size: 12))
          .foregroundStyle(Palette.accent)
        }
      }
    }
  }

  private func sizeSection(shown: String, whereName: String) -> some View {
    let presets = FrameEditor.cardPresets(kind: card.kind, entity: card.entity)
    let matched = presets.first { $0.w == card.w && $0.h == card.h }?.id ?? ""
    let hint = FrameCardMetrics.sizeHint(card, screen: whereName)

    return VStack(alignment: .leading, spacing: 6) {
      Text("Size, \(card.w) by \(card.h) now").font(.system(size: 12)).foregroundStyle(Palette.dim)

      DeskSegments(
        label: "Size",
        selection: Binding<String>(
          get: { matched },
          set: { (id: String) in
            guard let preset = presets.first(where: { $0.id == id }) else { return }
            var next = card
            next.w = preset.w
            next.h = preset.h
            saveCard(next, text: "Made \(shown) \(preset.label.lowercased()).")
          }
        ),
        choices: presets.map { ($0.id, $0.label) }
      )

      if let hint {
        Text(hint)
          .font(.system(size: 12))
          .foregroundStyle(Palette.dim)
          .fixedSize(horizontal: false, vertical: true)
      }
    }
  }

  @ViewBuilder
  private func cardSpecificOption(entityKind: String?, shown: String) -> some View {
    if entityKind == "vacuum" {
      VStack(alignment: .leading, spacing: 6) {
        Text("Card shows").font(.system(size: 12)).foregroundStyle(Palette.dim)
        DeskSegments(
          label: "Card shows",
          selection: Binding(
            get: { card.controls == true },
            set: { controls in
              var next = card
              next.controls = controls ? true : nil
              saveCard(next, text: controls ? "\(shown) shows its buttons." : "\(shown) shows its routines.")
            }
          ),
          choices: Self.vacuumChoices
        )
      }
    } else if Self.weatherKinds.contains(where: { $0.value == card.kind }) {
      VStack(alignment: .leading, spacing: 6) {
        Text("Shows").font(.system(size: 12)).foregroundStyle(Palette.dim)
        DeskSegments(
          label: "Shows",
          selection: Binding(
            get: { card.kind },
            set: { nextKind in
              guard nextKind != card.kind else { return }
              var next = card
              next.kind = nextKind
              saveCard(next, text: "\(shown) shows \(nextKind.dropFirst(8)) now.")
            }
          ),
          choices: Self.weatherKinds
        )
      }
    } else if card.kind == "camera" {
      Toggle(
        "Fill the frame when the doorbell rings",
        isOn: Binding(
          get: { card.ring != false },
          set: { ring in
            var next = card
            next.ring = ring
            saveCard(
              next,
              text: ring ? "\(shown) fills the frame when it rings." : "\(shown) stays in its card."
            )
          }
        )
      )
      .toggleStyle(.checkbox)
      .font(.system(size: 13))
    }
  }

  private var systemSection: some View {
    let selectedName = systems.first { $0.id == card.system }?.name ?? (card.system ?? "System")

    return VStack(alignment: .leading, spacing: 6) {
      Text("System").font(.system(size: 12)).foregroundStyle(Palette.dim)

      Menu {
        ForEach(systems) { system in
          Button {
            guard system.id != card.system else { return }
            var next = card
            next.system = system.id
            saveCard(next, text: "The card shows \(system.name) now.")
          } label: {
            if system.id == card.system {
              Label(system.name, systemImage: "checkmark")
            } else {
              Text(system.name)
            }
          }
        }
      } label: {
        HStack {
          Text(selectedName).font(.system(size: 13.5)).foregroundStyle(Palette.text)
          Spacer(minLength: 0)
          Image(systemName: "chevron.down").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.dim)
        }
        .padding(.horizontal, 10)
        .frame(height: 36)
        .windowSurface(Palette.bg, in: .rect(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.border))
      }
      .menuStyle(.button)
      .buttonStyle(.plain)
      .menuIndicator(.hidden)
    }
  }

  private func saveCard(_ next: FrameCard, text: String) {
    onLayout(FrameEditor.changeCard(layout, screen: screen, card: next, page: page), text)
  }
}

private struct FrameTabInspector: View {
  let layout: FrameLayout
  let tabIndex: Int
  let page: Int
  let catalog: FrameEntityCatalog?
  let onPage: (Int) -> Void
  let onLayout: (FrameLayout, String) -> Void

  var body: some View {
    let tab = layout.tabs[tabIndex]
    let cards = FrameEditor.tabCards(tab)
    let showChipsToggle = tab.areaChips || cards.contains(where: FrameEditor.hasRoom)

    VStack(alignment: .leading, spacing: 16) {
      Text(tab.title)
        .font(.system(size: 17, weight: .semibold))
        .foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)

      FrameNameField(
        label: "Name",
        value: tab.title,
        maxLength: FrameRules.server.limits.titleMax
      ) { next in
        updateTab(text: "Renamed the tab \(next).") { $0.title = next }
      }

      FrameIconPicker(value: tab.icon) { icon in
        updateTab(text: "Changed \(tab.title)'s icon.") { $0.icon = icon }
      }
      .id(tab.id)

      if showChipsToggle {
        Toggle(
          "Show rooms as chips above the cards",
          isOn: Binding(
            get: { tab.areaChips },
            set: { next in
              updateTab(text: next ? "\(tab.title) shows room chips." : "\(tab.title) hides room chips.") {
                $0.areaChips = next
              }
            }
          )
        )
        .toggleStyle(.checkbox)
        .font(.system(size: 13))
      }

      if tab.areaChips {
        FrameRoomIcons(layout: layout, tab: tab, catalog: catalog, onLayout: onLayout)
      }

      Toggle(
        "Center the cards",
        isOn: Binding(
          get: { tab.center == true },
          set: { next in
            updateTab(
              text: next ? "\(tab.title) centers its cards." : "\(tab.title) no longer centers its cards."
            ) { $0.center = next }
          }
        )
      )
      .toggleStyle(.checkbox)
      .font(.system(size: 13))

      FrameTabPagesList(layout: layout, tab: tab, page: page, onPage: onPage, onLayout: onLayout)

      Text(
        "Tab \(tabIndex + 1) of \(layout.tabs.count), with \(cards.count) \(cards.count == 1 ? "card" : "cards"). Drag it in the strip above to change its place."
      )
      .font(.system(size: 12))
      .foregroundStyle(Palette.dim)
      .fixedSize(horizontal: false, vertical: true)
    }
  }

  private func updateTab(text: String, mutate: (inout FrameScreen) -> Void) {
    var next = layout
    guard next.tabs.indices.contains(tabIndex) else { return }
    mutate(&next.tabs[tabIndex])
    onLayout(next, text)
  }
}

private struct FrameScreenNoteInspector: View {
  let layout: FrameLayout
  let night: Bool
  let onLayout: (FrameLayout, String) -> Void
  let onDraft: (FrameLayout?) -> Void
  @State private var draftOpacity: Int?
  @State private var draftBlur: Int?

  var body: some View {
    let panel = FrameRules.server.panel
    let opacity = draftOpacity ?? layout.panelOpacity ?? panel.opacity.default
    let blur = draftBlur ?? layout.panelBlur ?? panel.blur.default

    VStack(alignment: .leading, spacing: 16) {
      Text(night ? "Night" : "Photos")
        .font(.system(size: 17, weight: .semibold))
        .foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)

      Text(
        night
          ? "A dim clock and nothing else. Its hours are under Night in Settings, Frame."
          : "Your album while the frame is idle, with these cards on top. Pick the album under Photos in Settings, Frame."
      )
      .font(.system(size: 12.5))
      .foregroundStyle(Palette.dim)
      .fixedSize(horizontal: false, vertical: true)

      if !night {
        VStack(alignment: .leading, spacing: 14) {
          FrameLookSlider(
            label: "Card opacity",
            value: opacity,
            range: panel.opacity.min...panel.opacity.max,
            unit: "%",
            onDraft: { next in
              draftOpacity = next
              var preview = layout
              preview.panelOpacity = next
              onDraft(preview)
            },
            onCommit: { next in
              draftOpacity = nil
              onDraft(nil)
              let saved = layout.panelOpacity ?? panel.opacity.default
              guard next != saved else { return }
              var updated = layout
              updated.panelOpacity = next
              onLayout(updated, "The cards over the photos are \(next)% opaque.")
            }
          )

          FrameLookSlider(
            label: "Blur behind the cards",
            value: blur,
            range: panel.blur.min...panel.blur.max,
            unit: " px",
            onDraft: { next in
              draftBlur = next
              var preview = layout
              preview.panelBlur = next
              onDraft(preview)
            },
            onCommit: { next in
              draftBlur = nil
              onDraft(nil)
              let saved = layout.panelBlur ?? panel.blur.default
              guard next != saved else { return }
              var updated = layout
              updated.panelBlur = next
              let message =
                next > 0
                ? "The photo blurs \(next) px behind the cards."
                : "The photo doesn't blur behind the cards."
              onLayout(updated, message)
            }
          )

          Text("Blur gives the frame more to draw each time a photo changes.")
            .font(.system(size: 12))
            .foregroundStyle(Palette.dim)
            .fixedSize(horizontal: false, vertical: true)
        }
      }
    }
  }
}
