import SwiftUI
import VisorKit

struct CodeFinderView: View {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  @Bindable var state: CodeFinderState
  @State private var model = CodeFinderModel()
  @FocusState private var typing: Bool
  @State private var room = CGSize(width: 1440, height: 900)

  private static let rowHeight: CGFloat = 34
  private static let maxWidth: CGFloat = 1360
  private static let maxHeight: CGFloat = 860

  private var session: CodeSession { CodeSession.focused }

  private var picker: CodeFinderState.PickerKind { state.open ?? .files }

  private var directories: [CodeDirectory] { session.directories.value ?? [] }

  private var directory: CodeDirectory? { model.chosenDirectory ?? session.directory ?? directories.first }

  var body: some View {
    let active = model.active
    let panelWidth = min(max(room.width - 64, 680), Self.maxWidth)
    let panelHeight = min(max(room.height - 96, 420), Self.maxHeight)

    ZStack(alignment: .center) {
      ModalScrim(label: picker == .grep ? "Close Search code" : "Close Find file") { close() }

      VStack(spacing: 0) {
        CodeFinderHeader(
          picker: Binding(
            get: { picker },
            set: { next in
              model.picked = nil
              state.open = next
            }),
          grep: $state.grep,
          options: $state.options,
          directory: directory,
          directories: directories,
          onDirectory: { next in
            model.chosenDirectory = next
            model.picked = nil
          },
          onSubmit: { if let active = model.active { open(active) } },
          onStep: { model.step(by: $0) },
          onClose: close)

        Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1)

        promptField()

        Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1)

        HStack(spacing: 0) {
          resultsPane(active: active)
            .frame(width: panelWidth * 0.42)

          Rectangle().fill(Palette.text.opacity(0.08)).frame(width: 1)

          CodeFinderPreview(preview: model.preview, scrollLine: model.scrollLine, scrollTick: model.scrollTick)
        }
        .frame(maxHeight: .infinity)

        footerBar(active: active)
      }
      .frame(width: panelWidth, height: panelHeight)
      .glassPanel(radius: Space.xl)
    }
    .opacity(state.lifting ? 0 : 1)
    .allowsHitTesting(!state.lifting)
    .animation(DeskMotion.fade, value: state.lifting)
    .onGeometryChange(for: CGSize.self, of: \.size) { room = $0 }
    .ignoresSafeArea()
    .takesWindowFocus { typing = true }
    .onAppear {
      if directories.isEmpty {
        Task { await session.show(nil, file: nil, client: app.client) }
      }

      runSearch()
    }
    .onChange(of: model.query) { _, _ in model.picked = nil }
    .onChange(of: searchTrigger) { _, _ in runSearch() }
    .onChange(of: active?.id, initial: true) { _, _ in
      model.updatePreview(for: model.active, in: directory, client: app.client)
    }
    .onChange(of: directory?.path) { _, _ in
      model.updatePreview(for: model.active, in: directory, client: app.client)
    }
  }

  private var searchTrigger: SearchTrigger {
    SearchTrigger(
      directory: directory?.path, picker: picker, grep: state.grep, query: model.query, options: state.options)
  }

  private func runSearch() {
    model.search(
      client: app.client, directory: directory, picker: picker, grep: state.grep, options: state.options)
  }

  private func promptField() -> some View {
    let vimMode: PromptMode? = typing && keyboard.preferences.vim ? TextVim.shared.mode : nil

    return HStack(spacing: Space.sm) {
      Image(systemName: "magnifyingglass")
        .font(.system(size: 16))
        .foregroundStyle(Palette.muted)
        .frame(width: 20, height: 20)
        .accessibilityHidden(true)

      TextField(
        picker == .files ? "Fuzzy path, like difbrowser or app.ts:42" : "Text to find",
        text: $model.query
      )
      .textFieldStyle(.plain)
      .font(.desk(.heading))
      .foregroundStyle(Palette.text)
      .focused($typing)
      .autocorrectionDisabled()
      // oxlint-disable-next-line visor/comments -- SwiftUI on macOS 27 keeps TextField's initial onSubmit closure
      .onSubmit { if let active = model.active { open(active) } }
      .onKeyPress(.downArrow) {
        model.step(by: 1)
        return .handled
      }
      .onKeyPress(.upArrow) {
        model.step(by: -1)
        return .handled
      }
      .onKeyPress(.escape) {
        close()
        return .handled
      }
      .onKeyPress(characters: CharacterSet(charactersIn: "njpkducwof"), phases: .down) { press in
        handleControlKey(press)
      }
      .accessibilityLabel(picker == .files ? "Find files" : "Search file contents")
      .accessibilityAddTraits(.isSearchField)

      Text(model.countText(picker: picker))
        .font(.mono(.note))
        .monospacedDigit()
        .foregroundStyle(Palette.dim)
    }
    .padding(.horizontal, Space.md)
    .frame(height: 50)
    .vimFieldRing(mode: vimMode, in: Rectangle())
    .vimTextField(
      TextVimRegistration(
        kind: .picker, multiline: false, styled: true,
        onScroll: { motion in
          switch motion {
          case .halfDown, .pageDown: model.scrollPreview(by: 14)
          case .halfUp, .pageUp: model.scrollPreview(by: -14)
          default: break
          }
        },
        onPickerMove: { move, count in
          switch move {
          case .down: model.step(by: count ?? 1)
          case .up: model.step(by: -(count ?? 1))
          case .first: model.jumpFirst(count: count)
          case .last: model.jumpLast(count: count)
          }
        },
        onPickerClose: { close() })
    )
  }

  private func handleControlKey(_ press: KeyPress) -> KeyPress.Result {
    let key = press.characters.lowercased()

    if press.modifiers == .control {
      switch key {
      case "n", "j":
        model.step(by: 1)
        return .handled
      case "p", "k":
        model.step(by: -1)
        return .handled
      case "d":
        model.scrollPreview(by: 14)
        return .handled
      case "u":
        model.scrollPreview(by: -14)
        return .handled
      case "c":
        close()
        return .handled
      default: return .ignored
      }
    }

    if press.modifiers == .option, picker == .grep, state.grep != .fuzzy {
      if key == "c" {
        state.options.matchCase.toggle()
        return .handled
      }

      if key == "w" {
        state.options.wholeWord.toggle()
        return .handled
      }
    }

    if press.modifiers == .command, key == "o" {
      state.toggle(.files)
      return .handled
    }

    if press.modifiers == [.command, .shift], key == "f" {
      state.toggle(.grep)
      return .handled
    }

    return .ignored
  }

  private func resultsPane(active: FinderRow?) -> some View {
    VStack(spacing: 0) {
      if let error = model.error {
        Text(error)
          .font(.desk(.note))
          .foregroundStyle(Palette.red)
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, Space.md)
          .padding(.vertical, Space.xs)
      }

      ScrollViewReader { scroller in
        ScrollView {
          LazyVStack(alignment: .leading, spacing: 0) {
            if model.rows.isEmpty {
              Text(model.emptyText(picker: picker, hasDirectory: directory != nil))
                .font(.desk(.note))
                .foregroundStyle(Palette.dim)
                .padding(.horizontal, Space.md)
                .padding(.vertical, Space.md)
            } else {
              ForEach(model.rows) { row in
                resultRow(row, highlighted: row.id == active?.id)
                  .accessibilityElement(children: .combine)
                  .accessibilityAddTraits(.isButton)
                  .accessibilityAction(.default) { open(row) }
                  .paneLiftable(row.id, name: row.name, lift: lifted) {
                    session.pages(at: row.path, in: directory, line: row.line)
                  }
                  .rowClick { open(row) }
                  .id(row.id)
              }
            }
          }
          .padding(.vertical, Space.xs)
        }
        .scrollEdgeFades()
        .onChange(of: active?.id) { _, id in
          if let id { scroller.scrollTo(id) }
        }
      }
      .frame(maxHeight: .infinity)
    }
  }

  private func resultRow(_ row: FinderRow, highlighted: Bool) -> some View {
    HStack(spacing: Space.xs) {
      FileTypeIcon(path: row.path, size: 14).frame(width: 16)

      if let text = row.text {
        HStack(spacing: Space.xs) {
          Text("\(row.directory)\(row.name):\(row.line ?? 0)")
            .font(.mono(.note))
            .foregroundStyle(Palette.dim)
            .lineLimit(1)
            .truncationMode(.head)
            .frame(maxWidth: 190, alignment: .leading)

          Text(FinderRow.highlightMatch(text: text, ranges: row.ranges))
            .font(.mono(.note))
            .foregroundStyle(Palette.text)
            .lineLimit(1)
            .truncationMode(.tail)
        }
      } else {
        let baseTint = FileIcon.tint(row.status, base: Palette.text)

        Text(FinderRow.highlightFileName(row.name, query: model.query, baseColor: baseTint))
          .font(.mono(.note))
          .lineLimit(1)

        if !row.directory.isEmpty {
          Text(row.directory)
            .font(.mono(.note))
            .foregroundStyle(Palette.dim)
            .lineLimit(1)
            .truncationMode(.middle)
        }
      }

      Spacer(minLength: Space.xs)

      if let status = row.status {
        Text(FileIcon.letter(status))
          .font(.mono(.tag))
          .foregroundStyle(FileIcon.tint(status, base: Palette.muted))
      }
    }
    .padding(.horizontal, Space.md)
    .frame(minHeight: Self.rowHeight)
    .rowHighlight(chosen: highlighted, focused: highlighted && keyboard.preferences.vim)
  }

  private func footerBar(active: FinderRow?) -> some View {
    let vim = keyboard.preferences.vim

    return HStack(spacing: Space.md) {
      hint(vim ? "j k" : "↑ ↓", "choose")
      hint("^N ^P", "next, previous")
      hint("^D ^U", "scroll preview")
      hint("esc", vim ? "normal mode, then close" : "close")

      Spacer(minLength: 0)

      Button {
        if let active { open(active) }
      } label: {
        HStack(spacing: Space.xs) {
          Text("Open").foregroundStyle(Palette.text)
          KeyCap(text: "↩")
        }
        .padding(.leading, Space.sm)
        .padding(.trailing, Space.xxs + 2)
        .frame(height: ControlHeight.regular)
      }
      .buttonStyle(QuietButtonStyle())
      .disabled(active == nil)
    }
    .font(.desk(.note))
    .foregroundStyle(Palette.dim)
    .padding(.horizontal, Space.md)
    .frame(height: 40)
    .overlay(alignment: .top) { Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1) }
  }

  private func hint(_ keys: String, _ label: String) -> some View {
    HStack(spacing: 4) {
      Text(keys).font(.mono(.note)).foregroundStyle(Palette.muted)
      Text(label)
    }
  }

  private func open(_ row: FinderRow) {
    let chosen = directory

    close()

    if let chosen, chosen.path != session.directory?.path {
      session.pick(chosen, file: row.path, line: row.line, client: app.client)
    } else {
      session.open(row.path, line: row.line)
    }

    session.focusEditor()
  }

  private func lifted(_ lift: RowLift) {
    switch lift {
    case .held: if !state.lifting { state.lifting = true }
    case .dropped: close()
    case .cancelled: state.lifting = false
    }
  }

  private func close() {
    state.close()
  }
}

private struct SearchTrigger: Equatable {
  let directory: String?
  let picker: CodeFinderState.PickerKind
  let grep: CodeFinderState.GrepKind
  let query: String
  let options: CodeGrepOptions
}
