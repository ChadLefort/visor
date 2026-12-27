import SwiftUI
import VisorKit

struct PanePicker: View {
  @Environment(AppModel.self) private var app
  let pane: PhonePane
  @State private var query = ""
  @State private var search = PaletteSearch()
  @FocusState private var typing: Bool

  var body: some View {
    let results = PanePickerResults(app: app, pane: pane, query: query, search: search)
    let sections = results.sections

    VStack(spacing: 0) {
      HStack(spacing: 10) {
        field { sections.first?.entries.first.map { pick($0.run) } }

        Button("Close", systemImage: "xmark") { app.panes.stopAsking(pane.id) }
          .labelStyle(.iconOnly)
          .foregroundStyle(Palette.text)
          .frame(width: 44, height: 44)
          .controlGlass(in: .circle)
          .accessibilityIdentifier("pane-picker-close")
      }
      .padding(.horizontal, 16)
      .padding(.top, app.panes.window.isWide ? 26 : 8)
      .padding(.bottom, 8)

      ScrollView {
        VStack(alignment: .leading, spacing: 12) {
          if query.isEmpty { PanePlaceGrid(pane: pane, pick: pick) }

          PanePickerRows(sections: sections, query: query, pick: pick)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16)
        .padding(.top, 6)
        .padding(.bottom, 16)
      }
      .scrollDismissesKeyboard(.interactively)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(Palette.bg)
    .gesture(PaneTouch { app.panes.focus(pane.id) })
    .onAppear { app.dropFieldFocus() }
    .onChange(of: typing) { if typing { typeHere() } }
    .task(id: query) { await search.run(query, app: app) }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("pane-picker")
  }

  // oxlint-disable-next-line visor/comments -- VoiceOver presses a button without a touch
  /// VoiceOver picks without the touch that focuses this pane, and what it picks opens in the focused one.
  private func pick(_ open: () -> Void) {
    typing = false
    app.panes.focus(pane.id)
    open()
  }

  // oxlint-disable-next-line visor/comments -- VoiceOver opens a field without a touch, and focusing a pane ends typing
  private func typeHere() {
    guard app.panes.focused !== pane else { return }

    app.panes.focus(pane.id)
    Task { typing = true }
  }

  private func field(_ submit: @escaping () -> Void) -> some View {
    HStack(spacing: 8) {
      Image(systemName: "magnifyingglass").foregroundStyle(Palette.dim).accessibilityHidden(true)

      TextField("What goes here?", text: $query)
        .focused($typing)
        .verbatimInput()
        .submitLabel(.go)
        .onSubmit(submit)
        .foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isSearchField)
        .accessibilityIdentifier("pane-picker-field")

      if !query.isEmpty {
        Button("Clear", systemImage: "xmark.circle.fill") { query = "" }
          .labelStyle(.iconOnly)
          .buttonStyle(.plain)
          .foregroundStyle(Palette.dim)
      }
    }
    .padding(.horizontal, 14)
    .frame(minHeight: 44)
    .contentShape(.capsule)
    .onTapGesture { typing = true }
    .controlGlass(in: .capsule)
  }
}
