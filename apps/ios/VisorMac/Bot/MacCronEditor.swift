import SwiftUI
import VisorKit

struct MacCronEditor: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let cron: Cron?
  @State private var draft: CronDraft
  @State private var saving = false
  @State private var saveError: String?
  @State private var confirmingDelete = false
  @State private var pickingModel = false
  @State private var discord = Resource<DiscordSettings>()
  @State private var size = Self.size(in: NSApp.keyWindow ?? PaneWindows.main)
  @FocusState private var nameFocused: Bool

  init(cron: Cron?) {
    self.cron = cron
    _draft = State(initialValue: CronDraft(cron))
  }

  var body: some View {
    VStack(spacing: 0) {
      header
      Rectangle().fill(Palette.borderSubtle).frame(height: 1)

      HStack(spacing: 0) {
        leftColumn
        Rectangle().fill(Palette.borderSubtle).frame(width: 1)
        MacCronSchedulePanel(draft: $draft, discord: discord.value?.status, disabled: saving)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)

      Rectangle().fill(Palette.borderSubtle).frame(height: 1)
      footer
    }
    .frame(width: size.width, height: size.height)
    .background(Palette.panel)
    .overlay { MarkdownFocusLayer() }
    .task {
      async let loadDiscord: Void = discord.load(app.client) { try await $0.discord() }
      async let loadModels: Void = loadCatalog()
      _ = await (loadDiscord, loadModels)
    }
    .onAppear {
      if cron == nil { nameFocused = true }
    }
    .onChange(of: draft) { saveError = nil }
  }

  private static func size(in window: NSWindow?) -> CGSize {
    let room = window?.frame.size ?? CGSize(width: 1440, height: 900)

    return CGSize(width: min(max(room.width - 160, 980), 1280), height: min(max(room.height - 100, 640), 1120))
  }

  private var hasContext: Bool { cron?.stored["context"]?.object != nil }

  private var title: String {
    if hasContext { return cron == nil ? "Schedule an agent" : "Edit schedule" }

    return cron == nil ? "New cron" : "Edit cron"
  }

  private var saveLabel: String { hasContext ? "Save schedule" : "Save cron" }

  private var problem: String? { draft.problem() }

  private var header: some View {
    HStack(spacing: Space.md) {
      Text(title)
        .font(.system(size: 16, weight: .semibold))
        .foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)

      Spacer(minLength: Space.md)

      Button("Close", systemImage: "xmark") { dismiss() }
        .labelStyle(QuietIconLabel())
        .buttonStyle(QuietButtonStyle())
        .keyboardShortcut(.cancelAction)
        .disabled(saving)
        .help("Close")
    }
    .padding(.horizontal, Space.xl)
    .padding(.vertical, Space.md)
  }

  private var leftColumn: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Space.lg) {
        if let context = cron?.stored["context"]?.object {
          MacCronContextSection(context: context)
        }

        nameField
        promptField
        projectField
        scriptFields
        modelFields
      }
      .padding(Space.xl)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .scrollContentBackground(.hidden)
    .scrollEdgeFades()
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private var nameField: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      fieldLabel("Name")

      TextField("Morning briefing", text: $draft.name)
        .focused($nameFocused)
        .boardField()
        .disabled(saving)
        .onChange(of: draft.name) { _, next in
          if next.count > 100 { draft.name = String(next.prefix(100)) }
        }
    }
  }

  private var promptField: some View {
    MarkdownEditor(
      "Prompt",
      text: $draft.prompt,
      prompt: "What should Visor do each time this runs?",
      height: .grows(min: 200, max: 440),
      expands: true
    )
    .disabled(saving)
  }

  private var projectField: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      fieldLabel("Project")

      Menu {
        Picker("Project", selection: $draft.project) {
          Text("No project").tag(String?.none)
          ForEach(projects, id: \.self) { path in
            Text(ProjectGroups.repositoryName(path)).tag(Optional(path))
          }
        }
        .pickerStyle(.inline)
        .labelsHidden()
      } label: {
        PopUpLabel {
          Text(draft.project.map(ProjectGroups.repositoryName) ?? "No project")
          Spacer(minLength: Space.xs)
        }
      }
      .menuStyle(.button)
      .buttonStyle(.plain)
      .menuIndicator(.hidden)
      .disabled(saving)
      .accessibilityLabel("Project")
    }
  }

  @ViewBuilder private var scriptFields: some View {
    if let scripts = app.dashboard?.scripts {
      if scripts.names.isEmpty, draft.script == nil {
        Text("Put a script in \(scripts.folder) to run it before the prompt.")
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.muted)
      } else {
        VStack(alignment: .leading, spacing: Space.xs) {
          fieldLabel("Script")

          Menu {
            Picker("Script", selection: $draft.script) {
              Text("No script").tag(String?.none)
              ForEach(scripts.names, id: \.self) { Text($0).tag(Optional($0)) }
              if let missing = draft.script, !scripts.names.contains(missing) {
                Text("\(missing) (missing)").tag(Optional(missing))
              }
            }
            .pickerStyle(.inline)
            .labelsHidden()
          } label: {
            PopUpLabel {
              Text(scriptLabel(scripts))
              Spacer(minLength: Space.xs)
            }
          }
          .menuStyle(.button)
          .buttonStyle(.plain)
          .menuIndicator(.hidden)
          .disabled(saving)
          .accessibilityLabel("Script")

          Text(
            "Runs first, from \(scripts.folder). Its output goes before the prompt, and a run where it prints nothing is skipped."
          )
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.muted)
          .fixedSize(horizontal: false, vertical: true)
        }

        if draft.script != nil {
          VStack(alignment: .leading, spacing: Space.xs) {
            fieldLabel("Script time limit")

            HStack(spacing: Space.sm) {
              Stepper(value: $draft.scriptMinutes, in: CronDraft.scriptMinutesRange) {
                Text(draft.scriptMinutes == 1 ? "1 minute" : "\(draft.scriptMinutes) minutes")
                  .font(.system(size: 13.5).monospacedDigit())
                  .foregroundStyle(Palette.text)
              }
              .disabled(saving)
            }
          }
        }
      }
    }
  }

  private var modelFields: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      HStack(alignment: .top, spacing: Space.md) {
        VStack(alignment: .leading, spacing: Space.xs) {
          fieldLabel("Model")

          Button {
            pickingModel = true
          } label: {
            PopUpLabel {
              if let model = draft.model {
                ProviderMark(provider: model.provider, size: 15)
              } else {
                Image(systemName: "cpu")
                  .font(.system(size: 13))
                  .foregroundStyle(Palette.muted)
              }
              Text(modelName)
              Spacer(minLength: Space.xs)
            }
          }
          .buttonStyle(.plain)
          .disabled(saving)
          .accessibilityLabel("Model")
          .anchoredPopover(isPresented: $pickingModel, arrowEdge: .bottom) {
            ModelPopover(
              title: "Model",
              context: .defaults,
              purpose: "For this cron",
              current: chosenOption,
              selectedReference: draft.model?.reference,
              pick: { draft.choose($0) },
              unset: ModelUnset(name: "Use default model", chosen: draft.model == nil) { draft.model = nil },
              showsManageLink: false
            )
          }

          Text(draft.model == nil ? "Runs use your default model." : "Each run starts on this model.")
            .font(.system(size: 12.5))
            .foregroundStyle(Palette.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)

        if let option = chosenOption, draft.model != nil, !option.thinkingLevels.isEmpty {
          VStack(alignment: .leading, spacing: Space.xs) {
            fieldLabel("Thinking")

            Menu {
              Picker("Thinking", selection: thinkingBinding(option)) {
                ForEach(option.thinkingLevels, id: \.self) { level in
                  Text(level.rawValue).tag(level)
                }
              }
              .pickerStyle(.inline)
              .labelsHidden()
            } label: {
              PopUpLabel {
                Text(draft.thinking.rawValue)
                Spacer(minLength: Space.xs)
              }
            }
            .menuStyle(.button)
            .buttonStyle(.plain)
            .menuIndicator(.hidden)
            .disabled(saving)
            .accessibilityLabel("Thinking")
          }
          .frame(width: 170, alignment: .leading)
        }
      }

      fastModeRow
    }
  }

  private var fastModeRow: some View {
    let without = chosenOption.flatMap { $0.fast == true ? nil : $0.name }
    let unavailable = without != nil

    return HStack(alignment: .center, spacing: Space.md) {
      VStack(alignment: .leading, spacing: 2) {
        Text("Fast mode")
          .font(.system(size: 13.5, weight: .medium))
          .foregroundStyle(unavailable ? Palette.muted : Palette.text)

        Text(
          without.map { "\($0) has no fast mode." }
            ?? "Answers sooner for about twice the usage, on models that have it."
        )
        .font(.system(size: 12.5))
        .foregroundStyle(Palette.muted)
      }

      Spacer(minLength: Space.md)

      Toggle(
        "Fast mode",
        isOn: Binding(
          get: { draft.fast && !unavailable },
          set: { draft.fast = $0 }
        )
      )
      .labelsHidden()
      .toggleStyle(BoardSwitchStyle())
      .disabled(saving || unavailable)
    }
  }

  private var footer: some View {
    HStack(spacing: Space.md) {
      if let cron {
        Button {
          confirmingDelete = true
        } label: {
          Label("Delete", systemImage: "trash")
            .font(.system(size: 13.5, weight: .medium))
            .padding(.horizontal, Space.sm)
            .frame(height: 32)
        }
        .buttonStyle(QuietButtonStyle())
        .disabled(saving)
        .cronDeletion(cron, isPresented: $confirmingDelete) { dismiss() }
      }

      Spacer(minLength: Space.md)

      if let saveError {
        Text(saveError)
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.red)
          .lineLimit(2)
      } else if let problem {
        Text(problem)
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.muted)
          .lineLimit(1)
      }

      Button(saving ? "Saving…" : saveLabel, action: save)
        .buttonStyle(BoardButtonStyle(prominent: true))
        .disabled(problem != nil || saving)
        .keyboardShortcut(.return, modifiers: .command)
    }
    .padding(.horizontal, Space.xl)
    .padding(.vertical, Space.md)
  }

  private func fieldLabel(_ text: String) -> some View {
    Text(text)
      .font(.system(size: 13, weight: .medium))
      .foregroundStyle(Palette.text)
  }

  private var projects: [String] {
    let known = (app.dashboard?.projects ?? []).map(\.path)

    return known + [draft.project].compactMap { $0 }.filter { !known.contains($0) }
  }

  private func scriptLabel(_ scripts: Dashboard.Scripts) -> String {
    guard let chosen = draft.script else { return "No script" }

    return scripts.names.contains(chosen) ? chosen : "\(chosen) (missing)"
  }

  private var chosenOption: ModelOption? {
    app.catalog.models.first { $0.provider == draft.model?.provider && $0.id == draft.model?.modelId }
  }

  private var modelName: String {
    guard let model = draft.model else { return "Use default model" }

    return chosenOption?.name ?? model.modelId
  }

  private func thinkingBinding(_ option: ModelOption) -> Binding<ThinkingLevel> {
    Binding(
      get: { draft.thinking },
      set: { draft.choose(option, thinking: $0) }
    )
  }

  private func loadCatalog() async {
    if app.catalog.models.isEmpty { await app.catalog.load() }
  }

  private func save() {
    guard problem == nil, !saving else { return }

    let body = draft.body(for: cron)

    saving = true
    saveError = nil

    Task {
      defer { saving = false }

      guard let client = app.client else {
        saveError = "Not connected to Visor."
        return
      }

      do {
        try await client.saveCron(cron, body)
        await app.refresh()
        dismiss()
      } catch {
        saveError = error.localizedDescription
      }
    }
  }
}

private struct MacCronContextSection: View {
  let context: [String: JSONValue]

  var body: some View {
    let todos = strings("todoIds")
    let events = strings("eventIds")
    let chats = strings("conversationKeys")

    if !todos.isEmpty || !events.isEmpty || !chats.isEmpty {
      VStack(alignment: .leading, spacing: Space.xs) {
        Text("Context for each run")
          .font(.system(size: 13, weight: .semibold))
          .foregroundStyle(Palette.text)

        VStack(alignment: .leading, spacing: 4) {
          ForEach(todos, id: \.self) { id in
            Label(id, systemImage: "checklist").font(.system(size: 12.5)).foregroundStyle(Palette.muted)
          }

          ForEach(events, id: \.self) { id in
            Label(id, systemImage: "calendar").font(.system(size: 12.5)).foregroundStyle(Palette.muted)
          }

          ForEach(chats, id: \.self) { key in
            Label(key, systemImage: "bubble.left").font(.system(size: 12.5)).foregroundStyle(Palette.muted)
          }
        }
      }
      .padding(Space.md)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(Palette.panelDark, in: RoundedRectangle(cornerRadius: Space.sm, style: .continuous))
      .overlay {
        RoundedRectangle(cornerRadius: Space.sm, style: .continuous).strokeBorder(Palette.borderSubtle)
      }
    }
  }

  private func strings(_ key: String) -> [String] {
    context[key]?.array?.compactMap(\.string) ?? []
  }
}
