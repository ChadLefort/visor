import SwiftUI
import VisorKit

struct ReviewerPicker: View {
  @Environment(AppModel.self) private var app
  let detail: GithubPullDetail
  let changed: () async -> Void
  @State private var chosen: Set<String>
  @State private var query = ""
  @State private var people = Resource<[GithubReviewerCandidate]>()
  @State private var busy: Set<String> = []
  @State private var keyed: String?
  @FocusState private var typing: Bool

  init(detail: GithubPullDetail, changed: @escaping () async -> Void) {
    self.detail = detail
    self.changed = changed
    _chosen = State(initialValue: detail.reviewerChoices.chosen)
  }

  private var found: [GithubReviewerCandidate] {
    let taken = detail.reviewerChoices.taken

    return (people.value ?? []).filter { !taken.contains($0.login) }
  }

  var body: some View {
    PopoverPanel(width: PopoverWidth.rich) {
      PickerSearch(prompt: "Search people", text: $query, typing: $typing) {
        if let first = found.first { Task { await toggle(first.login) } }
      }

      PopoverHeading("Request a review")

      if found.isEmpty {
        PopoverNote(people.problem ?? (people.value == nil ? "Searching…" : "Nobody matches."))
      }

      ForEach(found) { person in
        PopoverRow(
          person.login, detail: person.suggested ? "Suggested" : nil, selected: chosen.contains(person.login),
          highlighted: keyed == person.login
        ) {
          Task { await toggle(person.login) }
        } lead: {
          PersonPhoto(name: person.login, photo: person.avatar, source: .github, size: 20)
        } trailing: {
          if busy.contains(person.login) { LoadingRing(size: .small) }
        }
        .disabled(busy.contains(person.login))
      }
    }
    .popoverKeys(found.map(\.login), highlighted: $keyed) { login in Task { await toggle(login) } }
    .onAppear { typing = true }
    .task(id: query) {
      let typed = query.trimmingCharacters(in: .whitespaces)

      await people.load(after: typed.isEmpty ? .zero : LinkSearch.pause, app.client) {
        try await $0.reviewerCandidates(detail.pull.repository, detail.pull.number, query: typed)
      }
    }
  }

  private func toggle(_ login: String) async {
    let asking = !chosen.contains(login)

    busy.insert(login)

    defer { busy.remove(login) }

    guard await PullReviewersSection.change(asking ? .request : .remove, login, team: nil, on: detail.pull, app) else {
      return
    }

    if asking { chosen.insert(login) } else { chosen.remove(login) }

    await changed()
  }
}

struct LabelPicker: View {
  @Environment(AppModel.self) private var app
  let repository: String
  let number: Int
  let changed: () async -> Void
  @State private var picked: Set<String>
  @State private var all = Resource<[GithubLabel]>()
  @State private var query = ""
  @State private var busy: Set<String> = []
  @State private var keyed: String?
  @FocusState private var typing: Bool

  init(repository: String, number: Int, labels: [GithubLabel], changed: @escaping () async -> Void) {
    self.repository = repository
    self.number = number
    self.changed = changed
    _picked = State(initialValue: Set(labels.map(\.name)))
  }

  private var shown: [GithubLabel] {
    let typed = query.trimmingCharacters(in: .whitespaces)

    return (all.value ?? []).filter { typed.isEmpty || $0.name.localizedStandardContains(typed) }
  }

  var body: some View {
    PopoverPanel(width: PopoverWidth.rich) {
      PickerSearch(prompt: "Filter labels", text: $query, typing: $typing) {
        if let first = shown.first { Task { await toggle(first) } }
      }

      PopoverHeading("Labels")

      if shown.isEmpty { PopoverNote(all.problem ?? (all.value == nil ? "Reading labels…" : "No label matches.")) }

      ForEach(shown, id: \.name) { label in
        PopoverRow(
          label.name, detail: label.description.flatMap { $0.isEmpty ? nil : $0 },
          selected: picked.contains(label.name), highlighted: keyed == label.name
        ) {
          Task { await toggle(label) }
        } lead: {
          Circle().fill(label.color.flatMap { Color(hexString: $0) } ?? Palette.dim).frame(width: 10, height: 10)
        } trailing: {
          if busy.contains(label.name) { LoadingRing(size: .small) }
        }
        .disabled(busy.contains(label.name))
      }
    }
    .popoverKeys(shown.map(\.name), highlighted: $keyed) { name in
      if let label = shown.first(where: { $0.name == name }) { Task { await toggle(label) } }
    }
    .onAppear { typing = true }
    .task { await all.load(app.client) { try await $0.labels(repository) } }
  }

  private func toggle(_ label: GithubLabel) async {
    let on = !picked.contains(label.name)

    busy.insert(label.name)

    defer { busy.remove(label.name) }

    let done: Void? = await app.attempt(
      on ? "Couldn't add the \(label.name) label" : "Couldn't take off the \(label.name) label"
    ) {
      try await $0.changeLabel(repository, number, on ? .add : .remove, name: label.name)
    }

    guard done != nil else { return }

    if on { picked.insert(label.name) } else { picked.remove(label.name) }

    await changed()
  }
}

struct PickerSearch: View {
  let prompt: String
  @Binding var text: String
  var typing: FocusState<Bool>.Binding
  let submit: () -> Void

  var body: some View {
    TextField(prompt, text: $text)
      .boardField()
      .focused(typing)
      .onSubmit(submit)
      .padding(.horizontal, Space.xxs)
      .padding(.top, Space.xxs)
      .padding(.bottom, Space.xs)
  }
}
