import AppKit
import SwiftUI
import VisorKit

enum ModelPickerContext {
  case conversation
  case defaults
}

struct ModelUnset {
  let name: String
  let chosen: Bool
  let pick: () -> Void
}

struct ModelPopover: View {
  private static let width: CGFloat = 520
  private static let listMinHeight: CGFloat = 280
  private static let listMaxHeight: CGFloat = 360

  @Environment(AppModel.self) private var app
  @Environment(SettingsModel.self) private var settings
  @Environment(Keyboard.self) private var keyboard
  @Environment(VimFocus.self) private var vimFocus
  @Environment(\.dismiss) private var dismiss

  var title = "Model"
  var context: ModelPickerContext = .conversation
  var purpose: String?
  let current: ModelOption?
  var selectedReference: ModelReference?
  var inVm = false
  let pick: (ModelOption) -> Void
  var unset: ModelUnset?
  var showsManageLink = true

  @State private var query = ""
  @State private var favoritesOnly = false
  @State private var providerFilter: String?
  @State private var highlighted: String?
  @FocusState private var searchFocused: Bool

  private var activeReference: ModelReference? {
    selectedReference ?? current.map(ModelReference.init)
  }

  private var list: ModelPickerList {
    ModelPickerList(
      models: VmModels.offered(app.catalog.models, inVm: inVm),
      hidden: VmModels.offered(app.catalog.hidden, inVm: inVm),
      selected: activeReference,
      favorites: app.catalog.favorites,
      query: query,
      favoritesOnly: favoritesOnly,
      provider: providerFilter
    )
  }

  private var missingSelection: ModelReference? {
    guard let ref = activeReference, !app.catalog.models.isEmpty else { return nil }

    return list.models.contains { ModelReference($0) == ref } ? nil : ref
  }

  private var subtitle: String {
    switch context {
    case .defaults: purpose ?? "For new tasks"
    case .conversation: "Applies to the next request"
    }
  }

  var body: some View {
    let snapshot = list
    let ids = snapshot.filtered.map(\.reference)
    let refusedHere = VmModels.refuses(activeReference?.provider, inVm: inVm)

    VStack(alignment: .leading, spacing: 0) {
      header

      if let active = activeReference, !refusedHere, let mark = app.unavailable(active) {
        ModelUnavailableNote(model: active, mark: mark)
          .padding(.horizontal, Space.md)
          .padding(.bottom, Space.sm)
      } else if let missing = missingSelection {
        Text("Current: \(missing.rawValue) · \(refusedHere ? VmModels.refusal : "Not listed")")
          .font(.system(size: 12))
          .foregroundStyle(Palette.muted)
          .padding(.horizontal, Space.md)
          .padding(.top, Space.xs)
      }

      filters(providers: snapshot.providers)

      Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1)

      listView(snapshot)

      Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1)

      footer(snapshot)
    }
    .frame(width: Self.width)
    .popoverSurface()
    .vimArea(.popover, dims: false)
    .onKeyPress(.downArrow) { step(1, in: ids) }
    .onKeyPress(.upArrow) { step(-1, in: ids) }
    .onKeyPress(.return) { confirmSelection(in: snapshot) }
    .onKeyPress(.escape) { handleEscape() }
    .onKeyPress(phases: .down) { handleKey($0, in: ids) }
    .onAppear {
      highlighted = activeReference?.rawValue ?? snapshot.filtered.first?.reference
      searchFocused = true
    }
    .onChange(of: ids) { _, next in
      if let highlighted, next.contains(highlighted) { return }

      if let active = activeReference?.rawValue, next.contains(active) {
        highlighted = active
      } else {
        highlighted = next.first
      }
    }
    .task(id: app.client?.server.origin) {
      if app.catalog.models.isEmpty { await app.catalog.load() }
    }
  }

  private var header: some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
      Text(title)
        .font(.system(size: 14, weight: .semibold))
        .foregroundStyle(Palette.text)

      Text(subtitle)
        .font(.system(size: 13))
        .foregroundStyle(Palette.dim)

      Spacer(minLength: 0)
    }
    .padding(.horizontal, Space.md)
    .padding(.top, Space.md)
    .padding(.bottom, Space.xs)
  }

  private func filters(providers: [String]) -> some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(spacing: Space.xs) {
        searchField
        favoritesToggle
      }

      if providers.count > 1 {
        providerChips(providers)
      }
    }
    .padding(.horizontal, Space.md)
    .padding(.bottom, Space.sm)
  }

  private var searchField: some View {
    let vimMode: PromptMode? = searchFocused && keyboard.preferences.vim ? TextVim.shared.mode : nil
    let shape = RoundedRectangle(cornerRadius: Space.xs, style: .continuous)

    return HStack(spacing: Space.xs) {
      Image(systemName: "magnifyingglass")
        .font(.system(size: 12.5))
        .foregroundStyle(Palette.dim)

      TextField("Search models…", text: $query)
        .textFieldStyle(.plain)
        .font(.system(size: 13.5))
        .foregroundStyle(Palette.text)
        .focused($searchFocused)

      if !query.isEmpty {
        Button("Clear model search", systemImage: "xmark.circle.fill") { query = "" }
          .labelStyle(.iconOnly)
          .buttonStyle(.plain)
          .foregroundStyle(Palette.dim)
          .hint("Clear model search")
      }
    }
    .padding(.horizontal, Space.sm)
    .frame(minHeight: 34)
    .background(Palette.panelDark, in: shape)
    .overlay { shape.strokeBorder(Palette.border, lineWidth: 1) }
    .vimFieldRing(mode: vimMode, in: shape)
    .vimTextField(TextVimRegistration(kind: .field, multiline: false, styled: true))
  }

  private var favoritesToggle: some View {
    let shape = RoundedRectangle(cornerRadius: Space.xs, style: .continuous)

    return Button {
      favoritesOnly.toggle()
    } label: {
      Image(systemName: favoritesOnly ? "star.fill" : "star")
        .font(.system(size: 13.5))
        .foregroundStyle(favoritesOnly ? Palette.yellow : Palette.muted)
        .frame(width: 34, height: 34)
        .background(favoritesOnly ? Palette.yellow.opacity(0.14) : Palette.panelDark, in: shape)
        .overlay {
          shape.strokeBorder(favoritesOnly ? Palette.yellow.opacity(0.45) : Palette.border, lineWidth: 1)
        }
    }
    .buttonStyle(.plain)
    .hint(favoritesOnly ? "Show all models" : "Favorites")
    .accessibilityAddTraits(favoritesOnly ? .isSelected : [])
  }

  private func providerChips(_ providers: [String]) -> some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 4) {
        ProviderFilterChip(title: "All", provider: nil, selected: providerFilter == nil) {
          providerFilter = nil
        }

        ForEach(providers, id: \.self) { id in
          ProviderFilterChip(title: ProviderName.of(id), provider: id, selected: providerFilter == id) {
            providerFilter = id
          }
        }
      }
    }
    .scrollEdgeFades(.horizontal)
  }

  private func listView(_ snapshot: ModelPickerList) -> some View {
    ScrollViewReader { proxy in
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0) {
          if app.catalog.models.isEmpty, app.catalog.loading {
            loadingRows
          } else if app.catalog.models.isEmpty {
            emptyCatalog
          } else if snapshot.sections.isEmpty {
            Text("No models match these filters.")
              .font(.system(size: 13))
              .foregroundStyle(Palette.muted)
              .padding(.horizontal, Space.md)
              .padding(.vertical, Space.md)
          } else {
            ForEach(Array(snapshot.sections.enumerated()), id: \.element.id) { index, section in
              sectionHeader(section.title, first: index == 0)

              ForEach(section.models) { option in
                modelRow(option, in: snapshot)
                  .id(option.reference)
              }
            }
          }
        }
        .padding(.bottom, Space.xs)
      }
      .scrollBounceBehavior(.basedOnSize)
      .scrollEdgeFades()
      .frame(minHeight: Self.listMinHeight, maxHeight: Self.listMaxHeight)
      .onChange(of: highlighted) { _, target in
        guard let target else { return }

        withAnimation(DeskMotion.hover) {
          proxy.scrollTo(target, anchor: .center)
        }
      }
    }
  }

  private var loadingRows: some View {
    ForEach(0..<4, id: \.self) { index in
      HStack(spacing: Space.sm) {
        Circle().fill(Palette.border).frame(width: 15, height: 15)
        Text(String(GhostSamples.line(index + 2).prefix(18))).font(.system(size: 13.5))
        Spacer()
      }
      .padding(.horizontal, Space.md)
      .frame(minHeight: 38)
      .ghostRow(index, label: "Loading models")
    }
  }

  private var emptyCatalog: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text(app.catalog.problem ?? "Visor didn't list any models.")
        .font(.system(size: 13))
        .foregroundStyle(Palette.muted)

      Button("Try again") { Task { await app.catalog.load() } }
        .buttonStyle(.plain)
        .font(.system(size: 13, weight: .medium))
        .foregroundStyle(Palette.accent)
    }
    .padding(.horizontal, Space.md)
    .padding(.vertical, Space.md)
  }

  private func sectionHeader(_ title: String, first: Bool) -> some View {
    Text(title)
      .font(.system(size: 12.5, weight: .medium))
      .foregroundStyle(Palette.dim)
      .padding(.horizontal, Space.md)
      .padding(.top, first ? Space.sm : Space.md)
      .padding(.bottom, 4)
  }

  private func modelRow(_ option: ModelOption, in snapshot: ModelPickerList) -> some View {
    let ref = ModelReference(option)
    let isStarred = app.catalog.favorites.contains(ref)

    return ModelPickerRow(
      option: option,
      distinction: snapshot.distinction(for: option),
      isCurrent: ref == activeReference,
      isStarred: isStarred,
      isHidden: snapshot.hiddenReference == ref,
      isUnavailable: app.unavailable(ref) != nil,
      isHighlighted: option.reference == highlighted,
      selectable: context == .defaults || !option.thinkingLevels.isEmpty,
      select: { select(option) },
      toggleStar: { toggleStar(option, starred: isStarred) }
    )
  }

  private func footer(_ snapshot: ModelPickerList) -> some View {
    HStack(spacing: Space.sm) {
      Text("\(snapshot.filtered.count) of \(snapshot.models.count) models")
        .font(.system(size: 12).monospacedDigit())
        .foregroundStyle(Palette.dim)

      if showsManageLink {
        Button("Choose models") {
          settings.page = "Models"
          dismiss()
          app.showSettings()
        }
        .buttonStyle(.plain)
        .font(.system(size: 12.5))
        .foregroundStyle(Palette.accent)
      }

      Spacer(minLength: 0)

      if let unset {
        let shape = RoundedRectangle(cornerRadius: Space.xs, style: .continuous)

        Button(unset.name) {
          unset.pick()
          dismiss()
        }
        .buttonStyle(.plain)
        .font(.system(size: 12.5))
        .foregroundStyle(unset.chosen ? Palette.accent : Palette.muted)
        .padding(.horizontal, Space.sm)
        .frame(minHeight: 28)
        .background(Palette.panelDark, in: shape)
        .overlay { shape.strokeBorder(Palette.border, lineWidth: 1) }
      }
    }
    .padding(.horizontal, Space.md)
    .padding(.vertical, Space.sm)
  }

  private func select(_ option: ModelOption) {
    pick(option)
    dismiss()
  }

  private func toggleStar(_ option: ModelOption, starred: Bool) {
    Task {
      _ = await app.attempt("Couldn't change your favorite models") { _ in
        try await app.catalog.star(option, !starred)
      }
    }
  }

  private func confirmSelection(in snapshot: ModelPickerList) -> KeyPress.Result {
    let target = highlighted ?? snapshot.filtered.first?.reference

    guard
      let target,
      let option = snapshot.filtered.first(where: { $0.reference == target }),
      context == .defaults || !option.thinkingLevels.isEmpty
    else { return .ignored }

    select(option)

    return .handled
  }

  private func handleEscape() -> KeyPress.Result {
    if searchFocused, keyboard.preferences.vim, TextVim.shared.mode == .insert {
      return .ignored
    }

    dismiss()

    return .handled
  }

  private func handleKey(_ press: KeyPress, in ids: [String]) -> KeyPress.Result {
    let vim = keyboard.preferences.vim

    if press.modifiers == .control {
      switch press.characters.lowercased() {
      case "n", "j": return step(1, in: ids)
      case "p", "k": return step(-1, in: ids)
      case "d": return vim ? step(5, in: ids) : .ignored
      case "u": return vim ? step(-5, in: ids) : .ignored
      case "c":
        dismiss()

        return .handled
      default: return .ignored
      }
    }

    let inNormalMode = vim && (!searchFocused || TextVim.shared.mode != .insert)

    guard inNormalMode, press.modifiers.subtracting(.shift).isEmpty else { return .ignored }

    switch press.characters {
    case "j": return step(1, in: ids)
    case "k": return step(-1, in: ids)
    case "g":
      guard let first = ids.first else { return .ignored }

      vimFocus.keyboardActed(in: NSApp.keyWindow, lift: true)
      highlighted = first

      return .handled
    case "G":
      guard let last = ids.last else { return .ignored }

      vimFocus.keyboardActed(in: NSApp.keyWindow, lift: true)
      highlighted = last

      return .handled
    default: return .ignored
    }
  }

  private func step(_ by: Int, in ids: [String]) -> KeyPress.Result {
    guard !ids.isEmpty else { return .ignored }

    vimFocus.keyboardActed(in: NSApp.keyWindow, lift: true)
    let at = highlighted.flatMap(ids.firstIndex(of:)) ?? (by > 0 ? -1 : ids.count)

    highlighted = ids[min(max(at + by, 0), ids.count - 1)]

    return .handled
  }
}

private struct ModelPickerRow: View {
  let option: ModelOption
  let distinction: String?
  let isCurrent: Bool
  let isStarred: Bool
  let isHidden: Bool
  let isUnavailable: Bool
  let isHighlighted: Bool
  let selectable: Bool
  let select: () -> Void
  let toggleStar: () -> Void
  @Environment(VimFocus.self) private var vimFocus

  var body: some View {
    HStack(spacing: Space.xs) {
      Button {
        guard selectable else { return }

        select()
      } label: {
        HStack(spacing: Space.xs) {
          ProviderMark(provider: option.provider, size: 15).frame(width: 18)

          Text(option.name)
            .font(.system(size: 13.5))
            .foregroundStyle(isCurrent ? Palette.accent : Palette.text)
            .lineLimit(1)

          if isUnavailable { tag("Unavailable", tint: Palette.yellow) }

          if isHidden { tag("hidden", tint: Palette.muted) }

          if let distinction {
            Text(distinction)
              .font(.system(size: 12))
              .foregroundStyle(Palette.dim)
              .lineLimit(1)
          }

          Spacer(minLength: Space.xs)

          Color.clear
            .frame(width: 18, height: 18)
            .overlay {
              if option.supportsReasoning {
                Image(systemName: "brain")
                  .font(.system(size: 12.5))
                  .foregroundStyle(Palette.dim)
                  .help("Supports thinking levels")
              }
            }

          Text(option.contextWindowLabel ?? "")
            .font(.mono(11.5))
            .foregroundStyle(Palette.dim)
            .frame(width: 44, alignment: .trailing)

          Color.clear
            .frame(width: 16, height: 16)
            .overlay {
              if isCurrent {
                Image(systemName: "checkmark")
                  .font(.system(size: 12, weight: .semibold))
                  .foregroundStyle(Palette.accent)
              }
            }
        }
        .frame(maxWidth: .infinity, minHeight: 38, alignment: .leading)
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .disabled(!selectable)

      Button(action: toggleStar) {
        Image(systemName: isStarred ? "star.fill" : "star")
          .font(.system(size: 13))
          .foregroundStyle(isStarred ? Palette.yellow : Palette.dim)
          .frame(width: 28, height: 28)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .hint(isStarred ? "Remove \(option.name) from favorites" : "Add \(option.name) to favorites")
    }
    .padding(.leading, Space.md)
    .padding(.trailing, Space.sm)
    .opacity(selectable ? 1 : 0.55)
    .rowHighlight(
      chosen: isHighlighted, focused: isHighlighted && vimFocus.showsRing, in: Rectangle()
    )
    .accessibilityAddTraits(isCurrent ? .isSelected : [])
  }

  private func tag(_ text: String, tint: Color) -> some View {
    Text(text)
      .font(.system(size: 10.5, weight: .medium))
      .foregroundStyle(tint)
      .padding(.horizontal, 6)
      .padding(.vertical, 2)
      .background(Palette.panelDark, in: Capsule())
  }
}

private struct ProviderFilterChip: View {
  let title: String
  let provider: String?
  let selected: Bool
  let action: () -> Void
  @State private var hovering = false

  var body: some View {
    Button(action: action) {
      HStack(spacing: 5) {
        if let provider {
          ProviderMark(provider: provider, size: 13)
        }

        Text(title)
          .font(.mono(11.5))
          .lineLimit(1)
      }
      .foregroundStyle(selected ? Palette.accent : hovering ? Palette.text : Palette.muted)
      .padding(.horizontal, Space.sm)
      .frame(minHeight: 28)
      .background(
        selected ? Palette.accentSoft : hovering ? Palette.text.opacity(0.05) : .clear,
        in: Capsule()
      )
      .overlay {
        Capsule().strokeBorder(selected ? Palette.accent.opacity(0.45) : .clear, lineWidth: 1)
      }
    }
    .buttonStyle(.plain)
    .onHover { hovering = $0 }
    .accessibilityAddTraits(selected ? .isSelected : [])
  }
}
