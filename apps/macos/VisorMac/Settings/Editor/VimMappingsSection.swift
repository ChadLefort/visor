import SwiftUI
import VisorKit

struct VimMappingsSection: View {
  @Environment(AppModel.self) private var app
  @State private var model = KeyBindingsModel()
  @State private var mode: VimMappingMode = .normal
  @State private var from = ""
  @State private var to = ""
  @State private var problem: String?
  @State private var warned: String?

  var body: some View {
    let mappings = model.bindings.vimMappings

    Section {
      ForEach(mappings) { mapping in
        mappingRow(mapping)
      }

      addRow
    } header: {
      Text("Vim mappings")
    } footer: {
      Text("Saved with your keybindings so every device on this Visor follows them.")
    }
    .onChange(of: KeyBindings(app.dashboard), initial: true) { model.follow($1) }
  }

  private func mappingRow(_ mapping: VimMapping) -> some View {
    let checked = VimMappingValidator.check(mapping)
    let taken = takeover(mapping)

    return VStack(alignment: .leading, spacing: Space.xxs) {
      HStack(spacing: Space.sm) {
        Text(mapping.mode.label)
          .font(.system(size: 12.5, weight: .medium))
          .foregroundStyle(Palette.muted)
          .frame(width: 56, alignment: .leading)

        keyPill(mapping.from)
        Image(systemName: "arrow.right")
          .font(.system(size: 11, weight: .semibold))
          .foregroundStyle(Palette.dim)
          .accessibilityHidden(true)
        keyPill(mapping.to)

        Spacer(minLength: Space.md)

        Button("Remove \(mapping.from)", systemImage: "xmark") {
          remove(mapping)
        }
        .labelStyle(.iconOnly)
        .font(.system(size: 11, weight: .semibold))
        .frame(width: 24, height: 24)
        .buttonStyle(QuietButtonStyle())
        .hint("Remove \(mapping.from)")
      }

      if case .problem(let message) = checked {
        Text(message).font(.system(size: 12.5)).foregroundStyle(Palette.red)
      }

      if let taken {
        Text(taken).font(.system(size: 12.5)).foregroundStyle(Palette.yellow)
      }
    }
  }

  private var addRow: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(alignment: .bottom, spacing: Space.sm) {
        VStack(alignment: .leading, spacing: Space.xxs) {
          Text("Mode").font(.system(size: 12)).foregroundStyle(Palette.dim)
          BoardPicker(
            title: "Mode",
            selection: $mode,
            choices: VimMappingMode.allCases.map { ($0, $0.label) }
          )
          .frame(height: FieldLook.height)
        }

        VStack(alignment: .leading, spacing: Space.xxs) {
          Text("Keys").font(.system(size: 12)).foregroundStyle(Palette.dim)
          TextField("Keys", text: $from, prompt: Text("jk"))
            .labelsHidden()
            .autocorrectionDisabled()
            .boardField()
            .frame(width: 140)
            .onSubmit { add() }
        }

        VStack(alignment: .leading, spacing: Space.xxs) {
          Text("Do").font(.system(size: 12)).foregroundStyle(Palette.dim)
          TextField("Do", text: $to, prompt: Text("<Esc>"))
            .labelsHidden()
            .autocorrectionDisabled()
            .boardField()
            .frame(width: 160)
            .onSubmit { add() }
        }

        Button(warned == nil ? "Add" : "Add anyway") { add() }
          .buttonStyle(BoardButtonStyle())
          .frame(height: FieldLook.height)

        Spacer(minLength: 0)
      }

      if let problem {
        Text(problem).font(.system(size: 12.5)).foregroundStyle(Palette.red)
      }

      if let warned {
        Text(warned).font(.system(size: 12.5)).foregroundStyle(Palette.yellow)
      }
    }
    .onChange(of: mode) { clearFeedback() }
    .onChange(of: from) { clearFeedback() }
    .onChange(of: to) { clearFeedback() }
  }

  private func keyPill(_ text: String) -> some View {
    Text(text)
      .font(.system(size: 13, design: .monospaced))
      .foregroundStyle(Palette.text)
      .padding(.horizontal, 10)
      .frame(height: 26)
      .background(Palette.text.opacity(0.06), in: .capsule)
      .overlay { Capsule().strokeBorder(Palette.text.opacity(0.08)) }
  }

  private func clearFeedback() {
    problem = nil
    warned = nil
  }

  private func takeover(_ mapping: VimMapping) -> String? {
    let actions = model.bindings.leaderKeysTaken(by: mapping)

    guard !actions.isEmpty else { return nil }

    let described = actions.map { action in
      let label = model.bindings.keys(action).first.map(KeyAction.label) ?? ""

      return label.isEmpty ? action.label : "\(label), \(action.label)"
    }

    return "Takes over \(described.joined(separator: "; "))."
  }

  private func add() {
    switch VimMappingValidator.check(VimMapping(mode: mode, from: from, to: to)) {
    case .problem(let message):
      problem = message
      warned = nil
    case .valid(let checked):
      let warning = takeover(checked)
      let previous = warned

      problem = nil
      warned = warning

      if let warning, warning != previous { return }

      model.change(app: app) { current in
        let filtered = current.vimMappings.filter { !($0.mode == checked.mode && $0.from == checked.from) }

        return current.setting(vimMappings: filtered + [checked])
      }

      from = ""
      to = ""
      warned = nil
    }
  }

  private func remove(_ mapping: VimMapping) {
    model.change(app: app) { current in
      let next = current.vimMappings.filter { !($0.mode == mapping.mode && $0.from == mapping.from) }

      return current.setting(vimMappings: next)
    }
  }
}
