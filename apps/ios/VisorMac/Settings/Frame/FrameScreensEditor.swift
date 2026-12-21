import SwiftUI
import VisorKit

struct FrameScreensEditor: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel
  @State private var draftLayout: FrameLayout?
  @State private var editorWidth: CGFloat = 1440

  var body: some View {
    VStack(spacing: 0) {
      topBar

      if let view = model.view {
        editorContent(view)
      } else if let problem = model.problem {
        HStack(spacing: Space.md) {
          Text(problem).font(.system(size: 13.5)).foregroundStyle(Palette.red)
          Button("Try again") { Task { await model.load(app) } }
            .buttonStyle(BoardButtonStyle())
        }
        .padding(Space.xl)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      } else {
        VStack(spacing: Space.md) {
          LoadingRing()
          Text("Loading screens…").font(.system(size: 13)).foregroundStyle(Palette.muted)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      editorWidth = $0
    }
  }

  private var topBar: some View {
    HStack(spacing: 14) {
      Button {
        model.closeScreens()
      } label: {
        HStack(spacing: 4) {
          Image(systemName: "chevron.left").font(.system(size: 13, weight: .semibold))
          Text("Frame").font(.system(size: 14, weight: .medium))
        }
        .foregroundStyle(Palette.muted)
        .padding(.horizontal, 8)
        .frame(height: 32)
        .contentShape(.rect)
      }
      .buttonStyle(HoverRowStyle(radius: 8))

      Text("Screens")
        .font(.system(size: 17, weight: .semibold))
        .foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)

      Spacer(minLength: 0)

      FrameSaveStateBar(model: model, compact: true)

      Button("Done") { model.closeScreens() }
        .buttonStyle(BoardButtonStyle())
    }
    .padding(.horizontal, 20)
    .frame(height: 52)
    .overlay(alignment: .bottom) {
      Rectangle().fill(Palette.borderSubtle).frame(height: 1)
    }
  }

  @ViewBuilder
  private func editorContent(_ view: FrameSettingsView) -> some View {
    let layout = view.layout
    let requested = model.editingScreen ?? layout.tabs.first?.id ?? FrameEditor.idleScreen
    let screen =
      requested == FrameEditor.idleScreen || requested == FrameEditor.nightScreen
        || layout.tabs.contains(where: { $0.id == requested })
      ? requested
      : FrameEditor.idleScreen
    let tab = layout.tabs.first { $0.id == screen }
    let page = min(model.editingPage, max(0, (tab?.pages.count ?? 1) - 1))
    let photo = model.live.photos?.photos.first.flatMap { model.photoImages[$0.id] }

    FrameScreenStrip(
      layout: layout,
      night: view.night,
      photo: photo,
      screen: screen,
      page: page,
      onScreen: { nextScreen, nextPage in
        draftLayout = nil
        model.showScreen(nextScreen, page: nextPage)
      },
      onLayout: { next, message in saveLayout(next, message: message) },
      onAddTab: {
        let next = FrameEditor.addTab(layout)
        saveLayout(next, message: "Added a tab.")
        if let added = next.tabs.last { model.showScreen(added.id, page: 0) }
      }
    )

    editorColumns(view: view, screen: screen, tab: tab, page: page, photo: photo)
  }

  private func editorColumns(
    view: FrameSettingsView,
    screen: String,
    tab: FrameScreen?,
    page: Int,
    photo: NSImage?
  ) -> some View {
    let layout = view.layout
    let idle = screen == FrameEditor.idleScreen
    let cards = FrameEditor.screenCards(layout, screen: screen, page: page)
    let pickedCard = cards.first { $0.id == model.pickedCardId }
    let systems = model.live.servers?.systems ?? []
    let addWidth: CGFloat = editorWidth < 1200 ? 214 : editorWidth < 1400 ? 232 : 252
    let pickedWidth: CGFloat = editorWidth < 1200 ? 242 : editorWidth < 1400 ? 256 : 272
    let previewView = draftLayout.map { view.applying(FrameSettingsUpdate(layout: $0)) } ?? view

    return HStack(alignment: .top, spacing: 16) {
      FrameAddPanel(
        screen: screen,
        title: screenName(layout, screen: screen),
        placed: tab.map(FrameEditor.tabCards) ?? cards,
        idle: idle,
        hasServers: !systems.isEmpty,
        catalog: model.catalog,
        onAdd: { kind, entity in
          addCard(
            kind: kind, entity: entity, cell: nil, layout: layout, screen: screen, page: page, tab: tab,
            cards: cards, systems: systems
          )
        },
        onPick: { id in model.pickCardOnTab(id, tab: tab) }
      )
      .frame(width: addWidth)

      FrameGridCanvas(
        view: previewView,
        screen: screen,
        page: page,
        live: model.live,
        catalog: model.catalog,
        photo: photo,
        picked: model.pickedCardId,
        onPick: { model.pickCard($0) },
        onLayout: { next, message in saveLayout(next, message: message) },
        onDrop: { kind, cell in
          guard FrameRules.server.cardKinds.contains(kind), kind != "entity", kind != "camera" else { return }
          addCard(
            kind: kind, entity: nil, cell: cell, layout: layout, screen: screen, page: page, tab: tab,
            cards: cards, systems: systems
          )
        }
      )
      .id(screen)

      FramePickedPanel(
        layout: layout,
        screen: screen,
        page: page,
        card: pickedCard,
        catalog: model.catalog,
        systems: systems,
        onPage: { nextPage in
          model.editingPage = nextPage
          model.pickedCardId = nil
        },
        onLayout: { next, message in saveLayout(next, message: message) },
        onPicked: { model.pickCard($0) },
        onDraft: { draftLayout = $0 }
      )
      .frame(width: pickedWidth)
    }
    .padding(.horizontal, 20)
    .padding(.vertical, 16)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private func saveLayout(_ next: FrameLayout, message: String) {
    model.change(FrameSettingsUpdate(layout: next), done: message, app)
  }

  private func addCard(
    kind: String,
    entity: String?,
    cell: (x: Int, y: Int)?,
    layout: FrameLayout,
    screen: String,
    page: Int,
    tab: FrameScreen?,
    cards: [FrameCard],
    systems: [FrameServerSystem]
  ) {
    let idle = screen == FrameEditor.idleScreen
    let system =
      kind == "server" ? FrameEditor.nextSystem(systems, placed: tab.map(FrameEditor.tabCards) ?? cards) : nil
    guard !(kind == "server" && system == nil) else { return }

    guard let created = FrameEditor.addCard(cards, kind: kind, entity: entity, system: system, idle: idle) else {
      return
    }

    let placed =
      cell.flatMap {
        FrameEditor.dropCard(cards, card: created, drawnX: $0.x, drawnY: $0.y, idle: idle, center: tab?.center == true)
      } ?? created
    let label = FrameEditor.cardName(placed, catalog: model.catalog, systems: systems)

    saveLayout(
      FrameEditor.withCards(layout, screen: screen, cards: cards + [placed], page: page),
      message: "Added \(label) to \(screenName(layout, screen: screen))."
    )
    model.pickCard(placed.id)
  }

  private func screenName(_ layout: FrameLayout, screen: String) -> String {
    if screen == FrameEditor.idleScreen { return "Photos" }
    return layout.tabs.first { $0.id == screen }?.title ?? "Night"
  }
}
