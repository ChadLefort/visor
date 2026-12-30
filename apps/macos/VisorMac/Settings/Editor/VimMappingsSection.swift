import SwiftUI
import VisorKit

struct VimMappingsSection: View {
  @Environment(AppModel.self) private var app
  @State private var model = KeyBindingsModel()
  @State private var draft = VimMappingDraft()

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
    let taken = model.takeover(mapping)

    return VStack(alignment: .leading, spacing: Space.xxs) {
      HStack(spacing: Space.sm) {
        Text(mapping.mode.label)
          .font(.desk(.caption, weight: .medium))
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
          model.remove(mapping, app: app)
        }
        .labelStyle(.iconOnly)
        .font(.desk(.tag, weight: .semibold))
        .frame(width: 24, height: 24)
        .buttonStyle(QuietButtonStyle())
        .hint("Remove \(mapping.from)")
      }

      if case .problem(let message) = checked {
        Text(message).font(.desk(.caption)).foregroundStyle(Palette.red)
      }

      if let taken {
        Text(taken).font(.desk(.caption)).foregroundStyle(Palette.yellow)
      }
    }
  }

  private var addRow: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(alignment: .bottom, spacing: Space.sm) {
        VStack(alignment: .leading, spacing: Space.xxs) {
          Text("Mode").font(.desk(.caption)).foregroundStyle(Palette.dim)
          BoardPicker(
            title: "Mode",
            selection: $draft.mapping.mode,
            choices: VimMappingMode.allCases.map { ($0, $0.label) }
          )
        }

        VStack(alignment: .leading, spacing: Space.xxs) {
          Text("Keys").font(.desk(.caption)).foregroundStyle(Palette.dim)
          TextField("Keys", text: $draft.mapping.from, prompt: Text("jk"))
            .labelsHidden()
            .autocorrectionDisabled()
            .boardField()
            .frame(width: 140)
            .onSubmit { add() }
        }

        VStack(alignment: .leading, spacing: Space.xxs) {
          Text("Do").font(.desk(.caption)).foregroundStyle(Palette.dim)
          TextField("Do", text: $draft.mapping.to, prompt: Text("<Esc>"))
            .labelsHidden()
            .autocorrectionDisabled()
            .boardField()
            .frame(width: 160)
            .onSubmit { add() }
        }

        Button(draft.warned == nil ? "Add" : "Add anyway") { add() }
          .buttonStyle(BoardButtonStyle())

        Spacer(minLength: 0)
      }

      if let problem = draft.problem {
        Text(problem).font(.desk(.caption)).foregroundStyle(Palette.red)
      }

      if let warned = draft.warned {
        Text(warned).font(.desk(.caption)).foregroundStyle(Palette.yellow)
      }
    }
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

  private func add() {
    guard draft.add(to: model, app: app) else { return }

    draft.mapping.from = ""
    draft.mapping.to = ""
  }
}
