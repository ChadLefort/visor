import SwiftUI
import VisorKit

/// "New chat in Visor": what was shared as chips, the project and model, what to do, then Start, or
/// Add as todo for a link or text.
struct ShareView: View {
  @Bindable var model: ShareModel
  @FocusState private var typing: Bool

  var body: some View {
    NavigationStack {
      content
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(Palette.bg)
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbar }
    }
    .tint(Palette.accent)
    .task { await model.load() }
  }

  private var title: String {
    switch model.phase {
    case .started: "Started"
    case .addedTodo: "Added"
    default: "New chat in Visor"
    }
  }

  @ViewBuilder private var content: some View {
    switch model.phase {
    case .loading:
      ProgressView().padding(.top, 60)
    case .signedOut:
      outcome(
        "Sign in to Visor first", systemImage: "person.crop.circle.badge.exclamationmark",
        detail: "Open Visor and sign in, then share again.")
    case .started(let summary):
      outcome(
        summary, systemImage: "checkmark.circle.fill",
        detail: "Visor is on it. It's in Chats, and Visor lets you know when it needs you."
      )
      .accessibilityIdentifier("share-started")
    case .addedTodo(let todo):
      outcome(todo, systemImage: "checkmark.circle.fill", detail: "It's in your todos.")
    case .ready, .sending:
      form
    }
  }

  @ToolbarContentBuilder private var toolbar: some ToolbarContent {
    switch model.phase {
    case .ready, .sending, .loading:
      ToolbarItem(placement: .cancellationAction) {
        Button("Cancel") { model.finish(cancelled: true) }
      }
      ToolbarItem(placement: .confirmationAction) {
        Button("Start") { Task { await model.start() } }
          .disabled(!model.canStart)
          .accessibilityIdentifier("share-start")
      }
    default:
      ToolbarItem(placement: .confirmationAction) {
        Button("Done") { model.finish(cancelled: false) }
      }
    }
  }

  private var form: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 14) {
        if !model.items.isEmpty { SharedChips(items: model.items) }

        ScrollView(.horizontal, showsIndicators: false) {
          HStack(spacing: 8) {
            projectMenu

            if !model.models.isEmpty { modelMenu }
          }
        }

        TextField("What should Visor do?", text: $model.task, axis: .vertical)
          .lineLimit(3...8)
          .focused($typing)
          .padding(12)
          .foregroundStyle(Palette.text)
          .background(Palette.panel, in: .rect(cornerRadius: 14))
          .accessibilityIdentifier("share-task")

        if let problem = model.problem {
          Text(problem).font(.footnote).foregroundStyle(Palette.red)
        }

        if model.canAddTodo {
          Button("Add as todo", systemImage: "checklist") { Task { await model.addTodo() } }
            .buttonStyle(.glass)
            .frame(maxWidth: .infinity)
        }

        if model.phase == .sending { ProgressView().frame(maxWidth: .infinity) }
      }
      .padding(16)
    }
    .disabled(model.phase == .sending)
    .onAppear { typing = true }
  }

  private var projectMenu: some View {
    Menu {
      Button("No folder") { model.project = nil }

      ForEach(model.projects) { project in
        Button(project.name) { model.project = project }
      }
    } label: {
      Chip(model.project?.name ?? "No folder", systemImage: "folder", active: model.project != nil)
    }
    .accessibilityLabel("Project, \(model.project?.name ?? "no folder")")
  }

  private var modelMenu: some View {
    Menu {
      Button("Default, \(model.defaultModel?.name ?? "Visor's choice")") { model.model = nil }

      ForEach(model.models) { option in
        Button(option.name) { model.model = option }
      }
    } label: {
      Chip(
        (model.model ?? model.defaultModel)?.shortName ?? "Model", systemImage: "cpu", active: model.model != nil)
    }
    .accessibilityLabel("Model, \((model.model ?? model.defaultModel)?.name ?? "default")")
  }

  private func outcome(_ title: String, systemImage: String, detail: String) -> some View {
    VStack(spacing: 12) {
      Image(systemName: systemImage).font(.system(size: 44)).foregroundStyle(Palette.accent)
      Text(title).font(.headline).foregroundStyle(Palette.text).multilineTextAlignment(.center)
      Text(detail).font(.subheadline).foregroundStyle(Palette.muted).multilineTextAlignment(.center)
    }
    .padding(.horizontal, 32)
    .padding(.top, 48)
  }
}

/// What was shared: each page by its title, each picture small, each file by name.
private struct SharedChips: View {
  let items: SharedItems

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 8) {
        ForEach(items.content.links, id: \.url) { link in
          Chip(link.label, systemImage: "link", active: true)
        }

        ForEach(items.pictures) { picture in
          Image(uiImage: picture.preview).resizable().scaledToFill()
            .frame(width: 56, height: 56)
            .clipShape(.rect(cornerRadius: 10))
            .accessibilityLabel("Picture")
        }

        ForEach(items.files) { file in
          Chip("\(file.name), \(UploadedFile.formatSize(Double(file.size)))", systemImage: "doc", active: true)
        }

        ForEach(Array(items.content.texts.enumerated()), id: \.offset) { _, text in
          Chip(text, systemImage: "text.quote", active: true)
        }
      }
    }
  }
}

private struct Chip: View {
  let title: String
  let systemImage: String
  let active: Bool

  init(_ title: String, systemImage: String, active: Bool) {
    self.title = title
    self.systemImage = systemImage
    self.active = active
  }

  var body: some View {
    Label(title, systemImage: systemImage)
      .font(.caption.weight(.medium))
      .lineLimit(1)
      .frame(maxWidth: 240)
      .foregroundStyle(active ? Palette.accent : Palette.muted)
      .padding(.horizontal, 10)
      .frame(minHeight: 30)
      .glassEffect(.regular.tint(Palette.panel.opacity(0.45)).interactive(), in: .capsule)
  }
}
