import SwiftUI
import VisorKit

struct KeyBindingsEditor: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    // oxlint-disable-next-line visor/comments -- SwiftUI skips a child whose inputs are unchanged
    // The dashboard refreshes every few seconds. Reading it here and handing the list only the two values it uses
    // keeps those refreshes from re-diffing every row.
    KeyBindingsList(saved: KeyBindings(app.dashboard), off: app.dashboard?.sidebar?.off ?? [])
  }
}

private struct KeyBindingsList: View {
  let saved: KeyBindings
  let off: [String]
  @Environment(AppModel.self) private var app
  @Bindable private var keyboard = Keyboard.shared
  @State private var model = KeyBindingsModel()
  @State private var filter = ""
  @State private var chosen: String?
  @State private var recording: Recording?

  var body: some View {
    list(model.bindings)
      // oxlint-disable-next-line visor/comments -- AppKit table row estimate
      // List hands this minimum to its NSTableView as the estimated row height. Settings' 1pt minimum, which this
      // overrides by sitting inside settingsPane(), makes the table take all of the page's 200-odd rows as on screen,
      // so it built and measured every one before drawing.
      .environment(\.defaultMinListRowHeight, SettingsCard.rowHeight)
      .settingsPane()
      .onChange(of: saved, initial: true) { model.follow($1) }
      #if DEBUG
        // oxlint-disable-next-line visor/comments -- launch arguments read by screenshot capture
        // For screenshots: `-VisorShow key-recorder` opens the first action's recorder, and
        // `-VisorShow key-filter:<text>` filters the keys.
        .task {
          guard let panel = DemoMode.panel else { return }

          if panel == "key-recorder" {
            recording = groups(model.bindings).first?.actions.first.map { Recording(action: $0.id, index: nil) }
          } else if panel.hasPrefix("key-filter:") {
            filter = String(panel.dropFirst("key-filter:".count))
          }
        }
      #endif
  }

  private func list(_ bindings: KeyBindings) -> some View {
    let clashes = bindings.clashLabels
    let groups = groups(bindings)

    return List(selection: $chosen) {
      SettingsHeadingRow()

      Section {
        CardHeading(
          title: "Keys", systemImage: "keyboard",
          detail: "Changes save as you make them, and every device on this Visor follows them."
        )
        .settingsCardHeader(first: true)

        vim.settingsCardRow(last: false)

        keys(bindings).settingsCardRow(last: true)
      }

      ForEach(groups, id: \.group.id) { entry in
        let (group, actions) = entry

        Section {
          CardHeading(title: group.label, systemImage: KeyBindings.look(group)?.systemImage, count: actions.count)
            .settingsCardHeader()

          ForEach(actions) { action in
            row(action, bindings: bindings, clashes: clashes[action.id] ?? [])
              .settingsCardRow(last: action.id == actions.last?.id, chosen: chosen == action.id)
              .tag(action.id)
          }
        }
      }

      if groups.isEmpty {
        Text("Nothing matches “\(filter)”.")
          .font(.system(size: 13))
          .foregroundStyle(Palette.muted)
          .padding(.horizontal, SettingsCard.sides)
          .pageListRowInset()
          .padding(.top, SettingsCard.gap)
          .listRowInsets(EdgeInsets())
          .listRowBackground(Color.clear)
          .listRowSeparator(.hidden)
          .selectionDisabled()
      }
    }
    .onKeyPress(.return) {
      guard let chosen, KeyMap.action(chosen) != nil else { return .ignored }

      recording = Recording(action: chosen, index: nil)

      return .handled
    }
  }

  private var vim: some View {
    HStack(alignment: .center, spacing: Space.xl) {
      SettingsLabel(
        title: "Vim mode",
        detail: "j and k step through rows, Ctrl+H and Ctrl+L switch panes, Space opens the leader keys.")

      Toggle(
        "Vim mode",
        isOn: Binding(get: { keyboard.preferences.vim }, set: { on in Task { await keyboard.setVim(on, app: app) } })
      )
      .toggleStyle(BoardSwitchStyle())
      .labelsHidden()
    }
    .selectionDisabled()
  }

  private func keys(_ bindings: KeyBindings) -> some View {
    HStack(spacing: Space.md) {
      DeskSearchField(prompt: "Filter keys", text: $filter, width: nil)

      Text(bindings.changedCount == 0 ? "All defaults" : "\(bindings.changedCount) changed")
        .font(.system(size: 13))
        .foregroundStyle(Palette.dim)
        .fixedSize()

      if bindings.changedCount > 0 {
        Button("Reset All", systemImage: "arrow.uturn.backward") { model.change(app: app) { $0.reset } }
          .buttonStyle(KeyPlainButtonStyle())
      }
    }
    .selectionDisabled()
  }

  private func row(_ action: KeyAction, bindings: KeyBindings, clashes: [String]) -> some View {
    let keys = bindings.keys(action)
    let full = keys.count >= KeyBindings.maxKeysPerAction

    return HStack(alignment: .center, spacing: Space.md) {
      VStack(alignment: .leading, spacing: Space.xxs) {
        Text(action.label).font(.system(size: 14.5)).foregroundStyle(Palette.text)

        if !clashes.isEmpty {
          Label("Also on \(clashes.joined(separator: ", "))", systemImage: "exclamationmark.triangle.fill")
            .font(.system(size: 12.5))
            .foregroundStyle(Palette.yellow)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      HStack(spacing: Space.xxs) {
        ForEach(Array(keys.enumerated()), id: \.offset) { index, key in
          BoundKey(label: KeyAction.label(key)) {
            recording = Recording(action: action.id, index: index)
          } remove: {
            model.change(app: app) { $0.setting(action, to: $0.keys(action).filter { $0 != key }) }
          }
          .anchoredPopover(isPresented: recordingBinding(action, index: index), arrowEdge: .bottom) {
            recorder(action) { new in
              model.change(app: app) { current in
                var keys = current.keys(action)

                guard !keys.contains(new), keys.indices.contains(index) else { return current }

                keys[index] = new

                return current.setting(action, to: keys)
              }
            }
          }
        }

        if keys.isEmpty {
          Text("None").font(.system(size: 13)).foregroundStyle(Palette.dim).padding(.trailing, Space.xs)
        }

        Button("Add key", systemImage: "plus") { recording = Recording(action: action.id, index: nil) }
          .buttonStyle(KeyPlainButtonStyle())
          .anchoredPopover(isPresented: recordingBinding(action, index: nil), arrowEdge: .bottom) {
            if full {
              PopoverPanel {
                PopoverNote("\(KeyBindings.maxKeysPerAction) keys is the most. Remove one to add another.")
              }
            } else {
              recorder(action) { new in
                model.change(app: app) { current in
                  let keys = current.keys(action)

                  guard !keys.contains(new), keys.count < KeyBindings.maxKeysPerAction else { return current }

                  return current.setting(action, to: keys + [new])
                }
              }
            }
          }

        if bindings.changed(action) {
          Button("Reset", systemImage: "arrow.uturn.backward") {
            model.change(app: app) { $0.setting(action, to: nil) }
          }
          .buttonStyle(KeyPlainButtonStyle())
        }
      }
    }
    .itemActions {
      Button("Add Key", systemImage: "plus") { recording = Recording(action: action.id, index: nil) }
        .disabled(full)

      Button("Reset to Default", systemImage: "arrow.uturn.backward") {
        model.change(app: app) { $0.setting(action, to: nil) }
      }
      .disabled(!bindings.changed(action))

      if !keys.isEmpty { Divider() }

      ForEach(keys, id: \.self) { key in
        Button("Remove \(KeyAction.label(key))", systemImage: "minus.circle", role: .destructive) {
          model.change(app: app) { $0.setting(action, to: $0.keys(action).filter { $0 != key }) }
        }
      }
    }
  }

  private func recorder(_ action: KeyAction, take: @escaping (String) -> Void) -> some View {
    KeyRecorder(action: action) { key in
      recording = nil
      take(key)
    } cancel: {
      recording = nil
    }
  }

  private func recordingBinding(_ action: KeyAction, index: Int?) -> Binding<Bool> {
    Binding(
      get: { recording == Recording(action: action.id, index: index) },
      set: { if !$0 { recording = nil } })
  }

  private func groups(_ bindings: KeyBindings) -> [(group: KeyGroup, actions: [KeyAction])] {
    let query = filter.trimmingCharacters(in: .whitespaces).lowercased()

    return KeyMap.groups.map { group in
      let actions = KeyMap.actions.filter { action in
        guard action.group == group.id, !KeyBindings.needsTerminal(action) else { return false }

        if let view = action.view, !Rail.locked(view), off.contains(view) { return false }

        guard !query.isEmpty else { return true }

        let words = [action.label, group.label] + bindings.keys(action).map(KeyAction.label)

        return words.joined(separator: " ").lowercased().contains(query)
      }

      return (group, actions)
    }
    .filter { !$0.actions.isEmpty }
  }
}

private struct Recording: Equatable {
  let action: String
  let index: Int?
}

private struct BoundKey: View {
  let label: String
  let change: () -> Void
  let remove: () -> Void
  @State private var hovering = false

  private static let corner: CGFloat = 5

  var body: some View {
    // oxlint-disable-next-line visor/comments -- JetBrains Mono lacks the modifier glyphs
    // The system face, as macOS menus show keys: the mono face has no ⌘ or ⇧ and falls back to a small bold one.
    Button(action: change) {
      Text(label)
        .font(.system(size: 13, weight: .medium))
        .foregroundStyle(Palette.text)
        .lineLimit(1)
        .fixedSize()
        .padding(.horizontal, 12)
        .frame(height: 28)
        .background(Palette.text.opacity(hovering ? 0.11 : 0.06), in: .capsule)
        .overlay { Capsule().strokeBorder(Palette.text.opacity(0.08)) }
        .contentShape(.capsule)
    }
    .buttonStyle(.plain)
    .help("Change \(label)")
    .padding(Self.corner)
    .overlay(alignment: .topTrailing) {
      if hovering {
        Button("Remove \(label)", systemImage: "xmark.circle.fill", action: remove)
          .labelStyle(.iconOnly)
          .buttonStyle(.plain)
          .font(.system(size: 14))
          .symbolRenderingMode(.palette)
          .foregroundStyle(Palette.bg, Palette.muted)
          .hint("Remove \(label)")
          .transition(.opacity)
      }
    }
    .contentShape(.rect)
    .onHover { hovering = $0 }
    .animation(DeskMotion.hover, value: hovering)
    .accessibilityAction(named: "Remove \(label)", remove)
  }
}

private struct KeyPlainButtonStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    KeyPlainButton(configuration: configuration)
  }
}

private struct KeyPlainButton: View {
  let configuration: ButtonStyleConfiguration
  @State private var hovering = false

  var body: some View {
    let lit = hovering || configuration.isPressed

    HStack(spacing: 6) {
      configuration.label.labelStyle(.iconOnly).font(.system(size: 12, weight: .semibold))
      configuration.label.labelStyle(.titleOnly).font(.system(size: 13, weight: .medium))
    }
    .foregroundStyle(lit ? Palette.text : Palette.muted)
    .padding(.horizontal, 10)
    .frame(height: 28)
    .background(Palette.text.opacity(configuration.isPressed ? 0.12 : hovering ? 0.06 : 0), in: .capsule)
    .contentShape(.capsule)
    .onHover { hovering = $0 }
  }
}

private struct CardHeading: View {
  let title: String
  let systemImage: String?
  var count: Int?
  var detail: String?

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 10) {
      if let systemImage {
        Image(systemName: systemImage)
          .font(.system(size: 16))
          .foregroundStyle(Palette.muted)
          .frame(width: 22)
          .accessibilityHidden(true)
      }

      SettingsCardTitle(title: title, detail: detail)

      if let count { Text("\(count)").font(.system(size: 12)).foregroundStyle(Palette.dim).monospacedDigit() }
    }
  }
}
