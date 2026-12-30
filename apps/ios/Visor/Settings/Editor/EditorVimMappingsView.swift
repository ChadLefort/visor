import SwiftUI
import VisorKit

struct EditorVimMappingsSection: View {
  @Environment(AppModel.self) private var app
  @State private var model = KeyBindingsModel()
  @State private var adding = false

  var body: some View {
    let mappings = model.bindings.vimMappings

    Section {
      ForEach(mappings) { mapping in
        mappingRow(mapping)
      }
      .onDelete { offsets in
        for index in offsets where mappings.indices.contains(index) {
          model.remove(mappings[index], app: app)
        }
      }

      Button("Add Vim mapping", systemImage: "plus") { adding = true }
    } header: {
      Text("Vim mappings")
    } footer: {
      Text("Saved with your keybindings so every device on this Visor follows them.")
    }
    .onChange(of: KeyBindings(app.dashboard), initial: true) { model.follow($1) }
    .sheet(isPresented: $adding) {
      AddVimMappingSheet(model: model)
    }
  }

  private func mappingRow(_ mapping: VimMapping) -> some View {
    let checked = VimMappingValidator.check(mapping)
    let taken = model.takeover(mapping)

    return VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 8) {
        Text(mapping.mode.label)
          .font(.footnote.weight(.medium))
          .foregroundStyle(Palette.muted)
          .frame(width: 52, alignment: .leading)

        Text(mapping.from).font(.mono(14)).foregroundStyle(Palette.text)
        Image(systemName: "arrow.right").font(.caption).foregroundStyle(Palette.dim)
        Text(mapping.to).font(.mono(14)).foregroundStyle(Palette.text)
        Spacer()
      }

      if case .problem(let message) = checked {
        Text(message).font(.footnote).foregroundStyle(Palette.red)
      }

      if let taken {
        Text(taken).font(.footnote).foregroundStyle(Palette.yellow)
      }
    }
    .padding(.vertical, 2)
  }
}

private struct AddVimMappingSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let model: KeyBindingsModel
  @State private var draft = VimMappingDraft()

  var body: some View {
    NavigationStack {
      Form {
        Section {
          Picker("Mode", selection: $draft.mapping.mode) {
            ForEach(VimMappingMode.allCases, id: \.self) { item in
              Text(item.label).tag(item)
            }
          }

          LabeledContent("Keys") {
            TextField("Keys", text: $draft.mapping.from, prompt: Text("jk"))
              .font(.mono(15))
              .multilineTextAlignment(.trailing)
              .verbatimInput()
          }

          LabeledContent("Do") {
            TextField("Do", text: $draft.mapping.to, prompt: Text("<Esc>"))
              .font(.mono(15))
              .multilineTextAlignment(.trailing)
              .verbatimInput()
          }
        }
        .listRowBackground(Palette.panel)

        if let problem = draft.problem {
          Section {
            Text(problem).font(.footnote).foregroundStyle(Palette.red)
          }
          .listRowBackground(Palette.panel)
        }

        if let warned = draft.warned {
          Section {
            Text(warned).font(.footnote).foregroundStyle(Palette.yellow)
          }
          .listRowBackground(Palette.panel)
        }
      }
      .formStyle(.grouped)
      .scrollContentBackground(.hidden)
      .navigationTitle("Add Vim mapping")
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Cancel", systemImage: "xmark") { dismiss() }
        }
        ToolbarItem(placement: .confirmationAction) {
          Button(draft.warned == nil ? "Add" : "Add anyway") { add() }
            .disabled(
              draft.mapping.from.trimmingCharacters(in: .whitespaces).isEmpty
                || draft.mapping.to.trimmingCharacters(in: .whitespaces).isEmpty)
        }
      }
    }
    .drawer()
  }

  private func add() {
    if draft.add(to: model, app: app) { dismiss() }
  }
}
