import SwiftUI
import VisorKit

enum MemoryWords {
  static let intro =
    "Short notes Visor keeps between conversations, so a new one starts with what earlier ones learned."
  static let about =
    "Off, no conversation reads or saves memory and nothing is reviewed. The files stay on disk, and Persona still loads."
  static let reviewTitle = "Review on a schedule"
  static let reviewAbout =
    "Checks each entry against its project's code, your instructions and the other entries, and flags what looks outdated. It never edits or removes an entry."
  static let groups: [(title: String, kinds: [MemorySummary.Kind])] = [
    ("Bot, read by chats without a project", [.bot]),
    ("Projects, read by project chats, tickets and local tasks", [.projects, .project]),
  ]

  static func entries(_ count: Int) -> String { count == 0 ? "No entries" : counted(count) }

  static func counted(_ count: Int) -> String { "\(count.formatted()) \(count == 1 ? "entry" : "entries")" }
}

extension Resource where Value == MemoryOverview {
  func read(_ client: VisorClient?) async { await load(client) { try await $0.memoryOverview() } }

  @discardableResult
  func change(_ app: AppModel, _ what: String, _ action: (VisorClient) async throws -> MemoryOverview) async -> Bool {
    guard let next = await app.attempt(what, action) else {
      await read(app.client)

      return false
    }

    set(next)

    return true
  }
}

struct MemoryView: View {
  @Environment(AppModel.self) private var app
  @State private var overview = Resource<MemoryOverview>()
  @State private var opened: String?

  var body: some View {
    List {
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
      } else if overview.loading {
        GhostRows(label: "Loading memory", count: 4)
      }
    }
    .listScreen()
    .pageTitle("Memory")
    .overlay { ResourceStatus(resource: overview, failure: "Couldn't load", ghosted: true) }
    .navigationDestination(item: $opened) { MemoryEntriesView(id: $0, overview: overview) }
    .task { await overview.read(app.client) }
    .refreshable { await overview.read(app.client) }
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
        .task(id: review.running) {
          guard review.running else { return }

          await overview.poll(app.client, every: .seconds(3), while: overview.value?.review.running == true) {
            try await $0.memoryOverview()
          }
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
    let next = review.enabled ? review.nextAt.map { "Next review \(BotTime.text($0))." } : nil

    return [schedule, review.runs.first.map(last), next].compactMap(\.self).joined(separator: " ")
  }

  private func last(_ run: MemoryReview.Run) -> String {
    let when = "Last review \(BotTime.text(run.at))"

    if run.outcome == "reviewed" {
      return "\(when). \(MemoryWords.counted(run.checked)) checked, \(run.flagged) flagged."
    }

    if let error = run.error { return "\(when). \(error)" }

    return "\(when) \(run.outcome == "skipped" ? "was skipped" : "failed")."
  }
}
