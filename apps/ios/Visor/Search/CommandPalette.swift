import SwiftUI
import VisorKit

struct CommandPalette: View {
  @Environment(AppModel.self) private var app
  @State private var query = ""
  @State private var search = PaletteSearch()
  @FocusState private var typing: Bool

  var body: some View {
    let results = PaletteResults(app: app, query: query, search: search)
    let sections = results.sections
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
          list(sections, first: first, results: results)
          ScrollView { list(sections, first: first, results: results) }.scrollDismissesKeyboard(.interactively)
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
        .onSubmit { if let first { run(first) } }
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

  private func list(_ sections: [PaletteSection], first: PaletteEntry?, results: PaletteResults) -> some View {
    LazyVStack(alignment: .leading, spacing: 0) {
      if sections.isEmpty {
        Text("Nothing matches \(query)").font(.subheadline).foregroundStyle(Palette.dim)
          .padding(16)
      }

      ForEach(sections, id: \.title) { section in
        Text(section.title).font(.footnote.weight(.semibold)).foregroundStyle(Palette.muted)
          .padding(.horizontal, 16)
          .padding(.top, 12)
          .padding(.bottom, 4)
          .accessibilityAddTraits(.isHeader)

        if let note = section.note {
          Text(note).font(.subheadline).foregroundStyle(Palette.dim)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
        }

        ForEach(section.entries) { entry in
          Button {
            run(entry)
          } label: {
            row(entry, highlighted: entry.id == first?.id, results: results)
          }
          .buttonStyle(.plain)
        }
      }
    }
    .padding(.bottom, 8)
  }

  private func row(_ entry: PaletteEntry, highlighted: Bool, results: PaletteResults) -> some View {
    HStack(spacing: 12) {
      if let instance = entry.instance { InstanceBadge(instance: instance, size: 22) }

      Text(results.lit(entry.label)).foregroundStyle(Palette.text).lineLimit(1)

      Spacer(minLength: 8)

      if let detail = entry.detail {
        Text(detail).font(.mono(12)).foregroundStyle(Palette.dim).lineLimit(1)
      }
    }
    .padding(.horizontal, 16)
    .frame(minHeight: 46)
    .background(highlighted ? Palette.panelLight : .clear)
    .contentShape(.rect)
  }

  private func run(_ entry: PaletteEntry) {
    close()
    entry.run()
  }

  private func close() { app.paletteOpen = false }
}
