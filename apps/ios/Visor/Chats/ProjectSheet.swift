import SwiftUI
import VisorKit

struct ProjectSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  @State private var edit: ProjectEdit
  @State private var saving = false

  init(project: Project) {
    _edit = State(initialValue: ProjectEdit(project))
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
      }
      .scrollContentBackground(.hidden)
      .disabled(saving)
      .navigationTitle("Edit project")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Cancel", systemImage: "xmark") { dismiss() }
        }
        ToolbarItem(placement: .confirmationAction) {
          if saving {
            ProgressView()
          } else {
            Button("Save", systemImage: "checkmark") { Task { await save() } }
              .disabled(!edit.isReady)
          }
        }
      }
    }
    .failureAlert()
    .presentationDetents([.medium, .large])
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

  private func save() async {
    saving = true

    defer { saving = false }

    let saved: Void? = await app.attempt("Couldn't save \(edit.project.name)") { try await $0.edit(edit) }

    guard saved != nil else { return }

    await app.refresh()
    dismiss()
  }
}
