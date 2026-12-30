import SwiftUI
import VisorKit

struct CommandPalette: View {
  @Environment(AppModel.self) private var app
  @State private var query = ""
  @State private var search = PaletteSearch()
  @FocusState private var typing: Bool

  var body: some View {
    let sections = PaletteResults(app: app, query: query, search: search).sections
    let first = sections.first?.entries.first

    ZStack(alignment: .top) {
      Color.black.opacity(0.25)
        .ignoresSafeArea()
        .onTapGesture { close() }
        .accessibilityLabel("Close Go to")
        .accessibilityAddTraits(.isButton)
        .transition(.opacity)

      VStack(spacing: 0) {
        field(first)

        Rectangle().fill(Palette.borderSubtle).frame(height: 1)

        ViewThatFits(in: .vertical) {
          list(sections, first: first)
          ScrollView { list(sections, first: first) }.scrollDismissesKeyboard(.interactively)
        }
      }
      .background(Palette.panel, in: .rect(cornerRadius: 28))
      .overlay { RoundedRectangle(cornerRadius: 28).strokeBorder(Palette.border) }
      .padding(.horizontal, 12)
      .padding(.top, 8)
      .padding(.bottom, 32)
      .transition(.modifier(active: IslandBubble(grown: false), identity: IslandBubble(grown: true)))
    }
    .onAppear { typing = true }
    .onKeyPress(.escape) {
      close()

      return .handled
    }
    .task(id: query) { await search.run(query, app: app) }
  }

  private func field(_ first: PaletteEntry?) -> some View {
    HStack(spacing: 10) {
      Image(systemName: "command").foregroundStyle(Palette.accent).accessibilityHidden(true)

      TextField("Go to a page, chat or ticket", text: $query)
        .focused($typing)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .submitLabel(.go)
        .onSubmit { if let first { run(first.run) } }
        .foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isSearchField)
        .accessibilityIdentifier("palette-field")

      if !query.isEmpty {
        Button("Clear", systemImage: "xmark.circle.fill") { query = "" }
          .labelStyle(.iconOnly)
          .buttonStyle(.plain)
          .foregroundStyle(Palette.dim)
      }

      Button("Close", systemImage: "xmark") { close() }
        .labelStyle(.iconOnly)
        .font(.body.weight(.semibold))
        .foregroundStyle(Palette.text)
        .frame(width: 36, height: 36)
        .background(Palette.panelLight, in: .circle)
        .accessibilityIdentifier("palette-close")
    }
    .padding(.leading, 16)
    .padding(.trailing, 9)
    .frame(height: 54)
  }

  private func list(_ sections: [PaletteSection], first: PaletteEntry?) -> some View {
    LazyVStack(alignment: .leading, spacing: 12) {
      PanePickerRows(sections: sections, query: query, inset: 16, current: first?.id, pick: run)
    }
    .padding(.top, 12)
    .padding(.bottom, 8)
  }

  private func run(_ open: () -> Void) {
    close()
    open()
  }

  private func close() { app.paletteOpen = false }
}
