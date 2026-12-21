import SwiftUI
import VisorKit

struct MemoryView: View {
  @Environment(AppModel.self) private var app
  @State private var overview = Resource<MemoryOverview>()
  @State private var opened: String?

  private var settings: Cached<SettingsSnapshot> { app.queries[SettingsService.snapshot] }

  var body: some View {
    SettingsList {
      if let read = overview.value {
        Section {
          Toggle(isOn: Binding(get: { read.enabled }, set: turn)) {
            VStack(alignment: .leading, spacing: 2) {
              Text("Memory")
              Text(MemoryWords.about).font(.footnote).foregroundStyle(Palette.muted)
            }
          }
        } header: {
          Text(MemoryWords.intro).textCase(nil).font(.subheadline).foregroundStyle(Palette.muted)
        }
        .listRowBackground(Palette.panel)

        MemoryReviewSection(overview: overview)

        ForEach(MemoryWords.groups.indices, id: \.self) { index in
          let group = MemoryWords.groups[index]
          let listed = group.kinds.flatMap { kind in read.memories.filter { $0.kind == kind } }

          if !listed.isEmpty {
            Section(group.title) {
              ForEach(listed) { memory in MemoryRow(memory: memory, overview: overview) { opened = memory.id } }
            }
            .listRowBackground(Palette.panel)
          }
        }

        if settings.value != nil {
          PhoneMemoryBudgetsSection(settings: settings, overview: overview)
        }
      } else if overview.loading {
        GhostRows(label: "Loading memory", count: 4)
      }
    }
    .paneTitle("Memory")
    .toggleStyle(.switch)
    .overlay { ResourceStatus(resource: overview, failure: "Couldn't load", ghosted: true) }
    .navigationDestination(item: $opened) { MemoryEntriesView(id: $0, overview: overview) }
    .task {
      async let readOverview: Void = overview.read(app.client)
      async let readSettings: Void = settings.load()
      _ = await (readOverview, readSettings)
    }
    .ringRefreshable {
      async let readOverview: Void = overview.read(app.client)
      async let readSettings: Void = settings.refresh()
      _ = await (readOverview, readSettings)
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
    HStack(spacing: 12) {
      Button(action: open) {
        HStack(spacing: 10) {
          VStack(alignment: .leading, spacing: 2) {
            Text(memory.name).foregroundStyle(Palette.text)
            Text(memory.kind == .projects ? "What holds in every repository" : memory.file)
              .font(memory.kind == .projects ? Font.footnote : .mono(12)).foregroundStyle(Palette.dim).lineLimit(1)
          }

          Spacer(minLength: 4)

          VStack(alignment: .trailing, spacing: 2) {
            Text(memory.enabled ? MemoryWords.entries(memory.entries.count) : "Off")
              .font(.footnote).foregroundStyle(Palette.muted)

            if flagged > 0 {
              Text("\(flagged) flagged").font(.footnote.weight(.semibold)).foregroundStyle(Palette.yellow)
            }
          }

          Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Palette.dim)
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)

      Toggle(memory.name, isOn: Binding(get: { memory.enabled }, set: turn)).labelsHidden()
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
  @State private var editing = false
  @State private var starting = false

  var body: some View {
    if let read = overview.value {
      let review = read.review

      Section {
        VStack(alignment: .leading, spacing: 4) {
          Text(MemoryWords.reviewTitle)
          Text(status(review)).font(.footnote).foregroundStyle(Palette.muted)
        }
        .sheet(isPresented: $editing) { MemoryReviewSheet(review: review, overview: overview) }
        .task(id: review.recheckMs) {
          guard let recheck = review.recheckMs else { return }

          await overview.poll(
            app.client, every: .milliseconds(recheck), while: overview.value?.review.recheckMs != nil
          ) { try await $0.memoryOverview() }
        }

        ForEach(review.runs.first?.chats ?? [], id: \.chat) { chat in
          NavigationLink(value: Route.conversation(chat.chat)) {
            Label(read.memory(chat.memory)?.name ?? chat.memory, systemImage: "bubble.left")
          }
        }

        HStack {
          Button("Edit", systemImage: "slider.horizontal.3") { editing = true }
          Spacer()
          Button(review.running || starting ? "Reviewing..." : "Review now", systemImage: "checkmark.seal") {
            Task { await run() }
          }
          .disabled(review.running || starting)
        }
        .buttonStyle(.glass)
      }
      .listRowBackground(Palette.panel)
    }
  }

  private func run() async {
    starting = true
    defer { starting = false }

    await overview.change(app, "Couldn't start a review") { try await $0.runMemoryReview() }
  }

  private func status(_ review: MemoryReview) -> String {
    let schedule = review.enabled ? "\(MemoryReviewSheet.daysText(review.days)) at \(review.time)." : "Off."

    return ([schedule] + review.status).joined(separator: " ")
  }
}

private struct PhoneMemoryBudgetsSection: View {
  @Environment(AppModel.self) private var app
  let settings: Cached<SettingsSnapshot>
  let overview: Resource<MemoryOverview>

  var body: some View {
    Section {
      ForEach(MemoryBudget.all) { budget in
        PhoneMemoryBudgetRow(
          budget: budget,
          saved: settings.value.flatMap { budget.saved(in: $0.settings) }
        ) { next in
          Task { await save(budget, next) }
        }
      }
    } header: {
      Text("Memory budget")
    } footer: {
      Text("How much text each memory file keeps in the prompt. Over-budget files are flagged, never trimmed.")
    }
    .listRowBackground(Palette.panel)
  }

  private func save(_ budget: MemoryBudget, _ value: Int?) async {
    guard let snapshot = settings.value else { return }

    var next = snapshot.settings

    if let value { next[budget.key] = .number(Double(value)) } else { next.removeValue(forKey: budget.key) }

    _ = await app.attempt(
      "Couldn't save \(budget.label.lowercased())",
      SettingsService.save(SettingsUpdate(settings: next, revision: snapshot.revision)))
    await overview.read(app.client)
  }
}

private struct PhoneMemoryBudgetRow: View {
  let budget: MemoryBudget
  let saved: Int?
  let onCommit: (Int?) -> Void
  @State private var dragged: Int?

  var body: some View {
    let shown = dragged ?? saved ?? budget.fallback

    VStack(alignment: .leading, spacing: 6) {
      HStack {
        Text(budget.label).foregroundStyle(Palette.text)
        Spacer()
        if saved != nil {
          Button("Reset") {
            dragged = nil
            onCommit(nil)
          }
          .font(.footnote)
          .buttonStyle(.borderless)
        } else {
          Text("Default").font(.footnote).foregroundStyle(Palette.dim)
        }
      }

      Slider(
        value: Binding(
          get: { Double(shown) },
          set: { dragged = budget.snapped($0) }
        ),
        in: Double(budget.bounds.lowerBound)...Double(budget.bounds.upperBound),
        step: Double(budget.step)
      ) { editing in
        if !editing, let value = dragged {
          dragged = nil
          onCommit(value == budget.fallback ? nil : value)
        }
      }

      Text(MemoryBudget.size(shown))
        .font(.caption)
        .foregroundStyle(Palette.muted)
    }
    .padding(.vertical, 4)
  }
}
