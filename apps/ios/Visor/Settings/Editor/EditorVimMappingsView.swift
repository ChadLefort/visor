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
          remove(mappings[index])
        }
      }

      Button("Add Vim mapping", systemImage: "plus") { adding = true }
    } header: {
      Text("Vim mappings")
    } footer: {
      Text("Saved with your keybindings so every device on this Visor follows them.")
    }
    .listRowBackground(Palette.panel)
    .onChange(of: KeyBindings(app.dashboard), initial: true) { model.follow($1) }
    .sheet(isPresented: $adding) {
      AddVimMappingSheet(model: model)
    }
  }

  private func mappingRow(_ mapping: VimMapping) -> some View {
    let checked = VimMappingValidator.check(mapping)
    let taken = takeover(mapping)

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

  private func takeover(_ mapping: VimMapping) -> String? {
    let actions = model.bindings.leaderKeysTaken(by: mapping)

    guard !actions.isEmpty else { return nil }

    let described = actions.map { action in
      let label = model.bindings.keys(action).first.map(KeyAction.label) ?? ""

      return label.isEmpty ? action.label : "\(label), \(action.label)"
    }

    return "Takes over \(described.joined(separator: "; "))."
  }

  private func remove(_ mapping: VimMapping) {
    model.change(app: app) { current in
      let next = current.vimMappings.filter { !($0.mode == mapping.mode && $0.from == mapping.from) }

      return current.setting(vimMappings: next)
    }
  }
}

private struct AddVimMappingSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let model: KeyBindingsModel
  @State private var mode: VimMappingMode = .normal
  @State private var from = ""
  @State private var to = ""
  @State private var problem: String?
  @State private var warned: String?

  var body: some View {
    NavigationStack {
      Form {
        Section {
          Picker("Mode", selection: $mode) {
            ForEach(VimMappingMode.allCases, id: \.self) { item in
              Text(item.label).tag(item)
            }
          }

          LabeledContent("Keys") {
            TextField("Keys", text: $from, prompt: Text("jk"))
              .font(.mono(15))
              .multilineTextAlignment(.trailing)
              .verbatimInput()
          }

          LabeledContent("Do") {
            TextField("Do", text: $to, prompt: Text("<Esc>"))
              .font(.mono(15))
              .multilineTextAlignment(.trailing)
              .verbatimInput()
          }
        }
        .listRowBackground(Palette.panel)

        if let problem {
          Section {
            Text(problem).font(.footnote).foregroundStyle(Palette.red)
          }
          .listRowBackground(Palette.panel)
        }

        if let warned {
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
      .barItems {
        ToolbarItem(placement: .cancellationAction) {
          Button("Cancel", systemImage: "xmark") { dismiss() }
        }
        ToolbarItem(placement: .confirmationAction) {
          Button(warned == nil ? "Add" : "Add anyway") { add() }
            .disabled(
              from.trimmingCharacters(in: .whitespaces).isEmpty || to.trimmingCharacters(in: .whitespaces).isEmpty)
        }
      }
      .onChange(of: mode) { clearFeedback() }
      .onChange(of: from) { clearFeedback() }
      .onChange(of: to) { clearFeedback() }
    }
    .drawer()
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

      dismiss()
    }
  }
}
