import SwiftUI
import VisorKit

struct PhoneFrameScreensView: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel

  var body: some View {
    SettingsList {
      if let view = model.view {
        let layout = view.layout

        Section("Ambient") {
          NavigationLink {
            PhoneFrameScreenDetailView(model: model, screenId: FrameEditor.idleScreen).ignoresOtherPanesKeyboard()
          } label: {
            Label {
              VStack(alignment: .leading, spacing: 2) {
                Text("Photos")
                Text("\(layout.idle.count) cards").font(.footnote).foregroundStyle(Palette.muted)
              }
            } icon: {
              RowIcon(symbol: "photo")
            }
          }

          NavigationLink {
            PhoneFrameScreenDetailView(model: model, screenId: FrameEditor.nightScreen).ignoresOtherPanesKeyboard()
          } label: {
            Label {
              VStack(alignment: .leading, spacing: 2) {
                Text("Night")
                Text("\(FrameFormatting.clockLabel(view.night.start)) to \(FrameFormatting.clockLabel(view.night.end))")
                  .font(.footnote)
                  .foregroundStyle(Palette.muted)
              }
            } icon: {
              RowIcon(symbol: "moon")
            }
          }
        }
        .listRowBackground(Palette.panel)

        Section("Tabs") {
          ForEach(layout.tabs) { tab in
            NavigationLink {
              PhoneFrameScreenDetailView(model: model, screenId: tab.id).ignoresOtherPanesKeyboard()
            } label: {
              HStack(spacing: 12) {
                FrameIconView(name: tab.icon ?? "home", size: 18)
                  .foregroundStyle(Palette.muted)
                  .frame(width: 28)

                VStack(alignment: .leading, spacing: 2) {
                  Text(tab.title).foregroundStyle(Palette.text)
                  let cards = tab.pages.reduce(0) { $0 + $1.cards.count }
                  Text("\(tab.pages.count) \(tab.pages.count == 1 ? "page" : "pages") · \(cards) cards")
                    .font(.footnote)
                    .foregroundStyle(Palette.muted)
                }
              }
            }
          }
          .onMove { from, to in
            var next = layout
            next.tabs.move(fromOffsets: from, toOffset: to)
            model.change(FrameSettingsUpdate(layout: next), done: "Tabs reordered.", app)
          }
          .onDelete { offsets in
            guard layout.tabs.count > 1 else { return }

            var next = layout
            for index in offsets.sorted(by: >) where next.tabs.count > 1 && next.tabs.indices.contains(index) {
              next.tabs.remove(at: index)
            }
            model.change(FrameSettingsUpdate(layout: next), done: "Tab removed.", app)
          }

          if layout.tabs.count < FrameRules.server.limits.tabs {
            Button("Add tab", systemImage: "plus") {
              model.change(FrameSettingsUpdate(layout: layout.addingTab()), done: "Tab added.", app)
            }
          }
        }
        .listRowBackground(Palette.panel)
      }
    }
    .pageTitle("Screens")
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) { EditButton() }
    }
  }
}

struct PhoneFrameScreenDetailView: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel
  let screenId: String
  @State private var pageIndex = 0
  @State private var editingCard: FrameCard?
  @State private var addingCard = false
  @State private var pickingTabIcon = false
  @State private var panelOpacity: Double?
  @State private var panelBlur: Double?

  private var isIdle: Bool { screenId == FrameEditor.idleScreen }
  private var isNight: Bool { screenId == FrameEditor.nightScreen }
  private var rules: FrameRules { FrameRules.server }

  var body: some View {
    SettingsList {
      if let view = model.view {
        let layout = view.layout
        let tab = layout.tabs.first { $0.id == screenId }
        let safePage = tab.map { min(pageIndex, max(0, $0.pages.count - 1)) } ?? 0
        let cards = FrameEditor.screenCards(layout, screen: screenId, page: safePage)
        let photo = isIdle ? model.live.photos?.photos.first.flatMap { model.photoImages[$0.id] } : nil

        Section {
          FrameStageView(
            photo: photo,
            panelOpacity: panelOpacity.map { Int($0.rounded()) } ?? layout.panelOpacity,
            panelBlur: panelBlur.map { Int($0.rounded()) } ?? layout.panelBlur,
            tabs: tab.map { current in
              layout.tabs.map { FrameStageTab(id: $0.id, title: $0.title, icon: $0.icon, on: $0.id == current.id) }
            },
            weather: model.live.weather?.now,
            night: isNight
          ) {
            PhoneFrameCardsCanvas(
              cards: cards,
              center: tab?.center == true,
              idle: isIdle,
              catalog: model.catalog,
              live: model.live
            )
          }
          .aspectRatio(16 / 10, contentMode: .fit)
          .listRowInsets(EdgeInsets(top: 10, leading: 10, bottom: 10, trailing: 10))
        }
        .listRowBackground(Palette.panel)

        if isIdle {
          idleLookSection(layout)
        }

        if let tab {
          tabOptionsSection(tab, layout: layout, safePage: safePage)
        }

        if !isNight {
          cardsSection(cards: cards, layout: layout, page: safePage)
        }
      }
    }
    .pageTitle(screenTitle)
    .sheet(item: $editingCard) { card in
      if let view = model.view {
        let tab = view.layout.tabs.first { $0.id == screenId }
        let safePage = tab.map { min(pageIndex, max(0, $0.pages.count - 1)) } ?? 0

        PhoneFrameCardSheet(
          card: card,
          layout: view.layout,
          screenId: screenId,
          pageIndex: safePage,
          pageCount: tab?.pages.count ?? 1,
          catalog: model.catalog,
          systems: model.live.servers?.systems ?? []
        ) { nextLayout, done in
          model.change(FrameSettingsUpdate(layout: nextLayout), done: done, app)
        }
      }
    }
    .sheet(isPresented: $addingCard) {
      if let view = model.view {
        let tab = view.layout.tabs.first { $0.id == screenId }
        let safePage = tab.map { min(pageIndex, max(0, $0.pages.count - 1)) } ?? 0

        PhoneFrameAddCardSheet(
          layout: view.layout,
          screenId: screenId,
          pageIndex: safePage,
          catalog: model.catalog,
          systems: model.live.servers?.systems ?? []
        ) { nextLayout in
          model.change(FrameSettingsUpdate(layout: nextLayout), done: "Card added.", app)
        }
      }
    }
    .sheet(isPresented: $pickingTabIcon) {
      if let view = model.view, let tab = view.layout.tabs.first(where: { $0.id == screenId }) {
        PhoneFrameIconPickerSheet(selected: tab.icon) { icon in
          var next = view.layout
          for index in next.tabs.indices where next.tabs[index].id == screenId {
            next.tabs[index].icon = icon
          }
          model.change(FrameSettingsUpdate(layout: next), done: "Tab icon updated.", app)
        }
      }
    }
  }

  private var screenTitle: String {
    if isIdle { return "Photos" }
    if isNight { return "Night" }

    return model.view?.layout.tabs.first { $0.id == screenId }?.title ?? "Tab"
  }

  private func idleLookSection(_ layout: FrameLayout) -> some View {
    let shownOpacity = panelOpacity ?? Double(layout.panelOpacity ?? rules.panel.opacity.default)
    let shownBlur = panelBlur ?? Double(layout.panelBlur ?? rules.panel.blur.default)

    return Section("Card backdrop over photos") {
      VStack(alignment: .leading, spacing: 4) {
        HStack {
          Text("Panel opacity")
          Spacer()
          Text("\(Int(shownOpacity.rounded()))%").font(.mono(13)).foregroundStyle(Palette.muted)
        }
        Slider(
          value: Binding(get: { shownOpacity }, set: { panelOpacity = $0 }),
          in: Double(rules.panel.opacity.min)...Double(rules.panel.opacity.max),
          step: 1
        ) { editing in
          if !editing, let value = panelOpacity {
            var next = layout
            next.panelOpacity = Int(value.rounded())
            panelOpacity = nil
            model.change(FrameSettingsUpdate(layout: next), done: "Panel opacity saved.", app)
          }
        }
      }

      VStack(alignment: .leading, spacing: 4) {
        HStack {
          Text("Panel blur")
          Spacer()
          Text("\(Int(shownBlur.rounded())) px").font(.mono(13)).foregroundStyle(Palette.muted)
        }
        Slider(
          value: Binding(get: { shownBlur }, set: { panelBlur = $0 }),
          in: Double(rules.panel.blur.min)...Double(rules.panel.blur.max),
          step: 1
        ) { editing in
          if !editing, let value = panelBlur {
            var next = layout
            next.panelBlur = Int(value.rounded())
            panelBlur = nil
            model.change(FrameSettingsUpdate(layout: next), done: "Panel blur saved.", app)
          }
        }
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func tabOptionsSection(_ tab: FrameScreen, layout: FrameLayout, safePage: Int) -> some View {
    Section("Tab") {
      LabeledContent("Title") {
        TextField(
          "Title",
          text: Binding(
            get: { tab.title },
            set: { title in
              let trimmed = String(title.prefix(rules.limits.titleMax))
              var next = layout
              for index in next.tabs.indices where next.tabs[index].id == screenId {
                next.tabs[index].title = trimmed
              }
              model.change(FrameSettingsUpdate(layout: next), done: nil, app)
            }
          )
        )
        .multilineTextAlignment(.trailing)
      }

      Button {
        pickingTabIcon = true
      } label: {
        LabeledContent("Icon") {
          HStack(spacing: 6) {
            FrameIconView(name: tab.icon ?? "home", size: 16).foregroundStyle(Palette.text)
            Text(tab.icon.map(FrameEditor.iconLabel) ?? "Default").foregroundStyle(Palette.muted)
          }
        }
      }

      Toggle(
        "Room chips",
        isOn: Binding(
          get: { tab.areaChips },
          set: { on in
            var next = layout
            for index in next.tabs.indices where next.tabs[index].id == screenId {
              next.tabs[index].areaChips = on
            }
            model.change(FrameSettingsUpdate(layout: next), done: nil, app)
          }
        ))

      Toggle(
        "Center cards",
        isOn: Binding(
          get: { tab.center == true },
          set: { on in
            var next = layout
            for index in next.tabs.indices where next.tabs[index].id == screenId {
              next.tabs[index].center = on
            }
            model.change(FrameSettingsUpdate(layout: next), done: nil, app)
          }
        ))

      if tab.pages.count > 1 {
        Picker("Page", selection: $pageIndex) {
          ForEach(0..<tab.pages.count, id: \.self) { index in
            Text("Page \(index + 1) (\(tab.pages[index].cards.count) cards)").tag(index)
          }
        }
      }

      HStack {
        if tab.pages.count < rules.limits.pages {
          Button("Add page", systemImage: "plus") {
            let next = FrameEditor.addPage(layout, screen: screenId)
            pageIndex = tab.pages.count
            model.change(FrameSettingsUpdate(layout: next), done: "Page added.", app)
          }
        }

        if tab.pages.count > 1 {
          Spacer()
          Button("Remove page", role: .destructive) {
            let next = FrameEditor.removePage(layout, screen: screenId, page: safePage)
            pageIndex = max(0, safePage - 1)
            model.change(FrameSettingsUpdate(layout: next), done: "Page removed.", app)
          }
        }
      }
      .buttonStyle(.borderless)
    }
    .listRowBackground(Palette.panel)
  }

  private func cardsSection(cards: [FrameCard], layout: FrameLayout, page: Int) -> some View {
    let limit = isIdle ? rules.limits.idleMax : rules.limits.pageCards

    return Section("Cards (\(cards.count))") {
      if cards.isEmpty {
        Text("No cards on this screen yet.").font(.footnote).foregroundStyle(Palette.muted)
      } else {
        ForEach(cards) { card in
          let name =
            card.title?.isEmpty == false
            ? (card.title ?? "")
            : FrameEditor.cardName(card, catalog: model.catalog, systems: model.live.servers?.systems ?? [])

          Button {
            editingCard = card
          } label: {
            HStack(spacing: 12) {
              FrameCardIconView(
                kind: card.kind,
                customIcon: card.icon,
                entityKind: card.entity.map(FrameEditor.entityDomain),
                size: 18
              )
              .foregroundStyle(Palette.muted)
              .frame(width: 24)

              VStack(alignment: .leading, spacing: 2) {
                Text(name).foregroundStyle(Palette.text)
                Text("\(card.w)x\(card.h) at (\(card.x), \(card.y))")
                  .font(.mono(12))
                  .foregroundStyle(Palette.dim)
              }
              Spacer()
              Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Palette.dim)
            }
          }
        }
        .onDelete { offsets in
          let remaining = cards.enumerated().filter { !offsets.contains($0.offset) }.map(\.element)
          let next = FrameEditor.withCards(layout, screen: screenId, cards: remaining, page: page)
          model.change(FrameSettingsUpdate(layout: next), done: "Card removed.", app)
        }
      }

      if cards.count < limit {
        Button("Add card", systemImage: "plus") { addingCard = true }
      }
    }
    .listRowBackground(Palette.panel)
  }
}
