import SwiftUI
import VisorKit

struct ModelPickerSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let title: String
  let current: ModelOption?
  let selectedReference: ModelReference?
  let thinking: ThinkingLevel?
  var fast: Bool?
  let pickModel: (ModelOption) -> Void
  var pickThinking: ((ThinkingLevel) -> Void)?
  var pickFast: (Bool) -> Void = { _ in }
  var useDefault: (() -> Void)?
  var unsetName: String?

  init(
    current: ModelOption?, thinking: ThinkingLevel, fast: Bool? = nil,
    pickModel: @escaping (ModelOption) -> Void,
    pickThinking: @escaping (ThinkingLevel) -> Void,
    pickFast: @escaping (Bool) -> Void = { _ in }
  ) {
    title = "Model"
    self.current = current
    selectedReference = current.map(ModelReference.init)
    self.thinking = thinking
    self.fast = fast
    self.pickModel = pickModel
    self.pickThinking = pickThinking
    self.pickFast = pickFast
    useDefault = nil
    unsetName = nil
  }

  init(
    title: String = "Model", selected: ModelReference?,
    useDefault: (() -> Void)? = nil, unsetName: String? = nil,
    pickModel: @escaping (ModelOption) -> Void
  ) {
    self.title = title
    current = nil
    selectedReference = selected
    thinking = nil
    fast = nil
    self.pickModel = pickModel
    pickThinking = nil
    self.useDefault = useDefault
    self.unsetName = unsetName
  }

  var body: some View {
    #if os(macOS)
      ModelPopover(
        title: title,
        context: useDefault != nil ? .defaults : .conversation,
        current: app.catalog.option(for: selectedReference),
        selectedReference: selectedReference,
        pick: {
          pickModel($0)
          dismiss()
        },
        unset: useDefault.map { use in
          ModelUnset(
            name: unsetName ?? "Use default model",
            detail: unsetName == nil ? app.catalog.defaultModel?.shortName : nil,
            chosen: selectedReference == nil
          ) {
            use()
            dismiss()
          }
        })
    #else
      sheet
    #endif
  }

  #if !os(macOS)
    private var sheet: some View {
      ModelSheet(title: title) {
        if let thinking, let pickThinking, let levels = current?.thinkingLevels, levels.count > 1 {
          ThinkingLevelsSection(levels: levels.map(\.rawValue), selected: thinking.rawValue) { picked in
            if let level = levels.first(where: { $0.rawValue == picked }) { pickThinking(level) }
          }
        }

        if let fast, current?.fast == true {
          RowGroup(inset: 16) {
            Toggle("Fast mode", isOn: Binding(get: { fast }, set: { pickFast($0) }))
              .listRowSurface()
          }

          Text("Quicker answers for about twice the usage.")
            .cardFooter()
        }

        if let useDefault { defaultModelSection(useDefault) }

        if app.catalog.models.isEmpty, app.catalog.loading {
          RowGroup(inset: 16) {
            ForEach(0..<5, id: \.self) { index in
              VStack(alignment: .leading, spacing: 3) {
                Text(GhostSamples.line(index)).lineLimit(1)
                Text(GhostSamples.line(index + 3)).font(.caption).lineLimit(1)
              }
              .frame(maxWidth: .infinity, alignment: .leading)
              .ghostRow(index, label: "Loading models")
              .listRowSurface()
            }
          }
        } else if app.catalog.models.isEmpty {
          unavailable
        }

        ForEach(groups, id: \.title) { group in
          Text(group.title).listTitle()

          RowGroup(inset: ModelRow.inset) {
            ForEach(group.models) { option in row(option) }
          }
        }
      }
      .task { if app.catalog.models.isEmpty { await app.catalog.load() } }
    }

    private func defaultModelSection(_ action: @escaping () -> Void) -> some View {
      RowGroup(inset: ModelRow.inset) {
        Button {
          action()
          dismiss()
        } label: {
          HStack(spacing: 12) {
            Image(systemName: "sparkles").frame(width: 18).foregroundStyle(Palette.accent)
            VStack(alignment: .leading, spacing: 2) {
              Text(unsetName ?? "Default model").foregroundStyle(Palette.text)
              if unsetName == nil, let fallback = app.catalog.defaultModel {
                Text(fallback.shortName).font(.caption).foregroundStyle(Palette.muted)
              }
            }
            Spacer()
            if selectedReference == nil { Image(systemName: "checkmark").foregroundStyle(Palette.accent) }
          }
        }
        .buttonStyle(ListRowStyle())
      }
    }

    private var unavailable: some View {
      RowGroup(inset: 16) {
        Text(app.catalog.problem ?? "Visor didn't list any models.")
          .foregroundStyle(Palette.muted)
          .listRowSurface()

        Button {
          Task { await app.catalog.load() }
        } label: {
          Text("Try again")
            .foregroundStyle(Palette.accent)
        }
        .buttonStyle(ListRowStyle())
      }
    }

    private func row(_ option: ModelOption) -> some View {
      let starred = app.catalog.favorites.contains(ModelReference(option))
      let star = Button(starred ? "Unstar" : "Star", systemImage: starred ? "star.slash" : "star") {
        Task {
          _ = await app.attempt("Couldn't change your favorite models") { _ in
            try await app.catalog.star(option, !starred)
          }
        }
      }

      return ModelRow(
        provider: option.provider, name: option.name, starred: starred,
        selected: option.id == selectedReference?.modelId && option.provider == selectedReference?.provider
      ) {
        pickModel(option)
        dismiss()
      }
      .contextMenu { star }
      .iconSwipeActions(edge: .leading) { star.swipe(.pin) }
    }

    private var groups: [(title: String, models: [ModelOption])] {
      let favorites = app.catalog.models.filter { app.catalog.favorites.contains(ModelReference($0)) }
      let rest = app.catalog.models.filter { !app.catalog.favorites.contains(ModelReference($0)) }
      let providers = Dictionary(grouping: rest, by: \.provider).map { (title: $0.key.capitalized, models: $0.value) }
        .sorted { $0.title < $1.title }

      return (favorites.isEmpty ? [] : [(title: "Favorites", models: favorites)]) + providers
    }
  #endif
}

struct ModelSheet<Content: View>: View {
  @Environment(\.dismiss) private var dismiss
  let title: String
  let content: Content

  init(title: String = "Model", @ViewBuilder content: () -> Content) {
    self.title = title
    self.content = content()
  }

  var body: some View {
    NavigationStack {
      ListPage { content }
        .navigationTitle(title)
        .toggleStyle(.switch)
        .inlineBarTitle()
        .toolbar { ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { dismiss() } } }
    }
    .drawer()
  }
}

struct ThinkingLevelsSection: View {
  let levels: [String]
  let selected: String?
  let pick: (String) -> Void

  var body: some View {
    Text("Thinking").listTitle()

    Picker("Thinking", selection: Binding(get: { selected }, set: { if let level = $0 { pick(level) } })) {
      ForEach(levels, id: \.self) { Text($0.capitalized).tag(Optional($0)) }
    }
    .segmentedTabs(selected)
    .padding(.top, 12)
  }
}

struct ModelRow: View {
  static let inset: CGFloat = 46

  let provider: String
  let name: String
  var detail: String?
  var starred = false
  let selected: Bool
  let pick: () -> Void

  var body: some View {
    Button(action: pick) {
      HStack(spacing: 12) {
        ProviderMark(provider: provider, size: 18).frame(width: 18)
        VStack(alignment: .leading, spacing: 2) {
          HStack(spacing: 6) {
            Text(name).foregroundStyle(Palette.text)

            if starred {
              Image(systemName: "star.fill").font(.caption2).foregroundStyle(Palette.yellow)
                .accessibilityLabel("Favorite")
            }
          }
          if let detail { Text(detail).font(.mono(11)).foregroundStyle(Palette.dim).lineLimit(1) }
        }
        Spacer()
        if selected { Image(systemName: "checkmark").foregroundStyle(Palette.accent) }
      }
    }
    .buttonStyle(ListRowStyle())
  }
}
