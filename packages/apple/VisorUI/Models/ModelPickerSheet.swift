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
  let inVm: Bool
  let pickModel: (ModelOption) -> Void
  var pickThinking: ((ThinkingLevel) -> Void)?
  var pickFast: (Bool) -> Void = { _ in }
  var useDefault: (() -> Void)?
  var unsetName: String?
  #if !os(macOS)
    @State private var query = ""
    @State private var favoritesOnly = false
    @State private var provider: String?
  #endif

  init(
    current: ModelOption?, thinking: ThinkingLevel, fast: Bool? = nil, inVm: Bool = false,
    pickModel: @escaping (ModelOption) -> Void,
    pickThinking: @escaping (ThinkingLevel) -> Void,
    pickFast: @escaping (Bool) -> Void = { _ in }
  ) {
    title = "Model"
    self.current = current
    selectedReference = current.map(ModelReference.init)
    self.thinking = thinking
    self.fast = fast
    self.inVm = inVm
    self.pickModel = pickModel
    self.pickThinking = pickThinking
    self.pickFast = pickFast
    useDefault = nil
    unsetName = nil
  }

  init(
    title: String = "Model", selected: ModelReference?, inVm: Bool = false,
    useDefault: (() -> Void)? = nil, unsetName: String? = nil,
    pickModel: @escaping (ModelOption) -> Void
  ) {
    self.title = title
    current = nil
    selectedReference = selected
    thinking = nil
    fast = nil
    self.inVm = inVm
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
        inVm: inVm,
        pick: {
          pickModel($0)
          dismiss()
        },
        unset: useDefault.map { use in
          ModelUnset(
            name: unsetName ?? "Use default model",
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
    private var pickerList: ModelPickerList {
      ModelPickerList(
        models: VmModels.offered(app.catalog.models, inVm: inVm),
        hidden: VmModels.offered(app.catalog.hidden, inVm: inVm),
        selected: selectedReference,
        favorites: app.catalog.favorites,
        query: query,
        favoritesOnly: favoritesOnly,
        provider: provider)
    }

    private var sheet: some View {
      let list = pickerList

      return NavigationStack {
        ListPage {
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

          if let refusal = VmModels.refusal(
            selectedReference, listed: app.catalog.option(for: selectedReference), inVm: inVm)
          {
            Text(refusal).cardFooter()
          } else if let selectedReference, let mark = app.unavailable(selectedReference) {
            ModelUnavailableNote(model: selectedReference, mark: mark)
          }

          if favoritesOnly || provider != nil {
            activeFilterBar
          }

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
          } else if list.models.isEmpty {
            unavailable
          } else if list.sections.isEmpty {
            RowGroup(inset: 16) {
              Text("No matching models.")
                .foregroundStyle(Palette.muted)
                .listRowSurface()

              if !query.isEmpty || favoritesOnly || provider != nil {
                Button {
                  query = ""
                  favoritesOnly = false
                  provider = nil
                } label: {
                  Text("Clear filters").foregroundStyle(Palette.accent)
                }
                .buttonStyle(ListRowStyle())
              }
            }
          } else {
            ForEach(list.sections) { section in
              Text(section.title).listTitle()

              RowGroup(inset: ModelRow.inset) {
                ForEach(section.models) { option in row(option, in: list) }
              }
            }

            Text("\(list.filtered.count) of \(list.models.count) models")
              .cardFooter()
          }
        }
        .navigationTitle(title)
        .toggleStyle(.switch)
        .inlineBarTitle()
        .searchable(
          text: $query,
          placement: .navigationBarDrawer(displayMode: .always),
          prompt: "Find a model"
        )
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .toolbar {
          ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { dismiss() } }
          if !list.models.isEmpty {
            ToolbarItem(placement: .topBarTrailing) { filterMenu(providers: list.providers) }
          }
        }
      }
      .drawer()
      .task { if app.catalog.models.isEmpty { await app.catalog.load() } }
    }

    private func filterMenu(providers: [String]) -> some View {
      Menu {
        Toggle("Favorites only", systemImage: "star", isOn: $favoritesOnly)

        if providers.count > 1 {
          Divider()
          Picker("Provider", selection: $provider) {
            Text("All providers").tag(Optional<String>.none)
            ForEach(providers, id: \.self) { name in
              Text(ProviderName.of(name)).tag(Optional(name))
            }
          }
        }

        if favoritesOnly || provider != nil {
          Divider()
          Button("Clear filters", role: .destructive) {
            favoritesOnly = false
            provider = nil
          }
        }
      } label: {
        Label(
          "Filter",
          systemImage: favoritesOnly || provider != nil
            ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease.circle"
        )
      }
    }

    private var activeFilterBar: some View {
      HStack(spacing: 8) {
        if favoritesOnly {
          Label("Favorites", systemImage: "star.fill")
            .font(.caption.weight(.medium))
            .foregroundStyle(Palette.yellow)
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(Palette.panel, in: .capsule)
        }

        if let provider {
          Text(ProviderName.of(provider))
            .font(.caption.weight(.medium))
            .foregroundStyle(Palette.accent)
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(Palette.panel, in: .capsule)
        }

        Spacer()

        Button("Clear") {
          favoritesOnly = false
          provider = nil
        }
        .font(.caption.weight(.semibold))
        .foregroundStyle(Palette.accent)
      }
      .padding(.horizontal, 4)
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
        Text(app.catalog.whyEmpty)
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

    private func row(_ option: ModelOption, in list: ModelPickerList) -> some View {
      let reference = ModelReference(option)
      let starred = app.catalog.favorites.contains(reference)
      let toggleStar: @MainActor () -> Void = {
        Task {
          _ = await app.attempt("Couldn't change your favorite models") { _ in
            try await app.catalog.star(option, !starred)
          }
        }
      }
      let starButton = Button(
        starred ? "Unstar" : "Star", systemImage: starred ? "star.slash" : "star", action: toggleStar)
      let distinction = list.distinction(for: option)
      let hiddenTag = list.hiddenReference == reference ? "Hidden" : nil
      let unavailableTag = app.unavailable(reference) == nil ? nil : "Unavailable"
      let detail = [unavailableTag, distinction, hiddenTag].compactMap { $0 }.joined(separator: " · ")

      return ModelRow(
        provider: option.provider,
        name: option.name,
        detail: detail.isEmpty ? nil : detail,
        starred: starred,
        reasoning: option.supportsReasoning,
        contextWindow: option.contextWindowLabel,
        selected: option.id == selectedReference?.modelId && option.provider == selectedReference?.provider,
        toggleStar: toggleStar
      ) {
        pickModel(option)
        dismiss()
      }
      .contextMenu { starButton }
      .iconSwipeActions(edge: .leading) { starButton.swipe(.pin) }
    }
  #endif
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
  var reasoning = false
  var contextWindow: String?
  let selected: Bool
  var toggleStar: (() -> Void)?
  let pick: () -> Void

  var body: some View {
    HStack(spacing: 8) {
      Button(action: pick) {
        HStack(spacing: 12) {
          ProviderMark(provider: provider, size: 18).frame(width: 18)
          VStack(alignment: .leading, spacing: 2) {
            Text(name).foregroundStyle(Palette.text).lineLimit(1)
            if let detail { Text(detail).font(.mono(11)).foregroundStyle(Palette.dim).lineLimit(1) }
          }
          Spacer(minLength: 4)
          if reasoning {
            Image(systemName: "brain.head.profile")
              .font(.caption)
              .foregroundStyle(Palette.dim)
              .accessibilityLabel("Reasoning")
          }
          if let contextWindow {
            Text(contextWindow)
              .font(.mono(11))
              .foregroundStyle(Palette.dim)
          }
          if selected { Image(systemName: "checkmark").foregroundStyle(Palette.accent) }
        }
      }
      .buttonStyle(ListRowStyle())

      if let toggleStar {
        Button(
          starred ? "Unstar \(name)" : "Star \(name)", systemImage: starred ? "star.fill" : "star", action: toggleStar
        )
        .labelStyle(.iconOnly)
        .font(.subheadline)
        .foregroundStyle(starred ? Palette.yellow : Palette.dim)
        .buttonStyle(.borderless)
        .padding(.trailing, 14)
      } else if starred {
        Image(systemName: "star.fill")
          .font(.caption2)
          .foregroundStyle(Palette.yellow)
          .padding(.trailing, 14)
          .accessibilityLabel("Favorite")
      }
    }
  }
}
