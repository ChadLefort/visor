import SwiftUI
import VisorKit

struct MemoryView: View {
  @Environment(AppModel.self) private var app
  @State private var overview = Resource<MemoryOverview>()
  @State private var settings = Resource<SettingsSnapshot>()
  @State private var opened: String?

  var body: some View {
    SettingsList {
      if let read = overview.value {
        Section {
          Toggle(isOn: Binding(get: { read.enabled }, set: turn)) {
            Text("Use memory")

            if !read.enabled { Text(MemoryWords.about) }
          }
        } header: {
          Text("Memory")
        } footer: {
          Text(MemoryWords.intro)
        }

        MemoryReviewSection(overview: overview)

        ForEach(MemoryWords.groups.indices, id: \.self) { index in
          let group = MemoryWords.groups[index]
          let listed = group.kinds.flatMap { kind in read.memories.filter { $0.kind == kind } }

          if !listed.isEmpty {
            Section(group.title) {
              ForEach(listed) { memory in MemoryRow(memory: memory, overview: overview) { opened = memory.id } }
            }
            .settingsSpan()
          }
        }

        MemoryBudgetSection(settings: settings, overview: overview)
      } else if overview.loading {
        GhostRows(label: "Loading memory", count: 4)
      }
    }
    .overlay { ResourceStatus(resource: overview, failure: "Couldn't load", ghosted: true) }
    .navigationDestination(item: $opened) { MemoryEntriesView(id: $0, overview: overview) }
    #if DEBUG
      // oxlint-disable-next-line visor/comments -- -VisorShow is passed by the screenshot capture scripts
      // For screenshots: `-VisorShow memory-entries` opens the first memory's entries once they've loaded.
      .onChange(of: overview.value?.memories.first?.id) { _, first in
        if DemoMode.panel == "memory-entries", opened == nil { opened = first }
      }
    #endif
    .task {
      async let budgets: Void = settings.load(app.client) { try await $0.settings() }

      await overview.read(app.client)
      await budgets
    }
  }

  private func turn(_ on: Bool) {
    Task {
      await overview.change(app, "Couldn't turn memory \(on ? "on" : "off")") { try await $0.turnMemory(nil, on: on) }
    }
  }
}

private struct MemoryRow: View {
  @Environment(AppModel.self) private var app
  let memory: MemorySummary
  let overview: Resource<MemoryOverview>
  let open: () -> Void

  var body: some View {
    HStack(spacing: Space.md) {
      Button(action: open) {
        HStack(spacing: Space.md) {
          VStack(alignment: .leading, spacing: 3) {
            Text(memory.name).foregroundStyle(Palette.text)

            Group {
              if memory.kind == .projects {
                Text("What holds in every repository")
              } else {
                Text(overview.value?.place(memory) ?? memory.file).truncationMode(.middle).help(memory.file)
              }
            }
            .font(.system(size: 12.5))
            .foregroundStyle(Palette.dim)
            .lineLimit(1)
          }

          Spacer(minLength: Space.md)

          if flagged > 0 {
            Text("\(flagged) flagged").font(.system(size: 12.5, weight: .semibold)).foregroundStyle(Palette.yellow)
          }

          Text(memory.enabled ? MemoryWords.entries(memory.entries.count) : "Off")
            .font(.system(size: 12.5)).foregroundStyle(Palette.dim).monospacedDigit()

          Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.dim)
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .help("Open \(memory.name)'s entries")

      Toggle(memory.name, isOn: Binding(get: { memory.enabled }, set: turn)).toggleStyle(BoardSwitch())
        .labelsHidden()
    }
  }

  private var flagged: Int { memory.entries.filter(\.flagged).count }

  private func turn(_ on: Bool) {
    Task {
      await overview.change(app, "Couldn't turn \(memory.name) \(on ? "on" : "off")") {
        try await $0.turnMemory(memory.id, on: on)
      }
    }
  }
}

private struct MemoryReviewSection: View {
  @Environment(AppModel.self) private var app
  let overview: Resource<MemoryOverview>
  @State private var draft: Draft?
  @State private var saving = false
  @State private var starting = false

  private struct Draft: Equatable {
    var enabled: Bool
    var time: Date
    var days: Set<Int>

    init(_ review: MemoryReview) {
      enabled = review.enabled
      time = WallClock.date(review.time)
      days = review.days
    }
  }

  var body: some View {
    if let read = overview.value {
      let review = read.review
      let shown = draft ?? Draft(review)

      Section {
        Toggle(isOn: binding(\.enabled, review)) {
          Text(MemoryWords.reviewTitle)
          Text(MemoryWords.reviewAbout)
        }

        if shown.enabled {
          LabeledContent {
            ClockField(label: "Review time", time: binding(\.time, review))
          } label: {
            Text("Time")
          }

          LabeledContent {
            WeekdayPicker(days: binding(\.days, review)).frame(width: 300)
          } label: {
            Text("Days")
            Text(MemoryReviewSheet.daysText(shown.days))
          }
        }

        LabeledContent {
          HStack(spacing: Space.xs) {
            if draft != nil {
              Button("Discard") { draft = nil }.buttonStyle(BoardButtonStyle())
              Button(saving ? "Saving…" : "Save") { Task { await save(review) } }
                .buttonStyle(BoardButtonStyle(prominent: true, height: 30))
                .disabled(saving || shown.days.isEmpty)
            } else {
              Button(review.running || starting ? "Reviewing…" : "Review now") { Task { await run() } }
                .buttonStyle(BoardButtonStyle())
                .disabled(review.running || starting)
            }
          }
        } label: {
          Text(
            shown.enabled
              ? "\(MemoryReviewSheet.daysText(shown.days)) at \(WallClock.text(shown.time))" : "Not scheduled")
          if draft != nil {
            Text("Unsaved changes")
          } else if !review.status.isEmpty {
            Text(review.status.joined(separator: " "))
          }
        }
        .task(id: review.recheckMs) {
          guard let recheck = review.recheckMs else { return }

          await overview.poll(
            app.client, every: .milliseconds(recheck), while: overview.value?.review.recheckMs != nil
          ) { try await $0.memoryOverview() }
        }

        ForEach(review.runs.first?.chats ?? [], id: \.chat) { chat in
          Button {
            app.showConversation(chat.chat)
          } label: {
            LabeledContent {
              Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold))
            } label: {
              Text(read.memory(chat.memory)?.name ?? chat.memory)
              Text("Review chat")
            }
            .contentShape(.rect)
          }
          .buttonStyle(.plain)
        }
      } header: {
        Text("Memory review")
      }
      .settingsSpan()
      .disabled(saving)
    }
  }

  private func binding<Value>(_ key: WritableKeyPath<Draft, Value>, _ review: MemoryReview) -> Binding<Value> {
    Binding(
      get: { (draft ?? Draft(review))[keyPath: key] },
      set: { value in
        var next = draft ?? Draft(review)

        next[keyPath: key] = value
        draft = next == Draft(review) ? nil : next
      })
  }

  private func save(_ review: MemoryReview) async {
    guard let draft else { return }

    saving = true
    defer { saving = false }

    let settings = review.changed(
      enabled: draft.enabled, time: WallClock.text(draft.time), days: draft.days,
      timeZone: TimeZone.current.identifier)

    if await overview.change(app, "Couldn't save the review", { try await $0.saveMemoryReview(settings) }) {
      self.draft = nil
    }
  }

  private func run() async {
    starting = true
    defer { starting = false }

    await overview.change(app, "Couldn't start a review") { try await $0.runMemoryReview() }
  }
}

private struct MemoryBudgetSection: View {
  @Environment(AppModel.self) private var app
  let settings: Resource<SettingsSnapshot>
  let overview: Resource<MemoryOverview>

  var body: some View {
    if let values = settings.value?.settings {
      Section {
        ForEach(MemoryBudget.all) { budget in
          BudgetRow(
            budget: budget, saved: budget.saved(in: values), fallbackName: "Default", reset: "Reset to default"
          ) { value in
            await save(budget, value)
          }
        }
      } header: {
        Text(MemoryWords.budgetTitle)
      } footer: {
        Text(MemoryWords.budgetAbout)
      }
      .settingsSpan()
    }
  }

  private func save(_ budget: MemoryBudget, _ value: Int?) async {
    guard let next = await app.attempt("Couldn't change \(budget.label)", { try await $0.save(budget, to: value) })
    else { return }

    settings.set(next)
    await overview.read(app.client)
  }
}
