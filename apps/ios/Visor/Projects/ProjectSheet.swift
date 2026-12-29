import SwiftUI
import VisorKit

struct ProjectSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  @State private var edit: ProjectEdit
  @State private var vm: ProjectVmModel
  @State private var saving = false
  @State private var draggedBudget: Int?

  private var settings: Cached<SettingsSnapshot> { app.queries[SettingsService.snapshot] }

  init(project: Project) {
    _edit = State(initialValue: ProjectEdit(project))
    _vm = State(initialValue: ProjectVmModel(project))
  }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Project name", text: $edit.name)
            .textInputAutocapitalization(.words)
            .submitLabel(.done)
        } header: {
          Text("Name")
        } footer: {
          Text(edit.project.path).font(.caption.monospaced()).lineLimit(1).truncationMode(.middle)
        }
        .listRowBackground(Palette.panel)

        Section("Color") {
          LazyVGrid(columns: [GridItem(.adaptive(minimum: 40), spacing: 12)], spacing: 12) {
            ForEach(ProjectRules.server.colors, id: \.self) { color in
              swatch(color)
            }
          }
          .padding(.vertical, 6)
        }
        .listRowBackground(Palette.panel)

        Section("Icon") {
          ForEach(ProjectRules.server.icons) { icon in
            iconChoice(icon)
          }
        }
        .listRowBackground(edit.preview.rowBackground)

        runsIn

        if let budget = settings.value.flatMap({ MemoryBudget.project(in: $0.settings) }) {
          memoryBudgetSection(budget)
        }
      }
      .formStyle(.grouped)
      .scrollContentBackground(.hidden)
      .disabled(saving)
      .task { await settings.load() }
      .task { await vm.watch(app) }
      .navigationTitle("Edit project")
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Cancel", systemImage: "xmark") { dismiss() }
        }
        ToolbarItem(placement: .confirmationAction) {
          if saving {
            MascotDashes(color: Palette.accent)
          } else {
            Button("Save", systemImage: "checkmark") { Task { await save() } }
              .disabled(!edit.isReady)
          }
        }
      }
    }
    .toast($vm.toast)
    .failureAlert()
    .drawer()
  }

  @ViewBuilder private var runsIn: some View {
    let choices = vm.choices(app, saved: edit.vm)

    if !choices.isEmpty {
      Section {
        Picker(VmWords.shared.runsIn, selection: $edit.vm) {
          ForEach(choices) { Text($0.label).tag($0.vm) }
        }
      } footer: {
        Text(VmWords.shared.project)
      }
      .listRowBackground(Palette.panel)
    }

    if let known = vm.vm(app) {
      Section {
        ProjectVmButtons(model: vm, chosen: $edit.vm)
        BlockedHosts(folder: known.folder)
      }
      .listRowBackground(Palette.panel)
    }
  }

  private func swatch(_ color: String) -> some View {
    let chosen = edit.color == color

    return Button {
      edit.color = color
    } label: {
      Circle()
        .fill(Palette.named(ProjectGroups.tone(color)))
        .frame(width: 34, height: 34)
        .overlay {
          if chosen { Image(systemName: "checkmark").font(.footnote.weight(.bold)).foregroundStyle(Palette.bg) }
        }
        .padding(3)
        .overlay { Circle().strokeBorder(chosen ? Palette.text : .clear, lineWidth: 2) }
    }
    .buttonStyle(.plain)
    .accessibilityLabel(color.capitalized)
    .accessibilityAddTraits(chosen ? .isSelected : [])
  }

  private func iconChoice(_ icon: ProjectRules.Icon) -> some View {
    var look = edit

    look.icon = icon.id

    return Button {
      edit.icon = icon.id
    } label: {
      HStack(spacing: 12) {
        ProjectIcon(project: look.preview, size: 22)
        Text(icon.label).foregroundStyle(Palette.text)
        Spacer()

        if edit.icon == icon.id {
          Image(systemName: "checkmark").font(.body.weight(.semibold)).foregroundStyle(Palette.accent)
        }
      }
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(edit.icon == icon.id ? .isSelected : [])
  }

  private func memoryBudgetSection(_ budget: MemoryBudget) -> some View {
    let shown = draggedBudget ?? edit.memoryBudget ?? budget.fallback

    return Section {
      VStack(alignment: .leading, spacing: 6) {
        HStack {
          Text(budget.label)
          Spacer()
          if edit.memoryBudget != nil {
            Button("Use global") {
              draggedBudget = nil
              edit.memoryBudget = nil
            }
            .font(.footnote)
            .buttonStyle(.borderless)
          } else {
            Text("Global").font(.footnote).foregroundStyle(Palette.dim)
          }
        }

        Slider(
          value: Binding(get: { Double(shown) }, set: { draggedBudget = budget.snapped($0) }),
          in: Double(budget.bounds.lowerBound)...Double(budget.bounds.upperBound),
          step: Double(budget.step)
        ) { editing in
          if !editing, let value = draggedBudget {
            draggedBudget = nil
            edit.memoryBudget = value
          }
        }

        Text("\(MemoryBudget.size(shown)) · Global budget \(budget.fallback.formatted())")
          .font(.caption)
          .foregroundStyle(Palette.muted)
      }
      .padding(.vertical, 4)
    } header: {
      Text("Memory budget")
    }
    .listRowBackground(Palette.panel)
  }

  private func save() async {
    saving = true

    defer { saving = false }

    let saved: Void? = await app.attempt("Couldn't save \(edit.project.name)") { try await $0.edit(edit) }

    guard saved != nil else { return }

    await app.refresh()
    dismiss()
  }
}
