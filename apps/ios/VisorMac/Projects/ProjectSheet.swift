import SwiftUI
import VisorKit

struct ProjectSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  @State private var edit: ProjectEdit
  @State private var saving = false
  @State private var settings = Resource<SettingsSnapshot>()
  @State private var dragged: Int?

  init(project: Project) {
    _edit = State(initialValue: ProjectEdit(project))
  }

  private static let content = PopoverWidth.rich - 2 * (Space.xs + Space.sm)

  var body: some View {
    PopoverPanel(width: PopoverWidth.rich, maxHeight: 680) {
      heading

      PopoverSeparator()

      field("Display name") {
        TextField("Project name", text: $edit.name).onSubmit(submit)
      }

      field("Worktree directory", about: "Where this project's worktrees go. Empty keeps them beside the project.") {
        TextField("Beside the project", text: $edit.worktreeFolder).font(.mono(13)).onSubmit(submit)
      }

      PopoverHeading("Color")
      HStack(spacing: 0) {
        ForEach(ProjectRules.server.colors, id: \.self) { swatch($0) }
      }
      .frame(width: Self.content)
      .padding(.horizontal, Space.sm)
      .padding(.bottom, Space.sm)

      PopoverHeading("Icon")
      LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: Space.xs), count: 3), spacing: Space.xs) {
        ForEach(ProjectRules.server.icons) { iconChoice($0) }
      }
      .padding(.horizontal, Space.sm)
      .padding(.bottom, Space.sm)

      if let budget = settings.value.flatMap({ MemoryBudget.project(in: $0.settings) }) { memoryBudget(budget) }

      PopoverSeparator()

      HStack(spacing: Space.xs) {
        Spacer()

        Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction).buttonStyle(BoardButtonStyle())

        Button(saving ? "Saving…" : "Save", action: submit)
          .keyboardShortcut(.defaultAction)
          .buttonStyle(BoardButtonStyle(prominent: true))
          .disabled(!edit.isReady || saving)
      }
      .padding(.horizontal, Space.sm)
      .padding(.vertical, Space.xs)
    }
    .disabled(saving)
    .failureAlert()
    .task { await settings.load(app.client) { try await $0.settings() } }
  }

  private func memoryBudget(_ budget: MemoryBudget) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      PopoverHeading(budget.label) {
        if edit.memoryBudget != nil {
          Button("Use the global budget") { edit.memoryBudget = nil }
            .buttonStyle(.plain)
            .font(.system(size: 12, weight: .medium))
            .foregroundStyle(Palette.accent)
        }
      }

      BudgetSlider(budget: budget, saved: edit.memoryBudget, dragged: $dragged, width: Self.content - 56) {
        edit.memoryBudget = $0
      }
      .padding(.horizontal, Space.sm)
      .padding(.top, Space.xxs)

      Text(
        BudgetSlider.caption(
          budget, shown: dragged ?? edit.memoryBudget ?? budget.fallback, fallbackName: "Global budget")
      )
      .font(.system(size: 12))
      .foregroundStyle(Palette.dim)
      .monospacedDigit()
      .padding(.horizontal, Space.sm)
      .padding(.top, Space.sm)
      .padding(.bottom, Space.xs)
    }
  }

  private var heading: some View {
    HStack(spacing: Space.sm) {
      ProjectIcon(project: edit.preview, size: 28)

      VStack(alignment: .leading, spacing: 2) {
        Text("Edit project").font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
        Text(edit.project.path)
          .font(.system(size: 12)).foregroundStyle(Palette.dim).lineLimit(1)
          .truncationMode(.middle).textSelection(.enabled)
          .help(edit.project.path)
      }
    }
    .padding(.horizontal, Space.sm)
    .padding(.vertical, Space.xs)
  }

  private func field(_ title: String, about: String? = nil, @ViewBuilder input: () -> some View) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      PopoverHeading(title)

      input()
        .foregroundStyle(Palette.text)
        .boardField(height: 36)
        .padding(.horizontal, Space.sm)

      if let about {
        Text(about).font(.system(size: 12)).foregroundStyle(Palette.dim)
          .fixedSize(horizontal: false, vertical: true)
          .padding(.horizontal, Space.sm)
          .padding(.top, 6)
      }
    }
    .padding(.bottom, Space.sm)
  }

  private func swatch(_ color: String) -> some View {
    let chosen = edit.color == color

    return Button {
      edit.color = color
    } label: {
      Circle()
        .fill(Palette.named(ProjectGroups.tone(color)))
        .frame(width: 26, height: 26)
        .overlay {
          if chosen {
            Image(systemName: "checkmark").font(.system(size: 11, weight: .bold)).foregroundStyle(Palette.bg)
          }
        }
        .padding(3)
        .overlay { Circle().strokeBorder(chosen ? Palette.text : .clear, lineWidth: 2) }
        .frame(maxWidth: .infinity)
        .contentShape(.circle)
    }
    .buttonStyle(.plain)
    .help(color.capitalized)
    .accessibilityLabel(color.capitalized)
    .accessibilityAddTraits(chosen ? .isSelected : [])
  }

  private func iconChoice(_ icon: ProjectRules.Icon) -> some View {
    let chosen = edit.icon == icon.id
    var look = edit

    look.icon = icon.id

    return Button {
      edit.icon = icon.id
    } label: {
      HStack(spacing: Space.xs) {
        ProjectIcon(project: look.preview, size: 18)
        Text(icon.label).font(.system(size: 13)).foregroundStyle(Palette.text).lineLimit(1)
        Spacer(minLength: 0)
      }
      .padding(.horizontal, 10)
      .frame(height: 36)
      .background(chosen ? Palette.accent.opacity(0.16) : Palette.text.opacity(0.05), in: .rect(cornerRadius: 10))
      .overlay {
        RoundedRectangle(cornerRadius: 10).strokeBorder(
          chosen ? Palette.accent.opacity(0.6) : Palette.text.opacity(0.06))
      }
      .contentShape(.rect(cornerRadius: 10))
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(chosen ? .isSelected : [])
  }

  private func submit() {
    guard edit.isReady, !saving else { return }

    Task { await save() }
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
